import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPreset, bankHolidays, buildYear, calProblems, changedRows, isWorkingDay, jobChanges, nextFromCalendar, payDateFor, readCalendars, rowFor } from "../src/lib/payrollCalendar.ts";

test("England and Wales bank holidays, with substitute days", () => {
  assert.deepEqual([...bankHolidays(2026)].sort(), ["2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28"]);
  assert.deepEqual([...bankHolidays(2027)].sort(), ["2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-27", "2027-12-28"]);
  assert.equal(isWorkingDay("2026-12-25"), false);
  assert.equal(isWorkingDay("2026-12-24"), true);
});

test("the three presets", () => {
  // last working day: weekends and bank holidays are skipped
  assert.equal(payDateFor({ kind: "last-working" }, 2026, 11), "2026-11-30"); // Monday
  assert.equal(payDateFor({ kind: "last-working" }, 2026, 12), "2026-12-31"); // Thursday
  assert.equal(payDateFor({ kind: "last-working" }, 2026, 8), "2026-08-28"); // 31 Aug is the summer bank holiday
  assert.equal(payDateFor({ kind: "last-working" }, 2026, 1), "2026-01-30"); // 31 Jan is a Saturday
  // last Friday: December 2026's last Friday is Christmas Day, so it moves back a working day
  assert.equal(payDateFor({ kind: "last-friday" }, 2026, 11), "2026-11-27");
  assert.equal(payDateFor({ kind: "last-friday" }, 2026, 12), "2026-12-24");
  assert.equal(payDateFor({ kind: "last-friday" }, 2026, 4), "2026-04-24");
  // a set date: a weekend moves to the working day before, or after if chosen; a short month uses its last day
  assert.equal(payDateFor({ kind: "date", day: 28 }, 2026, 11), "2026-11-27"); // Saturday
  assert.equal(payDateFor({ kind: "date", day: 28, move: "after" }, 2026, 11), "2026-11-30");
  assert.equal(payDateFor({ kind: "date", day: 31 }, 2027, 2), "2027-02-26"); // 28 Feb 2027 is a Sunday
  assert.equal(payDateFor({ kind: "date", day: 25 }, 2026, 12), "2026-12-24");
});

test("a year is twelve calendar months from April, each with its pay date", () => {
  const rows = buildYear(2026, { kind: "last-working" });
  assert.equal(rows.length, 12);
  assert.deepEqual([rows[0].from, rows[0].to, rows[0].pay], ["2026-04-01", "2026-04-30", "2026-04-30"]);
  assert.deepEqual([rows[8].from, rows[8].to, rows[8].pay], ["2026-12-01", "2026-12-31", "2026-12-31"]);
  assert.deepEqual([rows[11].from, rows[11].to, rows[11].pay], ["2027-03-01", "2027-03-31", "2027-03-31"]);
});

test("a changed December is kept when another preset is chosen, and shows as changed", () => {
  const rows = buildYear(2026, { kind: "last-working" });
  rows[8] = { ...rows[8], pay: "2026-12-18" }; // brought forward for Christmas
  const cal = { preset: { kind: "last-working" as const }, rows };
  assert.deepEqual(changedRows(2026, cal).map((c, i) => (c ? i + 1 : 0)).filter(Boolean), [9]);
  const friday = applyPreset(2026, { kind: "last-friday" }, cal, true);
  assert.equal(friday[8].pay, "2026-12-18"); // kept
  assert.equal(friday[9].pay, "2027-01-29"); // January now follows the new preset
  const all = applyPreset(2026, { kind: "last-friday" }, cal, false);
  assert.equal(all[8].pay, "2026-12-24"); // replaced
});

test("saved calendars are checked", () => {
  const c = readCalendars({ "2026": { preset: { kind: "date", day: 99, move: "after" }, rows: [{ from: "2026-04-01", to: "2026-04-30", pay: "2026-04-27" }, { pay: "nonsense" }] }, bad: {}, "2025": 5 });
  assert.deepEqual(Object.keys(c), ["2026"]);
  assert.deepEqual(c["2026"].preset, { kind: "date", day: 31, move: "after" });
  assert.equal(c["2026"].rows.length, 12);
  assert.equal(c["2026"].rows[0].pay, "2026-04-27");
  assert.equal(c["2026"].rows[1].pay, buildYear(2026, c["2026"].preset)[1].pay); // nonsense falls back to the preset
  assert.deepEqual(calProblems({ preset: { kind: "last-working" }, rows: [{ n: 1, from: "2026-04-10", to: "2026-04-05", pay: "2026-04-30" }] }), ["Month 1: the period ends before it starts."]);
});

test("the next payroll job takes its dates from the calendar, and open jobs can be brought into line", () => {
  const rows = buildYear(2026, { kind: "last-working" });
  rows[8] = { ...rows[8], pay: "2026-12-18" };
  const cals = { "2026": { preset: { kind: "last-working" as const }, rows } };
  assert.deepEqual(nextFromCalendar(cals, "2026-11-30"), { PeriodEnd: "2026-12-31", Deadline: "2026-12-18" });
  assert.deepEqual(nextFromCalendar(cals, "2027-03-31"), undefined);
  assert.equal(rowFor(cals, "2026-12-31")?.pay, "2026-12-18");
  const jobs = [
    { Key: "a", ServiceKey: "PAYROLL", PeriodEnd: "2026-12-31", Deadline: "2026-12-31" },
    { Key: "b", ServiceKey: "PAYROLL", PeriodEnd: "2026-11-30", Deadline: "2026-11-30" }, // already right
    { Key: "c", ServiceKey: "VAT", PeriodEnd: "2026-12-31", Deadline: "2027-01-31" },
  ];
  const ch = jobChanges(cals, jobs);
  assert.deepEqual(ch.map((c) => c.job.Key), ["a"]);
  assert.deepEqual(ch[0].patch, { PeriodEnd: "2026-12-31", Deadline: "2026-12-18", DeadlineSource: "Payroll calendar" });
});
