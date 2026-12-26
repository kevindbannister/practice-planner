import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_NUDGE_PREFS, EMPTY_NUDGE_STATE, NudgeSource, answer, buildNudges, forBell, forPopups, quickTimes, readNudgePrefs, readNudgeState, readReminders, tomorrowNine } from "../src/lib/nudges";

const base = (o: Partial<NudgeSource> = {}): NudgeSource => ({
  me: "Kevin", today: "2026-12-10", now: "2026-12-10T10:00",
  jobs: [], tasks: [], clients: [{ Key: "C1", Title: "Acme Ltd", Manager: "Kevin" }, { Key: "C2", Title: "Brown", Manager: "Alex" }],
  stageTemplates: [{ Key: "s1", ServiceKey: "VAT", StageNo: 1, Title: "Prepare return" }, { Key: "s2", ServiceKey: "VAT", StageNo: 2, Title: "Submit return", DefaultWho: "Kevin" }],
  clientStages: [], prefs: DEFAULT_NUDGE_PREFS, state: EMPTY_NUDGE_STATE, reminders: [], ...o,
});
const job = (o: Record<string, unknown> = {}) => ({ Key: "J1", ClientKey: "C1", ServiceKey: "VAT", Title: "VAT return", StageNo: 1, Status: "open", Deadline: "2026-12-13", ...o });

test("a deadline three days away is a nudge with Already done first", () => {
  const n = buildNudges(base({ jobs: [job()] }));
  assert.equal(n.length, 1);
  assert.equal(n[0].key, "due:J1:3"); assert.equal(n[0].type, "dueSoon");
  assert.match(n[0].body, /Due in 3 days/);
  assert.deepEqual(n[0].buttons.map((b) => b.act), ["finish", "snooze"]);
  assert.equal(n[0].buttons[0].label, "Already done");
});
test("each lead time is its own nudge, so it pops up again nearer the day", () => {
  assert.equal(buildNudges(base({ jobs: [job({ Deadline: "2026-12-16" })] }))[0].key, "due:J1:7");
  assert.equal(buildNudges(base({ jobs: [job({ Deadline: "2026-12-11" })] }))[0].key, "due:J1:1");
  assert.equal(buildNudges(base({ jobs: [job({ Deadline: "2027-01-30" })] })).length, 0);
});
test("a missed deadline, a job on hold, a finished job and someone else's job", () => {
  assert.equal(buildNudges(base({ jobs: [job({ Deadline: "2026-12-01" })] }))[0].type, "dueMissed");
  assert.equal(buildNudges(base({ jobs: [job({ Status: "On hold" })] })).length, 0);
  assert.equal(buildNudges(base({ jobs: [job({ Status: "Complete" })] })).length, 0);
  assert.equal(buildNudges(base({ jobs: [job({ ClientKey: "C2" })] })).length, 0);
});
test("a stage handed to me offers to tick that stage", () => {
  const n = buildNudges(base({ jobs: [job({ StageNo: 2, Deadline: "2027-02-01" })] }));
  assert.equal(n.length, 1); assert.equal(n[0].type, "stageMine");
  assert.equal(n[0].buttons[0].act, "stage"); assert.equal(n[0].buttons[0].label, "Submit return done");
});
test("a task due today", () => {
  const n = buildNudges(base({ tasks: [{ Key: "T1", Title: "Call HMRC", Assignee: "kevin", DueDate: "2026-12-10", Status: "Open" }, { Key: "T2", Title: "Later", Assignee: "Kevin", DueDate: "2026-12-12" }] }));
  assert.deepEqual(n.map((x) => x.key), ["task:T1:2026-12-10"]); assert.equal(n[0].buttons[0].act, "task");
});
test("reminders: by date and when a job reaches a stage", () => {
  const reminders = readReminders(JSON.stringify([
    { id: "r1", jobKey: "J1", clientKey: "C1", title: "VAT return", mode: "date", at: "2026-12-10T09:00", note: "Chase figures", created: "x" },
    { id: "r2", jobKey: "J1", clientKey: "C1", title: "VAT return", mode: "date", at: "2026-12-10T15:00", note: "", created: "x" },
    { id: "r3", jobKey: "J1", clientKey: "C1", title: "VAT return", mode: "stage", stageNo: 2, stageName: "Submit return", note: "", created: "x" },
    { id: "r4", jobKey: "J1", clientKey: "C1", title: "VAT return", mode: "date", at: "2026-12-01T09:00", note: "", done: true, created: "x" },
  ]));
  const n = buildNudges(base({ jobs: [job({ Deadline: "2027-03-01", ClientKey: "C2" })], reminders }));
  assert.deepEqual(n.map((x) => x.key), ["rem:r1"]);
  assert.match(n[0].body, /Chase figures/);
  const later = buildNudges(base({ jobs: [job({ Deadline: "2027-03-01", ClientKey: "C2", StageNo: 2 })], reminders }));
  assert.deepEqual(later.filter((x) => x.type === "reminder").map((x) => x.key).sort(), ["rem:r1", "rem:r3"]);
});
test("snoozed until tomorrow 9am, and cleared, are left out; the stored state stays small", () => {
  const src = base({ jobs: [job()] });
  let s = answer(EMPTY_NUDGE_STATE, ["due:J1:3"], "due:J1:3", "snooze", src.today, src.now);
  assert.equal(s.snoozed["due:J1:3"], "2026-12-11T09:00");
  assert.equal(buildNudges({ ...src, state: s }).length, 0);
  assert.equal(buildNudges({ ...src, state: s, today: "2026-12-11", now: "2026-12-11T09:00" }).length, 1);
  s = answer(s, ["due:J1:3"], "due:J1:3", "clear", src.today, src.now);
  assert.equal(buildNudges({ ...src, state: s }).length, 0);
  s = answer({ cleared: { "gone:1": "x" }, snoozed: {} }, [], "due:J1:3", "clear", src.today, src.now);
  assert.deepEqual(Object.keys(s.cleared), ["due:J1:3"]);
});
test("type choices: off in the bell or as a pop-up; reminders always in the bell", () => {
  const p = readNudgePrefs({ types: { dueSoon: { bell: false, pop: true }, reminder: { bell: false, pop: false } }, leads: [14, 1, 1, "x"] });
  assert.deepEqual(p.leads, [14, 1]);
  assert.equal(p.types.reminder.bell, true);
  const n = buildNudges(base({ jobs: [job()], prefs: { ...p, leads: [7, 3, 1] } }));
  assert.equal(forBell(n, p).length, 0); assert.equal(forPopups(n, p).length, 1);
  assert.deepEqual(readNudgeState("nonsense"), EMPTY_NUDGE_STATE);
});
test("quick times", () => {
  assert.equal(tomorrowNine("2026-12-31"), "2027-01-01T09:00");
  const q = quickTimes("2026-12-10", "2026-12-31"); // a Thursday
  assert.deepEqual(q.map((x) => x.at), ["2026-12-11T09:00", "2026-12-13T09:00", "2026-12-14T09:00", "2026-12-24T09:00"]);
  assert.equal(quickTimes("2026-12-10", "2026-12-12").length, 3);
});

import { planNudgePops } from "../src/lib/nudges";
import { DEFAULT_NOTIFY } from "../src/lib/notify";
const P = { ...DEFAULT_NOTIFY, enabled: true, quiet: false, onlyWhenAway: false };
const o = { minutesNow: 600, inFront: false };
test("pop-ups: the first run notes what is there; a new one pops up with its two buttons", () => {
  const first = buildNudges(base({ jobs: [job()] }));
  const r1 = planNudgePops(first, P, { baselined: false, seen: [] }, o);
  assert.equal(r1.pops.length, 0);
  const next = buildNudges(base({ jobs: [job(), job({ Key: "J2", Deadline: "2026-12-11" })] }));
  const r2 = planNudgePops(next, P, r1.state, o);
  assert.equal(r2.pops.length, 1);
  assert.equal(r2.pops[0].nudge, "due:J2:1");
  assert.deepEqual(r2.pops[0].actions, [{ action: "finish", title: "Already done" }, { action: "snooze", title: "Remind me tomorrow" }]);
  assert.equal(r2.pops[0].href, "editor:job:J2");
  assert.equal(planNudgePops(next, P, r2.state, o).pops.length, 0);
});
test("pop-ups: reminders pop up even on the first run; quiet hours wait; no details hides names and buttons", () => {
  const reminders = [{ id: "r1", clientKey: "C1", title: "VAT", mode: "date" as const, at: "2026-12-10T09:00", note: "", created: "x" }];
  const list = buildNudges(base({ reminders }));
  assert.equal(planNudgePops(list, P, { baselined: false, seen: [] }, o).pops.length, 1);
  const quiet = planNudgePops(list, { ...P, quiet: true, quietFrom: "09:00", quietTo: "11:00" }, { baselined: true, seen: [] }, o);
  assert.equal(quiet.pops.length, 0); assert.equal(quiet.state.seen.length, 0);
  const plain = planNudgePops(list, { ...P, details: false }, { baselined: true, seen: [] }, o).pops[0];
  assert.equal(plain.title, "Something needs you"); assert.equal(plain.actions, undefined);
});

import { liveKeys } from "../src/lib/nudges";
test("snoozing one keeps the others snoozed and cleared", () => {
  const src = base({ jobs: [job(), job({ Key: "J2" }), job({ Key: "J3" })] });
  let s = answer(EMPTY_NUDGE_STATE, liveKeys(src), "due:J1:3", "snooze", src.today, src.now);
  s = answer(s, liveKeys({ ...src, state: s }), "due:J2:3", "clear", src.today, src.now);
  s = answer(s, liveKeys({ ...src, state: s }), "due:J3:3", "snooze", src.today, src.now);
  assert.equal(buildNudges({ ...src, state: s }).length, 0);
});
