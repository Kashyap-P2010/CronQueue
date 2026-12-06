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

import { MinHeap } from "../src/heap.js";


test("min-heap maintains invariant across random pushes and removals", () => {
  const heap = new MinHeap((a, b) => a - b);
  for (const v of [9, 2, 7, 1, 5, 3, 8]) heap.push(v);
  assert.equal(heap.peek(), 1);
  assert.equal(heap.removeWhere((x) => x === 5), 5);

  const out = [];
  while (heap.size() > 0) out.push(heap.pop());
  assert.deepEqual(out, [1, 2, 3, 7, 8, 9]);
});


test("dedupKey prevents duplicate active work and reprioritize reorders heap", () => {
  const q = createQueue();
  const a = q.enqueue("sync", { n: 1 }, { dedupKey: "sync:1", priority: 5 });
  const dup = q.enqueue("sync", { n: 2 }, { dedupKey: "sync:1", priority: 1 });
  assert.equal(dup.id, a.id);

  const b = q.enqueue("other", {}, { priority: 3 });
  q.reprioritize(a.id, 1);
  assert.equal(q.next().id, a.id);
  assert.equal(q.next().id, b.id);

  q.complete(a.id, "done");
  const replay = q.enqueue("sync", { n: 3 }, { dedupKey: "sync:1" });
  assert.notEqual(replay.id, a.id);
});


test("worker executes concurrent jobs and resolves drain", async () => {
  const q = createQueue({ concurrency: 2 });
  const done = [];
  q.process("work", async (job) => {
    await new Promise((r) => setTimeout(r, 10));
    done.push(job.payload.n);
    return job.payload.n * 2;
  });

  const j1 = q.enqueue("work", { n: 1 }, { priority: 2 });
  const j2 = q.enqueue("work", { n: 2 }, { priority: 1 });
  const j3 = q.enqueue("work", { n: 3 }, { priority: 3 });

  q.start();
  await q.drain();
  q.stop();

  assert.equal(done.length, 3);
  assert.equal(j1.result, 2);
  assert.equal(j2.result, 4);
  assert.equal(j3.result, 6);
  assert.equal(q.clearCompleted(), 3);
  assert.equal(q.get(j1.id), null);
});


test("priorityBoostMs ages starved low-priority jobs ahead of newer defaults", () => {
  const q = createQueue({ priorityBoostMs: 100 });
  const old = q.enqueue("old-low", {}, { priority: 8, now: 1000, runAt: 1000 });
  q.enqueue("fresh", {}, { priority: 5, now: 1400, runAt: 1400 });

  const picked = q.next(1450);
  assert.equal(picked.id, old.id);
  assert.equal(picked.priority, 4);
});


test("recurring cron schedule honors skip vs queue overlap policies", () => {
  const q = createQueue();
  const base = Date.UTC(2025, 0, 1, 0, 0, 0);
  q.schedule("heartbeat", "* * * * *", { ok: true }, { now: base, overlap: "skip" });

  const due1 = q.tickSchedules(base + 60000);
  assert.equal(due1.length, 1);
  const due2 = q.tickSchedules(base + 120000);
  assert.equal(due2.length, 0);

  q.next(base + 60000);
  q.complete(due1[0].id, true);
  assert.equal(q.tickSchedules(base + 180000).length, 1);
});


test("timeoutMs aborts slow job handler and records timeout failure", async () => {
  const q = createQueue();
  let aborted = false;
  q.process("slow", (_job, ctx) => new Promise((resolve) => {
    ctx.signal.addEventListener("abort", () => {
      aborted = true;
    });
    setTimeout(() => resolve("late"), 120);
  }));

  const job = q.enqueue("slow", {}, { timeoutMs: 15, maxAttempts: 1 });
  q.start();
  await q.drain();
  q.stop();

  assert.equal(aborted, true);
  assert.equal(job.status, "failed");
  assert.match(job.error, /timed out after 15ms/);
});
