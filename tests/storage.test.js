import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WalJournal } from "../src/storage/wal.js";


test("WalJournal encodes CRC frames and reads ordered entries", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-wal-"));
  const wal = new WalJournal(path.join(dir, "queue.wal"));
  wal.append("ENQUEUE", { id: "job_1", name: "mail" });
  wal.append("COMPLETE", { id: "job_1", result: 42 });

  const entries = wal.readAll();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].seq, 1);
  assert.equal(entries[1].op, "COMPLETE");
  fs.rmSync(dir, { recursive: true, force: true });
});


test("WalJournal repairs torn trailing frame and rejects mid-file corruption", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-torn-"));
  const p = path.join(dir, "queue.wal");
  const wal = new WalJournal(p);
  wal.append("ENQUEUE", { id: "j1" });
  fs.appendFileSync(p, "deadbeef|{\"seq\":2,\"op\":\"BROKEN", "utf8");

  const rep = wal.recover();
  assert.equal(rep.entries.length, 1);
  assert.ok(rep.truncatedBytes > 0);

  fs.appendFileSync(p, "00000000|{\"bad\":1}\n00000000|{\"bad\":2}\n", "utf8");
  assert.throws(() => wal.recover(), /CRC checksum mismatch/);
  fs.rmSync(dir, { recursive: true, force: true });
});

import { SnapshotStore } from "../src/storage/snapshot.js";


test("SnapshotStore saves atomically and validates CRC integrity", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-snap-"));
  const store = new SnapshotStore(path.join(dir, "state.snap.json"));
  store.save({ walSeq: 12, jobs: [{ id: "j1", status: "queued" }], dead: [] });
  const loaded = store.load();
  assert.equal(loaded.walSeq, 12);
  assert.equal(loaded.jobs[0].id, "j1");
  fs.rmSync(dir, { recursive: true, force: true });
});


test("WalJournal.compact truncates older sequence entries safely", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-cmp-"));
  const wal = new WalJournal(path.join(dir, "queue.wal"));
  wal.append("ENQUEUE", { id: "j1" });
  const e2 = wal.append("ENQUEUE", { id: "j2" });
  wal.compact([e2], e2.seq);
  const all = wal.readAll();
  assert.equal(all.length, 1);
  assert.equal(all[0].data.id, "j2");
  const e3 = wal.append("COMPLETE", { id: "j2" });
  assert.equal(e3.seq, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});

import { JournaledQueue } from "../src/index.js";


test("JournaledQueue replays WAL after crash and reaps stalled active leases", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-rec-"));
  const q1 = new JournaledQueue(dir, { leaseMs: 100 });
  const j1 = q1.enqueue("etl", { table: "orders" }, { maxAttempts: 2, now: 1000 });
  q1.enqueue("notify", { user: 5 }, { now: 1000 });
  q1.next(1000); // j1 becomes active without completing before crash

  const q2 = new JournaledQueue(dir, { leaseMs: 100 }).restore();
  assert.equal(q2.get(j1.id).status, "active");
  const reaped = q2.reapStalled(1150);
  assert.equal(reaped.length, 1);
  assert.equal(q2.get(j1.id).status, "queued");
  fs.rmSync(dir, { recursive: true, force: true });
});

import { LockFile } from "../src/storage/lock.js";


test("LockFile blocks concurrent active locks and reclaims expired stale locks", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-lock-"));
  const p = path.join(dir, "worker.lock");
  const l1 = new LockFile(p, { staleMs: 500 });
  const l2 = new LockFile(p, { staleMs: 500 });
  assert.equal(l1.acquire(1000), true);
  assert.throws(() => l2.acquire(1100), /locked by pid/);
  assert.equal(l2.acquire(1600), true);
  assert.equal(l2.release(), true);
  fs.rmSync(dir, { recursive: true, force: true });
});


test("checkpoint + REPLAY_DEAD WAL entries survive restart cleanly", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-ckpt-"));
  const q1 = new JournaledQueue(dir);
  const job = q1.enqueue("sync", { v: 1 }, { maxAttempts: 1, now: 1000 });
  q1.next(1000);
  q1.fail(job.id, new Error("boom"), { now: 1005 });
  q1.checkpoint();
  q1.replayDead(job.id, { now: 2000 });

  const q2 = new JournaledQueue(dir).restore();
  assert.equal(q2.dlq.size(), 0);
  assert.equal(q2.get(job.id).status, "queued");
  fs.rmSync(dir, { recursive: true, force: true });
});


test("WalJournal skipCorruptedFrames ignores bad mid-file lines when enabled", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-skip-"));
  const p = path.join(dir, "queue.wal");
  const wal = new WalJournal(p, { skipCorruptedFrames: true });
  wal.append("ENQUEUE", { id: "j1" });
  fs.appendFileSync(p, "00000000|{\"corrupt\":true}\n", "utf8");
  wal.append("ENQUEUE", { id: "j2" });

  const entries = wal.readAll();
  assert.deepEqual(entries.map((e) => e.data.id), ["j1", "j2"]);
  fs.rmSync(dir, { recursive: true, force: true });
});
