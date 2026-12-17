#!/usr/bin/env python3
"""Gallery di Plug-Anything: analizza repo GitHub di skill e aggiorna gallery/index.json.

  python scripts/gallery.py add owner/repo [--source sito]
  python scripts/gallery.py crawl [--limit 15] [--min-stars 20] [--days 120]

La gallery salva solo l'analisi (punteggi, metadati, licenza): le punch card vengono
generate dal sito al momento del download, partendo dal repo originale.
Usa GITHUB_TOKEN se presente (nelle Action c'è sempre).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import pluganything as pa  # noqa: E402

GALLERY = ROOT / "gallery" / "index.json"
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$")
MAX_KB = 150_000
QUERIES = [
    "topic:claude-skills", "topic:agent-skills", "topic:claude-code-plugin", "topic:claude-plugin",
    "topic:claude-code-skills", "SKILL.md in:readme", "claude skills in:name,description",
]


def api(path: str, params: dict | None = None):
    url = "https://api.github.com" + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": "plug-anything-gallery"})
    if os.environ.get("GITHUB_TOKEN"):
        req.add_header("Authorization", "Bearer " + os.environ["GITHUB_TOKEN"])
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def load() -> list:
    return json.loads(GALLERY.read_text(encoding="utf-8")) if GALLERY.exists() else []


def save(entries: list):
    GALLERY.parent.mkdir(parents=True, exist_ok=True)
    entries.sort(key=lambda e: (-e.get("stars", 0), e["repo"].lower()))
    GALLERY.write_text(json.dumps(entries, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def has_skills(full: str, branch: str) -> bool:
    tree = api(f"/repos/{full}/git/trees/{urllib.parse.quote(branch)}", {"recursive": "1"})
    return any(t["path"].endswith("SKILL.md") for t in tree.get("tree", []))


def analyze(full: str, source: str) -> dict:
    if not REPO_RE.match(full):
        raise SystemExit(f"repo non valido: {full!r}")
    meta = api(f"/repos/{full}")
    if meta.get("private"):
        raise SystemExit("il repo deve essere pubblico")
    if meta.get("size", 0) > MAX_KB:
        raise SystemExit(f"repo troppo grande ({meta['size']} KB)")
    branch = meta["default_branch"]
    with tempfile.TemporaryDirectory() as tmp:
        root = pa.fetch_github(f"gh:{meta['full_name']}@{branch}", Path(tmp))
        mds = pa.find_skills(root, Path(tmp))
        if not mds:
            raise SystemExit("nessun SKILL.md trovato")
        report = []
        for md in mds:
            sk = pa.load_skill(md)
            report.append((sk, pa.requirements(sk)))
        an = pa.analysis(report)
    lic = (meta.get("license") or {}).get("spdx_id") or "nessuna"
    return {
        "repo": meta["full_name"], "url": meta["html_url"], "branch": branch,
        "description": (meta.get("description") or "")[:200], "stars": meta.get("stargazers_count", 0),
        "forks": meta.get("forks_count", 0), "pushed_at": meta.get("pushed_at", "")[:10], "license": lic,
        "analyzed_at": dt.date.today().isoformat(), "source": source,
        "plugin": an["plugin"],
        "skills": [{"name": s["name"], "class": s["class"], "scores": s["scores"]} for s in an["skills"]],
    }


def upsert(entries: list, e: dict) -> list:
    entries = [x for x in entries if x["repo"].lower() != e["repo"].lower()]
    return entries + [e]


def cmd_add(a):
    entries = upsert(load(), analyze(a.repo.strip(), a.source))
    save(entries)
    print(f"aggiunto {a.repo}")


def cmd_crawl(a):
    since = (dt.date.today() - dt.timedelta(days=a.days)).isoformat()
    seen, cands = {e["repo"].lower(): e for e in load()}, {}
    for q in QUERIES:
        try:
            res = api("/search/repositories", {"q": f"{q} stars:>={a.min_stars} pushed:>={since} fork:false",
                                               "sort": "stars", "order": "desc", "per_page": 30})
        except Exception as ex:  # una query fallita non ferma il giro
            print(f"! {q}: {ex}")
            continue
        for r in res.get("items", []):
            cands[r["full_name"]] = r
    # popolarità: stelle + 2 × fork (GitHub non espone i download dei repo)
    ranked = sorted(cands.values(), key=lambda r: -(r["stargazers_count"] + 2 * r["forks_count"]))
    entries, done = load(), 0
    for r in ranked:
        if done >= a.limit:
            break
        old = seen.get(r["full_name"].lower())
        if old and old.get("pushed_at", "") >= r["pushed_at"][:10]:
            continue                                   # già analizzato e non cambiato
        try:
            if not has_skills(r["full_name"], r["default_branch"]):
                continue
            entries = upsert(entries, analyze(r["full_name"], old["source"] if old else "crawler"))
            done += 1
            print(f"✓ {r['full_name']} ★{r['stargazers_count']}")
        except (SystemExit, Exception) as ex:
            print(f"! {r['full_name']}: {ex}")
    save(entries)
    print(f"{done} repo analizzati, {len(entries)} in gallery")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("add"); p.add_argument("repo"); p.add_argument("--source", default="sito"); p.set_defaults(f=cmd_add)
    p = sub.add_parser("crawl"); p.add_argument("--limit", type=int, default=15)
    p.add_argument("--min-stars", type=int, default=20); p.add_argument("--days", type=int, default=120); p.set_defaults(f=cmd_crawl)
    a = ap.parse_args(argv)
    a.f(a)


if __name__ == "__main__":
    main()
