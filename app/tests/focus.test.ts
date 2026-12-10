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

import { BOX_PRESETS, applyBoxes, badges, bossesOf, boxesDiffer, boxesOf, defaultBoxes, guessEnergy, leaderboard, levelOf, mmss, readFocus as readF, runningLong, sessionHours, suggestSteps, summaryDue, timerLeft, welcomeBack, nextUp as next2, place as place2, defaultFocus as df2 } from "../src/lib/focus";

test("your own boxes: names and column words change the sort, and saving clears choices and asks for a review", () => {
  const b = defaultBoxes();
  assert.equal(boxesOf(b)[0].label, "Urgent");
  const wins = { ...b, ...JSON.parse(JSON.stringify(BOX_PRESETS[1].boxes)), preset: "wins" };
  assert.equal(boxesOf(wins)[1].label, "Deep work");
  assert.ok(boxesDiffer(b, wins));
  assert.ok(!boxesDiffer(b, { ...b, preset: "x" }), "the preset's name alone isn't a change");
  // custom words win over the built-in guess
  assert.equal(guessEnergy("Accounts review", "job"), "high");
  assert.equal(guessEnergy("Accounts review", "job", { ...b, leftWords: "accounts review, bank" }), "low");
  assert.equal(guessEnergy("Chase records", "task", { ...b, rightWords: "chase records" }), "high");
  const p = { ...df2(), energyByItem: { J1: "low" as const }, energyByType: { "svc:VAT": "high" as const } };
  const after = applyBoxes(p, wins, "2026-12-10T10:00:00Z");
  assert.deepEqual(after.energyByItem, {}); assert.deepEqual(after.energyByType, {}); assert.equal(after.review, true); assert.equal(after.boxes.names.urgent.label, "Quick wins");
  // saved and read back
  const back = readF(JSON.parse(JSON.stringify(after)))!;
  assert.equal(back.boxes.names.creative.label, "Ideas"); assert.equal(back.review, true);
  assert.equal(readF({ boxes: { names: { urgent: { label: "" } } } })!.boxes.names.urgent.label, "Urgent", "a blank name falls back");
});

test("levels, badges and bosses", () => {
  assert.equal(levelOf(0).level, 1); assert.equal(levelOf(99).level, 1); assert.equal(levelOf(100).level, 2); assert.equal(levelOf(100).to, 250);
  assert.equal(levelOf(99999).pct, 100);
  const p = { ...df2(), stats: { ...df2().stats, urgent: 10, done: 3 } };
  const bs = badges(p, "2026-12-10");
  assert.ok(bs.find((b) => b.key === "urgent-10")!.got);
  assert.equal(bs.find((b) => b.key === "done-25")!.progress, "3 of 25");
  const list = bossesOf([
    { key: "J1", title: "Accounts", client: "Acme", clientKey: "C1", due: "2027-01-31", stageNo: 2, stages: ["Records", "Prepare", "Review", "Sign"], hours: 0 },
    { key: "J2", title: "VAT", client: "Acme", clientKey: "C1", due: "2027-01-07", stageNo: 1, stages: ["Records", "Done"], hours: 2 },
    { key: "J3", title: "Big job", client: "Brown", clientKey: "C2", due: "2027-01-10", stageNo: 1, stages: [], hours: 8 },
  ]);
  assert.deepEqual(list.map((b) => b.key), ["J3", "J1"], "small jobs aren't bosses; soonest first");
  assert.equal(list[1].hp, 3); assert.equal(list[1].max, 4); assert.equal(list[1].stage, "Prepare");
});

test("the leaderboard only shows people who joined, with this week's points", () => {
  const mk = (on: boolean, join: boolean, days: Record<string, number>) => ({ ...df2(), on, leaderboard: join, days });
  const rows = leaderboard([
    { user: "a", prefs: mk(true, true, { "2026-12-07": 20, "2026-12-10": 30, "2026-12-04": 99 }) },
    { user: "b", prefs: mk(true, false, { "2026-12-10": 500 }) },
    { user: "c", prefs: mk(true, true, { "2026-12-08": 60 }) },
  ], "2026-12-10");
  assert.deepEqual(rows, [{ user: "c", points: 60 }, { user: "a", points: 50 }]);
});

test("the focus timer, the nudge, welcome back and the day's summary", () => {
  const t = { key: "T1", kind: "task" as const, title: "x", started: "2026-12-10T10:00:00Z", minutes: 25, phase: "focus" as const };
  assert.equal(Math.round(timerLeft(t, new Date("2026-12-10T10:10:00Z"))), 15);
  assert.equal(mmss(1.5), "1:30"); assert.equal(mmss(-3), "0:00");
  assert.equal(sessionHours(t, new Date("2026-12-10T10:30:00Z")), 0.5);
  assert.equal(sessionHours(t, new Date("2026-12-10T14:00:00Z")), round(50 / 60), "a forgotten timer counts at most twice the session");
  assert.ok(runningLong("2026-12-10T08:00:00Z", new Date("2026-12-10T09:31:00Z"), 90));
  assert.ok(!runningLong("2026-12-10T08:00:00Z", new Date("2026-12-10T09:00:00Z"), 90));
  const p = { ...df2(), last: { key: "T1", title: "x", client: "", at: "2026-12-10T09:00:00Z" } };
  const now = new Date("2026-12-10T11:00:00Z");
  assert.ok(welcomeBack(p, now, now.getTime() - 45 * 60000));
  assert.ok(!welcomeBack(p, now, now.getTime() - 5 * 60000));
  assert.ok(!welcomeBack({ ...p, last: { ...p.last, at: "2026-12-09T09:00:00Z" } }, now, now.getTime() - 45 * 60000), "only for something started today");
  assert.ok(summaryDue({ ...df2(), summary: true }, "2026-12-10", "17:00"));
  assert.ok(!summaryDue({ ...df2(), summary: true }, "2026-12-10", "12:00"));
  assert.ok(!summaryDue({ ...df2(), summary: true, summaryDate: "2026-12-10" }, "2026-12-10", "17:00"));
  assert.ok(!summaryDue(df2(), "2026-12-10", "17:00"), "off unless switched on");
});
const round = (h: number) => Math.round(h * 100) / 100;

test("break it down suggests small steps, the job's remaining stages first", () => {
  const s = suggestSteps("Year-end accounts 2026", "Annual accounts", ["Prepare", "Review"]);
  assert.equal(s[0], "Prepare: get it started"); assert.ok(s.some((x) => /bank reconciliation/i.test(x)));
  assert.ok(suggestSteps("Mystery", "").length >= 3);
});

test("your top 3 come first on the Now card", () => {
  const items = [
    { key: "A", kind: "task" as const, title: "A", client: "", clientKey: "", typeKey: "", typeName: "", due: "2026-12-11", flagged: true, blocked: false, mine: true, importance: "normal" },
    { key: "B", kind: "task" as const, title: "B", client: "", clientKey: "", typeKey: "", typeName: "", due: "", flagged: false, blocked: false, mine: true, importance: "normal" },
  ];
  const p = { ...df2(), top3: { date: "2026-12-10", keys: ["B"] } };
  assert.equal(next2(place2(items, p, "2026-12-10"), "medium", p, "2026-12-10")!.key, "B");
  assert.equal(next2(place2(items, df2(), "2026-12-10"), "medium", df2(), "2026-12-10")!.key, "A");
});

import { applyFilters, defaultFilters, filtersOn, readFocus as rf3 } from "../src/lib/focus";
test("filters: jobs or tasks, can't-start-yet and snoozed work, steps, due and client", () => {
  const T = "2026-12-10";
  const mk = (o: Partial<FocusItem>): FocusItem => ({ key: "K", kind: "task", title: "x", client: "", clientKey: "", typeKey: "", typeName: "", due: "", flagged: false, blocked: false, mine: true, importance: "normal", ...o });
  const list = [
    mk({ key: "J1", kind: "job", due: "2026-12-01", clientKey: "C1" }),
    mk({ key: "J2", kind: "job", blocked: true, waitWhy: "With the client", due: "2026-12-14", clientKey: "C2" }),
    mk({ key: "T1", due: "2027-02-01", clientKey: "C1" }),
    mk({ key: "T2", step: true }),
    mk({ key: "T3", due: "2026-12-29" }),
  ];
  const p = { ...defaultFocus(), snoozed: { T3: "2026-12-20" } };
  const keys = (f: Partial<ReturnType<typeof defaultFilters>>) => applyFilters(list, { ...defaultFilters(), ...f }, p, T).map((i) => i.key);
  assert.deepEqual(keys({}), ["J1", "T1", "T2"], "waiting and snoozed are hidden by default");
  assert.deepEqual(keys({ waiting: true, snoozed: true }), ["J1", "J2", "T1", "T2", "T3"]);
  assert.deepEqual(keys({ kinds: "jobs", waiting: true }), ["J1", "J2"]);
  assert.deepEqual(keys({ kinds: "tasks", steps: false }), ["T1"]);
  assert.deepEqual(keys({ due: "overdue" }), ["J1"]);
  assert.deepEqual(keys({ due: "week", waiting: true }), ["J1", "J2"]);
  assert.deepEqual(keys({ due: "nodate" }), ["T2"]);
  assert.deepEqual(keys({ client: "C1" }), ["J1", "T1"]);
  assert.equal(filtersOn(defaultFilters()), 0); assert.equal(filtersOn({ ...defaultFilters(), kinds: "jobs", waiting: true }), 2);
  assert.deepEqual(rf3({ filters: { kinds: "jobs", due: "nope", waiting: true } })!.filters, { ...defaultFilters(), kinds: "jobs", waiting: true });
});
