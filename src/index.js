import { MinHeap } from "./heap.js";
import { JOB_STATUSES, createJobRecord, transitionJob } from "./job.js";

function compareReady(a, b) {
  if (a.priority !== b.priority) return a.priority - b.priority;
  return a.seq - b.seq;
}


export class JobQueue {
  constructor() {
    this._byId = new Map();
    this._activeDedup = new Map();
    this._readyHeap = new MinHeap(compareReady, (j) => j.id);
    this._delayedHeap = new MinHeap((a, b) => (a.runAt - b.runAt) || compareReady(a, b), (j) => j.id);
    this._seq = 0;
  }

  _promoteDelayed(now) {
    while (this._delayedHeap.size() > 0 && this._delayedHeap.peek().runAt <= now) {
      const job = this._delayedHeap.pop();
      if (job.status === JOB_STATUSES.QUEUED) {
        this._readyHeap.push(job);
      }
    }
  }

  enqueue(name, payload = {}, opts = {}) {
    const now = Number.isFinite(opts.now) ? Number(opts.now) : Date.now();
    if (opts.dedupKey) {
      const existingId = this._activeDedup.get(String(opts.dedupKey));
      if (existingId && this._byId.has(existingId)) {
        const existing = this._byId.get(existingId);
        if (existing.status === JOB_STATUSES.QUEUED || existing.status === JOB_STATUSES.ACTIVE) {
          return existing;
        }
      }
    }
    const seq = ++this._seq;
    const record = createJobRecord(name, payload, opts, seq, now);
    if (this._byId.has(record.id)) {
      throw new Error(`[CronQueue] Duplicate job id: '${record.id}'`);
    }
    this._byId.set(record.id, record);
    if (record.dedupKey) this._activeDedup.set(record.dedupKey, record.id);
    if (record.runAt <= now) {
      this._readyHeap.push(record);
    } else {
      this._delayedHeap.push(record);
    }
    return record;
  }

  reprioritize(id, nextPriority) {
    const job = this._byId.get(id);
    if (!job) throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    if (!Number.isFinite(nextPriority)) throw new Error("[CronQueue] priority must be finite");
    job.priority = Number(nextPriority);
    this._readyHeap.updateKey(id);
    return job;
  }

  next(now = Date.now()) {
    this._promoteDelayed(now);
    const job = this._readyHeap.pop();
    if (!job) return null;
    job.startedAt = now;
    job.attempts += 1;
    return transitionJob(job, JOB_STATUSES.ACTIVE, {}, now);
  }

  cancel(id) {
    const job = this._byId.get(id);
    if (!job) throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    if (job.status !== JOB_STATUSES.QUEUED) return false;
    transitionJob(job, JOB_STATUSES.CANCELLED);
    this._readyHeap.removeByKey(id);
    this._delayedHeap.removeByKey(id);
    if (job.dedupKey) this._activeDedup.delete(job.dedupKey);
    return true;
  }

  complete(id, result) {
    const job = this._byId.get(id);
    if (!job) throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    job.finishedAt = Date.now();
    if (job.dedupKey) this._activeDedup.delete(job.dedupKey);
    return transitionJob(job, JOB_STATUSES.COMPLETED, { result }, job.finishedAt);
  }

  fail(id, err) {
    const job = this._byId.get(id);
    if (!job) throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    job.finishedAt = Date.now();
    if (job.dedupKey) this._activeDedup.delete(job.dedupKey);
    const msg = err instanceof Error ? err.message : String(err);
    return transitionJob(job, JOB_STATUSES.FAILED, { error: msg }, job.finishedAt);
  }

  get(id) {
    return this._byId.get(id) || null;
  }

  size() {
    return this._readyHeap.size() + this._delayedHeap.size();
  }
}


export function createQueue() {
  return new JobQueue();
}
