import { test } from "node:test";
import assert from "node:assert/strict";
import { readTask } from "../src/lib/work/model";
import {
  DEFAULT_TASK_PREFS, TASK_ROWS, TaskPrefs, clearTaskFilters, taskLanes, readTaskPrefs, readyTaskViews, taskArrangeShort, taskArrangeText, taskChips, taskCsv, taskQuick, taskTotals, taskViewOf,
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
  assert.equal(taskArrangeText("list", p({ compact: true })), "Compact rows, sortable");
  assert.match(taskArrangeText("board", p()), /Columns by status/);
  assert.equal(taskArrangeShort("map", p({ mapGroup: "status" })), "Status · Tasks only");
  const r = readyTaskViews("Tom", p({ withJobs: true }));
  assert.deepEqual(r.map((v) => `${v.name}/${v.view}`), ["My next 7 days/list", "Waiting on clients/list", "Everything by status/board"]);
  assert.equal(r[0].prefs.ex.person, "Tom");
  assert.equal(r[0].prefs.withJobs, true);
  assert.equal(readyTaskViews("", p()).length, 2);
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
