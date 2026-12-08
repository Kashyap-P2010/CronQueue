#!/usr/bin/env node
import { runCliCommand } from "../src/cli/commands.js";

try {
  const res = runCliCommand(process.argv.slice(2));
  if (res.stdout) process.stdout.write(`${res.stdout}\n`);
  process.exitCode = res.exitCode;
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
