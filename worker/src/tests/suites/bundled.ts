import bipedSafety from "../../../../benchmarks/biped-safety/1.0/suite.json";
import cooking from "../../../../benchmarks/cooking/1.0/suite.json";
import robotCoding from "../../../../benchmarks/robot-coding/1.0/suite.json";
import skillAuthoring from "../../../../benchmarks/skill-authoring/1.0/suite.json";
import { latestApproved, parseSuite, suiteDigest, type Suite, type SuiteRef } from "./parse";

// M17 (CR-6): suites reach the Worker bundled at deploy, read by version, never regenerated. One import per
// `benchmarks/<name>/<version>/suite.json`: a pipeline test fails when a file on disk is missing here.
// `config.files` is the seam tests replace (a bundled JSON module cannot be vi.mock'ed in the workers pool, lesson M24).
export const BUNDLED: unknown[] = [bipedSafety, cooking, robotCoding, skillAuthoring];
export const config = { files: BUNDLED };

export type BundledSuite = Suite & { raw: unknown };

let memo: { files: unknown[]; suites: BundledSuite[] } | null = null;

// Every bundled suite that parses; a broken one is logged once and left out (the pipeline refuses it on the PR).
export function bundledSuites(): BundledSuite[] {
  if (memo?.files === config.files) return memo.suites;
  const suites: BundledSuite[] = [];
  for (const raw of config.files) {
    try {
      suites.push({ ...parseSuite(raw), raw });
    } catch (e) {
      console.error("bundled suite skipped", { error: (e as Error).message });
    }
  }
  memo = { files: config.files, suites };
  return suites;
}

export const findSuite = (ref: SuiteRef): BundledSuite | null => latestApproved(bundledSuites(), ref) as BundledSuite | null;
export const bundledDigest = (s: BundledSuite): Promise<string> => suiteDigest(s.raw);
