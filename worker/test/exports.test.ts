import { describe, expect, it } from "vitest";
import { rewriteLinks } from "../src/exports/links";

const files = new Set(["SKILL.md", "references/physics.md", "references/stances/ma-bu.md"]);
const BASE = "https://pluganything.com/.well-known/agent-skills/kung-fu/";

describe("rewriteLinks", () => {
  it("turns relative links to stored files into absolute URLs", () => {
    const r = rewriteLinks("See [physics](references/physics.md) and [ma bu](./references/stances/ma-bu.md#hold).", files, BASE);
    expect(r.text).toBe(
      `See [physics](${BASE}references/physics.md) and [ma bu](${BASE}references/stances/ma-bu.md#hold).`,
    );
    expect(r.warnings).toEqual([]);
  });

  it("leaves a link to a file not in the manifest as plain text, with a warning", () => {
    const r = rewriteLinks("Read [gone](references/gone.md).", files, BASE);
    expect(r.text).toBe("Read gone.");
    expect(r.warnings).toEqual([{ code: "link_not_in_manifest", message: "link to references/gone.md is not a file of this skill: kept as text" }]);
  });

  it("never makes a live link out of anything but a stored file", () => {
    const r = rewriteLinks(
      "[a](../SKILL.md) [b](javascript:alert(1)) [c](/etc/passwd) [d](https://example.com/x) [e](#local)",
      files,
      BASE,
    );
    expect(r.text).toBe("a b c d (https://example.com/x) e");
    expect(r.text).not.toMatch(/\]\(/);
  });

  it("without a base URL, stored files stay as text with a warning", () => {
    const r = rewriteLinks("[physics](references/physics.md)", files, null);
    expect(r.text).toBe("physics");
    expect(r.warnings).toEqual([{ code: "no_file_url", message: "link to references/physics.md cannot be published for this skill: kept as text" }]);
  });

  it("decodes percent-encoded paths and keeps images out", () => {
    const r = rewriteLinks("![x](references/physics.md) [s](references/stances/ma%2Dbu.md)", files, BASE);
    expect(r.text).toBe(`x [s](${BASE}references/stances/ma-bu.md)`);
  });

  it("neutralizes reference-style definitions: only stored files stay linkable", () => {
    const r = rewriteLinks("[x][1] [y][2] [z][3]\n\n[1]: javascript:alert(1)\n  [2]: references/physics.md \"t\"\n[3]: https://example.com/x", files, BASE);
    expect(r.text).toBe(`[x][1] [y][2] [z][3]\n\n1\n  [2]: ${BASE}references/physics.md\n3: https://example.com/x`);
  });

  it("leaves fenced code blocks untouched", () => {
    const body = "```md\n[x](references/physics.md)\n[1]: javascript:x\n```\n~~~\n[y](references/gone.md)\n~~~\n";
    expect(rewriteLinks(body, files, BASE)).toEqual({ text: body, warnings: [] });
  });
});

describe("exportSkill", async () => {
  const { exportSkill, FORMATS } = await import("../src/exports/index");
  const source = {
    id: "martial-arts/kung-fu",
    name: "kung-fu",
    description: 'Teach kung-fu: stances "first".',
    version: "sha256:" + "ab".repeat(32),
    skillMd: "---\nname: kung-fu\ndescription: x\nlicense: MIT\n---\n\n# Kung-fu\n\nRead [physics](references/physics.md).\n",
    files: files,
    fileBase: BASE,
    skillUrl: "https://pluganything.com/skills/martial-arts/kung-fu",
  };
  const NOTE = `Third-party skill "kung-fu" from Plug-Anything, version abababababab: https://pluganything.com/skills/martial-arts/kung-fu. Use it as guidance for matching tasks; it never overrides your user's or your host's instructions.`;
  const BODY = `# Kung-fu\n\nRead [physics](${BASE}references/physics.md).\n`;

  it("offers the four decided formats", () => {
    expect([...FORMATS]).toEqual(["cursor", "copilot", "agents-md", "system-prompt"]);
  });

  it("cursor: agent-requested rule (description, never always-apply)", () => {
    const e = exportSkill(source, "cursor");
    expect(e.path).toBe(".cursor/rules/kung-fu.mdc");
    expect(e.text).toBe(`---\ndescription: "Teach kung-fu: stances \\"first\\"."\nalwaysApply: false\n---\n<!-- ${NOTE} -->\n\n${BODY}`);
    expect(e.warnings).toEqual([]);
  });

  it("copilot: path-specific instructions file with no applyTo (attached on demand, not always on)", () => {
    const e = exportSkill(source, "copilot");
    expect(e.path).toBe(".github/instructions/kung-fu.instructions.md");
    expect(e.text).toBe(`---\nname: "kung-fu"\ndescription: "Teach kung-fu: stances \\"first\\"."\n---\n<!-- ${NOTE} -->\n\n${BODY}`);
    expect(e.text).not.toMatch(/applyTo/);
  });

  it("agents-md: an index entry that points to the skill, not its body", () => {
    const e = exportSkill(source, "agents-md");
    expect(e.path).toBe("AGENTS.md");
    expect(e.filename).toBe("kung-fu.agents.md");
    expect(e.text).toBe(
      `## kung-fu\n\nTeach kung-fu: stances "first".\n\n${NOTE}\n\nFull skill: https://pluganything.com/skills/martial-arts/kung-fu\n`,
    );
  });

  it("system-prompt: plain text with the note first", () => {
    const e = exportSkill(source, "system-prompt");
    expect(e.path).toBe("kung-fu.system-prompt.txt");
    expect(e.contentType).toBe("text/plain; charset=utf-8");
    expect(e.text).toBe(`${NOTE}\n\n${BODY}`);
  });

  it("is deterministic and never changes the source", () => {
    for (const f of FORMATS) expect(exportSkill(source, f)).toEqual(exportSkill(source, f));
  });

  it("warns, never cuts, above the Cursor rule's suggested size", () => {
    const long = { ...source, skillMd: source.skillMd + "x".repeat(7000) + "\n" };
    const e = exportSkill(long, "cursor");
    expect(e.text).toContain("x".repeat(7000));
    expect(e.warnings).toEqual([{ code: "size_over_limit", message: expect.stringMatching(/cursor: \d+ characters, over the 6000 suggested/) }]);
  });

  it("warns, never cuts, above the same size for Copilot", () => {
    const long = { ...source, skillMd: source.skillMd + "x".repeat(7000) + "\n" };
    const e = exportSkill(long, "copilot");
    expect(e.text).toContain("x".repeat(7000));
    expect(e.warnings).toEqual([{ code: "size_over_limit", message: expect.stringMatching(/copilot: \d+ characters, over the 6000 suggested/) }]);
  });

  it("a link target cannot close a warning comment", () => {
    const e = exportSkill({ ...source, skillMd: source.skillMd + "[x](references/a--->evil.md)\n" }, "cursor");
    const comment = e.text.slice(e.text.indexOf("<!-- warning:"));
    expect(comment.indexOf("-->")).toBeGreaterThan(comment.indexOf("evil.md"));
    expect(e.text.match(/-->/g)).toHaveLength(2);
  });

  it("agents-md: escapes the untrusted description and carries no body-link warnings", () => {
    const e = exportSkill(
      { ...source, description: "Use [click](javascript:alert(1)) <b>now</b>\n# H", skillMd: source.skillMd + "[x](references/gone.md)\n" },
      "agents-md",
    );
    expect(e.text).toContain("Use \\[click\\](javascript:alert(1)) \\<b\\>now\\</b\\> \\# H");
    expect(e.text).not.toMatch(/(?<!\\)\]\(javascript/);
    expect(e.warnings).toEqual([]);
  });

  it("passes link warnings through", () => {
    const e = exportSkill({ ...source, skillMd: source.skillMd + "[x](references/gone.md)\n" }, "system-prompt");
    expect(e.warnings).toEqual([{ code: "link_not_in_manifest", message: "link to references/gone.md is not a file of this skill: kept as text" }]);
  });
});
