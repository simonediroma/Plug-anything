// Read-only GitHub access for the importer: REST API for metadata and trees, raw.githubusercontent.com for file
// bytes at a pinned commit. Everything read from a source repository is data: never executed or installed.
export type RepoInfo = { repo: string; stars: number; forks: number; pushedAt: string; defaultBranch: string };
export type TreeEntry = { path: string; mode: string; type: string; sha: string; size?: number };

export type Github = {
  fetch: typeof fetch;
  repo(repo: string): Promise<RepoInfo>;
  head(repo: string, branch: string): Promise<string>;
  tree(repo: string, commit: string): Promise<TreeEntry[]>;
  raw(repo: string, commit: string, path: string): Promise<Uint8Array | null>;
  openImportPrFiles(login: string): Promise<string[]>;
};

const API = "https://api.github.com";
const PAGE = 100;

// self = this repository (owner/name), for its open import PRs. token is optional (public data only).
export function github(fetchFn: typeof fetch, opts: { self: string; token?: string }): Github {
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "plug-anything-importer" };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  async function api<T>(path: string): Promise<T> {
    const res = await fetchFn(`${API}${path}`, { headers });
    if (!res.ok) throw new Error(`GitHub API ${path}: HTTP ${res.status}`);
    return (await res.json()) as T;
  }
  async function pages<T>(path: string): Promise<T[]> {
    const all: T[] = [];
    for (let page = 1; ; page++) {
      const batch = await api<T[]>(`${path}${path.includes("?") ? "&" : "?"}per_page=${PAGE}&page=${page}`);
      all.push(...batch);
      if (batch.length < PAGE) return all;
    }
  }
  return {
    fetch: fetchFn,
    async repo(repo) {
      const r = await api<{ stargazers_count: number; forks_count: number; pushed_at: string; default_branch: string }>(`/repos/${repo}`);
      return { repo, stars: r.stargazers_count, forks: r.forks_count, pushedAt: r.pushed_at, defaultBranch: r.default_branch };
    },
    async head(repo, branch) {
      const sha = (await api<{ sha: string }>(`/repos/${repo}/commits/${encodeURIComponent(branch)}`)).sha;
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`${repo}: unexpected commit sha`);
      return sha;
    },
    async tree(repo, commit) {
      const t = await api<{ tree: TreeEntry[]; truncated: boolean }>(`/repos/${repo}/git/trees/${commit}?recursive=1`);
      if (t.truncated) throw new Error(`${repo}: tree too large to list (truncated by GitHub)`);
      return t.tree;
    },
    async raw(repo, commit, path) {
      const res = await fetchFn(`https://raw.githubusercontent.com/${repo}/${commit}/${path.split("/").map(encodeURIComponent).join("/")}`);
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    },
    async openImportPrFiles(login) {
      const prs = await pages<{ number: number; user: { login: string } }>(`/repos/${opts.self}/pulls?state=open`);
      const files: string[] = [];
      for (const pr of prs.filter((p) => p.user.login === login)) {
        files.push(...(await pages<{ filename: string }>(`/repos/${opts.self}/pulls/${pr.number}/files`)).map((f) => f.filename));
      }
      return files;
    },
  };
}
