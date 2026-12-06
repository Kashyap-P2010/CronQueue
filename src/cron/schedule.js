import { parseCron } from "./parser.js";

function matchesDateParts(spec, sec, min, hr, dom, mon, dow) {
  if (spec.hasSeconds && !spec.second.includes(sec)) return false;
  if (!spec.minute.includes(min)) return false;
  if (!spec.hour.includes(hr)) return false;
  if (!spec.month.includes(mon)) return false;

  const domOk = spec.dayOfMonth.includes(dom);
  const dowOk = spec.dayOfWeek.includes(dow);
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
      const mon = local.getUTCMonth() + 1;
      if (!this.spec.month.includes(mon)) {
        const nextMonthLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1, 0, 0, 0, 0);
        curMs = Math.max(curMs + stepMs, nextMonthLocal - tzMs);
        continue;
      }
      if (matchesDateParts(
        this.spec,
        local.getUTCSeconds(),
        local.getUTCMinutes(),
        local.getUTCHours(),
        local.getUTCDate(),
        mon,
        local.getUTCDay()
      )) {
        return new Date(curMs);
      }
      curMs += stepMs;
    }
    throw new Error(`[CronQueue] No matching run found within search horizon for '${this.spec.source}'`);
  }

  nextRuns(count = 5, fromDate = new Date()) {
    if (!Number.isInteger(count) || count < 0) {
      throw new Error("[CronQueue] count must be a non-negative integer");
    }
    const runs = [];
    let cursor = fromDate;
    for (let i = 0; i < count; i += 1) {
      const nxt = this.nextRun(cursor);
      runs.push(nxt);
      cursor = nxt;
    }
    return runs;
  }

  prevRun(fromDate = new Date()) {
    const startMs = fromDate instanceof Date ? fromDate.getTime() : Number(fromDate);
    const stepMs = this._stepMs();
    const tzMs = this.tzOffsetMinutes * 60000;
    let curMs = Math.ceil(startMs / stepMs) * stepMs - stepMs;

    for (let step = 0; step <= this.maxSteps; step += 1) {
      const local = new Date(curMs + tzMs);
      if (matchesDateParts(
        this.spec,
        local.getUTCSeconds(),
        local.getUTCMinutes(),
        local.getUTCHours(),
        local.getUTCDate(),
        local.getUTCMonth() + 1,
        local.getUTCDay()
      )) {
        return new Date(curMs);
      }
      curMs -= stepMs;
    }
    throw new Error(`[CronQueue] No previous matching run found for '${this.spec.source}'`);
  }
}


export function createSchedule(expr, opts = {}) {
  return new CronSchedule(expr, opts);
}
