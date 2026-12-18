import { ProtocolError, ProtocolErrorCode } from "@modelcontextprotocol/server";
import type { Skill, SkillReadResult, SkillSource } from "@modelcontextprotocol/server/ext/skills";
import { embodiedMeta, parseFrontmatter } from "../catalog/frontmatter";
import type { Manifest, ManifestFile } from "../catalog/manifest";
import { ID_RE } from "../catalog/store";
import { EXTENSIONS } from "../site/extensions";

// Typed literal: reordering EXTENSIONS fails the build instead of emitting the wrong key.
const EMBODIED: "io.pluganything/embodied" = EXTENSIONS[0].id;

const TEXT_TYPES: Record<string, string> = { md: "text/markdown", markdown: "text/markdown", txt: "text/plain" };

// SEP-2640 source for one ingested skill: the entry comes from the manifest stored at ingest (digests are never
// recomputed), file bytes from R2 `files/<sha256>` by that manifest. `null` when the skill is not ingested.
// Reused by M4 (proxy) and M9 (registry): do not duplicate.
export async function skillSource(env: Env, skillId: string): Promise<SkillSource | null> {
  if (!ID_RE.test(skillId)) return null;
  const json = await env.DB.prepare(
    "SELECT v.manifest FROM skills s JOIN skill_versions v ON v.digest = s.current_version WHERE s.id = ?",
  )
    .bind(skillId)
    .first<string>("manifest");
  if (json === null) return null;

  const base = `skill://${skillId}/`;
  const uriOf = (f: ManifestFile) => base + f.path.split("/").map(encodeURIComponent).join("/");
  const byUri = new Map((JSON.parse(json) as Manifest).files.map((f) => [uriOf(f), f]));
  const skillMdUri = `${base}SKILL.md`;

  // Only manifest entries reach R2: the key is the published digest, never built from the request.
  async function object(uri: string): Promise<R2ObjectBody | null> {
    const file = byUri.get(uri);
    if (!file) return null;
    const key = `files/${file.digest.slice("sha256:".length)}`;
    const obj = await env.SKILL_FILES.get(key);
    if (!obj) console.error("skill file missing in R2", skillId, key);
    return obj;
  }

  let entry: Promise<Skill> | undefined;
  const getEntry = () =>
    (entry ??= (async () => {
      const obj = await object(skillMdUri);
      if (!obj) throw new ProtocolError(ProtocolErrorCode.InternalError, "Skill content unavailable");
      const resources = [...byUri].map(([uri, f]) => ({ uri, digest: f.digest, size: f.size }));
      resources.sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
      const frontmatter = parseFrontmatter(await obj.text());
      const skill: Skill = { uri: skillMdUri, frontmatter: frontmatter as Skill["frontmatter"], resources };
      const embodied = embodiedMeta(frontmatter);
      if (embodied) {
        const resource = `${base}references/embodied.md`;
        skill._meta = { [EMBODIED]: { ...embodied, ...(byUri.has(resource) ? { resource } : {}) } };
      }
      return skill;
    })());

  return {
    async list() {
      return { skills: [await getEntry()] };
    },
    async get(uri) {
      return uri === skillMdUri ? getEntry() : undefined;
    },
    // SKILL.md in resources/list with the frontmatter name and description (SEP-2640 SHOULD), as the SDK catalog does.
    async listResources() {
      const { frontmatter } = await getEntry();
      return [
        {
          uri: skillMdUri,
          name: frontmatter.name,
          description: frontmatter.description,
          mimeType: "text/markdown",
          size: byUri.get(skillMdUri)!.size,
        },
      ];
    },
    // Content is returned as data only: never interpreted, rendered or logged.
    async read(uri): Promise<SkillReadResult | undefined> {
      const obj = await object(uri);
      if (!obj) return undefined;
      const bytes = new Uint8Array(await obj.arrayBuffer());
      const mimeType = TEXT_TYPES[uri.slice(uri.lastIndexOf(".") + 1).toLowerCase()];
      if (mimeType) {
        try {
          return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), mimeType };
        } catch {
          // Not valid UTF-8: served as bytes below.
        }
      }
      return { bytes };
    },
  };
}
