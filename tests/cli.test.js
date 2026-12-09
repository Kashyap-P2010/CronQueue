import test from "node:test";
import assert from "node:assert/strict";
import { parseCliArgs } from "../src/cli/args.js";
import { formatTable } from "../src/cli/format.js";


test("parseCliArgs parses commands, key=value flags, and boolean switches", () => {
  const p = parseCliArgs(["next", "0 */6 * * *", "--count", "3", "--json"]);
  assert.equal(p.command, "next");
  assert.deepEqual(p.args, ["0 */6 * * *"]);
  assert.equal(p.flags.count, "3");
  assert.equal(p.flags.json, true);

  const p2 = parseCliArgs(["status", "--dir=./data", "-q"]);
  assert.equal(p2.flags.dir, "./data");
  assert.equal(p2.flags.q, true);
});


test("formatTable aligns variable-width columns cleanly", () => {
  const tbl = formatTable(["ID", "STATUS"], [["job_1", "queued"], ["job_100", "dead"]]);
  const lines = tbl.split("\n");
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^--+  ------+$/);
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runCliCommand } from "../src/cli/commands.js";
import { JournaledQueue } from "../src/index.js";


test("CLI validate, next, status, dlq, and compact operate cleanly", () => {
  const v = runCliCommand(["validate", "*/10 * * * *", "--json"]);
  assert.equal(JSON.parse(v.stdout).valid, true);

  const n = runCliCommand(["next", "@daily", "--count", "2", "--json"]);
  assert.equal(JSON.parse(n.stdout).runs.length, 2);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-cli-"));
  const q = new JournaledQueue(dir);
  const j = q.enqueue("email", { to: "x" }, { maxAttempts: 1, now: 1000 });
  q.next(1000);
  q.fail(j.id, new Error("smtp down"), { now: 1005 });

  const st = runCliCommand(["status", "--dir", dir, "--json"]);
  assert.equal(JSON.parse(st.stdout).dlq, 1);

  const rp = runCliCommand(["dlq", "replay", "--dir", dir, "--id", j.id, "--json"]);
  assert.deepEqual(JSON.parse(rp.stdout).replayed, [j.id]);
  const cmp = runCliCommand(["compact", "--dir", dir, "--json"]);
  assert.ok(JSON.parse(cmp.stdout).walSeq >= 1);
  fs.rmSync(dir, { recursive: true, force: true });
});


test("CLI parses negative --tz offset and validates JSON DAG files", () => {
  const neg = runCliCommand(["next", "0 12 * * *", "--tz", "-300", "--count", "1", "--json"]);
  assert.equal(JSON.parse(neg.stdout).runs.length, 1);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-dagcli-"));
  const f = path.join(dir, "flow.json");
  fs.writeFileSync(f, JSON.stringify({
    nodes: [{ id: "a" }, { id: "b", dependsOn: ["a"] }]
  }), "utf8");
  const res = runCliCommand(["dag-validate", f, "--json"]);
  assert.deepEqual(JSON.parse(res.stdout).order, ["a", "b"]);
  fs.rmSync(dir, { recursive: true, force: true });
});


test("typescript declarations cover primary public exports cleanly", () => {
  const dts = fs.readFileSync(new URL("../src/index.d.ts", import.meta.url), "utf8");
  assert.match(dts, /export class JournaledQueue extends JobQueue/);
  assert.match(dts, /export class WorkflowRunner/);
  assert.match(dts, /export function createSchedule/);
});

import { formatDurationMs } from "../src/cli/format.js";


test("CLI shard-plan, --version flag, and formatDurationMs work cleanly", () => {
  assert.equal(formatDurationMs(420), "420ms");
  assert.equal(formatDurationMs(2500), "2.50s");
  assert.equal(formatDurationMs(90000), "1.5m");

  const ver = runCliCommand(["--version", "--json"]);
  assert.equal(JSON.parse(ver.stdout).name, "cronqueue");

  const plan = runCliCommand(["shard-plan", "worker-a", "worker-b", "--partitions", "4", "--json"]);
  const data = JSON.parse(plan.stdout);
  assert.equal(data.plan["worker-a"].length, 2);
  assert.equal(data.plan["worker-b"].length, 2);
});
