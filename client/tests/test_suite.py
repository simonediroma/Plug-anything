"""M17: benchmark suites in the local client, mirrored from the Worker (tests/suites/{parse,stats,run}.ts)."""

import json

import httpx
import pytest
from conftest import FILES, HUB, SKILL_ID, FakeHub
from test_run import KEY, FakeModel, run_cli

from pluganything_client.cli import main
from pluganything_client.method import benchmark_ref, mean_interval, run_suite, suite_text_items

SUITE = {
    "name": "cooking",
    "version": "1.0",
    "description": "Kitchen tasks.",
    "approvedBy": "simonediroma",
    "items": [
        {"id": "t1", "prompt": "Item one", "assertions": ["a1", "a2"]},
        {"id": "t2", "prompt": "Item two", "assertions": ["b1"]},
        {"id": "b1", "prompt": "Walk", "io.pluganything/scenario": {"world": {"obstacle_m": 1}, "checks": []}},
    ],
}


# Same inputs as the Worker's meanInterval, same outputs (values printed by worker/src/tests/suites/stats.ts).
@pytest.mark.parametrize(
    "items, expected",
    [
        ([0.2, 0.4, 0.6, 0.8], {"mean": 50, "low": 8.9, "high": 91.1}),
        ([0.5, 1], {"mean": 75, "low": 0, "high": 100}),
        ([1, 0.75, 0.5, 0.9, 0.3, 0.65, 0.8, 0.55], {"mean": 68.1, "low": 49, "high": 87.2}),
        ([0.35], {"mean": 35, "low": None, "high": None}),
        ([0.8, 0.6, 0.4, 0.6], {"mean": 60, "low": 34, "high": 86}),
    ],
)
def test_interval_matches_the_worker(items, expected):
    assert mean_interval(items) == expected


def test_benchmark_ref_reads_name_or_pinned_version_and_refuses_anything_else():
    assert benchmark_ref({"metadata": {"io.pluganything/benchmark": "cooking"}}) == ("cooking", None)
    assert benchmark_ref({"metadata": {"io.pluganything/benchmark": "cooking@1.2"}}) == ("cooking", "1.2")
    assert benchmark_ref({"name": "x"}) is None
    for bad in ["Cooking", "cooking@1", 3, "cooking\n"]:
        with pytest.raises(ValueError):
            benchmark_ref({"metadata": {"io.pluganything/benchmark": bad}})


def test_suite_text_items_skip_behaviour_items_and_check_the_suite_served():
    origin, items = suite_text_items(SUITE, "cooking", None)
    assert origin == "suite:cooking@1.0"
    assert [i["prompt"] for i in items] == ["Item one", "Item two"]
    with pytest.raises(ValueError):
        suite_text_items(SUITE, "baking", None)
    with pytest.raises(ValueError):
        suite_text_items(SUITE, "cooking", "2.0")


def test_run_suite_runs_every_item_n_times_with_and_without():
    model = FakeModel()
    _, items = suite_text_items(SUITE, "cooking", None)
    r = run_suite(model, "skill", items, 3)
    assert len([c for c in model.calls if c["meter"] == "with"]) == 6
    assert len([c for c in model.calls if c["meter"] == "without"]) == 6
    assert (r["scoreWith"], r["scoreWithout"], r["runs"]) == (100, 0, 3)
    assert r["withInterval"] == [100, 100] and r["withoutInterval"] == [0, 0]


def test_cli_measures_a_suite_skill_on_the_suite_and_talks_only_to_hub_and_provider(tmp_path, capsys):
    hub, hosts, out = FakeHub(FILES), [], tmp_path / "r.json"
    serve_skill = hub.handle

    # The skill server's entry names the suite in its frontmatter; the hub serves the suite file.
    def handle(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/benchmarks/cooking/suite.json":
            return httpx.Response(200, json=SUITE)
        res = serve_skill(request)
        if b"skills/list" in request.content:
            named = '"frontmatter": {"name": "fry-an-egg", "metadata": {"io.pluganything/benchmark": "cooking"}}'
            return httpx.Response(200, text=res.text.replace('"frontmatter": {"name": "fry-an-egg"}', named), headers=res.headers)
        return res

    hub.handle = handle
    code = run_cli(["--model", "anthropic:claude-haiku-5-5", "--runs", "2", "--json", str(out)], hub, FakeModel(), {"ANTHROPIC_API_KEY": KEY}, hosts)
    assert code == 0
    assert set(hosts) == {"hub.test", "api.anthropic.com"}
    [r] = json.loads(out.read_text())
    assert r["taskOrigin"] == "suite:cooking@1.0"
    assert (r["scoreWith"], r["scoreWithout"], r["runs"], len(r["tasks"])) == (100, 0, 2, 2)
    assert "2 x 2 runs, origin: suite:cooking@1.0" in capsys.readouterr().out


def test_one_run_is_the_default_and_says_what_the_interval_covers(tmp_path, capsys):
    from pluganything_client.cli import report

    model = FakeModel()
    _, items = suite_text_items(SUITE, "cooking", None)
    r = {"model": "m", "taskOrigin": "suite:cooking@1.0", "tasks": items, **run_suite(model, "skill", items, 1), "tokensWith": 0, "tokensWithout": 0}
    assert r["runs"] == 1 and r["withInterval"] == [100, 100]
    assert "1 run per item: the interval shows the spread between items only" in report("m", r)
    single = run_suite(FakeModel(), "skill", items[:1], 1)
    assert single["withInterval"] is None
    assert "interval not available: fewer than 2 items" in report("m", {**r, **single})


def test_cli_rejects_runs_out_of_range():
    with pytest.raises(SystemExit):
        main(["test", SKILL_ID, "--model", "anthropic:claude-haiku-5-5", "--runs", "0", "--hub", HUB])
