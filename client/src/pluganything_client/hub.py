"""Download one skill version from a Plug-Anything hub over MCP (SEP-2640) and check every file against its manifest."""

import base64
import hashlib
import json
import re
from dataclasses import dataclass, field
from urllib.parse import unquote, urlsplit

import httpx

# Same limits and id syntax as the Worker (catalog/store.ts).
MAX_FILES = 512
MAX_BYTES = 16 * 1024 * 1024
ID_RE = re.compile(r"^[a-z0-9-]+(/[a-z0-9-]+)*$")
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
DIGEST_RE = re.compile(r"^sha256:[0-9a-f]{64}$")
# Response bodies are read up to a limit, never whole: the manifest, and each file at its declared size with room for
# JSON escaping (up to 6 bytes per byte) or base64 (4/3), plus the envelope.
LIST_LIMIT = 4 * 1024 * 1024
SUITE_LIMIT = 1024 * 1024
SUITE_NAME_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
SUITE_VERSION_RE = re.compile(r"^\d{1,4}\.\d{1,4}$")
ENVELOPE = 64 * 1024


class FetchRefused(Exception):
    """The skill does not match its manifest or breaks the SEP-2640 limits: nothing may run on it."""


@dataclass
class Skill:
    skill_id: str
    version_digest: str
    files: dict[str, bytes]
    # The skills/list entry's frontmatter (JSON), read for io.pluganything/benchmark (M17).
    frontmatter: dict = field(default_factory=dict)


def check_hub_url(hub: str) -> str:
    """HTTPS only (plain HTTP only for a local hub, e.g. `wrangler dev`), no credentials in the URL."""
    parts = urlsplit(hub)
    local = parts.hostname in LOCAL_HOSTS
    if parts.scheme not in ("https", "http") or (parts.scheme == "http" and not local) or not parts.hostname:
        raise ValueError("the hub URL must be https:// (http:// only for localhost)")
    if parts.username or parts.password or parts.query or parts.fragment:
        raise ValueError("the hub URL must not carry credentials, a query or a fragment")
    return hub.rstrip("/")


def rpc(client: httpx.Client, url: str, method: str, params: dict, limit: int) -> dict:
    body = bytearray()
    with client.stream(
        "POST",
        url,
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
        headers={"accept": "application/json, text/event-stream"},
    ) as res:
        if res.status_code != 200:
            raise RuntimeError(f"hub answered HTTP {res.status_code} to {method}")
        for chunk in res.iter_bytes():
            body += chunk
            if len(body) > limit:
                raise FetchRefused(f"hub response to {method} is larger than {limit} bytes")
    # Stateless MCP answers over SSE: the JSON-RPC response is on the `data:` line (lesson M3).
    text = body.decode("utf-8")
    data = next((line[5:].strip() for line in text.splitlines() if line.startswith("data:")), text)
    msg = json.loads(data)
    if "error" in msg:
        raise RuntimeError(f"hub error {msg['error'].get('code')} on {method}")
    return msg["result"]


def path_of(uri: str, prefix: str) -> str:
    if not uri.startswith(prefix):
        raise FetchRefused(f"manifest entry outside the skill: {uri!r}")
    segments = [unquote(s) for s in uri[len(prefix) :].split("/")]
    for s in segments:
        if s in ("", ".", "..") or "/" in s or "\\" in s or "\0" in s:
            raise FetchRefused(f"unsafe path in manifest: {uri!r}")
    return "/".join(segments)


def version_digest(entries: list[dict]) -> str:
    # Worker's canonical manifest (catalog/manifest.ts): files sorted by path as JS sorts strings (UTF-16 code units).
    files = sorted(entries, key=lambda e: e["path"].encode("utf-16-be"))
    canonical = json.dumps({"files": files}, separators=(",", ":"), ensure_ascii=False)
    return "sha256:" + hashlib.sha256(canonical.encode()).hexdigest()


def check_entries(resources: list, prefix: str) -> list[dict]:
    """Every manifest entry is checked before any download: paths, sizes, digests, collisions and SEP-2640 limits."""
    entries = []
    for r in resources:
        if not isinstance(r, dict) or not isinstance(r.get("uri"), str):
            raise FetchRefused("manifest entry without a uri")
        path = path_of(r["uri"], prefix)
        size, digest = r.get("size"), r.get("digest")
        if type(size) is not int or size < 0:
            raise FetchRefused(f"size of {path!r} is not a non-negative integer")
        if not isinstance(digest, str) or not DIGEST_RE.fullmatch(digest):
            raise FetchRefused(f"digest of {path!r} is not sha256:<64 hex>")
        entries.append({"path": path, "digest": digest, "size": size, "uri": r["uri"]})
    if len(entries) > MAX_FILES:
        raise FetchRefused(f"more than {MAX_FILES} files (SEP-2640 limit)")
    if sum(e["size"] for e in entries) > MAX_BYTES:
        raise FetchRefused("more than 16 MiB in total (SEP-2640 limit)")
    paths = [e["path"] for e in entries]
    if len(set(paths)) != len(paths):
        raise FetchRefused("duplicate path in the manifest")
    if len({p.casefold() for p in paths}) != len(paths):
        raise FetchRefused("paths that differ only in case in the manifest")
    dirs = {"/".join(p.split("/")[:i]) for p in paths for i in range(1, p.count("/") + 1)}
    if dirs & set(paths):
        raise FetchRefused("a manifest path is both a file and a directory")
    if "SKILL.md" not in paths:
        raise FetchRefused("the manifest has no SKILL.md")
    return entries


def fetch_skill(client: httpx.Client, hub: str, skill_id: str) -> Skill:
    """Reads the manifest from <hub>/s/<id>/mcp and downloads every file, checking digest and size.

    Verified bytes stay in memory: no path from a manifest ever reaches the filesystem (Windows drive letters,
    alternate data streams and device names included).
    """
    if not ID_RE.fullmatch(skill_id):
        raise ValueError(f"invalid skill id: {skill_id!r}")
    url = f"{check_hub_url(hub)}/s/{skill_id}/mcp"
    skills = rpc(client, url, "skills/list", {}, LIST_LIMIT).get("skills") or []
    if len(skills) != 1 or not isinstance(skills[0], dict):
        raise FetchRefused("the skill server must list exactly one skill")
    resources = skills[0].get("resources")
    entries = check_entries(resources if isinstance(resources, list) else [], f"skill://{skill_id}/")

    files: dict[str, bytes] = {}
    for e in entries:
        result = rpc(client, url, "resources/read", {"uri": e["uri"]}, 6 * e["size"] + ENVELOPE)
        c = (result.get("contents") or [{}])[0]
        data = c["text"].encode("utf-8") if "text" in c else base64.b64decode(c.get("blob", ""), validate=True)
        if len(data) != e["size"]:
            raise FetchRefused(f"size mismatch for {e['path']!r}")
        if "sha256:" + hashlib.sha256(data).hexdigest() != e["digest"]:
            raise FetchRefused(f"digest mismatch for {e['path']!r}")
        files[e["path"]] = data
    digest = version_digest([{k: e[k] for k in ("path", "digest", "size")} for e in entries])
    frontmatter = skills[0].get("frontmatter")
    return Skill(skill_id=skill_id, version_digest=digest, files=files, frontmatter=frontmatter if isinstance(frontmatter, dict) else {})


def fetch_suite(client: httpx.Client, hub: str, name: str, version: str | None) -> dict:
    """The benchmark suite file the hub serves (M17): <hub>/benchmarks/<name>[/<version>]/suite.json, read up to 1 MiB."""
    if not SUITE_NAME_RE.fullmatch(name) or (version is not None and not SUITE_VERSION_RE.fullmatch(version)):
        raise ValueError("invalid benchmark suite reference")
    url = f"{check_hub_url(hub)}/benchmarks/{name}" + (f"/{version}" if version else "") + "/suite.json"
    body = bytearray()
    with client.stream("GET", url, headers={"accept": "application/json"}) as res:
        if res.status_code != 200:
            raise RuntimeError(f"hub answered HTTP {res.status_code} for benchmark suite {name}")
        for chunk in res.iter_bytes():
            body += chunk
            if len(body) > SUITE_LIMIT:
                raise FetchRefused(f"benchmark suite {name} is larger than {SUITE_LIMIT} bytes")
    data = json.loads(body.decode("utf-8"))
    if not isinstance(data, dict):
        raise ValueError("benchmark suite is not a JSON object")
    return data
