import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = join(import.meta.dirname, "../skill-author.sh");

// A repo with one commit per folder and a fake `gh` that answers as the merged PR's author.
function setup(author: { login: string; id: number }) {
  const repo = mkdtempSync(join(tmpdir(), "author-"));
  const bin = join(repo, ".bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "${author.login} ${author.id}"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
  git("init", "-q");
  for (const dir of ["skills/cooking/fry-an-egg", "skills/imported/acme/brew-tea"]) {
    mkdirSync(join(repo, dir), { recursive: true });
    writeFileSync(join(repo, dir, "SKILL.md"), dir);
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", dir);
  }
  return (dir: string) =>
    execFileSync(SCRIPT, [dir], { cwd: repo, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, REPO: "o/r", GH_TOKEN: "x" } })
      .toString()
      .trim();
}

describe("skill-author.sh (CR-3, M13)", () => {
  it("prints login and id of a human PR author", () => {
    expect(setup({ login: "octocat", id: 583231 })("skills/cooking/fry-an-egg")).toBe("octocat 583231");
  });

  it("prints no id for an imported folder: imported skills never bill a BYOK key", () => {
    const author = setup({ login: "pluganything-importer[bot]", id: 4242 });
    expect(author("skills/imported/acme/brew-tea")).toBe("pluganything-importer[bot]");
  });

  it("drops the id under skills/imported/ whoever authored the PR", () => {
    expect(setup({ login: "octocat", id: 583231 })("skills/imported/acme/brew-tea")).toBe("octocat");
  });
});
