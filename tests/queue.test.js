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


test("fail records error message and invalid inputs throw", () => {
  const q = createQueue();
  assert.throws(() => q.enqueue(""), /non-empty string/);
  const job = q.enqueue("resize", { w: 200 });
  q.next();
  q.fail(job.id, new Error("disk full"));
  assert.equal(job.status, "failed");
  assert.equal(job.error, "disk full");
  assert.throws(() => q.complete("missing_id", null), /Unknown job id/);
});
