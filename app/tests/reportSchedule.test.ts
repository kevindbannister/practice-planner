import { test } from "node:test";
import assert from "node:assert/strict";
import { dueDate, dueReports, latestPeriod, nextDue, periodName, readSchedules, Schedule } from "../src/lib/reportSchedule";

const s = (o: Partial<Schedule> = {}): Schedule => ({ id: "a", name: "Monthly", template: "b:Monthly report, modern", kind: "month", clients: ["C1"], day: 5, on: true, ...o });

test("the latest period follows the client's year end", () => {
  assert.equal(latestPeriod("month", "2027-01-15", 3), "2026-12");
  assert.equal(latestPeriod("quarter", "2027-01-15", 3), "2026-12"); // quarters end Jun, Sep, Dec, Mar for a March year end
  assert.equal(latestPeriod("quarter", "2027-01-15", 12), "2026-12");
  assert.equal(latestPeriod("quarter", "2027-01-15", 4), "2026-10");
  assert.equal(latestPeriod("year", "2027-01-15", 3), "2026-03");
});

test("due so many working days after the period ends, skipping weekends", () => {
  assert.equal(dueDate("2026-12", 1), "2027-01-01"); // a Friday (bank holidays count as working days)
  assert.equal(dueDate("2026-12", 2), "2027-01-04"); // Monday
  assert.equal(dueDate("2026-12", 5), "2027-01-07");
});

test("a draft is due once its day has come, once per client per period, and never when paused", () => {
  const end = () => 12;
  assert.equal(dueReports(s(), "2027-01-06", end).length, 0);
  const due = dueReports(s({ clients: ["C1", "C2"] }), "2027-01-07", end);
  assert.deepEqual(due.map((r) => [r.clientKey, r.period, r.due]), [["C1", "2026-12", "2027-01-07"], ["C2", "2026-12", "2027-01-07"]]);
  assert.equal(dueReports(s({ made: { C1: "2026-12" } }), "2027-01-20", end).length, 0);
  assert.equal(dueReports(s({ on: false }), "2027-01-20", end).length, 0);
  assert.equal(nextDue(s({ made: { C1: "2026-12" } }), "2027-01-20", end), "2027-02-05");
  assert.equal(periodName("quarter", "2026-12"), "Quarter to December 2026");
});

test("schedules are read from settings, with bad ones left out", () => {
  const rows = [{ Key: "report.schedule.a", Value: JSON.stringify(s()) }, { Key: "report.schedule.b", Value: "{bad" }, { Key: "report.C1.x", Value: "{}" }];
  assert.deepEqual(readSchedules(rows).map((x) => x.id), ["a"]);
});
