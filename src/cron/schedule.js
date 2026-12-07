import { parseCron } from "./parser.js";

function matchesDateParts(spec, local) {
  if (spec.hasSeconds && !spec.second.includes(local.getUTCSeconds())) return false;
  if (!spec.minute.includes(local.getUTCMinutes()) || !spec.hour.includes(local.getUTCHours())) return false;
  if (!spec.month.includes(local.getUTCMonth() + 1)) return false;
  const domOk = spec.dayOfMonth.includes(local.getUTCDate());
  const dowOk = spec.dayOfWeek.includes(local.getUTCDay());
  if (!spec.domWildcard && !spec.dowWildcard) {
    return domOk || dowOk;
  }
  return domOk && dowOk;
}


export class CronSchedule {
  constructor(expr, opts = {}) {
    this.spec = typeof expr === "string" ? parseCron(expr, opts) : expr;
    this.tzOffsetMinutes = Number(opts.tzOffsetMinutes || 0);
    if (!Number.isFinite(this.tzOffsetMinutes) || Math.abs(this.tzOffsetMinutes) > 840) {
      throw new Error("[CronQueue] tzOffsetMinutes must be within [-840..840]");
    }
    const defaultHorizon = this.spec.hasSeconds ? 60 * 60 * 24 * 35 : 60 * 24 * 366 * 4;
    this.maxSteps = Math.max(1000, Number(opts.maxSteps || defaultHorizon));
  }

  _stepMs() {
    return this.spec.hasSeconds ? 1000 : 60000;
  }

  // todo cache compiled month bitmasks across long calendar horizons
  nextRun(fromDate = new Date()) {
    const startMs = fromDate instanceof Date ? fromDate.getTime() : Number(fromDate);
    const stepMs = this._stepMs();
    const tzMs = this.tzOffsetMinutes * 60000;
    let curMs = Math.floor(startMs / stepMs) * stepMs + stepMs;

    for (let step = 0; step <= this.maxSteps; step += 1) {
      const local = new Date(curMs + tzMs);
      if (!this.spec.month.includes(local.getUTCMonth() + 1)) {
        const nextMonthLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1, 0, 0, 0, 0);
        curMs = Math.max(curMs + stepMs, nextMonthLocal - tzMs);
        continue;
      }
      if (matchesDateParts(this.spec, local)) return new Date(curMs);
      curMs += stepMs;
    }
    throw new Error(`[CronQueue] No matching run found within search horizon for '${this.spec.source}'`);
  }

  nextRuns(count = 5, fromDate = new Date()) {
    if (!Number.isInteger(count) || count < 0) throw new Error("[CronQueue] count must be a non-negative integer");
    const runs = [];
    let cursor = fromDate;
    for (let i = 0; i < count; i += 1) {
      cursor = this.nextRun(cursor);
      runs.push(cursor);
    }
    return runs;
  }

  prevRun(fromDate = new Date()) {
    const startMs = fromDate instanceof Date ? fromDate.getTime() : Number(fromDate);
    const stepMs = this._stepMs();
    const tzMs = this.tzOffsetMinutes * 60000;
    let curMs = Math.ceil(startMs / stepMs) * stepMs - stepMs;
    for (let step = 0; step <= this.maxSteps; step += 1) {
      if (matchesDateParts(this.spec, new Date(curMs + tzMs))) return new Date(curMs);
      curMs -= stepMs;
    }
    throw new Error(`[CronQueue] No previous matching run found for '${this.spec.source}'`);
  }
}


export function createSchedule(expr, opts = {}) {
  return new CronSchedule(expr, opts);
}
