import { AppError } from "../lib/errors";

export type ManifestFile = { path: string; digest: string; size: number };
export type Manifest = { files: ManifestFile[] };
export type BundleFile = { path: string; bytes: Uint8Array };

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Relative POSIX path made of non-empty segments, none of them "." or "..".
export function assertSafePath(path: string): void {
  const ok =
    path !== "" &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    !path.includes("\0") &&
    path.split("/").every((s) => s !== "" && s !== "." && s !== "..");
  if (!ok) throw new AppError("invalid_path", `Invalid file path: ${JSON.stringify(path)}`, 400);
}

// Canonical manifest: files sorted by path; the version digest is sha256 of its JSON.
export async function buildManifest(files: BundleFile[]): Promise<{ manifest: Manifest; json: string; digest: string }> {
  const entries = await Promise.all(
    files.map(async (f) => ({ path: f.path, digest: `sha256:${await sha256Hex(f.bytes)}`, size: f.bytes.byteLength })),
  );
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const manifest = { files: entries };
  const json = JSON.stringify(manifest);
  return { manifest, json, digest: `sha256:${await sha256Hex(json)}` };
}
