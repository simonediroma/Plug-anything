"""Download one skill version from a Plug-Anything hub over MCP (SEP-2640) and check every file against its manifest."""

import base64
import hashlib
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import unquote, urlsplit

import httpx

# Same limits and id syntax as the Worker (catalog/store.ts).
MAX_FILES = 512
MAX_BYTES = 16 * 1024 * 1024
ID_RE = re.compile(r"^[a-z0-9-]+(/[a-z0-9-]+)*$")
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


class FetchRefused(Exception):
    """The skill does not match its manifest or breaks the SEP-2640 limits: nothing may run on it."""


@dataclass
class Skill:
    skill_id: str
    version_digest: str
    files: dict[str, bytes]


def check_hub_url(hub: str) -> str:
    """HTTPS only (plain HTTP only for a local hub, e.g. `wrangler dev`), no credentials in the URL."""
    parts = urlsplit(hub)
    local = parts.hostname in LOCAL_HOSTS
    if parts.scheme not in ("https", "http") or (parts.scheme == "http" and not local) or not parts.hostname:
        raise ValueError("the hub URL must be https:// (http:// only for localhost)")
    if parts.username or parts.password or parts.query or parts.fragment:
        raise ValueError("the hub URL must not carry credentials, a query or a fragment")
    return hub.rstrip("/")


def rpc(client: httpx.Client, url: str, method: str, params: dict) -> dict:
    res = client.post(
        url,
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
        headers={"accept": "application/json, text/event-stream"},
    )
    if res.status_code != 200:
        raise RuntimeError(f"hub answered HTTP {res.status_code} to {method}")
    # Stateless MCP answers over SSE: the JSON-RPC response is on the `data:` line (lesson M3).
    text = res.text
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


def write_confined(root: Path, path: str, data: bytes) -> None:
    """Writes under root only: no component may be a symlink, and the file is created, never opened through a link."""
    target = root
    for segment in path.split("/")[:-1]:
        target = target / segment
        if target.is_symlink():
            raise FetchRefused(f"symlink in the download directory: {path!r}")
        target.mkdir(exist_ok=True)
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(root / path, flags, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)


def version_digest(entries: list[dict]) -> str:
    # Worker's canonical manifest (catalog/manifest.ts): files sorted by path as JS sorts strings (UTF-16 code units).
    files = sorted(entries, key=lambda e: e["path"].encode("utf-16-be"))
    canonical = json.dumps({"files": files}, separators=(",", ":"), ensure_ascii=False)
    return "sha256:" + hashlib.sha256(canonical.encode()).hexdigest()


def fetch_skill(client: httpx.Client, hub: str, skill_id: str, root: Path) -> Skill:
    """Reads the manifest from <hub>/s/<id>/mcp, downloads every file into root and checks digest and size."""
    if not ID_RE.match(skill_id):
        raise ValueError(f"invalid skill id: {skill_id!r}")
    url = f"{check_hub_url(hub)}/s/{skill_id}/mcp"
    skills = rpc(client, url, "skills/list", {}).get("skills") or []
    if len(skills) != 1:
        raise FetchRefused("the skill server must list exactly one skill")
    prefix = f"skill://{skill_id}/"
    entries = [
        {"path": path_of(r["uri"], prefix), "digest": r["digest"], "size": r["size"], "uri": r["uri"]}
        for r in skills[0].get("resources", [])
    ]
    if len(entries) > MAX_FILES:
        raise FetchRefused(f"more than {MAX_FILES} files (SEP-2640 limit)")
    if sum(e["size"] for e in entries) > MAX_BYTES:
        raise FetchRefused("more than 16 MiB in total (SEP-2640 limit)")
    if "SKILL.md" not in {e["path"] for e in entries}:
        raise FetchRefused("the manifest has no SKILL.md")

    files: dict[str, bytes] = {}
    for e in entries:
        contents = rpc(client, url, "resources/read", {"uri": e["uri"]}).get("contents") or [{}]
        c = contents[0]
        data = c["text"].encode("utf-8") if "text" in c else base64.b64decode(c.get("blob", ""), validate=True)
        if len(data) != e["size"]:
            raise FetchRefused(f"size mismatch for {e['path']!r}")
        if "sha256:" + hashlib.sha256(data).hexdigest() != e["digest"]:
            raise FetchRefused(f"digest mismatch for {e['path']!r}")
        write_confined(root, e["path"], data)
        files[e["path"]] = data
    digest = version_digest([{k: e[k] for k in ("path", "digest", "size")} for e in entries])
    return Skill(skill_id=skill_id, version_digest=digest, files=files)
