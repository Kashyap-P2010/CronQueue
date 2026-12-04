import { MinHeap } from "./heap.js";

function compareQueued(a, b) {
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.runAt !== b.runAt) return a.runAt - b.runAt;
  return a.seq - b.seq;
}


export class JobQueue {
  constructor() {
    this._byId = new Map();
    this._readyHeap = new MinHeap((a, b) => (a.priority - b.priority) || (a.seq - b.seq));
    this._delayedHeap = new MinHeap((a, b) => (a.runAt - b.runAt) || compareQueued(a, b));
    this._seq = 0;
  }

  _promoteDelayed(now) {
    while (this._delayedHeap.size() > 0 && this._delayedHeap.peek().runAt <= now) {
      const job = this._delayedHeap.pop();
      if (job.status === "queued") {
        this._readyHeap.push(job);
      }
    }
  }

  enqueue(name, payload = {}, opts = {}) {
    if (!name || typeof name !== "string") {
      throw new Error("[CronQueue] Job name must be a non-empty string");
    }
    const now = Number.isFinite(opts.now) ? Number(opts.now) : Date.now();
    const delayMs = Number(opts.delayMs || 0);
    if (!Number.isFinite(delayMs) || delayMs < 0) {
      throw new Error("[CronQueue] delayMs must be a non-negative number");
    }
    const seq = ++this._seq;
    const runAt = Number.isFinite(opts.runAt) ? Number(opts.runAt) : now + delayMs;
    const record = {
      id: opts.id || `job_${seq}`,
      name,
      payload,
      priority: Number.isFinite(opts.priority) ? Number(opts.priority) : 5,
      seq,
      runAt,
      status: "queued",
      attempts: 0,
      createdAt: now,
      result: undefined,
      error: null
    };
    this._byId.set(record.id, record);
    if (runAt <= now) {
      this._readyHeap.push(record);
    } else {
      this._delayedHeap.push(record);
    }
    return record;
  }

  next(now = Date.now()) {
    this._promoteDelayed(now);
    const job = this._readyHeap.pop();
    if (!job) return null;
    job.status = "active";
    job.attempts += 1;
    return job;
  }

  cancel(id) {
    const job = this._byId.get(id);
    if (!job) {
      throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    }
    if (job.status !== "queued") return false;
    job.status = "cancelled";
    this._readyHeap.removeWhere((j) => j.id === id);
    this._delayedHeap.removeWhere((j) => j.id === id);
    return true;
  }

  complete(id, result) {
    const job = this._byId.get(id);
    if (!job) throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    job.status = "completed";
    job.result = result;
    return job;
  }

  fail(id, err) {
    const job = this._byId.get(id);
    if (!job) throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    job.status = "failed";
    job.error = err instanceof Error ? err.message : String(err);
    return job;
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
