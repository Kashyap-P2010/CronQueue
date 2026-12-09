import test from "node:test";
import assert from "node:assert/strict";
import { parseCron } from "../src/cron/parser.js";


test("parseCron handles wildcards, ranges, and lists", () => {
  const c = parseCron("0,30 9-17 * * 1-5");
  assert.deepEqual(c.minute, [0, 30]);
  assert.equal(c.hour[0], 9);
  assert.equal(c.hour[c.hour.length - 1], 17);
  assert.equal(c.month.length, 12);
  assert.deepEqual(c.dayOfWeek, [1, 2, 3, 4, 5]);
});


test("parseCron rejects malformed expressions and out-of-range fields", () => {
  assert.throws(() => parseCron("* * *"), /Expected 5 cron fields/);
  assert.throws(() => parseCron("61 * * * *"), /out of bounds/);
  assert.throws(() => parseCron("0 17-9 * * *"), /Invalid range/);
});


test("parseCron expands macros, named aliases, and step expressions", () => {
  const daily = parseCron("@daily");
  assert.deepEqual(daily.minute, [0]);
  assert.deepEqual(daily.hour, [0]);

  const biz = parseCron("*/15 9-17/2 * JAN-MAR MON-FRI");
  assert.deepEqual(biz.minute, [0, 15, 30, 45]);
  assert.deepEqual(biz.hour, [9, 11, 13, 15, 17]);
  assert.deepEqual(biz.month, [1, 2, 3]);
  assert.deepEqual(biz.dayOfWeek, [1, 2, 3, 4, 5]);
});


test("dayOfWeek allows 5-7 and rejects zero step cleanly", () => {
  const wknd = parseCron("0 12 * * 5-7");
  assert.deepEqual(wknd.dayOfWeek, [0, 5, 6]);
  assert.deepEqual(parseCron("0 12 * * 7").dayOfWeek, [0]);
  assert.throws(() => parseCron("*/0 * * * *"), /Invalid step/);
  assert.throws(() => parseCron("@hourly_extra"), /Unsupported cron macro/);
});

import { createSchedule } from "../src/cron/schedule.js";


test("CronSchedule finds leap-year Feb 29, nextRuns, and prevRun", () => {
  const leap = createSchedule("0 6 29 2 *");
  const after2023 = new Date("2023-03-01T00:00:00Z");
  const nxt = leap.nextRun(after2023);
  assert.equal(nxt.toISOString(), "2024-02-29T06:00:00.000Z");

  const everyQuarter = createSchedule("*/15 * * * *");
  const list = everyQuarter.nextRuns(3, new Date("2025-01-01T00:01:00Z"));
  assert.deepEqual(
    list.map((d) => d.toISOString()),
    ["2025-01-01T00:15:00.000Z", "2025-01-01T00:30:00.000Z", "2025-01-01T00:45:00.000Z"]
  );
  assert.equal(
    everyQuarter.prevRun(new Date("2025-01-01T00:16:00Z")).toISOString(),
    "2025-01-01T00:15:00.000Z"
  );
});


test("6-field seconds cron and tzOffsetMinutes compute shifted UTC instants", () => {
  const every10s = createSchedule("*/10 * * * * *", { seconds: true });
  const runs = every10s.nextRuns(2, new Date("2025-05-01T12:00:05Z"));
  assert.deepEqual(
    runs.map((d) => d.toISOString()),
    ["2025-05-01T12:00:10.000Z", "2025-05-01T12:00:20.000Z"]
  );

  const istDaily = createSchedule("0 9 * * *", { tzOffsetMinutes: 330 });
  const utc = istDaily.nextRun(new Date("2025-05-01T00:00:00Z"));
  assert.equal(utc.toISOString(), "2025-05-01T03:30:00.000Z");
});


test("impossible calendar combinations throw immediately", () => {
  assert.throws(() => parseCron("0 0 31 2 *"), /Impossible day-of-month/);
  assert.throws(() => parseCron("0 0 31 4,6 *"), /Impossible day-of-month/);
});

import { describeCron } from "../src/index.js";


test("describeCron summarizes canonical schedules cleanly", () => {
  const txt = describeCron("@hourly");
  assert.equal(txt, "min=0 hr=* dom=* mon=* dow=*");
});

import { CalendarWindow } from "../src/cron/calendar.js";


test("CalendarWindow blocks holidays, blackout hours, and adds bounded jitter", () => {
  const cal = new CalendarWindow({
    holidays: ["2025-12-25"],
    blackoutHours: [2, 3],
    allowedWeekdays: [1, 2, 3, 4, 5],
    maxJitterMs: 500
  });
  assert.throws(() => cal.addHoliday("12/25/2025"), /YYYY-MM-DD/);
  assert.equal(cal.isBlocked(new Date("2025-12-25T10:00:00Z")), true);
  assert.equal(cal.isBlocked(new Date("2025-12-24T02:15:00Z")), true);
  assert.equal(cal.isBlocked(new Date("2025-12-24T10:00:00Z")), false);
  assert.equal(cal.applyJitter(1000, () => 0.4), 1200);
});
