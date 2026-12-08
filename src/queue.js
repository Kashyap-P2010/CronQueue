import { MinHeap } from "./heap.js";
import { JOB_STATUSES, createJobRecord, transitionJob } from "./job.js";
import { CronSchedule } from "./cron/schedule.js";
import { computeBackoff, canRetryJob } from "./retry.js";
import { DeadLetterQueue } from "./dlq.js";
import { EventBus } from "./events.js";
import { MiddlewareChain } from "./middleware.js";
import { MetricsCollector } from "./metrics.js";

function compareReady(a, b) {
  if (a.priority !== b.priority) return a.priority - b.priority;
  return a.seq - b.seq;
}


export class JobQueue {
  constructor(opts = {}) {
    const conc = opts.concurrency === undefined ? 1 : Number(opts.concurrency);
    if (!Number.isInteger(conc) || conc < 1) {
      throw new Error("[CronQueue] concurrency must be an integer >= 1");
    }
    this.concurrency = conc;
    this.pollIntervalMs = Math.max(5, Number(opts.pollIntervalMs || 25));
    this.priorityBoostMs = opts.priorityBoostMs ? Math.max(10, Number(opts.priorityBoostMs)) : 0;
    this._byId = new Map();
    this._activeDedup = new Map();
    this._activeControllers = new Map();
    this.dlq = new DeadLetterQueue({ maxSize: opts.dlqMaxSize || 500 });
    this.limiter = opts.limiter || null;
    this.events = opts.events || new EventBus();
    this.middleware = new MiddlewareChain();
    this.metrics = opts.metrics || new MetricsCollector();
    this._handlers = new Map();
    this._schedules = new Map();
    this._readyHeap = new MinHeap(compareReady, (j) => j.id);
    this._delayedHeap = new MinHeap((a, b) => (a.runAt - b.runAt) || compareReady(a, b), (j) => j.id);
    this._seq = 0;
    this._activeCount = 0;
    this._running = false;
    this._paused = false;
    this._timer = null;
    this._drainWaiters = [];
  }

  use(middlewareFn) {
    this.middleware.use(middlewareFn);
    return this;
  }

  process(name, handler) {
    if (!name || typeof handler !== "function") {
      throw new Error("[CronQueue] process() expects a job name and handler function");
    }
    this._handlers.set(name, handler);
    return this;
  }

  schedule(name, cronExpr, payload = {}, opts = {}) {
    if (!name || typeof name !== "string") {
      throw new Error("[CronQueue] schedule() requires a non-empty job name");
    }
    const overlap = opts.overlap || "skip";
    if (!["skip", "queue", "replace"].includes(overlap)) {
      throw new Error(`[CronQueue] Invalid overlap policy: '${overlap}'`);
    }
    const sched = new CronSchedule(cronExpr, opts);
    const now = Number.isFinite(opts.now) ? Number(opts.now) : Date.now();
    const firstAt = sched.nextRun(now).getTime();
    const entry = { name, sched, payload, opts, overlap, nextRunAt: firstAt };
    this._schedules.set(name, entry);
    return entry;
  }

  unschedule(name) {
    return this._schedules.delete(name);
  }

  tickSchedules(now = Date.now()) {
    const triggered = [];
    for (const entry of this._schedules.values()) {
      if (now < entry.nextRunAt) continue;
      const key = `cron:${entry.name}`;
      const existing = this._findByDedup(key);
      let shouldEnqueue = true;

      if (existing && (existing.status === JOB_STATUSES.QUEUED || existing.status === JOB_STATUSES.ACTIVE)) {
        if (entry.overlap === "skip") {
          shouldEnqueue = false;
        } else if (entry.overlap === "replace" && existing.status === JOB_STATUSES.QUEUED) {
          this.cancel(existing.id);
        }
      }

      if (shouldEnqueue) {
        const jobOpts = { ...entry.opts, runAt: entry.nextRunAt, now };
        if (entry.overlap !== "queue") jobOpts.dedupKey = key;
        triggered.push(this.enqueue(entry.name, entry.payload, jobOpts));
      }
      entry.nextRunAt = entry.sched.nextRun(now).getTime();
    }
    return triggered;
  }

  _findByDedup(key) {
    const id = this._activeDedup.get(key);
    return id ? this._byId.get(id) || null : null;
  }

  _requireJob(id) {
    const job = this._byId.get(id);
    if (!job) throw new Error(`[CronQueue] Unknown job id: '${id}'`);
    return job;
  }

  _releaseDedup(job) {
    if (job.dedupKey) this._activeDedup.delete(job.dedupKey);
  }

  _promoteDelayed(now) {
    while (this._delayedHeap.size() > 0 && this._delayedHeap.peek().runAt <= now) {
      const job = this._delayedHeap.pop();
      if (job.status === JOB_STATUSES.QUEUED) {
        this._readyHeap.push(job);
      }
    }
    if (this.priorityBoostMs > 0) {
      for (const job of this._readyHeap.toArray()) {
        const agedSteps = Math.floor((now - job.createdAt) / this.priorityBoostMs);
        const targetPriority = Math.max(0, job.basePriority - agedSteps);
        if (targetPriority < job.priority) {
          job.priority = targetPriority;
          this._readyHeap.updateKey(job.id);
        }
      }
    }
  }

  enqueue(name, payload = {}, opts = {}) {
    const now = Number.isFinite(opts.now) ? Number(opts.now) : Date.now();
    if (opts.dedupKey) {
      const existing = this._findByDedup(String(opts.dedupKey));
      if (existing && (existing.status === JOB_STATUSES.QUEUED || existing.status === JOB_STATUSES.ACTIVE)) {
        return existing;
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
    this.metrics.recordEvent("enqueued");
    this.events.emit("enqueue", record);
    this._schedulePump();
    return record;
  }

  reprioritize(id, nextPriority) {
    const job = this._requireJob(id);
    if (!Number.isFinite(nextPriority)) throw new Error("[CronQueue] priority must be finite");
    job.priority = Number(nextPriority);
    this._readyHeap.updateKey(id);
    return job;
  }

  next(now = Date.now()) {
    this.tickSchedules(now);
    this._promoteDelayed(now);
    if (this._readyHeap.size() === 0) return null;
    let job = null;
    if (this.limiter) {
      const deferred = [];
      while (this._readyHeap.size() > 0) {
        const cand = this._readyHeap.pop();
        const key = cand.groupKey || "__global__";
        if (this.limiter.tryConsume(key, 1, now)) {
          job = cand;
          break;
        }
        deferred.push(cand);
      }
      for (const skipped of deferred) this._readyHeap.push(skipped);
    } else {
      job = this._readyHeap.pop();
    }
    if (!job) return null;
    job.startedAt = now;
    job.attempts += 1;
    transitionJob(job, JOB_STATUSES.ACTIVE, {}, now);
    this.events.emit("start", job);
    return job;
  }

  cancel(id) {
    const job = this._requireJob(id);
    if (job.status === JOB_STATUSES.ACTIVE) {
      const ac = this._activeControllers.get(id);
      if (ac) ac.abort(new Error("[CronQueue] Job cancelled while running"));
      return true;
    }
    if (job.status !== JOB_STATUSES.QUEUED) return false;
    transitionJob(job, JOB_STATUSES.CANCELLED);
    this._readyHeap.removeByKey(id);
    this._delayedHeap.removeByKey(id);
    this._releaseDedup(job);
    this._checkDrain();
    return true;
  }

  complete(id, result) {
    const job = this._requireJob(id);
    job.finishedAt = Date.now();
    this._releaseDedup(job);
    transitionJob(job, JOB_STATUSES.COMPLETED, { result }, job.finishedAt);
    this.metrics.recordEvent("completed");
    if (job.startedAt) this.metrics.recordDuration(job.name, job.finishedAt - job.startedAt, true);
    this.events.emit("complete", job);
    return job;
  }

  fail(id, err, opts = {}) {
    const job = this._requireJob(id);
    const now = Number.isFinite(opts.now) ? Number(opts.now) : Date.now();
    const msg = err instanceof Error ? err.message : String(err);

    if (canRetryJob(job, err) && !opts.permanent) {
      const retryOpts = { ...(job.retry || opts.retry || {}), prevDelayMs: job.lastDelayMs };
      const delay = computeBackoff(job.attempts, retryOpts);
      job.lastDelayMs = delay;
      job.runAt = now + delay;
      transitionJob(job, JOB_STATUSES.RETRYING, { error: msg }, now);
      job.status = JOB_STATUSES.QUEUED;
      this.metrics.recordEvent("retried");
      this.events.emit("retry", job);
      this._delayedHeap.push(job);
      this._schedulePump();
      return job;
    }

    job.finishedAt = now;
    this._releaseDedup(job);
    if (job.startedAt) this.metrics.recordDuration(job.name, now - job.startedAt, false);
    if (opts.deadLetter !== false) {
      this.metrics.recordEvent("dead");
      this.dlq.push(job, msg);
      this.events.emit("dlq", job);
      return job;
    }
    this.metrics.recordEvent("failed");
    this.events.emit("fail", job);
    return transitionJob(job, JOB_STATUSES.FAILED, { error: msg }, now);
  }

  start() {
    this._running = true;
    this._paused = false;
    this._pump();
    return this;
  }

  pause() {
    this._paused = true;
    return this;
  }

  resume() {
    this._paused = false;
    if (this._running) this._pump();
    return this;
  }

  stop() {
    this._running = false;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    return this;
  }

  async drain() {
    if (this._activeCount === 0 && this.size() === 0) return;
    return new Promise((resolve) => {
      this._drainWaiters.push(resolve);
    });
  }

  _schedulePump() {
    if (!this._running || this._paused || this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this._pump();
    }, 0);
  }

  _pump() {
    if (!this._running || this._paused) return;
    const now = Date.now();
    while (this._activeCount < this.concurrency) {
      const job = this.next(now);
      if (!job) break;
      this._runJob(job);
    }
    if (!this._timer && (this._delayedHeap.size() > 0 || (this.limiter && this._readyHeap.size() > 0))) {
      let wait = this.pollIntervalMs;
      if (this._delayedHeap.size() > 0) {
        wait = Math.min(wait, Math.max(5, this._delayedHeap.peek().runAt - Date.now()));
      }
      if (this.limiter && this._readyHeap.size() > 0) {
        const peeked = this._readyHeap.peek();
        const w = this.limiter.waitTimeMs(peeked.groupKey || "__global__", 1, Date.now());
        if (w > 0) wait = Math.min(wait, Math.max(5, w));
      }
      this._timer = setTimeout(() => {
        this._timer = null;
        this._pump();
      }, wait);
    }
    this._checkDrain();
  }

  async _runJob(job) {
    const handler = this._handlers.get(job.name);
    if (!handler) {
      this.fail(job.id, new Error(`[CronQueue] No handler registered for '${job.name}'`));
      this._checkDrain();
      return;
    }
    this._activeCount += 1;
    const ac = new AbortController();
    this._activeControllers.set(job.id, ac);
    let timeoutHandle = null;
    try {
      const ctx = { job, signal: ac.signal };
      const execPromise = this.middleware.execute(ctx, () => handler(job, ctx));
      let out;
      if (job.timeoutMs > 0) {
        out = await Promise.race([
          execPromise,
          new Promise((_, reject) => {
            timeoutHandle = setTimeout(() => {
              const err = new Error(`[CronQueue] Job '${job.name}' timed out after ${job.timeoutMs}ms`);
              ac.abort(err);
              reject(err);
            }, job.timeoutMs);
          })
        ]);
      } else {
        out = await execPromise;
      }
      if (ac.signal.aborted) {
        throw ac.signal.reason || new Error("[CronQueue] Job aborted");
      }
      this.complete(job.id, out);
    } catch (err) {
      if (ac.signal.aborted && job.status !== JOB_STATUSES.CANCELLED && String(err.message || err).includes("cancelled")) {
        job.finishedAt = Date.now();
        if (job.dedupKey) this._activeDedup.delete(job.dedupKey);
        transitionJob(job, JOB_STATUSES.CANCELLED, { error: err.message }, job.finishedAt);
      } else {
        this.fail(job.id, err);
      }
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      this._activeControllers.delete(job.id);
      this._activeCount -= 1;
      if (this._running && !this._paused) this._pump();
      this._checkDrain();
    }
  }

  _checkDrain() {
    if (this._activeCount === 0 && this.size() === 0 && this._drainWaiters.length > 0) {
      const waiters = this._drainWaiters.splice(0, this._drainWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  replayDead(jobId, opts = {}) {
    const entry = this.dlq.get(jobId);
    if (!entry) throw new Error(`[CronQueue] Job '${jobId}' not found in DLQ`);
    this.dlq.remove(jobId);
    const job = entry.job;
    job.attempts = 0;
    job.maxAttempts = Math.max(1, Number(opts.maxAttempts || job.maxAttempts || 1));
    job.error = null;
    job.finishedAt = null;
    job.runAt = Number.isFinite(opts.now) ? Number(opts.now) : Date.now();
    transitionJob(job, JOB_STATUSES.QUEUED, {}, job.runAt);
    if (job.dedupKey) {
      const existing = this._findByDedup(job.dedupKey);
      if (existing && existing.id !== job.id && (existing.status === JOB_STATUSES.QUEUED || existing.status === JOB_STATUSES.ACTIVE)) {
        throw new Error(`[CronQueue] Cannot replay '${job.id}': dedupKey '${job.dedupKey}' is already active`);
      }
      this._activeDedup.set(job.dedupKey, job.id);
    }
    this._readyHeap.push(job);
    this._schedulePump();
    return job;
  }

  replayAllDead(filterName = null) {
    const entries = this.dlq.list(filterName);
    return entries.map((e) => this.replayDead(e.jobId));
  }

  clearCompleted() {
    let removed = 0;
    for (const [id, job] of this._byId.entries()) {
      if (job.status === JOB_STATUSES.COMPLETED || job.status === JOB_STATUSES.CANCELLED) {
        this._byId.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  get(id) {
    return this._byId.get(id) || null;
  }

  size() {
    return this._readyHeap.size() + this._delayedHeap.size();
  }
}



export function createQueue(opts = {}) {
  return new JobQueue(opts);
}
