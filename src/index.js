export class JobQueue {
  constructor() {
    this._items = [];
    this._seq = 0;
  }

  enqueue(name, payload = {}) {
    if (!name || typeof name !== "string") {
      throw new Error("[CronQueue] Job name must be a non-empty string");
    }
    const id = `job_${++this._seq}`;
    const record = {
      id,
      name,
      payload,
      status: "queued",
      attempts: 0,
      createdAt: Date.now(),
      result: undefined,
      error: null
    };
    this._items.push(record);
    return record;
  }

  next() {
    const job = this._items.find((item) => item.status === "queued");
    if (!job) return null;
    job.status = "active";
    job.attempts += 1;
    return job;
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
