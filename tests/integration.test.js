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
