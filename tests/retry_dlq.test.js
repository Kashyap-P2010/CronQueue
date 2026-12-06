import test from "node:test";
import assert from "node:assert/strict";
import { createQueue, computeBackoff } from "../src/index.js";


test("computeBackoff calculates fixed, linear, and capped exponential delays", () => {
  assert.equal(computeBackoff(2, { strategy: "fixed", baseMs: 100 }), 100);
  assert.equal(computeBackoff(3, { strategy: "linear", baseMs: 40 }), 120);
  assert.equal(computeBackoff(4, { strategy: "exponential", baseMs: 50, maxDelayMs: 300 }), 300);
  assert.throws(() => computeBackoff(0, {}), /integer >= 1/);
  assert.throws(() => computeBackoff(1, { strategy: "unknown" }), /Unsupported backoff/);
});


test("JobQueue requeues failing job until maxAttempts is exhausted", async () => {
  const q = createQueue({ pollIntervalMs: 5 });
  let calls = 0;
  q.process("flaky", async () => {
    calls += 1;
    if (calls < 3) throw new Error(`boom-${calls}`);
    return "ok";
  });

  const job = q.enqueue("flaky", {}, {
    maxAttempts: 3,
    retry: { strategy: "fixed", baseMs: 10 }
  });
  q.start();
  await q.drain();
  q.stop();

  assert.equal(calls, 3);
  assert.equal(job.status, "completed");
  assert.equal(job.result, "ok");
});

import { PermanentError } from "../src/index.js";


test("PermanentError skips remaining retries and jitter strategies bound values", () => {
  assert.equal(
    computeBackoff(3, { strategy: "full-jitter", baseMs: 20, maxDelayMs: 100, random: () => 0.5 }),
    40
  );
  const d = computeBackoff(2, { strategy: "decorrelated", baseMs: 20, prevDelayMs: 30, maxDelayMs: 200, random: () => 0.5 });
  assert.equal(d, 55);

  const q = createQueue();
  const job = q.enqueue("auth", {}, { maxAttempts: 5 });
  q.next();
  q.fail(job.id, new PermanentError("invalid credentials"));
  assert.equal(job.status, "failed");
  assert.equal(job.attempts, 1);
});
