"""pluganything-client test <skill-id> --model provider:model [--model ...] [--hub URL] [--json FILE] [--runs N]

Results stay on this machine: nothing is sent to the hub (CR-8, option D1).
"""

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Mapping

import httpx

from .hub import FetchRefused, fetch_skill, fetch_suite
from .method import benchmark_ref, build_context, plan_for, run_suite, run_test, suite_text_items
from .providers import KEY_ENV, InvalidKey, ProviderError, call, key_for, parse_ref

DEFAULT_HUB = "https://pluganything.com"


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="pluganything-client", description="Test a Plug-Anything skill on your model, locally.")
    sub = parser.add_subparsers(dest="command", required=True)
    test = sub.add_parser("test", help="run the with/without test of a skill on the models you name")
    test.add_argument("skill_id", help="skill id, e.g. cooking/fry-an-egg")
    test.add_argument("--model", action="append", required=True, help="provider:model, repeatable; providers: " + ", ".join(KEY_ENV))
    test.add_argument("--hub", default=DEFAULT_HUB, help=f"hub base URL (default {DEFAULT_HUB})")
    test.add_argument("--json", type=Path, help="also write the results to this local file")
    # The hub's SUITE_RUNS, mirrored: 1 for the first pass (TODO 2026-12-29: 5 when the hub raises it, CR-6).
    test.add_argument("--runs", type=int, default=1, help="runs per item of a benchmark suite, 1-20 (default 1, as the hub for now)")
    test.add_argument(
        "--trust-env",
        action="store_true",
        help="honour proxy variables and ~/.netrc (off by default, so no netrc credential reaches the hub)",
    )
    args = parser.parse_args(argv)
    if not 1 <= args.runs <= 20:
        test.error("--runs must be between 1 and 20")
    try:
        args.refs = [parse_ref(m) for m in args.model]
    except ValueError as e:
        test.error(str(e))
    return args


def run_model(client: httpx.Client, provider: str, model: str, key: str, files: dict[str, bytes], suite: dict | None = None, runs: int = 5) -> dict:
    """suite = {"origin", "items"} when the skill names a benchmark suite (M17): its text items, `runs` times each."""
    tokens = {"with": 0, "without": 0}

    def ask(*, system, prompt, max_tokens, meter=None):
        reply = call(client, provider, model, key, system=system, prompt=prompt, max_tokens=max_tokens)
        if meter:
            tokens[meter] += reply.input_tokens + reply.output_tokens
        return reply.text

    if suite is not None:
        scores = run_suite(ask, build_context(files), suite["items"], runs)
        return {"taskOrigin": suite["origin"], "tasks": suite["items"], **scores, "tokensWith": tokens["with"], "tokensWithout": tokens["without"]}
    plan = plan_for(ask, files)
    scores = run_test(ask, build_context(files), plan)
    return {"taskOrigin": plan["origin"], "tasks": plan["tasks"], **scores, "tokensWith": tokens["with"], "tokensWithout": tokens["without"]}


def report(ref: str, r: dict) -> str:
    use = "not measured" if r["skillUse"] is None else f"{r['skillUse']:.2f}"
    if "runs" in r:
        iv = lambda i: "interval not available: fewer than 2 items" if i is None else f"{i[0]}-{i[1]}"
        score = f"  score      with {r['scoreWith']} ({iv(r['withInterval'])}) / without {r['scoreWithout']} ({iv(r['withoutInterval'])}) (% of assertions passed, 95% interval over items)"
        one = "; 1 run per item: the interval shows the spread between items only" if r["runs"] == 1 else ""
        tasks = f"  tasks      {len(r['tasks'])} x {r['runs']} run{'' if r['runs'] == 1 else 's'}, origin: {r['taskOrigin']} (text items only{one})"
    else:
        score = f"  score      with {r['scoreWith']} / without {r['scoreWithout']} (% of assertions passed)"
        tasks = f"  tasks      {len(r['tasks'])}, origin: {r['taskOrigin']}"
    return "\n".join(
        [
            ref,
            score,
            tasks,
            f"  skill use  {use} (evidence only, never part of the score)",
            f"  tokens     with {r['tokensWith']} / without {r['tokensWithout']} (calls to the tested model with and without the skill)",
        ]
    )


def main(argv: list[str] | None = None, *, transport: httpx.BaseTransport | None = None, environ: Mapping[str, str] = os.environ) -> int:
    args = parse_args(argv)
    err = sys.stderr
    # One client for every call; no redirects, so nothing reaches a host other than the hub and the chosen providers.
    with httpx.Client(transport=transport, timeout=120, follow_redirects=False, trust_env=args.trust_env) as client:
        try:
            skill = fetch_skill(client, args.hub, args.skill_id)
        except FetchRefused as e:
            print(f"refused: {e}. Nothing was run.", file=err)
            return 2
        except ValueError as e:
            print(f"error: {e}", file=err)
            return 2
        except (RuntimeError, httpx.HTTPError, OSError, KeyError, TypeError, AttributeError) as e:
            print(f"error: could not read the skill from the hub ({type(e).__name__}: {e})", file=err)
            return 1
        # M17: a skill that names a benchmark suite is measured on the suite's text items, as the hub does.
        suite = None
        try:
            ref = benchmark_ref(skill.frontmatter)
            if ref is not None:
                origin, items = suite_text_items(fetch_suite(client, args.hub, *ref), *ref)
                suite = {"origin": origin, "items": items}
        except FetchRefused as e:
            print(f"refused: {e}. Nothing was run.", file=err)
            return 2
        except (ValueError, RuntimeError, httpx.HTTPError) as e:
            print(f"error: could not read the benchmark suite ({type(e).__name__}: {e})", file=err)
            return 1
        print(f"Skill {skill.skill_id} @ {skill.version_digest} from {args.hub.rstrip('/')}")
        print("Local result: nothing is sent to the hub, and it is never shown there as a score.\n")

        results = []
        for (provider, model), ref in zip(args.refs, args.model):
            try:
                key = key_for(provider, environ)
            except InvalidKey as e:
                print(f"skipped {ref}: {e}", file=err)
                continue
            if key is None:
                print(f"skipped {ref}: set {KEY_ENV[provider]} to test it", file=err)
                continue
            try:
                r = run_model(client, provider, model, key, skill.files, suite, args.runs)
            except (ProviderError, ValueError) as e:
                print(f"failed {ref}: {e}", file=err)
                continue
            r = {
                "model": ref,
                **r,
                "measuredAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "hub": args.hub.rstrip("/"),
                "skillId": skill.skill_id,
                "versionDigest": skill.version_digest,
            }
            results.append(r)
            print(report(ref, r) + "\n")

    if args.json:
        args.json.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    return 0 if results else 1


if __name__ == "__main__":
    sys.exit(main())
