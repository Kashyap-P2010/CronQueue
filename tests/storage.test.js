import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WalJournal } from "../src/storage/wal.js";
import { SnapshotStore } from "../src/storage/snapshot.js";
import { JournaledQueue } from "../src/index.js";
import { LockFile } from "../src/storage/lock.js";


function withTempDir(prefix, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test("WalJournal encodes CRC frames and reads ordered entries", () => withTempDir("cq-wal-", (dir) => {
  const wal = new WalJournal(path.join(dir, "queue.wal"));
  wal.append("ENQUEUE", { id: "job_1", name: "mail" });
  wal.append("COMPLETE", { id: "job_1", result: 42 });
  const entries = wal.readAll();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].seq, 1);
  assert.equal(entries[1].op, "COMPLETE");
}));

test("WalJournal repairs torn trailing frame and rejects mid-file corruption", () => withTempDir("cq-torn-", (dir) => {
  const p = path.join(dir, "queue.wal");
  const wal = new WalJournal(p);
  wal.append("ENQUEUE", { id: "j1" });
  fs.appendFileSync(p, "deadbeef|{\"seq\":2,\"op\":\"BROKEN", "utf8");
  const rep = wal.recover();
  assert.equal(rep.entries.length, 1);
  assert.ok(rep.truncatedBytes > 0);
  fs.appendFileSync(p, "00000000|{\"bad\":1}\n00000000|{\"bad\":2}\n", "utf8");
  assert.throws(() => wal.recover(), /CRC checksum mismatch/);
}));


test("SnapshotStore saves atomically and validates CRC integrity", () => withTempDir("cq-snap-", (dir) => {
  const store = new SnapshotStore(path.join(dir, "state.snap.json"));
  store.save({ walSeq: 12, jobs: [{ id: "j1", status: "queued" }], dead: [] });
  const loaded = store.load();
  assert.equal(loaded.walSeq, 12);
  assert.equal(loaded.jobs[0].id, "j1");
}));

test("WalJournal.compact truncates older sequence entries safely", () => withTempDir("cq-cmp-", (dir) => {
  const wal = new WalJournal(path.join(dir, "queue.wal"));
  wal.append("ENQUEUE", { id: "j1" });
  const e2 = wal.append("ENQUEUE", { id: "j2" });
  wal.compact([e2], e2.seq);
  assert.equal(wal.readAll().length, 1);
  assert.equal(wal.readAll()[0].data.id, "j2");
  assert.equal(wal.append("COMPLETE", { id: "j2" }).seq, 3);
}));


test("JournaledQueue replays WAL after crash and reaps stalled active leases", () => withTempDir("cq-rec-", (dir) => {
  const q1 = new JournaledQueue(dir, { leaseMs: 100 });
  const j1 = q1.enqueue("etl", { table: "orders" }, { maxAttempts: 2, now: 1000 });
  q1.enqueue("notify", { user: 5 }, { now: 1000 });
  q1.next(1000);
  const q2 = new JournaledQueue(dir, { leaseMs: 100 }).restore();
  assert.equal(q2.get(j1.id).status, "active");
  const reaped = q2.reapStalled(1150);
  assert.equal(reaped.length, 1);
  assert.equal(q2.get(j1.id).status, "queued");
}));


test("LockFile blocks concurrent active locks and reclaims expired stale locks", () => withTempDir("cq-lock-", (dir) => {
  const l1 = new LockFile(path.join(dir, "worker.lock"), { staleMs: 500 });
  const l2 = new LockFile(path.join(dir, "worker.lock"), { staleMs: 500 });
  assert.equal(l1.acquire(1000), true);
  assert.throws(() => l2.acquire(1100), /locked by pid/);
  assert.equal(l2.acquire(1600), true);
  assert.equal(l2.release(), true);
}));

test("checkpoint + REPLAY_DEAD WAL entries survive restart cleanly", () => withTempDir("cq-ckpt-", (dir) => {
  const q1 = new JournaledQueue(dir);
  const job = q1.enqueue("sync", { v: 1 }, { maxAttempts: 1, now: 1000 });
  q1.next(1000);
  q1.fail(job.id, new Error("boom"), { now: 1005 });
  q1.checkpoint();
  q1.replayDead(job.id, { now: 2000 });
  const q2 = new JournaledQueue(dir).restore();
  assert.equal(q2.dlq.size(), 0);
  assert.equal(q2.get(job.id).status, "queued");
}));

test("WalJournal skipCorruptedFrames ignores bad mid-file lines when enabled", () => withTempDir("cq-skip-", (dir) => {
  const p = path.join(dir, "queue.wal");
  const wal = new WalJournal(p, { skipCorruptedFrames: true });
  wal.append("ENQUEUE", { id: "j1" });
  fs.appendFileSync(p, "00000000|{\"corrupt\":true}\n", "utf8");
  wal.append("ENQUEUE", { id: "j2" });
  assert.deepEqual(wal.readAll().map((e) => e.data.id), ["j1", "j2"]);
}));


import { exportQueueBundle, readQueueBundle } from "../src/storage/archive.js";

test("exportQueueBundle and readQueueBundle verify portable archive checksums", () => withTempDir("cq-arch-", (dir) => {
  const q = new JournaledQueue(dir);
  q.enqueue("backup-job", { shard: 2 }, { now: 1000 });
  const archivePath = path.join(dir, "export.bundle.json");
  assert.ok(exportQueueBundle(q, archivePath).bytes > 20);
  const parsed = readQueueBundle(archivePath);
  assert.equal(parsed.format, "cronqueue-bundle-v1");
  assert.equal(parsed.jobs[0].name, "backup-job");
}));
