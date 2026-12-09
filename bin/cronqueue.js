#!/usr/bin/env node
import { runCliCommand } from "../src/cli/commands.js";

const argv = process.argv.slice(2);
const quiet = argv.includes("--quiet");
const verboseTrace = argv.includes("--trace");
const filtered = argv.filter((a) => a !== "--quiet" && a !== "--trace");
const cliStartedAt = Date.now();

try {
  const res = runCliCommand(filtered);
  if (!quiet && res.stdout) process.stdout.write(`${res.stdout}\n`);
  if (verboseTrace && !quiet) process.stderr.write(`[cronqueue] elapsed=${Date.now() - cliStartedAt}ms\n`);
  process.exitCode = res.exitCode;
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
