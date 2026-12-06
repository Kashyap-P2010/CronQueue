export function computeBackoff(attempt, opts = {}) {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new Error("[CronQueue] attempt must be an integer >= 1");
  }
  const strategy = opts.strategy || "exponential";
  const baseMs = Math.max(1, Number(opts.baseMs || 50));
  const maxDelayMs = Math.max(baseMs, Number(opts.maxDelayMs || 30000));

  let delay;
  if (strategy === "fixed") {
    delay = baseMs;
  } else if (strategy === "linear") {
    delay = baseMs * attempt;
  } else if (strategy === "exponential") {
    delay = baseMs * (2 ** (attempt - 1));
  } else {
    throw new Error(`[CronQueue] Unsupported backoff strategy: '${strategy}'`);
  }

  return Math.min(maxDelayMs, Math.round(delay));
}


export function canRetryJob(job) {
  return job.attempts < job.maxAttempts;
}
