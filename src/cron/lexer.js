export const CRON_MACROS = Object.freeze({
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
  "@weekdays": "0 9 * * MON-FRI"
});

const MONTH_ALIASES = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12
};

const DOW_ALIASES = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6
};


export function expandCronMacro(expr) {
  if (!expr || typeof expr !== "string") {
    throw new Error("[CronQueue] Cron expression must be a non-empty string");
  }
  const trimmed = expr.trim();
  if (trimmed.startsWith("@")) {
    const expanded = CRON_MACROS[trimmed.toLowerCase()];
    if (!expanded) {
      throw new Error(`[CronQueue] Unsupported cron macro: '${trimmed}'`);
    }
    return expanded;
  }
  return trimmed;
}


export function normalizeCronToken(raw, fieldName) {
  let out = raw.toUpperCase();
  if (fieldName === "month") {
    for (const [k, v] of Object.entries(MONTH_ALIASES)) {
      out = out.replace(new RegExp(`\\b${k}\\b`, "g"), String(v));
    }
  } else if (fieldName === "dayOfWeek") {
    for (const [k, v] of Object.entries(DOW_ALIASES)) {
      out = out.replace(new RegExp(`\\b${k}\\b`, "g"), String(v));
    }
  }
  return out;
}


export function hasCronMacro(expr) {
  return typeof expr === "string" && expr.trim().startsWith("@");
}


export function listCronMacros() {
  return Object.keys(CRON_MACROS);
}
