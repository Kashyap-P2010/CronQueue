import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  JournaledQueue,
  TokenBucketLimiter,
  createWorkflow,
  toPrometheus,
  evaluateHealth
} from "../src/index.js";


test("end-to-end persistent queue + cron + retry + DAG + prometheus flow", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-e2e-"));
  const q1 = new JournaledQueue(dir, {
    concurrency: 2,
    limiter: new TokenBucketLimiter({ maxTokens: 4, refillPerSec: 40 })
  });
  let attempts = 0;
  q1.process("sync", async (job) => {
    attempts += 1;
    if (attempts === 1) throw new Error("transient glitch");
    return { synced: job.payload.target };
  });

  const job = q1.enqueue("sync", { target: "users" }, {
    maxAttempts: 3,
    retry: { strategy: "fixed", baseMs: 5 }
  });
  q1.start();
  await q1.drain();
  q1.stop();
  q1.checkpoint();

  assert.equal(job.status, "completed");
  assert.deepEqual(job.result, { synced: "users" });

  const q2 = new JournaledQueue(dir).restore();
  assert.equal(q2.get(job.id).status, "completed");

  const wf = createWorkflow()
    .step("prepare", { run: () => q2.metrics.snapshot() })
    .step("publish", { dependsOn: ["prepare"], run: () => toPrometheus(q1.metrics.snapshot()) });
  const wfRes = await wf.run();
  assert.equal(wfRes.ok, true);
  assert.match(wfRes.results.publish, /cronqueue_jobs_total/);

  const health = evaluateHealth(q2, q1.metrics.snapshot());
  assert.equal(health.status, "healthy");
  fs.rmSync(dir, { recursive: true, force: true });
});

import { ShardCoordinator, CalendarWindow } from "../src/index.js";


test("ShardCoordinator and CalendarWindow integrate cleanly with exports", () => {
  const sc = new ShardCoordinator({ partitionCount: 4 });
  sc.registerWorker("w-a", 100);
  sc.registerWorker("w-b", 100);
  assert.equal(Object.keys(sc.clusterSummary()).length, 2);

  const cal = new CalendarWindow({ blackoutHours: [1] });
  assert.equal(cal.isBlocked(new Date("2025-01-01T01:30:00Z")), true);
});

import { formatBytes, DIAGNOSTIC_EXIT_HINTS } from "../src/cli/format.js";
import { runCliCommand } from "../src/cli/commands.js";
import { verifyArchiveIntegrity, BUNDLE_MANIFEST_NOTES } from "../src/storage/archive.js";
import { describeCalendarDay, nextPermittedDate, OBSERVANCE_DESCRIPTIONS } from "../src/cron/calendar.js";
import { renderWorkflowLegend, summarizeWorkflowTopology, GRAPH_PALETTE_THEME } from "../src/dag/visualizer.js";
import { summarizeTraceBuckets } from "../src/tracer.js";
import { RECOVERY_OUTCOME_TAGS } from "../src/recovery.js";
import { CRON_SYNTAX_GLOSSARY } from "../src/cron/lexer.js";


test("CLI bundle export, version 1.0.0, and cluster coordinator integration", () => {
  const v = JSON.parse(runCliCommand(["--version", "--json"]).stdout);
  assert.equal(v.version, "1.0.0");
  assert.equal(formatBytes(2048), "2.0KB");
  assert.ok(DIAGNOSTIC_EXIT_HINTS.malformedCronExpression.length > 0);
  assert.ok(RECOVERY_OUTCOME_TAGS.cleanFastBoot.length > 0);
  assert.ok(OBSERVANCE_DESCRIPTIONS.fiscalQuarterClose.length > 0);
  assert.ok(CRON_SYNTAX_GLOSSARY.canaryProbe.length > 0);
  assert.ok(BUNDLE_MANIFEST_NOTES.walSequenceCursor.length > 0);
  assert.ok(GRAPH_PALETTE_THEME.quorumFaninShape.length > 0);

  const cal = new CalendarWindow({ holidays: ["2025-12-25"] });
  assert.match(describeCalendarDay(new Date("2025-12-25T00:00:00Z")), /December 25th/);
  assert.ok(nextPermittedDate(cal, Date.UTC(2025, 11, 25)) !== null);

  const wf = createWorkflow().step("extract", { run: () => 1 }).step("load", { dependsOn: ["extract"], run: () => 2 });
  assert.match(renderWorkflowLegend(wf.graph), /all:/);
  assert.equal(summarizeWorkflowTopology(wf.graph).peakFanout, 1);

  const sc = new ShardCoordinator({ partitionCount: 4 });
  sc.registerWorker("shard-alpha");
  assert.equal(sc.diagnosePartitionSkew().healthTier, "optimalEquilibrium");

  assert.equal(summarizeTraceBuckets([{ durationMs: 0.4 }]).subMillisecond, 1);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-bcli-"));
  const q = new JournaledQueue(dir);
  q.enqueue("rollup", { hour: 12 }, { now: 1000 });
  const outPath = path.join(dir, "snap.bundle.json");
  const exp = JSON.parse(runCliCommand(["export-bundle", "--dir", dir, "--out", outPath, "--json"]).stdout);
  assert.ok(exp.bytes > 10);
  assert.equal(verifyArchiveIntegrity(outPath).valid, true);
  fs.rmSync(dir, { recursive: true, force: true });
});
