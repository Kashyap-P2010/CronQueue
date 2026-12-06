const FIELD_BOUNDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "dayOfMonth", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "dayOfWeek", min: 0, max: 6 }
];

function parseFieldToken(token, min, max, name) {
  const out = new Set();
  for (const part of token.split(",")) {
    if (!part) throw new Error(`[CronQueue] Empty segment in ${name}`);
    if (part === "*") {
      for (let i = min; i <= max; i += 1) out.add(i);
      continue;
    }
    if (part.includes("-")) {
      const [rawStart, rawEnd] = part.split("-");
      const start = Number(rawStart);
      const end = Number(rawEnd);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
        throw new Error(`[CronQueue] Invalid range '${part}' for ${name}`);
      }
      for (let i = start; i <= end; i += 1) out.add(i);
      continue;
    }
    const num = Number(part);
    if (!Number.isInteger(num) || num < min || num > max) {
      throw new Error(`[CronQueue] Value '${part}' out of bounds [${min}..${max}] for ${name}`);
    }
    out.add(num);
  }
  return Array.from(out).sort((a, b) => a - b);
}


export function parseCron(expr) {
  if (!expr || typeof expr !== "string") {
    throw new Error("[CronQueue] Cron expression must be a non-empty string");
  }
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error(`[CronQueue] Expected 5 cron fields, got ${parts.length}`);
  }
  const parsed = {};
  for (let i = 0; i < 5; i += 1) {
    const spec = FIELD_BOUNDS[i];
    parsed[spec.name] = parseFieldToken(parts[i], spec.min, spec.max, spec.name);
  }
  return parsed;
}
