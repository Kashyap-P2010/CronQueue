import path from "node:path";
import { JobQueue } from "./queue.js";
import { JOB_STATUSES, transitionJob } from "./job.js";
import { WalJournal } from "./storage/wal.js";
import { SnapshotStore } from "./storage/snapshot.js";
import { LockFile } from "./storage/lock.js";


export class JournaledQueue extends JobQueue {
  constructor(dataDir, opts = {}) {
    super(opts);
    if (!dataDir || typeof dataDir !== "string") {
      throw new Error("[CronQueue] JournaledQueue requires a dataDir path");
    }
    this.dataDir = path.resolve(dataDir);
    this.leaseMs = Math.max(50, Number(opts.leaseMs || 5000));
    this.wal = new WalJournal(path.join(this.dataDir, "queue.wal"), opts);
    this.snapshotStore = new SnapshotStore(path.join(this.dataDir, "state.snap.json"));
    this._walReplaying = false;
    this._lastWalSeq = 0;
    this.lock = new LockFile(path.join(this.dataDir, 'queue.lock'), opts);
  }

  restore() {
    this._walReplaying = true;
    try {
      const snap = this.snapshotStore.load();
      let minSeq = 0;
      if (snap) {
        minSeq = Number(snap.walSeq || 0);
        for (const job of snap.jobs || []) {
          this._byId.set(job.id, { ...job, history: job.history ? [...job.history] : [] });
          const numMatch = /^job_(\d+)$/.exec(job.id);
          if (numMatch) this._seq = Math.max(this._seq, Number(numMatch[1]));
          const restoredJob = this._byId.get(job.id);
          if (restoredJob.status === JOB_STATUSES.QUEUED) {
            if (restoredJob.dedupKey) this._activeDedup.set(restoredJob.dedupKey, restoredJob.id);
            if (restoredJob.runAt <= Date.now()) {
              this._readyHeap.push(restoredJob);
            } else {
              this._delayedHeap.push(restoredJob);
            }
          }
        }
        for (const dead of snap.dead || []) {
          if (dead.job) {
            this._byId.set(dead.job.id, dead.job);
            this.dlq.push(dead.job, dead.reason);
          }
        }
      }

      const tail = this.wal.readAfter(minSeq);
      for (const rec of tail) {
        this._applyWalRecord(rec);
        this._lastWalSeq = Math.max(this._lastWalSeq, rec.seq || 0);
      }
      this._lastWalSeq = Math.max(this._lastWalSeq, minSeq);
    } finally {
      this._walReplaying = false;
    }
    return this;
  }

  _applyWalRecord(rec) {
    const d = rec.data || {};
    const ts = d.ts || rec.ts;
    const job = this._byId.get(d.id);
    if (rec.op === "ENQUEUE" && !job) return super.enqueue(d.name, d.payload, { ...d, id: d.id, now: d.createdAt });
    if (rec.op === "REPLAY_DEAD" && this.dlq.get(d.id)) return super.replayDead(d.id, { now: rec.ts });
    if (!job) return null;
    if (rec.op === "START") {
      this._readyHeap.removeByKey(job.id);
      this._delayedHeap.removeByKey(job.id);
      job.attempts = Number(d.attempts || job.attempts);
      job.startedAt = ts;
      job.leaseAt = ts;
      return transitionJob(job, JOB_STATUSES.ACTIVE, {}, ts);
    }
    if (rec.op === "TOUCH") { job.leaseAt = ts; return job; }
    if (rec.op === "COMPLETE") return super.complete(d.id, d.result);
    if (rec.op === "FAIL") return super.fail(d.id, d.error || "failed", { now: rec.ts });
    if (rec.op === "CANCEL") return super.cancel(d.id);
    return null;
  }

  _appendWal(op, data) {
    if (this._walReplaying) return;
    const entry = this.wal.append(op, data);
    this._lastWalSeq = entry.seq;
  }

  enqueue(name, payload = {}, opts = {}) {
    const job = super.enqueue(name, payload, opts);
    const { id, name: jName, payload: pl, priority, runAt, createdAt, dedupKey, groupKey, maxAttempts, timeoutMs } = job;
    this._appendWal("ENQUEUE", { id, name: jName, payload: pl, priority, runAt, createdAt, dedupKey, groupKey, maxAttempts, timeoutMs });
    return job;
  }

  next(now = Date.now()) {
    const job = super.next(now);
    if (job) {
      job.leaseAt = now;
      this._appendWal("START", { id: job.id, attempts: job.attempts, ts: now });
    }
    return job;
  }

  touch(id, now = Date.now()) {
    const job = this._byId.get(id);
    if (!job || job.status !== JOB_STATUSES.ACTIVE) return false;
    job.leaseAt = now;
    this._appendWal("TOUCH", { id, ts: now });
    return true;
  }

  complete(id, result) {
    const job = super.complete(id, result);
    this._appendWal("COMPLETE", { id, result });
    return job;
  }

  fail(id, err, opts = {}) {
    const job = super.fail(id, err, opts);
    this._appendWal("FAIL", { id, error: job.error });
    return job;
  }

  replayDead(jobId, opts = {}) {
    const job = super.replayDead(jobId, opts);
    this._appendWal("REPLAY_DEAD", { id: job.id });
    return job;
  }

  cancel(id) {
    const ok = super.cancel(id);
    if (ok) this._appendWal("CANCEL", { id });
    return ok;
  }

  reapStalled(now = Date.now()) {
    const recovered = [];
    for (const job of this._byId.values()) {
      if (job.status !== JOB_STATUSES.ACTIVE) continue;
      const lastBeat = job.leaseAt || job.startedAt || job.updatedAt;
      if (now - lastBeat >= this.leaseMs) {
        super.fail(job.id, new Error("[CronQueue] Job lease expired (stalled worker)"), { now });
        this._appendWal("FAIL", { id: job.id, error: job.error });
        recovered.push(job);
      }
    }
    return recovered;
  }

  checkpoint() {
    this.snapshotStore.save({
      walSeq: this._lastWalSeq,
      jobs: Array.from(this._byId.values()),
      dead: this.dlq.list()
    });
    this.wal.compact([], this._lastWalSeq);
    return this._lastWalSeq;
  }
}



export const RECOVERY_OUTCOME_TAGS = Object.freeze({
  cleanFastBoot: "bootstrapCompletedWithoutPendingDelta",
  walDeltaTailReplayed: "journalMutationsReconciledIntoMemory",
  snapshotWatermarkMatched: "checkpointSequenceSynchronized",
  corruptFrameSkipped: "trailingPartialRecordQuarantined",
  orphanedLeaseRequeued: "expiredWorkerClaimReturnedToReadyHeap"
});
