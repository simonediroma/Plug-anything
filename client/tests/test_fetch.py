import hashlib
import json

import httpx
import pytest
from conftest import FILES, HUB, SKILL_ID, FakeHub, sha

from pluganything_client.hub import FetchRefused, fetch_skill


def client_for(hub: FakeHub) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(hub.handle))


def test_downloads_every_file_and_checks_digests(hub, tmp_path):
    skill = fetch_skill(client_for(hub), HUB, SKILL_ID, tmp_path)
    assert skill.files == FILES
    for path, data in FILES.items():
        assert (tmp_path / path).read_bytes() == data


def test_version_digest_matches_the_worker_manifest(hub, tmp_path):
    skill = fetch_skill(client_for(hub), HUB, SKILL_ID, tmp_path)
    entries = [{"path": p, "digest": sha(b), "size": len(b)} for p, b in sorted(FILES.items())]
    canonical = json.dumps({"files": entries}, separators=(",", ":"), ensure_ascii=False)
    assert skill.version_digest == "sha256:" + hashlib.sha256(canonical.encode()).hexdigest()


def test_refuses_a_digest_mismatch(hub, tmp_path):
    hub.served[hub.uri("references/GUIDE.md")] = b"# Guide\nMedium heaT.\n"  # same size, other bytes
    with pytest.raises(FetchRefused, match="digest"):
        fetch_skill(client_for(hub), HUB, SKILL_ID, tmp_path)


def test_refuses_a_size_mismatch(hub, tmp_path):
    hub.resources[0]["size"] += 1
    with pytest.raises(FetchRefused, match="size"):
        fetch_skill(client_for(hub), HUB, SKILL_ID, tmp_path)


def test_refuses_more_than_512_files(tmp_path):
    files = {"SKILL.md": FILES["SKILL.md"], **{f"references/{i}.md": b"x" for i in range(512)}}
    with pytest.raises(FetchRefused, match="512"):
        fetch_skill(client_for(FakeHub(files)), HUB, SKILL_ID, tmp_path)


def test_refuses_more_than_16_mib_declared(hub, tmp_path):
    hub.resources[0]["size"] = 16 * 1024 * 1024 + 1
    with pytest.raises(FetchRefused, match="16 MiB"):
        fetch_skill(client_for(hub), HUB, SKILL_ID, tmp_path)


@pytest.mark.parametrize("path", ["../evil.md", "references/../../evil.md", "/etc/passwd", "a//b.md", "a\\b.md", "./x.md"])
def test_refuses_unsafe_paths(path, tmp_path):
    hub = FakeHub({**FILES, path: b"x"})
    with pytest.raises(FetchRefused, match="path"):
        fetch_skill(client_for(hub), HUB, SKILL_ID, tmp_path)
    assert not (tmp_path.parent / "evil.md").exists()


def test_refuses_a_uri_outside_the_skill(hub, tmp_path):
    hub.resources.append({"uri": "skill://other/SKILL.md", "digest": sha(b"x"), "size": 1})
    with pytest.raises(FetchRefused, match="outside"):
        fetch_skill(client_for(hub), HUB, SKILL_ID, tmp_path)


def test_refuses_a_manifest_without_skill_md(tmp_path):
    hub = FakeHub({"references/GUIDE.md": b"x"})
    with pytest.raises(FetchRefused, match="SKILL.md"):
        fetch_skill(client_for(hub), HUB, SKILL_ID, tmp_path)


def test_never_writes_through_a_symlink(hub, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    root = tmp_path / "root"
    root.mkdir()
    (root / "references").symlink_to(outside)
    with pytest.raises(FetchRefused, match="symlink"):
        fetch_skill(client_for(hub), HUB, SKILL_ID, root)
    assert list(outside.iterdir()) == []


@pytest.mark.parametrize("skill_id", ["../x", "Cooking/x", "a//b", ""])
def test_rejects_an_invalid_skill_id(skill_id, tmp_path):
    with pytest.raises(ValueError):
        fetch_skill(httpx.Client(), HUB, skill_id, tmp_path)


@pytest.mark.parametrize("url", ["http://hub.example", "ftp://hub.test", "https://user:pw@hub.test"])
def test_rejects_an_unsafe_hub_url(url, tmp_path):
    with pytest.raises(ValueError):
        fetch_skill(httpx.Client(), url, SKILL_ID, tmp_path)


def test_hub_errors_are_reported(tmp_path):
    def fail(request):
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "error": {"code": -32602, "message": "nope"}})

    with pytest.raises(RuntimeError, match="-32602"):
        fetch_skill(httpx.Client(transport=httpx.MockTransport(fail)), HUB, SKILL_ID, tmp_path)
