import test from "node:test";
import assert from "node:assert/strict";
import { createQueue } from "../src/index.js";


test("enqueue transitions job through queued and completed", () => {
  const q = createQueue();
  const job = q.enqueue("mail", { to: "a@example.com" });
  assert.equal(job.status, "queued");
  assert.equal(q.size(), 1);

  const picked = q.next();
  assert.equal(picked.id, job.id);
  assert.equal(picked.status, "active");
  assert.equal(picked.attempts, 1);

  q.complete(job.id, { sent: true });
  assert.equal(job.status, "completed");
  assert.deepEqual(job.result, { sent: true });
  assert.equal(q.size(), 0);
});


test("priority ordering respects FIFO ties and runAt schedule", () => {
  const q = createQueue();
  const t0 = 10000;
  q.enqueue("low-a", {}, { priority: 9, runAt: t0, now: t0 });
  const hi1 = q.enqueue("hi-1", {}, { priority: 1, runAt: t0, now: t0 });
  const hi2 = q.enqueue("hi-2", {}, { priority: 1, runAt: t0, now: t0 });
  q.enqueue("future", {}, { priority: 0, runAt: t0 + 500, now: t0 });

  assert.equal(q.next(t0).id, hi1.id);
  assert.equal(q.next(t0).id, hi2.id);
  assert.equal(q.next(t0).name, "low-a");
  assert.equal(q.next(t0), null);
  assert.equal(q.next(t0 + 500).name, "future");
});


test("cancel marks queued job and fail validates errors", () => {
  const q = createQueue();
  assert.throws(() => q.enqueue("", {}, { delayMs: -1 }), /non-empty string/);
  assert.throws(() => q.enqueue("bad", {}, { delayMs: -5 }), /non-negative/);

  const a = q.enqueue("a");
  assert.equal(q.cancel(a.id), true);
  assert.equal(a.status, "cancelled");
  assert.equal(q.cancel(a.id), false);

  const b = q.enqueue("b");
  q.next();
  q.fail(b.id, new Error("disk full"));
  assert.equal(b.error, "disk full");
});
