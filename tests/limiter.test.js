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
