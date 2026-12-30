// M17 (CR-6): statistics of a suite run. Runs of the same item are correlated, so the interval is computed over items
// (each item's mean over its runs), never over the items × runs individual results (docs/site/contribute.md).

// Two-sided 95 % Student t quantiles by degrees of freedom 1..30; 1.96 beyond.
const T = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
export const T975 = (df: number): number => T[df - 1] ?? 1.96;

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round1 = (x: number) => Math.round(x * 10) / 10;

// runs[item] = the item's pass fraction (0..1) in each run.
export const itemMeans = (runs: number[][]): number[] => runs.map(mean);

// Mean pass rate in percent with its 95 % interval over items, clipped to 0..100. With fewer than 2 items there is no
// interval (null): never a zero-width one. With 1 run per item the interval covers the spread between items only.
export function meanInterval(items: number[]): { mean: number; low: number | null; high: number | null } {
  if (items.length === 0) throw new Error("no items");
  const m = mean(items);
  const n = items.length;
  if (n < 2) return { mean: round1(100 * m), low: null, high: null };
  const half = T975(n - 1) * Math.sqrt(items.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1) / n);
  return { mean: round1(100 * m), low: round1(Math.max(0, 100 * (m - half))), high: round1(Math.min(100, 100 * (m + half))) };
}

// pass^k (behaviour): share of items whose every check passed in every one of its runs.
export const passAll = (passed: boolean[][]): number => (passed.length === 0 ? 0 : passed.filter((runs) => runs.length > 0 && runs.every(Boolean)).length / passed.length);
