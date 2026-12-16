import { test } from "node:test";
import assert from "node:assert/strict";
import { readTask, WorkTask } from "../src/lib/work/model";
import { defaultFocus, taskQuadrant } from "../src/lib/focus";
import { readDefs } from "../src/lib/customFields";
import {
  DEFAULT_TASK_PREFS, TASK_ROWS, groupPrefill, canDragTo, TaskPrefs, clearTaskFilters, taskLanes, readTaskPrefs, readyTaskViews, taskArrangeShort, taskArrangeText, taskChips, taskCsv, taskQuick, taskTotals, taskViewOf, orderTasks, taskOrderText, withSubtasks, groupTaskList, fixTaskPrefs, taskLanes, taskProgress,
} from "../src/lib/work/taskPage";

const today = "2026-12-14";
const p = (x: Partial<TaskPrefs> = {}): TaskPrefs => ({ ...DEFAULT_TASK_PREFS, ...x });
const task = (o: Record<string, unknown>) => readTask({ Key: "T" + Math.random(), ClientKey: "C1", Status: "Open", ...o });

test("views from the address, with old Table and Mind map links", () => {
  assert.deepEqual(taskViewOf(undefined), { view: "list" });
  assert.deepEqual(taskViewOf("board"), { view: "board" });
  assert.deepEqual(taskViewOf("table"), { view: "list", compact: true });
  assert.deepEqual(taskViewOf("mindmap"), { view: "map" });
  assert.deepEqual(taskViewOf("nonsense"), { view: "list" });
  // the Calendar view is gone (tasks on a calendar are in Plan › Month): an old address falls back to the list
  assert.deepEqual(taskViewOf("calendar"), { view: "list" });
});

test("saved preferences are read safely", () => {
  assert.deepEqual(readTaskPrefs(null), DEFAULT_TASK_PREFS);
  const r = readTaskPrefs({ show: "waiting", group: "zzz", ex: { q: 3, priority: "high", due: "soon", person: "Tom" }, withJobs: true, compact: "yes" });
  assert.equal(r.show, "waiting");
  assert.equal(r.group, "client");
  assert.deepEqual(r.ex, { q: "", client: "", person: "Tom", priority: "high", due: "" });
  assert.equal(r.withJobs, true);
  assert.equal(r.compact, false);
  // jobs are off unless chosen; the old "jobs" setting (on by default) is ignored so everyone starts with tasks only
  assert.equal(DEFAULT_TASK_PREFS.withJobs, false);
  assert.equal(readTaskPrefs({ jobs: true }).withJobs, false);
});

test("quick filters toggle, and say what they give", () => {
  const q = taskQuick(p(), "Tom");
  assert.deepEqual(q.map((x) => x.short), ["My tasks", "Overdue", "7 days", "Waiting"]);
  assert.equal(q[0].next.ex.person, "Tom");
  assert.equal(q[1].next.show, "overdue");
  assert.equal(q[2].next.ex.due, "week");
  const on = taskQuick(p({ show: "overdue", ex: { ...DEFAULT_TASK_PREFS.ex, person: "tom", due: "week" } }), "Tom");
  assert.deepEqual(on.map((x) => x.on), [true, true, true, false]);
  assert.equal(on[0].next.ex.person, "");
  assert.equal(on[1].next.show, "outstanding");
  assert.equal(on[3].next.show, "waiting");
  assert.equal(taskQuick(p(), "").length, 3);
});

test("chips for the filters that are on, and clearing keeps the arrangement", () => {
  const x = p({ show: "waiting", group: "due", ex: { q: " vat ", client: "C1", person: "Tom", priority: "high", due: "overdue" } });
  const c = taskChips(x, (k) => (k === "C1" ? "Acme Ltd" : ""));
  assert.deepEqual(c.map((y) => `${y.label}: ${y.value}`), ["Showing: Waiting", "Search: vat", "Client: Acme Ltd", "Person: Tom", "Priority: High", "Due: Overdue"]);
  assert.equal(c[2].next.ex.client, "");
  assert.equal(c[2].next.ex.person, "Tom");
  const cleared = clearTaskFilters(x);
  assert.equal(cleared.show, "outstanding");
  assert.equal(cleared.group, "due");
  assert.equal(taskChips(cleared, String).length, 0);
});

test("totals: overdue, due in 7 days, high priority and waiting, counting open tasks only", () => {
  const list = [
    task({ DueDate: "2026-12-01", Priority: "High" }),
    task({ DueDate: "2026-12-18" }),
    task({ DueDate: "2027-02-01", Status: "On hold" }),
    task({ DueDate: "2026-12-01", Status: "Done" }),
  ];
  assert.deepEqual(taskTotals(list, today), { count: 4, overdue: 1, week: 1, high: 1, waiting: 1 });
});

test("arrangement wording, ready-made views and export", () => {
  assert.equal(taskArrangeText("list", p()), "Grouped by client");
  assert.equal(taskArrangeText("list", p({ withJobs: true })), "Grouped by client · with jobs ready to start");
  assert.equal(taskArrangeText("list", p({ compact: true })), "Compact rows, sortable, grouped by client");
  assert.equal(taskArrangeText("list", p({ compact: true, group: "none" })), "Compact rows, sortable");
  assert.match(taskArrangeText("board", p()), /Columns by status/);
  assert.equal(taskArrangeShort("map", p({ mapGroup: "status" })), "Status · Tasks only");
  const r = readyTaskViews("Tom", p({ withJobs: true }));
  assert.deepEqual(r.map((v) => `${v.name}/${v.view}`), ["My next 7 days/list", "Waiting on clients/list", "Everything by status/board", "Energy matrix/board"]);
  assert.equal(r[0].prefs.ex.person, "Tom");
  assert.equal(r[0].prefs.withJobs, true);
  assert.equal(readyTaskViews("", p()).length, 3);
  const csv = taskCsv([task({ Title: "Send VAT figures", DueDate: "2026-12-20", AssignedUser: "Tom", JobKey: "J1" })], () => "Acme Ltd", () => "VAT Q3");
  assert.deepEqual(csv[1], ["Send VAT figures", "Acme Ltd", "Open", "Tom", "", "2026-12-20", "VAT Q3"]);
});

test("board rows: by client, then priority; status stays the columns", () => {
  const list = [task({ ClientKey: "C1", Priority: "High" }), task({ ClientKey: "C1" }), task({ ClientKey: "C2", Priority: "High" })];
  const names = { today, clientTitle: (k: string) => (k === "C1" ? "Acme Ltd" : "Brown & Co") };
  const rows = taskLanes(list, p({ lane: "client", sublane: "priority" }), names);
  assert.deepEqual(rows.map((r) => `${r.label}:${r.items.length}`), ["Acme Ltd:2", "Brown & Co:1"]);
  assert.deepEqual(rows[0].subs.map((s) => `${s.label}:${s.items.length}`), ["High:1", "No priority:1"]);
  assert.deepEqual(taskLanes(list, p(), names), []);
  assert.ok(!TASK_ROWS.some(([k]) => k === "status"));
  assert.equal(taskArrangeText("board", p({ lane: "client", sublane: "priority" })), "Columns by status · rows by client, then priority · drag a card to move it");
  assert.equal(taskArrangeText("board", p()), "Columns by status · drag a card to move it");
  // saved choices are checked: status can't be rows, and sub-rows need rows
  assert.equal(readTaskPrefs({ lane: "status" }).lane, "none");
  assert.equal(readTaskPrefs({ sublane: "client" }).sublane, "none");
  assert.equal(readTaskPrefs({ lane: "client", sublane: "client" }).sublane, "none");
  assert.deepEqual([readTaskPrefs({ lane: "client", sublane: "job" }).lane, readTaskPrefs({ lane: "client", sublane: "job" }).sublane], ["client", "job"]);
});

test("tasks in the chosen order, either way, with a second order", () => {
  const ts = [
    task({ Key: "a", Title: "Bank letter", DueDate: "2026-12-20", Priority: "low", Created: "2026-01-03" }),
    task({ Key: "b", Title: "accounts query", DueDate: "2026-12-16", Priority: "high", Created: "2026-01-01" }),
    task({ Key: "c", Title: "Chase payroll", Priority: "high", Created: "2025-12-31" }),
    task({ Key: "d", Title: "Draft letter", DueDate: "2026-12-16", Priority: "medium", Created: "2026-01-04" }),
  ];
  const keys = (l: { key: string }[]) => l.map((t) => t.key);
  assert.deepEqual(keys(orderTasks(ts, "due")), ["b", "d", "a", "c"], "the usual order: due date, then priority");
  assert.deepEqual(keys(orderTasks(ts, "due", "", true)), ["a", "b", "d", "c"], "latest first, undated still last");
  assert.deepEqual(keys(orderTasks(ts, "title")), ["b", "a", "c", "d"], "names ignore case");
  assert.deepEqual(keys(orderTasks(ts, "title", "", true)), ["d", "c", "a", "b"]);
  assert.deepEqual(keys(orderTasks(ts, "priority")), ["b", "c", "d", "a"], "ties go to the due date");
  assert.deepEqual(keys(orderTasks(ts, "priority", "created")), ["c", "b", "d", "a"]);
  assert.deepEqual(keys(orderTasks(ts, "created", "", true)), ["d", "a", "b", "c"]);
});

test("the order is only mentioned when it isn't the usual one", () => {
  assert.equal(taskOrderText(DEFAULT_TASK_PREFS), "");
  assert.equal(taskOrderText(p({ order: "title", desc: true, order2: "priority" })), "ordered by name, z to a, then priority");
  assert.match(taskArrangeText("board", p({ order: "priority" })), /ordered by priority/);
  assert.doesNotMatch(taskArrangeText("timeline", p({ order: "priority" })), /ordered/);
  assert.match(taskArrangeText("list", p({ subtasks: "hidden" })), /subtasks hidden/);
});

test("hiding subtasks leaves the main tasks", () => {
  const ts = [task({ Key: "p" }), task({ Key: "k", ParentTaskKey: "p" }), task({ Key: "o" })];
  assert.deepEqual(withSubtasks(ts, "hidden").map((t) => t.key), ["p", "o"]);
  assert.equal(withSubtasks(ts, "flat").length, 3);
  assert.equal(withSubtasks(ts, "nested").length, 3);
});

test("new task view settings are read safely", () => {
  const bad = readTaskPrefs({ cardSize: "tiny", hideEmpty: 1, order: "x", order2: "due", desc: "y", subtasks: "maybe" });
  assert.deepEqual([bad.cardSize, bad.hideEmpty, bad.order, bad.order2, bad.desc, bad.subtasks], ["comfortable", false, "due", "", false, "nested"]);
  const ok = readTaskPrefs({ cardSize: "compact", hideEmpty: true, order: "title", order2: "priority", desc: true, subtasks: "flat" });
  assert.deepEqual([ok.cardSize, ok.hideEmpty, ok.order, ok.order2, ok.desc, ok.subtasks], ["compact", true, "title", "priority", true, "flat"]);
  assert.equal(readTaskPrefs({ order: "title", order2: "title" }).order2, "", "the second order can't repeat the first");
});

test("tasks grouped, ordered and split into rows by your own fields", () => {
  const defs = readDefs([{ label: "Effort", type: "choice", appliesTo: "task", options: ["Quick", "Long"] }, { label: "Size", type: "number", appliesTo: "task" }]);
  const vals: Record<string, Record<string, string>> = { a: { effort: "Long", size: "3" }, b: { effort: "Quick", size: "8" } };
  const f = { defs, values: (k: string) => vals[k] || {} };
  const ts = [task({ Key: "a", Title: "A" }), task({ Key: "b", Title: "B" }), task({ Key: "c", Title: "C" })];
  assert.deepEqual(groupTaskList(ts, "cf:effort", { today }, f).map((g) => [g.label, g.tasks.map((t) => t.key).join("")]), [["Quick", "b"], ["Long", "a"], ["Effort: not set", "c"]]);
  assert.deepEqual(orderTasks(ts, "cf:size", "", true, f).map((t) => t.key), ["b", "a", "c"]);
  assert.deepEqual(taskLanes(ts, { lane: "cf:effort", sublane: "none" }, { today }, f).map((l) => l.label), ["Quick", "Long", "Effort: not set"]);
  assert.match(taskArrangeText("list", p({ group: "cf:effort", order: "cf:size" }), defs), /Grouped by Effort · ordered by Size/);
  const fixed = fixTaskPrefs(p({ group: "cf:gone", lane: "cf:size", order: "cf:gone", fields: ["size", "gone"] }), defs);
  assert.deepEqual([fixed.group, fixed.lane, fixed.order, fixed.fields], ["client", "none", "due", ["size"]]);
  assert.equal(readTaskPrefs({ lane: "cf:effort" }).lane, "cf:effort");
});

test("a task's progress comes from its subtasks", () => {
  const ts = [task({ Key: "p" }), task({ Key: "k1", ParentTaskKey: "p", Status: "Done" }), task({ Key: "k2", ParentTaskKey: "p" }), task({ Key: "k3", ParentTaskKey: "p", Status: "Cancelled" }), task({ Key: "solo", Status: "Done" }), task({ Key: "open" })];
  const m = taskProgress(ts);
  assert.deepEqual([m.get("p"), m.get("solo"), m.get("open")], [50, 100, 0]);
});

test("the board's columns can be any grouping; rows can't repeat the columns", () => {
  const q = readTaskPrefs({ columns: "priority", lane: "priority" });
  assert.equal(q.columns, "priority");
  assert.equal(q.lane, "none");
  assert.equal(readTaskPrefs({ columns: "nonsense" }).columns, "status");
  assert.equal(readTaskPrefs({}).columns, "status");
  assert.equal(taskArrangeText("board", { ...DEFAULT_TASK_PREFS, columns: "client" }), "Columns by client");
  assert.match(taskArrangeText("board", DEFAULT_TASK_PREFS), /Columns by status · drag a card to move it/);
});

test("a task added at the foot of a group starts in that group", () => {
  const today = "2026-12-16";
  assert.deepEqual(groupPrefill("client", "C1", { today }), { clientKey: "C1" });
  assert.deepEqual(groupPrefill("client", "-", { today }), {});
  assert.deepEqual(groupPrefill("job", "J1", { today, jobClient: () => "C9" }), { jobKey: "J1", clientKey: "C9" });
  assert.deepEqual(groupPrefill("status", "In progress", { today }), { status: "In progress" });
  assert.deepEqual(groupPrefill("priority", "High", { today }), { priority: "high" });
  assert.deepEqual(groupPrefill("priority", "No priority", { today }), { priority: "" });
  assert.deepEqual(groupPrefill("due", "Today", { today }), { due: today });
  assert.deepEqual(groupPrefill("due", "This week", { today }), { due: "2026-12-23" });
  assert.deepEqual(groupPrefill("due", "Overdue", { today }), {});
  assert.deepEqual(groupPrefill("responsible", "Us", { today }), {});
  assert.equal(canDragTo("priority"), true);
  assert.equal(canDragTo("client"), false);
});

test("the energy matrix groups tasks as the Focus page does: how soon by date, routine or thinking by type and name, or your choice", () => {
  const today = "2026-12-16";
  const t = (o: Partial<WorkTask>) => ({ ...readTask({ Key: "k", Title: "t" }), ...o }) as WorkTask;
  const list = [
    t({ key: "a", title: "Chase the bank letter" }), t({ key: "b", title: "Prepare year-end accounts" }),
    t({ key: "c", title: "Chase records", dueDate: today }), t({ key: "d", title: "Review the tax return", dueDate: today }),
  ];
  const groups = groupTaskList(list, "energy", { today });
  assert.deepEqual(groups.map((g) => `${g.key}:${g.tasks.map((x) => x.key).join("")}`), ["urgent:c", "deadline:d", "admin:a", "creative:b"]);
  assert.equal(groups[0].label, "Urgent · quick and needed soon");
  // your own choice wins over the guess, and a flagged (high priority) task counts as needed soon
  const p = { ...defaultFocus(), energyByItem: { a: "high" as const } };
  assert.equal(taskQuadrant(list[0], "", p, today), "creative");
  assert.equal(taskQuadrant({ ...list[0], priority: "high" }, "", p, today), "deadline");
  // put in a "no rush" box by hand: not soon while its date is the same, sorted by date again once the date changes
  const later = { ...defaultFocus(), notSoon: { c: today } };
  assert.equal(taskQuadrant(list[2], "", later, today), "admin");
  assert.equal(taskQuadrant({ ...list[2], dueDate: "2026-12-17" }, "", later, today), "urgent");
  const mine = groupTaskList(list, "energy", { today, quadrant: (x) => taskQuadrant(x, "", p, today) });
  assert.deepEqual(mine.find((g) => g.key === "creative")!.tasks.map((x) => x.key), ["a", "b"]);
  assert.deepEqual(groupPrefill("energy", "urgent", { today }), { focus: { energy: "low", soon: true }, due: today });
  assert.deepEqual(groupPrefill("energy", "creative", { today }), { focus: { energy: "high", soon: false } });
  assert.equal(canDragTo("energy"), true);
  assert.equal(readTaskPrefs({ group: "energy", columns: "energy" }).columns, "energy");
  assert.equal(readTaskPrefs({ columns: "matrix" }).columns, "status");
});
