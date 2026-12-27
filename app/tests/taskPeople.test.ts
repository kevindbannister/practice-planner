import test from "node:test";
import assert from "node:assert/strict";
import { isOnTask, names, readTask } from "../src/lib/work/model";
import { applyExtra, NO_EXTRA } from "../src/lib/work/taskFilters";
import { buildNudges, DEFAULT_NUDGE_PREFS, EMPTY_NUDGE_STATE } from "../src/lib/nudges";

test("names: split on ;, trimmed, no repeats in any case", () => {
  assert.deepEqual(names(" Alex ; pat;ALEX;; Pat "), ["Alex", "pat"]);
  assert.deepEqual(names(undefined), []);
});
test("a task's people count as on it, and My tasks finds them", () => {
  const t = readTask({ Key: "T1", Title: "Payroll", AssignedUser: "Kevin", People: "Alex; Pat", Watchers: "Sam", Status: "Open" });
  assert.deepEqual([t.people, t.watchers], [["Alex", "Pat"], ["Sam"]]);
  assert.ok(isOnTask(t, "alex") && isOnTask(t, "Kevin") && !isOnTask(t, "Sam"));
  const other = readTask({ Key: "T2", Title: "VAT", AssignedUser: "Kevin", Status: "Open" });
  assert.deepEqual(applyExtra([t, other], { ...NO_EXTRA, person: "Alex" }, "2026-12-10", () => "").map((x) => x.key), ["T1"]);
});
test("a task I watch: someone else's changes and comments become one nudge, my own don't", () => {
  const base = { me: "Kevin", today: "2026-12-10", now: "2026-12-10T12:00", jobs: [], clients: [{ Key: "C1", Title: "Acme Ltd" }], stageTemplates: [], clientStages: [], prefs: DEFAULT_NUDGE_PREFS, state: EMPTY_NUDGE_STATE, reminders: [] };
  const tasks = [{ Key: "T1", Title: "Payroll query", ClientKey: "C1", AssignedUser: "Alex", Watchers: "Kevin", Status: "Open" }, { Key: "T2", Title: "Mine", AssignedUser: "Kevin", Watchers: "Kevin", Status: "Open" }];
  const taskEvents = [
    { Key: "E1", TaskKey: "T1", EventType: "status", Before: "Open", After: "Waiting", Created: "2026-12-09T10:00:00Z", CreatedBy: "Alex" },
    { Key: "E2", TaskKey: "T1", EventType: "owner", Before: "Alex", After: "Pat", Created: "2026-12-09T11:00:00Z", CreatedBy: "Pat" },
    { Key: "E3", TaskKey: "T1", EventType: "status", Before: "Waiting", After: "Open", Created: "2026-12-09T12:00:00Z", CreatedBy: "Kevin" },
    { Key: "E0", TaskKey: "T1", EventType: "status", Before: "", After: "Open", Created: "2026-11-01T12:00:00Z", CreatedBy: "Alex" },
    { Key: "E4", TaskKey: "T2", EventType: "status", Before: "Open", After: "Done", Created: "2026-12-09T12:00:00Z", CreatedBy: "Alex" },
  ];
  const n = buildNudges({ ...base, tasks, taskEvents } as never).filter((x) => x.type === "watch");
  assert.equal(n.length, 1, "only the task someone else owns");
  assert.equal(n[0].key, "watch:T1:E2");
  assert.equal(n[0].title, "Acme Ltd: Payroll query");
  assert.equal(n[0].body, "Pat: owner Alex → Pat (and 1 more change).");
  assert.deepEqual(n[0].buttons.map((b) => b.act), ["clear", "open"]);
  // a comment from someone else that I haven't seen counts too, and is newest
  const comments = [{ Key: "CM9", Kind: "task", EntityKey: "T1", Body: "done the P32", Created: "2026-12-10T09:00:00Z", CreatedBy: "Pat", SeenBy: '["Pat"]' }];
  const m = buildNudges({ ...base, tasks, taskEvents, comments } as never).filter((x) => x.type === "watch");
  assert.equal(m[0].body, "Pat: commented (and 2 more changes).");
});
