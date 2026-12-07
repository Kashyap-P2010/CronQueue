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
  if (!Number.isInteger(num)) throw new Error(`[CronQueue] Invalid token '${val}' for ${name}`);
  const normalized = allowSevenAsZero && name === "dayOfWeek" && num === 7 ? 0 : num;
  if (normalized < min || normalized > max) {
    throw new Error(`[CronQueue] Value '${val}' out of bounds [${min}..${max}] for ${name}`);
  }
  return normalized;
}

function addSpan(out, start, end, step, mod = 0) {
  for (let i = start; i <= end; i += step) out.add(mod ? i % mod : i);
}

function parseFieldToken(rawToken, min, max, name) {
  const token = normalizeCronToken(rawToken, name);
  const out = new Set();
  for (const part of token.split(",")) {
    if (!part) throw new Error(`[CronQueue] Empty segment in ${name}`);
    const [base, rawStep, ...extra] = part.split("/");
    if (extra.length > 0) throw new Error(`[CronQueue] Too many '/' steps in '${part}'`);
    const step = rawStep === undefined ? 1 : Number(rawStep);
    if (!Number.isInteger(step) || step <= 0) throw new Error(`[CronQueue] Invalid step '${rawStep}' in '${part}'`);

    if (base === "*") {
      addSpan(out, min, max, step);
    } else if (base.includes("-")) {
      const [rawStart, rawEnd] = base.split("-");
      const start = parseAtom(rawStart, min, max, name);
      if (name === "dayOfWeek" && Number(rawEnd) === 7 && start <= 7) {
        addSpan(out, start, 7, step, 7);
        continue;
      }
      const end = parseAtom(rawEnd, min, max, name);
      if (start > end) throw new Error(`[CronQueue] Invalid range '${part}' for ${name}`);
      addSpan(out, start, end, step);
    } else {
      const start = parseAtom(base, min, max, name);
      addSpan(out, start, rawStep === undefined ? start : max, step);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}


export function parseCron(expr, opts = {}) {
  const parts = expandCronMacro(expr).split(/\s+/);
  const allowSeconds = Boolean(opts.seconds);
  if (parts.length !== 5 && !(allowSeconds && parts.length === 6)) {
    throw new Error(`[CronQueue] Expected ${allowSeconds ? "5 or 6" : "5"} cron fields, got ${parts.length}`);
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
  const MAX_DAYS = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!parsed.domWildcard && parsed.dowWildcard && !parsed.month.some((m) => parsed.dayOfMonth.some((d) => d <= MAX_DAYS[m]))) {
    throw new Error(`[CronQueue] Impossible day-of-month/month combination in '${expr.trim()}'`);
  }
  return parsed;
}


export function describeCron(expr, opts = {}) {
  const spec = typeof expr === "string" ? parseCron(expr, opts) : expr;
  const fmt = (arr, full) => (arr.length === full ? "*" : arr.join(","));
  const spans = [`min=${fmt(spec.minute, 60)}`, `hr=${fmt(spec.hour, 24)}`, `dom=${spec.domWildcard ? "*" : spec.dayOfMonth.join(",")}`, `mon=${fmt(spec.month, 12)}`, `dow=${spec.dowWildcard ? "*" : spec.dayOfWeek.join(",")}`];
  if (spec.hasSeconds) spans.unshift(`sec=${fmt(spec.second, 60)}`);
  return spans.join(" ");
}
