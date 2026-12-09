import { CronSchedule } from "./cron/schedule.js";
import { JOB_STATUSES } from "./job.js";


export class CronRegistry {
  constructor(enqueueFn, cancelFn, findDedupFn) {
    this._enqueue = enqueueFn;
    this._cancel = cancelFn;
    this._findByDedup = findDedupFn;
    this._entries = new Map();
  }

  register(name, cronExpr, payload = {}, opts = {}) {
    if (!name || typeof name !== "string") {
      throw new Error("[CronQueue] schedule() requires a non-empty job name");
    }
    const overlap = opts.overlap || "skip";
    if (!["skip", "queue", "replace"].includes(overlap)) {
      throw new Error(`[CronQueue] Invalid overlap policy: '${overlap}'`);
    }
    const sched = new CronSchedule(cronExpr, opts);
    const now = Number.isFinite(opts.now) ? Number(opts.now) : Date.now();
    const entry = {
      name,
      sched,
      payload,
      opts,
      overlap,
      paused: Boolean(opts.paused),
      nextRunAt: sched.nextRun(now).getTime(),
      lastTriggeredAt: null,
      triggerCount: 0
    };
    this._entries.set(name, entry);
    return entry;
  }

  unregister(name) {
    return this._entries.delete(name);
  }

  pauseSchedule(name) {
    const entry = this._entries.get(name);
    if (!entry) return false;
    entry.paused = true;
    return true;
  }

  resumeSchedule(name, now = Date.now()) {
    const entry = this._entries.get(name);
    if (!entry) return false;
    entry.paused = false;
    entry.nextRunAt = entry.sched.nextRun(now).getTime();
    return true;
  }

  // todo persist schedule triggers directly in WAL snapshot metadata
  list() {
    return Array.from(this._entries.values()).map((e) => ({
      name: e.name,
      source: e.sched.spec.source,
      overlap: e.overlap,
      paused: e.paused,
      nextRunAt: e.nextRunAt,
      triggerCount: e.triggerCount
    }));
  }

  tick(now = Date.now(), isHolidayFn = null) {
    const triggered = [];
    for (const entry of this._entries.values()) {
      if (entry.paused || now < entry.nextRunAt) continue;
      if (typeof isHolidayFn === "function" && isHolidayFn(new Date(entry.nextRunAt))) {
        entry.nextRunAt = entry.sched.nextRun(now).getTime();
        continue;
      }

      const key = `cron:${entry.name}`;
      const existing = this._findByDedup(key);
      let shouldEnqueue = true;

      if (existing && (existing.status === JOB_STATUSES.QUEUED || existing.status === JOB_STATUSES.ACTIVE)) {
        if (entry.overlap === "skip") {
          shouldEnqueue = false;
        } else if (entry.overlap === "replace" && existing.status === JOB_STATUSES.QUEUED) {
          this._cancel(existing.id);
        }
      }

      if (shouldEnqueue) {
        const jobOpts = { ...entry.opts, runAt: entry.nextRunAt, now };
        if (entry.overlap !== "queue") jobOpts.dedupKey = key;
        triggered.push(this._enqueue(entry.name, entry.payload, jobOpts));
        entry.lastTriggeredAt = now;
        entry.triggerCount += 1;
      }
      entry.nextRunAt = entry.sched.nextRun(now).getTime();
    }
    return triggered;
  }
}
