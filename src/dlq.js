import { JOB_STATUSES, transitionJob } from "./job.js";


export class DeadLetterQueue {
  constructor(opts = {}) {
    const cap = opts.maxSize === undefined ? 500 : Number(opts.maxSize);
    if (!Number.isInteger(cap) || cap < 1) throw new Error('[CronQueue] DLQ maxSize must be an integer >= 1');
    this.maxSize = cap;
    this._entries = new Map();
  }

  push(job, reason) {
    if (!job || !job.id) {
      throw new Error("[CronQueue] DeadLetterQueue.push requires a valid job record");
    }
    if (this._entries.size >= this.maxSize && !this._entries.has(job.id)) {
      const oldestKey = this._entries.keys().next().value;
      this._entries.delete(oldestKey);
    }
    transitionJob(job, JOB_STATUSES.DEAD, { error: reason || job.error });
    const entry = { jobId: job.id, name: job.name, reason: job.error || reason || "exhausted retries", deadAt: Date.now(), attempts: job.attempts, job };
    this._entries.set(job.id, entry);
    return entry;
  }

  get(jobId) { return this._entries.get(jobId) || null; }

  list(filterName = null) {
    const items = Array.from(this._entries.values());
    return filterName ? items.filter((e) => e.name === filterName) : items;
  }

  remove(jobId) {
    return this._entries.delete(jobId);
  }

  purge() {
    const count = this._entries.size;
    this._entries.clear();
    return count;
  }

  olderThan(cutoffMs) {
    return this.list().filter((e) => e.deadAt < cutoffMs);
  }

  size() {
    return this._entries.size;
  }
}
