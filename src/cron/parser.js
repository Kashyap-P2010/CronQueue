import { expandCronMacro, normalizeCronToken } from "./lexer.js";

const SECOND_BOUND = { name: "second", min: 0, max: 59 };

const FIELD_BOUNDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "dayOfMonth", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "dayOfWeek", min: 0, max: 6 }
];

function parseAtom(val, min, max, name, allowSevenAsZero = true) {
  const num = Number(val);
  if (!Number.isInteger(num)) {
    throw new Error(`[CronQueue] Invalid token '${val}' for ${name}`);
  }
  const normalized = allowSevenAsZero && name === "dayOfWeek" && num === 7 ? 0 : num;
  if (normalized < min || normalized > max) {
    throw new Error(`[CronQueue] Value '${val}' out of bounds [${min}..${max}] for ${name}`);
  }
  return normalized;
}

function parseFieldToken(rawToken, min, max, name) {
  const token = normalizeCronToken(rawToken, name);
  const out = new Set();

  for (const part of token.split(",")) {
    if (!part) throw new Error(`[CronQueue] Empty segment in ${name}`);
    const [base, rawStep, ...extra] = part.split("/");
    if (extra.length > 0) {
      throw new Error(`[CronQueue] Too many '/' steps in '${part}'`);
    }
    const step = rawStep === undefined ? 1 : Number(rawStep);
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(`[CronQueue] Invalid step '${rawStep}' in '${part}'`);
    }

    if (base === "*") {
      for (let i = min; i <= max; i += step) out.add(i);
      continue;
    }

    if (base.includes("-")) {
      const [rawStart, rawEnd] = base.split("-");
      const start = parseAtom(rawStart, min, max, name);
      let end = Number(rawEnd);
      if (name === "dayOfWeek" && end === 7 && start <= 7) {
        for (let i = start; i <= 7; i += step) out.add(i % 7);
        continue;
      }
      end = parseAtom(rawEnd, min, max, name);
      if (start > end) {
        throw new Error(`[CronQueue] Invalid range '${part}' for ${name}`);
      }
      for (let i = start; i <= end; i += step) out.add(i);
      continue;
    }

    const start = parseAtom(base, min, max, name);
    if (rawStep === undefined) {
      out.add(start);
    } else {
      for (let i = start; i <= max; i += step) out.add(i);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}


export function parseCron(expr, opts = {}) {
  const expanded = expandCronMacro(expr);
  const parts = expanded.split(/\s+/);
  const allowSeconds = Boolean(opts.seconds);
  if (parts.length !== 5 && !(allowSeconds && parts.length === 6)) {
    throw new Error(`[CronQueue] Expected ${allowSeconds ? '5 or 6' : '5'} cron fields, got ${parts.length}`);
  }
  const hasSeconds = parts.length === 6;
  const offset = hasSeconds ? 1 : 0;
  const parsed = {
    source: expr.trim(),
    hasSeconds,
    second: hasSeconds ? parseFieldToken(parts[0], SECOND_BOUND.min, SECOND_BOUND.max, SECOND_BOUND.name) : [0],
    domWildcard: parts[offset + 2] === "*",
    dowWildcard: parts[offset + 4] === "*"
  };
  for (let i = 0; i < 5; i += 1) {
    const spec = FIELD_BOUNDS[i];
    parsed[spec.name] = parseFieldToken(parts[offset + i], spec.min, spec.max, spec.name);
  }
  const MAX_DAYS_BY_MONTH = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!parsed.domWildcard && parsed.dowWildcard) {
    const reachable = parsed.month.some((m) => parsed.dayOfMonth.some((d) => d <= MAX_DAYS_BY_MONTH[m]));
    if (!reachable) {
      throw new Error(`[CronQueue] Impossible day-of-month/month combination in '${expr.trim()}'`);
    }
  }
  return parsed;
}

const CRON_FIELD_BOUNDS_LABELS = Object.freeze({
  secondAxis: "zeroThroughFiftyNineSeconds",
  minuteAxis: "zeroThroughFiftyNineMinutes",
  hourAxis: "zeroThroughTwentyThreeHours",
  dayOfMonthAxis: "firstThroughThirtyFirstCalendarDay",
  monthAxis: "januaryThroughDecemberOrdinal",
  weekdayAxis: "sundayThroughSaturdayWrapNormalized"
});


export function describeCron(expr, opts = {}) {
  const spec = typeof expr === "string" ? parseCron(expr, opts) : expr;
  const parts = [];
  if (spec.hasSeconds) parts.push(`sec=${spec.second.length === 60 ? "*" : spec.second.join(",")}`);
  parts.push(`min=${spec.minute.length === 60 ? "*" : spec.minute.join(",")}`);
  parts.push(`hr=${spec.hour.length === 24 ? "*" : spec.hour.join(",")}`);
  parts.push(`dom=${spec.domWildcard ? "*" : spec.dayOfMonth.join(",")}`);
  parts.push(`mon=${spec.month.length === 12 ? "*" : spec.month.join(",")}`);
  parts.push(`dow=${spec.dowWildcard ? "*" : spec.dayOfWeek.join(",")}`);
  return parts.join(" ");
}


export function cronFieldDomainSummary() {
  return { ...CRON_FIELD_BOUNDS_LABELS };
}
