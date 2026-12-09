import test from "node:test";
import assert from "node:assert/strict";
import { FocusItem, award, defaultFocus, donePoints, dueText, energyOf, guessEnergy, matrix, mergeFocus, nextUp, nextWorkingDay, place, readFocus, snooze, streak, tidySnoozes, workingDaysUntil } from "../src/lib/focus";

const TODAY = "2026-12-09"; // a Wednesday
const item = (o: Partial<FocusItem>): FocusItem => ({ key: "K", kind: "task", title: "Thing", client: "", clientKey: "", typeKey: "", typeName: "", due: "", flagged: false, blocked: false, mine: true, importance: "normal", ...o });

test("working days skip weekends, and say how far off a date is in plain words", () => {
  assert.equal(workingDaysUntil(TODAY, TODAY), 0);
  assert.equal(workingDaysUntil(TODAY, "2026-12-11"), 2); // Friday
  assert.equal(workingDaysUntil(TODAY, "2026-12-14"), 3); // next Monday, the weekend not counted
  assert.equal(workingDaysUntil(TODAY, "2026-12-07"), -2);
  assert.equal(dueText(TODAY, "2026-12-14"), "3 working days");
  assert.equal(dueText(TODAY, "2026-12-08"), "1 working day overdue");
  assert.equal(dueText(TODAY, TODAY), "Due today");
  assert.equal(dueText(TODAY, ""), "No date");
  assert.equal(nextWorkingDay("2026-12-11"), "2026-12-14");
});

test("energy is guessed from the type of work, routine words first, and a person's choice wins", () => {
  assert.equal(guessEnergy("Annual accounts", "job"), "high");
  assert.equal(guessEnergy("Chase records for accounts", "task"), "low");
  assert.equal(guessEnergy("Payroll", "job"), "low");
  assert.equal(guessEnergy("Tax planning meeting", "task"), "high");
  assert.equal(guessEnergy("Tax calculation", "job"), "high", "calculation isn't 'call'");
  assert.equal(guessEnergy("Something odd", "job"), "high");
  assert.equal(guessEnergy("Something odd", "task"), "low");
  const p = { ...defaultFocus(), energyByType: { "svc:PAY": "high" as const }, energyByItem: { J2: "low" as const } };
  assert.equal(energyOf(item({ key: "J1", kind: "job", typeKey: "svc:PAY", typeName: "Payroll" }), p), "high");
  assert.equal(energyOf(item({ key: "J2", kind: "job", typeKey: "svc:PAY", typeName: "Payroll" }), p), "low");
});

test("the four boxes come from how soon (dates, flags) and the energy, most pressing first", () => {
  const p = defaultFocus();
  const placed = place([
    item({ key: "a", title: "Chase bank statements", due: "2026-12-10" }),
    item({ key: "b", kind: "job", title: "Accounts", typeName: "Annual accounts", due: "2026-12-15" }),
    item({ key: "c", title: "Update records", due: "2027-03-01" }),
    item({ key: "d", kind: "job", title: "Advisory", typeName: "Advisory review" }),
    item({ key: "e", title: "Send letter", flagged: true }),
    item({ key: "f", title: "Email client", due: "2026-12-01" }),
  ], p, TODAY);
  const m = matrix(placed);
  assert.deepEqual(m.urgent.map((x) => x.key), ["f", "e", "a"], "overdue, then flagged, then by date");
  assert.deepEqual(m.deadline.map((x) => x.key), ["b"]);
  assert.deepEqual(m.admin.map((x) => x.key), ["c"]);
  assert.deepEqual(m.creative.map((x) => x.key), ["d"]);
});

test("Now picks from the box that suits your energy, leaving out blocked, snoozed and skipped work", () => {
  const p0 = defaultFocus();
  const placed = place([
    item({ key: "u", title: "Chase", due: "2026-12-10" }),
    item({ key: "d", kind: "job", title: "Accounts", typeName: "accounts", due: "2026-12-11" }),
    item({ key: "x", kind: "job", title: "Accounts 2", typeName: "accounts", due: "2026-12-09", blocked: true }),
  ], p0, TODAY);
  assert.equal(nextUp(placed, "low", p0, TODAY)?.key, "u");
  assert.equal(nextUp(placed, "high", p0, TODAY)?.key, "d");
  assert.equal(nextUp(placed, "high", p0, TODAY, new Set(["d"]))?.key, "u");
  const p1 = snooze(p0, "u", "2026-12-10", "t");
  assert.equal(nextUp(placed, "low", p1, TODAY)?.key, "d");
  assert.equal(nextUp(placed, "low", p1, "2026-12-10")?.key, "u", "back once the snooze runs out");
  assert.deepEqual(tidySnoozes(p1, "2026-12-10").snoozed, {});
});

test("points are given once per event, with bonuses for urgent work and things put off twice", () => {
  let p = defaultFocus();
  const a = award(p, "done:T1", 10, TODAY, "t1"); p = a.prefs;
  assert.equal(a.gained, 10);
  const again = award(p, "done:T1", 10, TODAY, "t2");
  assert.equal(again.gained, 0); assert.equal(again.prefs, p);
  assert.equal(p.days[TODAY], 10);
  assert.equal(donePoints({ key: "T2", kind: "task", quadrant: "urgent" }, p), 15);
  p = snooze(snooze(p, "T3", "2026-12-10", "t"), "T3", "2026-12-11", "t");
  assert.equal(donePoints({ key: "T3", kind: "task", quadrant: "admin" }, p), 15);
});

test("streaks forgive a missed day, and today counts once the target is met", () => {
  const p = { ...defaultFocus(), target: 20, days: { "2026-12-02": 25, "2026-12-03": 5, "2026-12-04": 30, "2026-12-07": 20, "2026-12-08": 40 } };
  const s = streak(p, TODAY);
  assert.deepEqual(s.days.map((d) => d.date), ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"]);
  assert.equal(s.hit, 4);
  const s2 = streak({ ...p, days: { ...p.days, [TODAY]: 20 } }, TODAY);
  assert.equal(s2.days[4].date, TODAY); assert.equal(s2.hit, 4);
});

test("two devices' copies merge: settings from the later one, points from both", () => {
  const a = { ...defaultFocus(), on: true, updated: "2026-12-09T10:00", target: 40, days: { [TODAY]: 15 }, awarded: ["x"] };
  const b = { ...defaultFocus(), on: true, updated: "2026-12-09T11:00", target: 60, days: { [TODAY]: 10, "2026-12-08": 30 }, awarded: ["y"] };
  const m = mergeFocus(a, b);
  assert.equal(m.target, 60);
  assert.deepEqual(m.days, { "2026-12-08": 30, [TODAY]: 15 });
  assert.deepEqual(m.awarded.sort(), ["x", "y"]);
});

test("a saved copy is checked, and odd values fall back to the defaults", () => {
  const p = readFocus({ on: true, soonDays: 999, target: "abc", energyByItem: { a: "low", b: "loud" }, days: { "2026-12-09": 12, nope: 3 }, snoozed: { a: "tomorrow", b: "2026-12-10" } })!;
  assert.equal(p.on, true); assert.equal(p.soonDays, 40); assert.equal(p.target, 50);
  assert.deepEqual(p.energyByItem, { a: "low" }); assert.deepEqual(p.days, { "2026-12-09": 12 }); assert.deepEqual(p.snoozed, { b: "2026-12-10" });
  assert.equal(readFocus("x"), undefined);
});
