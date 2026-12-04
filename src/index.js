export class JobQueue {
  constructor() {
    this._items = [];
    this._seq = 0;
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
    const record = {
      id: opts.id || `job_${seq}`,
      name,
      payload,
      priority: Number.isFinite(opts.priority) ? Number(opts.priority) : 5,
      seq,
      runAt: Number.isFinite(opts.runAt) ? Number(opts.runAt) : now + delayMs,
      status: "queued",
      attempts: 0,
      createdAt: now,
      result: undefined,
      error: null
    };
    this._items.push(record);
    return record;
  }

  next(now = Date.now()) {
    const ready = this._items
      .filter((item) => item.status === "queued" && item.runAt <= now)
      .sort((a, b) => (a.priority - b.priority) || (a.seq - b.seq));
    if (ready.length === 0) return null;
    const job = ready[0];
    job.status = "active";
    job.attempts += 1;
    return job;
  }

  cancel(id) {
    const job = this._items.find((item) => item.id === id);
    if (!job) {
      throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    }
    if (job.status !== "queued") {
      return false;
    }
    job.status = "cancelled";
    return true;
  }

  complete(id, result) {
    const job = this._items.find((item) => item.id === id);
    if (!job) {
      throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    }
    job.status = "completed";
    job.result = result;
    return job;
  }

  fail(id, err) {
    const job = this._items.find((item) => item.id === id);
    if (!job) {
      throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    }
    job.status = "failed";
    job.error = err instanceof Error ? err.message : String(err);
    return job;
  }

  size() {
    return this._items.filter((item) => item.status === "queued").length;
  }
}


export function createQueue() {
  return new JobQueue();
}
