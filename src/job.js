export const JOB_STATUSES = Object.freeze({
  QUEUED: "queued",
  ACTIVE: "active",
  RETRYING: "retrying",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELLED: "cancelled",
  DEAD: "dead"
});


export function createJobRecord(name, payload = {}, opts = {}, seq = 1, now = Date.now()) {
  if (!name || typeof name !== "string" || !name.trim()) {
    throw new Error("[CronQueue] Job name must be a non-empty string");
  }
  const delayMs = Number(opts.delayMs || 0);
  if (!Number.isFinite(delayMs) || delayMs < 0) {
    throw new Error("[CronQueue] delayMs must be a non-negative number");
  }
  const priority = opts.priority === undefined ? 5 : Number(opts.priority);
  if (!Number.isFinite(priority)) {
    throw new Error("[CronQueue] priority must be a finite number");
  }
  const runAt = Number.isFinite(opts.runAt) ? Number(opts.runAt) : now + delayMs;
  return {
    id: opts.id ? String(opts.id) : `job_${seq}`,
    name: name.trim(),
    payload,
    dedupKey: opts.dedupKey ? String(opts.dedupKey) : null,
    groupKey: opts.groupKey ? String(opts.groupKey) : null,
    priority,
    basePriority: priority,
    seq,
    runAt,
    status: JOB_STATUSES.QUEUED,
    attempts: 0,
    maxAttempts: Math.max(1, Number(opts.maxAttempts || 1)),
    retry: opts.retry || null,
    timeoutMs: opts.timeoutMs ? Math.max(1, Number(opts.timeoutMs)) : 0,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    finishedAt: null,
    result: undefined,
    error: null,
    history: []
  };
}


export function transitionJob(job, nextStatus, details = {}, now = Date.now()) {
  job.status = nextStatus;
  job.updatedAt = now;
  if (details.error !== undefined) job.error = details.error;
  if (details.result !== undefined) job.result = details.result;
  job.history.push({ status: nextStatus, at: now });
  return job;
}


export function cloneJobRecord(job) {
  return { ...job, history: job.history ? [...job.history] : [] };
}
