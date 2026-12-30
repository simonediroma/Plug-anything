import { describe, expect, it } from "vitest";
import { itemMeans, meanInterval, passAll, T975 } from "../src/tests/suites/stats";

describe("suite stats (M17)", () => {
  it("item means average each item's runs", () => {
    expect(itemMeans([[1, 0.5, 0], [1, 1, 1]])).toEqual([0.5, 1]);
  });

  it("interval is computed over items: mean ± t(0.975, n-1) × sd / √n, in percent", () => {
    // items 0.2, 0.4, 0.6, 0.8: mean 0.5, sample sd = 0.2582, se = 0.1291, t(3) = 3.182 → ±41.08
    const r = meanInterval([0.2, 0.4, 0.6, 0.8]);
    expect(r.mean).toBe(50);
    expect(r.low).toBeCloseTo(50 - 41.08, 1);
    expect(r.high).toBeCloseTo(50 + 41.08, 1);
  });

  it("clips the interval to 0..100 and has no width when every item agrees", () => {
    expect(meanInterval([1, 1, 1])).toEqual({ mean: 100, low: 100, high: 100 });
    const r = meanInterval([0, 0, 0.1]);
    expect(r.low).toBe(0);
    expect(r.high).toBeGreaterThan(r.mean);
  });

  it("a single item has no interval (null, never a zero-width one)", () => {
    expect(meanInterval([0.75])).toEqual({ mean: 75, low: null, high: null });
  });

  it("with 1 run per item the interval is still computed over items", () => {
    // 1 run each: item means are the single results; the spread between items gives the interval.
    expect(meanInterval(itemMeans([[0.8], [0.6], [0.4], [0.6]]))).toEqual({ mean: 60, low: 34, high: 86 });
  });

  it("uses the t quantile for small n and 1.96 past the table", () => {
    expect(T975(1)).toBe(12.706);
    expect(T975(7)).toBe(2.365);
    expect(T975(500)).toBe(1.96);
  });

  it("pass^k = share of items passed in every run", () => {
    expect(passAll([[true, true, true], [true, false, true], [false, false, false], [true, true, true]])).toBe(0.5);
    expect(passAll([])).toBe(0);
  });

  it("refuses an empty item list", () => {
    expect(() => meanInterval([])).toThrow();
  });
});
