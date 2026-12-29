// Central filesystem boundary for the collector, its state and staging folders.
// Check existing components before each operation, including dangling links.
// Node's path-based APIs cannot prevent a concurrent ancestor swap after lstat.
import { chmodSync, constants, copyFileSync, readdirSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export function assertNotLink(path) {
  const file = resolve(path);
  const parent = dirname(file);
  if (parent !== file) assertNotLink(parent);
  const st = lstatSync(file, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isSymbolicLink()) {
    // macOS exposes its system temporary directories through these aliases.
    if (process.platform === "darwin" && (file === "/tmp" || file === "/var") &&
        resolve(parent, readlinkSync(file)) === "/private" + file) return;
    throw Object.assign(new Error(`${file} is a symbolic link`), { code: "ELOOP" });
  }
  if (st.isFile() && st.nlink > 1)
    throw Object.assign(new Error(`${file} has multiple hard links`), { code: "ENOTREG" });
}

export function makeDirectory(dir, options) {
  assertNotLink(dir);
  mkdirSync(dir, options);
  assertNotLink(dir);
}

export function makeTempDirectory(prefix) {
  assertNotLink(dirname(prefix));
  return mkdtempSync(prefix);
}

export function setPermissions(file, mode) {
  assertNotLink(file);
  chmodSync(file, mode);
}

// All direct writes create a new file. Replacements use a temporary file and rename.
export function writeNew(file, data, options) {
  assertNotLink(file);
  writeFileSync(file, data, { ...options, flag: "wx" });
}

export function moveFile(from, to) {
  assertNotLink(from);
  assertNotLink(to);
  renameSync(from, to);
}

// Rename an existing report entry itself, even if it is a symlink. Never traverse it.
export function moveReportEntry(from, to) {
  assertNotLink(dirname(from));
  assertNotLink(to);
  renameSync(from, to);
}

export function copyReport(from, to) {
  assertNotLink(from);
  assertNotLink(to);
  // Keep full paths throughout, including the Windows drive root on Node 20.
  const entry = lstatSync(from);
  if (entry.isFile()) return copyFileSync(from, to, constants.COPYFILE_EXCL);
  if (!entry.isDirectory()) throw new Error("Unsupported report entry");
  makeDirectory(to, { mode: 0o700 });
  for (const name of readdirSync(from)) copyReport(join(from, name), join(to, name));
}

// Unlinking a leaf (including a stale link) does not follow it. Check its parents.
export function removeEntry(file, options) {
  assertNotLink(dirname(file));
  rmSync(file, options);
}
