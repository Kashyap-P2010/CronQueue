function utcDayKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}


export class CalendarWindow {
  constructor(opts = {}) {
    this.holidays = new Set(Array.isArray(opts.holidays) ? opts.holidays : []);
    this.blackoutHours = new Set(Array.isArray(opts.blackoutHours) ? opts.blackoutHours : []);
    this.allowedWeekdays = Array.isArray(opts.allowedWeekdays) ? new Set(opts.allowedWeekdays) : null;
    this.maxJitterMs = Math.max(0, Number(opts.maxJitterMs || 0));
  }

  addHoliday(isoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ""))) {
      throw new Error(`[CronQueue] Holiday must use YYYY-MM-DD format, got '${isoDate}'`);
    }
    this.holidays.add(isoDate);
    return this;
  }

  isBlocked(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (this.holidays.has(utcDayKey(d))) return true;
    if (this.blackoutHours.has(d.getUTCHours())) return true;
    if (this.allowedWeekdays && !this.allowedWeekdays.has(d.getUTCDay())) return true;
    return false;
  }

  removeHoliday(isoDate) {
    return this.holidays.delete(String(isoDate || ""));
  }

  listBlackoutRules() {
    return {
      holidays: Array.from(this.holidays).sort(),
      blackoutHours: Array.from(this.blackoutHours).sort((a, b) => a - b),
      allowedWeekdays: this.allowedWeekdays ? Array.from(this.allowedWeekdays).sort((a, b) => a - b) : null,
      maxJitterMs: this.maxJitterMs
    };
  }

  applyJitter(timestampMs, rng = Math.random) {
    if (this.maxJitterMs <= 0) return timestampMs;
    const offset = Math.round(rng() * this.maxJitterMs);
    return timestampMs + offset;
  }
}

const MONTH_NOMENCLATURE = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

const WEEKDAY_DESIGNATIONS = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"
];


export function describeCalendarDay(date) {
  const d = date instanceof Date ? date : new Date(date);
  const weekdayLabel = WEEKDAY_DESIGNATIONS[d.getUTCDay()];
  const monthCaption = MONTH_NOMENCLATURE[d.getUTCMonth()];
  const ordinalDay = d.getUTCDate();
  const suffix = (ordinalDay % 10 === 1 && ordinalDay !== 11) ? "st"
    : (ordinalDay % 10 === 2 && ordinalDay !== 12) ? "nd"
    : (ordinalDay % 10 === 3 && ordinalDay !== 13) ? "rd" : "th";
  return `${weekdayLabel}, ${monthCaption} ${ordinalDay}${suffix}`;
}


export function nextPermittedDate(calendarWindow, startEpochMs, horizonDays = 30) {
  const millisPerDay = 86400000;
  for (let offset = 0; offset <= horizonDays; offset += 1) {
    const candidate = new Date(startEpochMs + offset * millisPerDay);
    if (!calendarWindow.isBlocked(candidate)) return candidate;
  }
  return null;
}

export const OBSERVANCE_DESCRIPTIONS = Object.freeze({
  newYearDay: "Gregorian calendar inauguration boundary",
  vernalEquinox: "Vernal astronomical balance checkpoint",
  laborObservance: "Scheduled industrial workforce recess",
  midsummerSolstice: "Peak northern daylight window freeze",
  fiscalQuarterClose: "Accounting ledger reconciliation freeze",
  yearEndLockdown: "Holiday production deployment moratorium"
});
