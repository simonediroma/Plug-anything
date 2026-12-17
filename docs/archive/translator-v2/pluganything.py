#!/usr/bin/env python3
"""pluganything — perfora una skill di Claude (SKILL.md + file) in "punch card": regole/istruzioni
per altri LLM e tool di AI coding.

Uso:
  python pluganything.py PERCORSO_SKILL [PERCORSO_SKILL ...] -o out/ [-t cursor,copilot,...]

PERCORSO_SKILL può essere: una cartella con SKILL.md, un file SKILL.md, un .zip/.skill,
una cartella che contiene più skill (vengono convertite tutte), oppure un repo GitHub
pubblico: gh:owner/repo, gh:owner/repo@branch/sottocartella o https://github.com/owner/repo.

Target disponibili: vedi TARGETS in fondo (o --list).
Nessuna dipendenza obbligatoria (PyYAML usato se presente).
"""
from __future__ import annotations

import argparse
import re
import shutil
import sys
import tempfile
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

CHATGPT_LIMIT = 8000          # caratteri istruzioni Custom GPT
RULE_SOFT_LIMIT = 6000        # limite per singola regola Cursor/Windsurf
TEXT_EXT = {".md", ".txt", ".json", ".yaml", ".yml", ".csv", ".html", ".xml"}


# ---------------------------------------------------------------- parsing
@dataclass
class Skill:
    name: str
    description: str
    body: str
    root: Path | None
    meta: dict = field(default_factory=dict)
    files: list[Path] = field(default_factory=list)   # relativi a root, escluso SKILL.md

    @property
    def slug(self) -> str:
        return re.sub(r"[^a-z0-9-]+", "-", self.name.lower()).strip("-") or "skill"


def _simple_yaml(text: str) -> dict:
    """Parser minimo per frontmatter (fallback senza PyYAML)."""
    out, key, buf, block = {}, None, [], False
    for line in text.splitlines():
        m = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", line)
        if m and not line.startswith(" "):
            if key:
                out[key] = " ".join(buf).strip() if block else out.get(key, "")
            key, val = m.group(1), m.group(2).strip()
            block = val in (">", "|", ">-", "|-", "")
            buf = []
            out[key] = val.strip("\"'") if not block else ""
        elif key and block:
            buf.append(line.strip())
    if key and block:
        out[key] = " ".join(buf).strip()
    return out


def parse_frontmatter(raw: str) -> tuple[dict, str]:
    m = re.match(r"^﻿?---\s*\n(.*?)\n---\s*\n?(.*)$", raw, re.S)
    if not m:
        return {}, raw
    fm, body = m.group(1), m.group(2)
    try:
        import yaml  # type: ignore
        meta = yaml.safe_load(fm) or {}
        if not isinstance(meta, dict):
            meta = {}
    except Exception:
        meta = _simple_yaml(fm)
    return meta, body


def load_skill(skill_md: Path) -> Skill:
    raw = skill_md.read_text(encoding="utf-8")
    meta, body = parse_frontmatter(raw)
    root = skill_md.parent
    name = str(meta.get("name") or root.name)
    desc = " ".join(str(meta.get("description") or "").split())
    files = sorted(
        p.relative_to(root) for p in root.rglob("*")
        if p.is_file() and p != skill_md and "__pycache__" not in p.parts
        and not p.name.startswith(".")
    )
    return Skill(name, desc, body.strip() + "\n", root, meta, files)


def fetch_github(spec: str, tmp: Path) -> Path:
    """Scarica un repo GitHub pubblico (gh:owner/repo[@branch][/sottocartella] o URL) come zip."""
    import urllib.request
    m = re.match(r"^(?:gh:|https?://github\.com/)([\w.-]+)/([\w.-]+?)(?:\.git)?(?:@([^/]+)|/tree/([^/]+))?(?:/(.*))?/?$", spec)
    if not m:
        raise SystemExit(f"repo non valido: {spec}")
    o, r, br, br2, sub = m.groups()
    br = br or br2 or "HEAD"
    url = f"https://codeload.github.com/{o}/{r}/zip/{'refs/heads/' + br if br != 'HEAD' else 'HEAD'}"
    dest = tmp / f"{o}-{r}.zip"
    print(f"↓ {o}/{r}@{br}")
    urllib.request.urlretrieve(url, dest)
    root = tmp / f"{o}-{r}"
    with zipfile.ZipFile(dest) as z:
        for n in z.namelist():
            if Path(n).is_absolute() or ".." in Path(n).parts:
                raise SystemExit(f"zip non sicuro: {n}")
        z.extractall(root)
    top = next(root.iterdir())
    return top / sub if sub else top


def find_skills(path: Path, tmp: Path) -> list[Path]:
    if str(path).startswith(("gh:", "https:/github.com", "http:/github.com")):
        spec = str(path).replace("https:/", "https://").replace("http:/", "http://")
        path = fetch_github(spec, tmp)
    if path.suffix in (".zip", ".skill"):
        dest = tmp / path.stem
        with zipfile.ZipFile(path) as z:
            for m in z.namelist():                      # protezione zip-slip
                if Path(m).is_absolute() or ".." in Path(m).parts:
                    raise SystemExit(f"zip non sicuro: {m}")
            z.extractall(dest)
        path = dest
    if path.is_file() and path.name.lower() == "skill.md":
        return [path]
    if (path / "SKILL.md").exists():
        return [path / "SKILL.md"]
    return sorted(path.rglob("SKILL.md"))


# ---------------------------------------------------------------- helpers
def yaml_str(s: str) -> str:
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


def rewrite_links(body: str, prefix: str, files: list[Path] | None = None) -> str:
    """Riscrive i percorsi relativi ai file della skill (es. REFERENCE.md, scripts/x.py)
    verso la cartella in cui sono stati copiati."""
    if not prefix or not files:
        return body
    names = {f.parts[0] + ("/" if len(f.parts) > 1 else "") for f in files}
    alts = sorted((re.escape(n) for n in names), key=len, reverse=True)
    pat = re.compile(r"(?<![\w/.:@-])(?:\./)?((?:" + "|".join(alts) + r")[\w./-]*)")
    return pat.sub(lambda m: f"{prefix}/{m.group(1)}", body)


def heading(sk: Skill) -> str:
    return "" if sk.body.lstrip().startswith("# ") else f"# {sk.name}\n\n"


def resources_note(sk: Skill, prefix: str) -> str:
    if not sk.files:
        return ""
    lines = "\n".join(f"- `{prefix}/{f.as_posix()}`" for f in sk.files
                      if not f.name.upper().startswith("LICENSE"))
    return f"\n\n## File di supporto\nLeggi o esegui questi file solo quando servono:\n{lines}\n"


def when_line(sk: Skill) -> str:
    return f"> **Quando usarla:** {sk.description}\n\n" if sk.description else ""


def inline_text_files(sk: Skill, budget: int) -> tuple[str, list[str]]:
    """Accoda i file di testo (references) finché c'è budget; ritorna testo + file esclusi."""
    parts, skipped = [], []
    for f in sk.files:
        p = sk.root / f
        if p.suffix.lower() not in TEXT_EXT or f.name.upper().startswith("LICENSE"):
            skipped.append(f.as_posix())
            continue
        chunk = f"\n\n---\n### Allegato: {f.as_posix()}\n\n{p.read_text(encoding='utf-8', errors='replace').strip()}\n"
        if len(chunk) > budget:
            skipped.append(f.as_posix())
            continue
        parts.append(chunk)
        budget -= len(chunk)
    return "".join(parts), skipped



# ---------------------------------------------------------------- fedeltà a/b/c
# Classi dalla matrice CDP (osmani-skills-boilerplate-matrix.md):
#   a = si trasferisce pulita come testo statico
#   b = funziona ma perde fedeltà (script, comandi, dati live, altre skill)
#   c = serve supporto dinamico (dialogo, subagent/isolamento, tool esterni)
FIDELITY_RULES = [
    ("dialog", "c", r"one question at a time|una domanda alla volta|ask the (user|author)|chiedi all.utente|wait for (the )?(user|author)|\binterview|AskUserQuestion|request_decision|one (question|criticism|item) (at a time|per turn)|at a time\\b.{0,40}\\b(turn|answer)|per turn|evaluates? (the )?(user.s |operator.s )?responses?|wait(s|ing)? for (a |the )?(response|answer|reply)",
     "dialogo interattivo con l'utente"),
    ("subagent", "c", r"sub-?agents?\b|Agent tool|fresh[- ]context|context isolation|spawn(s|ing)? (a|an|the) (agent|reviewer)",
     "subagent o isolamento di contesto"),
    ("mcp", "c", r"mcp__|\bMCP\b|connectors?\b|Jira|Confluence|Google Drive|Slack|Gmail",
     "tool esterni / connettori"),
    ("web", "b", r"web ?search|WebFetch|search the web|cerca (sul|nel) web|latest version|up-to-date",
     "dati live dal web"),
    ("commands", "b", r"```(bash|sh|shell|console)|\bpip install|\bnpm (i|install|run)\b|\bnpx |\bpython3? [\w./-]+\.py",
     "esegue comandi"),
    ("skillref", "b", r"(?<![\w-])/[a-z][\w-]*:[a-z][\w-]*\b|Skill tool|invoke the [\w-]+ skill",
     "richiama altre skill o comandi"),
]
SCRIPT_EXT = {".py", ".js", ".ts", ".sh", ".mjs", ".rb", ".ps1"}


def requirements(sk: Skill) -> dict[str, str]:
    """Requisiti rilevati nella skill: chiave -> motivo leggibile."""
    text = sk.description + "\n" + sk.body
    req = {k: why for k, _, pat, why in FIDELITY_RULES if re.search(pat, text, re.I)}
    if any(f.suffix.lower() in SCRIPT_EXT for f in sk.files):
        req["scripts"] = "include script da eseguire"
    if len(sk.body) > RULE_SOFT_LIMIT:
        req["longtext"] = f"testo lungo ({len(sk.body):,} caratteri)".replace(",", ".")
    return req


def fidelity(sk: Skill) -> tuple[str, list[str]]:
    req, cls = requirements(sk), "a"
    for k, c, _, _ in FIDELITY_RULES:
        if k in req:
            cls = max(cls, c)
    if "scripts" in req:
        cls = max(cls, "b")
    return cls, [v for k, v in req.items() if k != "longtext"]


# ---------------------------------------------------------------- compatibilità per LLM
# Capacità stimate di ogni LLM/tool (1 = sì, 0.5 = parziale, 0 = no). Stime da verificare
# e aggiornare: i tool cambiano spesso. "native" = legge SKILL.md così com'è.
LLMS = {
    "claude-code": ("Claude Code", dict(native=1, dialog=1, subagent=1, mcp=1, web=1, commands=1, skillref=1, longtext=1)),
    "codex":       ("Codex CLI",   dict(native=1, dialog=1, subagent=.5, mcp=1, web=1, commands=1, skillref=.5, longtext=1)),
    "gemini-cli":  ("Gemini CLI",  dict(native=1, dialog=1, subagent=.5, mcp=1, web=1, commands=1, skillref=.5, longtext=1)),
    "cursor":      ("Cursor",      dict(native=1, dialog=1, subagent=.5, mcp=1, web=1, commands=1, skillref=.5, longtext=1)),
    "copilot":     ("Copilot",     dict(native=1, dialog=1, subagent=1, mcp=1, web=1, commands=1, skillref=.5, longtext=1)),
    "windsurf":    ("Windsurf",    dict(native=0, dialog=1, subagent=0, mcp=1, web=1, commands=1, skillref=0, longtext=.5)),
    "cline":       ("Cline",       dict(native=.5, dialog=1, subagent=.5, mcp=1, web=.5, commands=1, skillref=0, longtext=1)),
    "chatgpt":     ("ChatGPT",     dict(native=0, dialog=1, subagent=0, mcp=.5, web=1, commands=.5, skillref=0, longtext=0)),
    "api":         ("API generica", dict(native=0, dialog=.5, subagent=0, mcp=.5, web=0, commands=0, skillref=0, longtext=1)),
}
WEIGHTS = dict(dialog=20, subagent=35, mcp=35, web=15, commands=20, scripts=20, skillref=15, longtext=15)


def compat(req: dict, caps: dict) -> int:
    """Punteggio 0-100 di funzionamento atteso della skill su un LLM."""
    pen = 0.0
    for k in req:
        cap = caps["commands"] if k == "scripts" else caps.get(k, 1)
        if k == "longtext" and caps["native"] == 1:
            cap = 1                                    # caricamento progressivo nativo
        pen += WEIGHTS[k] * (1 - cap)
    return max(0, int(100 - pen + 0.5))          # arrotondamento come Math.round (JS)


def confidence(score: int) -> str:
    return "alta" if score >= 85 else "media" if score >= 60 else "bassa"


def plugin_score(scores: list[int]) -> int:
    """Porting del plugin intero: 70% media delle skill + 30% skill più debole."""
    if not scores:
        return 0
    return int(0.7 * sum(scores) / len(scores) + 0.3 * min(scores) + 0.5)


def analysis(report: list) -> dict:
    """Analisi in formato dati (per la gallery e per --json)."""
    skills = [{"name": sk.name, "slug": sk.slug, "description": sk.description, "class": fidelity(sk)[0],
               "requirements": list(req.values()),
               "scores": {k: compat(req, LLMS[k][1]) for k in LLMS}} for sk, req in report]
    plugin = {k: plugin_score([s["scores"][k] for s in skills]) for k in LLMS}
    return {"llms": {k: v[0] for k, v in LLMS.items()}, "plugin": plugin, "skills": skills}


def compat_report(report: list) -> str:
    keys = list(LLMS)
    head = "| Skill | " + " | ".join(LLMS[k][0] for k in keys) + " |\n|---|" + "---:|" * len(keys) + "\n"
    rows, tot = [], {k: 0 for k in keys}
    for sk, req in report:
        cells = []
        for k in keys:
            sc = compat(req, LLMS[k][1]); tot[k] += sc
            cells.append(f"{sc} {confidence(sc)}")
        rows.append(f"| {sk.name} | " + " | ".join(cells) + " |")
    an = analysis(report)
    avg = "| **Plugin intero** | " + " | ".join(f"**{an['plugin'][k]}** {confidence(an['plugin'][k])}" for k in keys) + " |"
    det = "\n".join(f"- **{sk.name}**: {', '.join(req.values()) or 'solo testo, nessun requisito speciale'}" for sk, req in report)
    return ("## Compatibilità per LLM\n\n"
            "Punteggio 0-100 di funzionamento atteso, con confidenza (alta ≥ 85, media 60-84, bassa < 60). "
            "È una stima statica: confronta i requisiti rilevati nella skill con le capacità note di ogni tool. "
            "Il punteggio del plugin intero è 70% media delle skill + 30% skill più debole.\n\n"
            + head + "\n".join(rows) + "\n" + avg + "\n\n### Requisiti rilevati\n\n" + det + "\n")


FID_LABEL = {"a": "si trasferisce pulita", "b": "funziona ma perde fedeltà", "c": "serve supporto dinamico"}

# ---------------------------------------------------------------- output
class Out:
    def __init__(self, base: Path):
        self.base, self.written, self.warnings = base, [], []

    def write(self, rel: str, text: str):
        p = self.base / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        if rel.endswith(("AGENTS.md", "GEMINI.md")) and p.exists():
            text = p.read_text(encoding="utf-8").rstrip() + "\n\n" + text
        p.write_text(text, encoding="utf-8")
        if rel not in self.written:
            self.written.append(rel)

    def copy_skill(self, sk: Skill, dest: str):
        d = self.base / dest
        if d.exists():
            shutil.rmtree(d)
        shutil.copytree(sk.root, d, ignore=shutil.ignore_patterns("__pycache__", ".*"))
        self.written.append(dest + "/")

    def copy_resources(self, sk: Skill, dest: str):
        for f in sk.files:
            t = self.base / dest / f
            t.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(sk.root / f, t)
        if sk.files:
            self.written.append(dest + "/")


# ---------------------------------------------------------------- target
def t_skills(sk, out):
    """Standard Agent Skills (SKILL.md nativo): Codex, Gemini CLI, Cursor, OpenCode, Antigravity, Goose."""
    out.copy_skill(sk, f".agents/skills/{sk.slug}")


def t_copilot_skill(sk, out):
    """GitHub Copilot (VS Code / coding agent) skill nativa."""
    out.copy_skill(sk, f".github/skills/{sk.slug}")


def t_cursor(sk, out):
    """Cursor rule .mdc (Agent Requested)."""
    pre = f".cursor/rules/{sk.slug}"
    body = rewrite_links(sk.body, pre, sk.files)
    txt = (f"---\ndescription: {yaml_str(sk.description)}\nglobs:\nalwaysApply: false\n---\n"
           f"{heading(sk)}{body}{resources_note(sk, pre)}")
    out.write(f".cursor/rules/{sk.slug}.mdc", txt)
    out.copy_resources(sk, pre)
    if len(txt) > RULE_SOFT_LIMIT:
        out.warnings.append(f"cursor: {sk.slug}.mdc è {len(txt)} caratteri (consigliato < {RULE_SOFT_LIMIT}); sposta parti in file di supporto")


def t_copilot(sk, out):
    """GitHub Copilot .instructions.md (VS Code: scelto per descrizione)."""
    pre = f".github/instructions/{sk.slug}"
    txt = (f"---\nname: {yaml_str(sk.name)}\ndescription: {yaml_str(sk.description[:500])}\n---\n"
           f"{heading(sk)}{when_line(sk)}{rewrite_links(sk.body, pre, sk.files)}{resources_note(sk, pre)}")
    out.write(f".github/instructions/{sk.slug}.instructions.md", txt)
    out.copy_resources(sk, pre)


def t_windsurf(sk, out):
    """Windsurf rule (trigger model_decision)."""
    pre = f".windsurf/rules/{sk.slug}"
    txt = (f"---\ntrigger: model_decision\ndescription: {yaml_str(sk.description)}\n---\n"
           f"{heading(sk)}{rewrite_links(sk.body, pre, sk.files)}{resources_note(sk, pre)}")
    out.write(f".windsurf/rules/{sk.slug}.md", txt)
    out.copy_resources(sk, pre)
    if len(txt) > RULE_SOFT_LIMIT:
        out.warnings.append(f"windsurf: {sk.slug}.md è {len(txt)} caratteri (limite {RULE_SOFT_LIMIT})")


def t_cline(sk, out):
    """Cline .clinerules/."""
    pre = f".clinerules/{sk.slug}"
    txt = f"{heading(sk)}{when_line(sk)}{rewrite_links(sk.body, pre, sk.files)}{resources_note(sk, pre)}"
    out.write(f".clinerules/{sk.slug}.md", txt)
    out.copy_resources(sk, pre)


def _index_entry(sk, pre):
    return (f"## Skill: {sk.name}\n{when_line(sk)}Istruzioni complete: `{pre}/SKILL.md`. "
            f"Leggile prima di svolgere un compito di questo tipo.\n")


def t_agents_md(sk, out):
    """AGENTS.md (Codex, Jules, Amp, OpenCode, Zed…): indice che punta alla skill."""
    pre = f".agents/skills/{sk.slug}"
    if not (out.base / pre).exists():
        out.copy_skill(sk, pre)
    out.write("AGENTS.md", _index_entry(sk, pre))


def t_gemini(sk, out):
    """GEMINI.md (Gemini CLI / Antigravity): import @file della skill."""
    pre = f".gemini/skills/{sk.slug}"
    out.copy_skill(sk, pre)
    out.write("GEMINI.md", f"## Skill: {sk.name}\n{when_line(sk)}@{pre}/SKILL.md\n")


def t_chatgpt(sk, out):
    """Istruzioni per Custom GPT / Project ChatGPT, Gemini Gem, Claude Project (testo unico)."""
    head = (f"# Ruolo: {sk.name}\n\n{when_line(sk)}"
            "Segui queste istruzioni quando la richiesta dell'utente rientra nel caso d'uso sopra.\n\n")
    main = head + sk.body
    extra, skipped = inline_text_files(sk, max(0, CHATGPT_LIMIT - len(main)))
    out.write(f"chatgpt/{sk.slug}.instructions.txt", main + extra)
    if skipped:
        out.copy_resources(sk, f"chatgpt/{sk.slug}-knowledge")
        out.warnings.append(f"chatgpt: {len(skipped)} file non inclusi nel testo → caricali come Knowledge da chatgpt/{sk.slug}-knowledge/")
    if len(main) > CHATGPT_LIMIT:
        out.warnings.append(f"chatgpt: {sk.slug} supera {CHATGPT_LIMIT} caratteri ({len(main)}); va accorciato")


def t_system_prompt(sk, out):
    """System prompt generico per API (OpenAI, Gemini, Mistral, Llama…), con tutti i file testo."""
    extra, _ = inline_text_files(sk, 10**9)
    out.write(f"system-prompts/{sk.slug}.md", f"# {sk.name}\n\n{when_line(sk)}{sk.body}{extra}")


TARGETS = {
    "skills": t_skills, "copilot-skill": t_copilot_skill, "cursor": t_cursor,
    "copilot": t_copilot, "windsurf": t_windsurf, "cline": t_cline,
    "agents-md": t_agents_md, "gemini": t_gemini, "chatgpt": t_chatgpt,
    "system-prompt": t_system_prompt,
}


def main(argv=None):
    ap = argparse.ArgumentParser(description="Converte skill di Claude in regole per altri LLM/tool.")
    ap.add_argument("paths", nargs="*", type=Path, help="cartelle, SKILL.md, .zip o gh:owner/repo")
    ap.add_argument("-o", "--out", type=Path, default=Path("pluganything-out"))
    ap.add_argument("-t", "--targets", default="all", help="lista separata da virgole oppure 'all'")
    ap.add_argument("--zip", action="store_true", help="crea anche un archivio .zip dell'output")
    ap.add_argument("--list", action="store_true", help="mostra i target")
    ap.add_argument("--analyze", action="store_true", help="solo analisi di compatibilità, senza generare le punch card")
    ap.add_argument("--json", type=Path, help="scrive l'analisi anche in JSON (per la gallery)")
    a = ap.parse_args(argv)

    if a.list or not a.paths:
        for k, f in TARGETS.items():
            print(f"  {k:14} {f.__doc__.strip()}")
        return 0
    targets = list(TARGETS) if a.targets == "all" else [t.strip() for t in a.targets.split(",")]
    bad = [t for t in targets if t not in TARGETS]
    if bad:
        ap.error(f"target sconosciuti: {bad}")

    out = Out(a.out)
    a.out.mkdir(parents=True, exist_ok=True)
    for name in ("AGENTS.md", "GEMINI.md", "PUNCHCARDS.md"):          # rigenerati da zero
        (a.out / name).unlink(missing_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        skills = [s for p in a.paths for s in find_skills(p, Path(tmp))]
        if not skills:
            print("Nessun SKILL.md trovato.", file=sys.stderr)
            return 1
        report = []
        for md in skills:
            sk = load_skill(md)
            cls, why = fidelity(sk)
            report.append((sk, cls, why, requirements(sk)))
            if not sk.description:
                out.warnings.append(f"{sk.slug}: manca 'description' nel frontmatter")
            for t in ([] if a.analyze else targets):
                TARGETS[t](sk, out)
            print(f"✓ {sk.name}  [classe {cls}: {FID_LABEL[cls]}]" + (f" — {', '.join(why)}" if why else ""))
        rows = "\n".join(f"| {sk.name} | **{c}** | {FID_LABEL[c]} | {', '.join(w) or '-'} |" for sk, c, w, _ in report)
        comp = compat_report([(sk, r) for sk, _, _, r in report])
        if a.json:
            import json
            a.json.parent.mkdir(parents=True, exist_ok=True)
            a.json.write_text(json.dumps(analysis([(sk, r) for sk, _, _, r in report]), ensure_ascii=False, indent=1), encoding="utf-8")
        out.write("PUNCHCARDS.md",
                  "# Punch card generate\n\n"
                  "Classe di fedeltà delle regole statiche (Cursor, Copilot instructions, Windsurf, Cline, ChatGPT, system prompt). "
                  "Le copie native in `.agents/skills/` e `.github/skills/` mantengono il caricamento dinamico.\n\n"
                  "- **a** si trasferisce pulita come testo\n- **b** funziona ma perde fedeltà: serve un ambiente che esegua script/comandi o dati live\n"
                  "- **c** serve supporto dinamico: dialogo, subagent, connettori. Preferisci il formato nativo SKILL.md\n\n"
                  "| Skill | Classe | Significato | Motivi |\n|---|---|---|---|\n" + rows + "\n\n" + comp)
        print()
        keys = list(LLMS)
        print(f"{'skill':24}" + "".join(f"{LLMS[k][0][:11]:>12}" for k in keys))
        for sk, _, _, r in report:
            print(f"{sk.name[:23]:24}" + "".join(f"{compat(r, LLMS[k][1]):>12}" for k in keys))
    for w in out.warnings:
        print("  ! " + w)
    if a.zip:
        z = shutil.make_archive(str(a.out), "zip", a.out)
        print(f"zip: {z}")
    print(f"{len(skills)} skill → {a.out}/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
