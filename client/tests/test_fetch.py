import builtins
import hashlib
import json
import os

import httpx
import pytest
from conftest import FILES, HUB, SKILL_ID, FakeHub, sha

from pluganything_client.hub import FetchRefused, fetch_skill


def client_for(hub: FakeHub) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(hub.handle))


def test_downloads_every_file_and_checks_digests(hub):
    skill = fetch_skill(client_for(hub), HUB, SKILL_ID)
    assert skill.files == FILES


def test_never_writes_skill_files_to_disk(tmp_path, monkeypatch):
    # A Windows drive-relative path (`D:evil/x`) is accepted by the Worker's path rule: the client must keep the
    # verified bytes in memory only, so no path from a manifest can ever reach the filesystem.
    hub = FakeHub({**FILES, "D:evil/x": b"x", "SKILL.md:stream": b"y", "a/CON": b"z"})
    monkeypatch.chdir(tmp_path)

    def no_disk(*args, **kwargs):
        raise AssertionError("the client wrote to disk")

    monkeypatch.setattr(builtins, "open", no_disk)
    monkeypatch.setattr(os, "open", no_disk)
    monkeypatch.setattr(os, "mkdir", no_disk)
    skill = fetch_skill(client_for(hub), HUB, SKILL_ID)
    assert skill.files["D:evil/x"] == b"x"
    assert list(tmp_path.iterdir()) == []


def test_version_digest_matches_the_worker_manifest(hub):
    skill = fetch_skill(client_for(hub), HUB, SKILL_ID)
    entries = [{"path": p, "digest": sha(b), "size": len(b)} for p, b in sorted(FILES.items())]
    canonical = json.dumps({"files": entries}, separators=(",", ":"), ensure_ascii=False)
    assert skill.version_digest == "sha256:" + hashlib.sha256(canonical.encode()).hexdigest()


def test_refuses_a_digest_mismatch(hub):
    hub.served[hub.uri("references/GUIDE.md")] = b"# Guide\nMedium heaT.\n"  # same size, other bytes
    with pytest.raises(FetchRefused, match="digest"):
        fetch_skill(client_for(hub), HUB, SKILL_ID)


def test_refuses_a_size_mismatch(hub):
    hub.resources[0]["size"] += 1
    with pytest.raises(FetchRefused, match="size"):
        fetch_skill(client_for(hub), HUB, SKILL_ID)


def test_refuses_more_than_512_files():
    files = {"SKILL.md": FILES["SKILL.md"], **{f"references/{i}.md": b"x" for i in range(512)}}
    with pytest.raises(FetchRefused, match="512"):
        fetch_skill(client_for(FakeHub(files)), HUB, SKILL_ID)


def test_refuses_more_than_16_mib_declared(hub):
    hub.resources[0]["size"] = 16 * 1024 * 1024 + 1
    with pytest.raises(FetchRefused, match="16 MiB"):
        fetch_skill(client_for(hub), HUB, SKILL_ID)


@pytest.mark.parametrize("size", [-1, 6.0, True, "6", None])
def test_refuses_a_size_that_is_not_a_non_negative_integer(hub, size):
    hub.resources[0]["size"] = size
    with pytest.raises(FetchRefused, match="size"):
        fetch_skill(client_for(hub), HUB, SKILL_ID)


@pytest.mark.parametrize("digest", [None, 5, "md5:abc", "sha256:XYZ", "sha256:" + "a" * 64 + "\n"])
def test_refuses_a_malformed_digest(hub, digest):
    hub.resources[0]["digest"] = digest
    with pytest.raises(FetchRefused, match="digest"):
        fetch_skill(client_for(hub), HUB, SKILL_ID)


def test_negative_size_cannot_hide_files_from_the_total_before_any_download(hub):
    hub.resources[0]["size"] = 16 * 1024 * 1024
    hub.resources.append({"uri": hub.uri("z.md"), "digest": sha(b""), "size": -100})
    reads = []
    handle = hub.handle
    client = httpx.Client(transport=httpx.MockTransport(lambda r: (reads.append(json.loads(r.content)["method"]), handle(r))[1]))
    with pytest.raises(FetchRefused):
        fetch_skill(client, HUB, SKILL_ID)
    assert "resources/read" not in reads


def test_refuses_duplicate_paths(hub):
    hub.resources.append(dict(hub.resources[0]))
    with pytest.raises(FetchRefused, match="duplicate"):
        fetch_skill(client_for(hub), HUB, SKILL_ID)


def test_refuses_paths_that_differ_only_in_case():
    with pytest.raises(FetchRefused, match="case"):
        fetch_skill(client_for(FakeHub({**FILES, "skill.md": b"x"})), HUB, SKILL_ID)


def test_refuses_a_file_that_is_also_a_directory():
    with pytest.raises(FetchRefused, match="directory"):
        fetch_skill(client_for(FakeHub({**FILES, "references": b"x"})), HUB, SKILL_ID)


def test_stops_reading_an_oversized_response(hub):
    hub.served[hub.uri("references/GUIDE.md")] = b"x" * (2 * 1024 * 1024)  # declared ~20 bytes
    with pytest.raises(FetchRefused, match="response"):
        fetch_skill(client_for(hub), HUB, SKILL_ID)


@pytest.mark.parametrize("path", ["../evil.md", "references/../../evil.md", "/etc/passwd", "a//b.md", "a\\b.md", "./x.md"])
def test_refuses_unsafe_paths(path):
    with pytest.raises(FetchRefused, match="path"):
        fetch_skill(client_for(FakeHub({**FILES, path: b"x"})), HUB, SKILL_ID)


def test_refuses_a_uri_outside_the_skill(hub):
    hub.resources.append({"uri": "skill://other/SKILL.md", "digest": sha(b"x"), "size": 1})
    with pytest.raises(FetchRefused, match="outside"):
        fetch_skill(client_for(hub), HUB, SKILL_ID)


def test_refuses_a_manifest_without_skill_md():
    with pytest.raises(FetchRefused, match="SKILL.md"):
        fetch_skill(client_for(FakeHub({"references/GUIDE.md": b"x"})), HUB, SKILL_ID)


@pytest.mark.parametrize("skill_id", ["../x", "Cooking/x", "a//b", "", "cooking/x\n"])
def test_rejects_an_invalid_skill_id(skill_id):
    with pytest.raises(ValueError):
        fetch_skill(httpx.Client(), HUB, skill_id)


@pytest.mark.parametrize("url", ["http://hub.example", "ftp://hub.test", "https://user:pw@hub.test"])
def test_rejects_an_unsafe_hub_url(url):
    with pytest.raises(ValueError):
        fetch_skill(httpx.Client(), url, SKILL_ID)


def test_hub_errors_are_reported():
    def fail(request):
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "error": {"code": -32602, "message": "nope"}})

    with pytest.raises(RuntimeError, match="-32602"):
        fetch_skill(httpx.Client(transport=httpx.MockTransport(fail)), HUB, SKILL_ID)
