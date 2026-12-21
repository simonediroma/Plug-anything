import base64
import hashlib
import json
from urllib.parse import quote

import httpx
import pytest

HUB = "https://hub.test"
SKILL_ID = "cooking/fry-an-egg"
SKILL_MD = "---\nname: fry-an-egg\ndescription: Fry an egg.\nlicense: MIT\n---\n\n# Fry\nSee [guide](references/GUIDE.md).\n"


def sha(b: bytes) -> str:
    return "sha256:" + hashlib.sha256(b).hexdigest()


class FakeHub:
    """A per-skill SEP-2640 server: skills/list and resources/read, answered over SSE like the Worker."""

    def __init__(self, files: dict[str, bytes], skill_id: str = SKILL_ID):
        self.skill_id = skill_id
        self.files = dict(files)
        # Manifest entries; tests may tamper with them.
        self.resources = [
            {"uri": self.uri(p), "digest": sha(b), "size": len(b)} for p, b in sorted(self.files.items())
        ]
        self.served: dict[str, bytes] = {self.uri(p): b for p, b in self.files.items()}

    def uri(self, path: str) -> str:
        return f"skill://{self.skill_id}/" + "/".join(quote(s, safe="") for s in path.split("/"))

    def handle(self, request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/s/{self.skill_id}/mcp"
        msg = json.loads(request.content)
        if msg["method"] == "skills/list":
            result = {"skills": [{"uri": self.uri("SKILL.md"), "frontmatter": {"name": "fry-an-egg"}, "resources": self.resources}]}
        elif msg["method"] == "resources/read":
            uri = msg["params"]["uri"]
            data = self.served[uri]
            try:
                content = {"uri": uri, "text": data.decode("utf-8")}
            except UnicodeDecodeError:
                content = {"uri": uri, "blob": base64.b64encode(data).decode()}
            result = {"contents": [content]}
        else:
            raise AssertionError(msg["method"])
        body = json.dumps({"jsonrpc": "2.0", "id": msg["id"], "result": result})
        return httpx.Response(200, text=f"event: message\ndata: {body}\n\n", headers={"content-type": "text/event-stream"})


FILES = {
    "SKILL.md": SKILL_MD.encode(),
    "references/GUIDE.md": b"# Guide\nMedium heat.\n",
    "assets/pan.png": bytes([0x89, 0x50, 0x4E, 0x47, 0, 255]),
}


@pytest.fixture
def hub() -> FakeHub:
    return FakeHub(FILES)
