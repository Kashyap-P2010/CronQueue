export class PermanentError extends Error {
  constructor(message) {
    super(message);
    this.name = "PermanentError";
    this.permanent = true;
  }
}


export function computeBackoff(attempt, opts = {}) {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new Error("[CronQueue] attempt must be an integer >= 1");
  }
  const strategy = opts.strategy || "exponential";
  const baseMs = Math.max(1, Number(opts.baseMs || 50));
  const maxDelayMs = Math.max(baseMs, Number(opts.maxDelayMs || 30000));
  const rng = typeof opts.random === "function" ? opts.random : Math.random;

  let delay;
  if (strategy === "fixed") {
    delay = baseMs;
  } else if (strategy === "linear") {
    delay = baseMs * attempt;
  } else if (strategy === "exponential") {
    delay = baseMs * (2 ** (attempt - 1));
  } else if (strategy === "full-jitter") {
    const cap = Math.min(maxDelayMs, baseMs * (2 ** (attempt - 1)));
    return Math.max(1, Math.round(rng() * cap));
  } else if (strategy === "decorrelated") {
    const prev = Math.max(baseMs, Number(opts.prevDelayMs || baseMs));
    const low = baseMs;
    const high = Math.min(maxDelayMs, prev * 3);
    delay = low + rng() * Math.max(0, high - low);
  } else {
    throw new Error(`[CronQueue] Unsupported backoff strategy: '${strategy}'`);
  }

  return Math.min(maxDelayMs, Math.round(delay));
}


export function canRetryJob(job, err = null, retryIf = null) {
  if (err && (Boolean(err.permanent) || err.name === "PermanentError")) {
    return false;
  }
  if (typeof retryIf === "function" && err && !retryIf(err, job)) {
    return false;
  }
  return job.attempts < job.maxAttempts;
}


export function describeBackoffPolicy(opts = {}) {
  const strategy = opts.strategy || "exponential";
  const baseMs = Math.max(1, Number(opts.baseMs || 50));
  return `${strategy}:${baseMs}ms`;
}
