import { parseCron } from "./parser.js";

function matchesDateParts(spec, min, hr, dom, mon, dow) {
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
    this.spec = typeof expr === "string" ? parseCron(expr) : expr;
    this.maxSearchMinutes = Math.max(1000, Number(opts.maxSearchMinutes || 60 * 24 * 366 * 4));
  }

  nextRun(fromDate = new Date()) {
    const startMs = fromDate instanceof Date ? fromDate.getTime() : Number(fromDate);
    // Start strictly at the next whole minute boundary
    let curMs = Math.floor(startMs / 60000) * 60000 + 60000;
    const limitMs = curMs + this.maxSearchMinutes * 60000;

    while (curMs <= limitMs) {
      const d = new Date(curMs);
      const mon = d.getUTCMonth() + 1;
      if (!this.spec.month.includes(mon)) {
        const nextMonth = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0, 0);
        curMs = Math.max(curMs + 60000, nextMonth);
        continue;
      }
      const dom = d.getUTCDate();
      const dow = d.getUTCDay();
      const hr = d.getUTCHours();
      const min = d.getUTCMinutes();
      if (matchesDateParts(this.spec, min, hr, dom, mon, dow)) {
        return new Date(curMs);
      }
      curMs += 60000;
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
    let curMs = Math.ceil(startMs / 60000) * 60000 - 60000;
    const minMs = curMs - this.maxSearchMinutes * 60000;

    while (curMs >= minMs) {
      const d = new Date(curMs);
      if (matchesDateParts(
        this.spec,
        d.getUTCMinutes(),
        d.getUTCHours(),
        d.getUTCDate(),
        d.getUTCMonth() + 1,
        d.getUTCDay()
      )) {
        return new Date(curMs);
      }
      curMs -= 60000;
    }
    throw new Error(`[CronQueue] No previous matching run found for '${this.spec.source}'`);
  }
}


export function createSchedule(expr, opts = {}) {
  return new CronSchedule(expr, opts);
}
