import test from "node:test";
import assert from "node:assert/strict";
import { buildInbox, markInbox, planDay, readInboxState, readSources, taskFromOutside, toPlanner, toTodo, visible } from "../src/lib/inbox";
import { readTask } from "../src/lib/work/model";

const today = "2026-12-10";
const tasks = [
  { Key: "T1", Title: "VAT", AssignedUser: "Kevin", Status: "Open", DueDate: "2026-12-09", ClientKey: "C1", EstimateMinutes: 60 },
  { Key: "T2", Title: "Planned already", AssignedUser: "Kevin", Status: "Open", DueDate: "2026-12-10", PlannedDate: "2026-12-10", EstimateMinutes: 90 },
  { Key: "T3", Title: "Far off", AssignedUser: "Kevin", Status: "Open", DueDate: "2027-02-01" },
  { Key: "T4", Title: "Someone else's", AssignedUser: "Alex", Status: "Open", DueDate: "2026-12-10" },
  { Key: "T5", Title: "Shared with me", AssignedUser: "Alex", People: "Kevin", Status: "Open", DueDate: "2026-12-12" },
  { Key: "T6", Title: "Done", AssignedUser: "Kevin", Status: "Done", DueDate: "2026-12-10" },
  { Key: "T7", Title: "Planned, no time", AssignedUser: "Kevin", Status: "Open", PlannedDate: "2026-12-10" },
].map(readTask);
const nudge = (key: string, type: string, open: { kind: "task" | "job"; key: string } | null) => ({ key, type, title: key, body: "b", clientName: "", open, buttons: [], sortAt: "2026-12-08" }) as never;

test("the inbox: my due-soon unplanned tasks, notices (not repeating a task), and outside items not yet made into tasks", () => {
  const list = buildInbox({ me: "kevin", today, tasks, nudges: [nudge("task:T1:due", "taskDue", { kind: "task", key: "T1" }), nudge("men:CM1", "mention", { kind: "task", key: "T9" })],
    flagged: [{ id: "m1", title: "Can you call?", due: "", at: "2026-12-09T10:00:00Z", link: "https://outlook/m1", from: "Ann", capture: "mail:abc" }, { id: "m2", title: "Done one", due: "", at: "", link: "", capture: "mail:made" }],
    todo: [{ id: "td1", title: "Renew insurance", due: "2026-12-11", at: "", link: "", list: "Tasks" }], planner: [], madeFrom: new Set(["mail:made"]), clientName: (k) => (k === "C1" ? "Acme Ltd" : "") });
  assert.deepEqual(list.map((i) => i.key), ["task:T1", "todo:td1", "task:T5", "flagged:m1", "nz:men:CM1"]);
  assert.equal(list[0].sub, "Acme Ltd · late");
});
test("done and snoozed are hidden; the state forgets things that have gone", () => {
  const items = [{ key: "a" }, { key: "b" }, { key: "c" }] as never[];
  let st = markInbox(readInboxState({}), ["a", "b", "c"], "a", "done", today);
  st = markInbox(st, ["a", "b", "c"], "b", "snooze", today);
  assert.deepEqual(visible(items, st, today).map((i: { key: string }) => i.key), ["c"]);
  assert.deepEqual(visible(items, st, "2026-12-11").map((i: { key: string }) => i.key), ["b", "c"]);
  st = markInbox(st, ["b", "c"], "c", "undo", today);
  assert.deepEqual(st, { done: [], snoozed: { b: "2026-12-11" } });
  assert.deepEqual(readSources({}), { flagged: true, todo: false, planner: false });
});
test("plan my day: today's tasks, their time, and how much over", () => {
  const d = planDay(tasks, "Kevin", today, 1);
  assert.deepEqual(d.items.map((t) => t.key), ["T2", "T7"]);
  assert.equal(d.minutes, 90); assert.equal(d.unknown, 1); assert.equal(d.overBy, 30);
});
test("To Do and Planner: open ones only; a task made from one keeps only the title, date and a link", () => {
  assert.deepEqual(toTodo([{ id: "L", displayName: "Tasks" }], { L: [{ id: "1", title: "A", status: "notStarted", dueDateTime: { dateTime: "2026-12-11T00:00:00" } }, { id: "2", title: "B", status: "completed" }] }).map((x) => [x.id, x.due, x.list]), [["1", "2026-12-11", "Tasks"]]);
  assert.deepEqual(toPlanner([{ id: "p", title: "P", percentComplete: 50 }, { id: "q", percentComplete: 100 }]).map((x) => x.id), ["p"]);
  const row = taskFromOutside({ key: "flagged:m1", source: "flagged", title: "Can you call?", sub: "", due: "", at: "", outside: { id: "m1", title: "Can you call?", due: "", at: "", link: "https://outlook/m1", from: "Ann", capture: "mail:abc" } }, { user: "Kevin", now: "n", key: "T9", today, planToday: true });
  assert.equal(row.CaptureKey, "mail:abc"); assert.equal(row.PlannedDate, today); assert.equal(row.Area, "inbox");
  assert.equal(row.Description, "From Flagged email, Ann.\nhttps://outlook/m1");
});
