// Usage: npm run pipeline -- [--author <github-login>] <skill folder>...
// Exits 1 if any skill fails; each failure is printed with its reasons.
import { checkSkill } from "./checks";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let author: string | undefined;
  const dirs: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--author") author = args[++i];
    else dirs.push(args[i]!);
  }
  if (dirs.length === 0) throw new Error("Usage: npm run pipeline -- [--author <github-login>] <skill folder>...");

  let failed = 0;
  for (const dir of dirs) {
    const errors = await checkSkill(dir, { author });
    if (errors.length === 0) {
      console.log(`✓ ${dir}`);
      continue;
    }
    failed++;
    console.log(`✗ ${dir}`);
    for (const e of errors) console.log(`  - ${e}`);
  }
  if (failed) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
