// Thresholds and limits for the M6 checks (spike M6). Changing a value here is a reviewed change.
export const config = {
  plagiarism: {
    k: 25, // characters per k-gram, on normalized text
    window: 4, // winnowing window, in k-grams
    maxSharedRatio: 0.3, // a source may share at most this share of the skill's fingerprints
    maxRunWords: 50, // a run of this many identical words fails
  },
  sources: {
    timeoutMs: 10_000,
    maxBytes: 2 * 1024 * 1024,
  },
  web: {
    queries: 5, // Brave Search queries per skill ($5 / 1,000)
    maxQueryWords: 20,
    resultsPerQuery: 3,
    delayMs: 1_100, // base plan: 1 query per second
  },
};

export type PlagiarismConfig = typeof config.plagiarism;
