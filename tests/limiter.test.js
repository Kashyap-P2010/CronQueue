import test from "node:test";
import assert from "node:assert/strict";
import { TokenBucketLimiter, createQueue } from "../src/index.js";


test("TokenBucketLimiter consumes tokens, rejects invalid rates, and refills", () => {
  assert.throws(() => new TokenBucketLimiter({ maxTokens: 0 }), /maxTokens/);
  assert.throws(() => new TokenBucketLimiter({ refillPerSec: 0 }), /refillPerSec/);

  const tb = new TokenBucketLimiter({ maxTokens: 2, refillPerSec: 10 });
  assert.equal(tb.tryConsume("api", 1, 1000), true);
  assert.equal(tb.tryConsume("api", 1, 1000), true);
  assert.equal(tb.tryConsume("api", 1, 1000), false);
  assert.equal(tb.waitTimeMs("api", 1, 1000), 100);
  assert.equal(tb.tryConsume("api", 1, 1100), true);
});


test("JobQueue honors TokenBucketLimiter on dequeue", () => {
  const limiter = new TokenBucketLimiter({ maxTokens: 1, refillPerSec: 1 });
  const q = createQueue({ limiter });
  q.enqueue("a", {}, { now: 5000 });
  q.enqueue("b", {}, { now: 5000 });

  assert.equal(q.next(5000).name, "a");
  assert.equal(q.next(5500), null);
  assert.equal(q.next(6000).name, "b");
});

import { SlidingWindowLimiter } from "../src/index.js";


test("SlidingWindowLimiter isolates throttled groupKey without blocking ready tenants", () => {
  const limiter = new SlidingWindowLimiter({ limit: 1, windowMs: 1000 });
  const q = createQueue({ limiter });
  q.enqueue("t-a1", {}, { groupKey: "tenant-a", priority: 1, now: 1000 });
  q.enqueue("t-a2", {}, { groupKey: "tenant-a", priority: 1, now: 1000 });
  q.enqueue("t-b1", {}, { groupKey: "tenant-b", priority: 2, now: 1000 });

  assert.equal(q.next(1000).name, "t-a1");
  // tenant-a is rate limited, so tenant-b progresses instead of head-of-line blocking
  assert.equal(q.next(1100).name, "t-b1");
  assert.equal(q.next(1100), null);
  assert.equal(q.next(2001).name, "t-a2");
});


test("async worker drains throttled jobs once limiter window refills", async () => {
  const limiter = new SlidingWindowLimiter({ limit: 1, windowMs: 25 });
  const q = createQueue({ limiter, pollIntervalMs: 10 });
  const ran = [];
  q.process("task", async (j) => { ran.push(j.payload.i); });
  q.enqueue("task", { i: 1 });
  q.enqueue("task", { i: 2 });
  q.start();
  await q.drain();
  q.stop();
  assert.deepEqual(ran, [1, 2]);
});
