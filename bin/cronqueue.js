#!/usr/bin/env node
import { runCliCommand } from "../src/cli/commands.js";

const argv = process.argv.slice(2);
const quiet = argv.includes("--quiet");
const filtered = argv.filter((a) => a !== "--quiet");

try {
  const res = runCliCommand(filtered);
  if (!quiet && res.stdout) process.stdout.write(`${res.stdout}\n`);
  process.exitCode = res.exitCode;
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
