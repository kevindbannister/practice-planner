import { test } from "node:test";
import assert from "node:assert/strict";
import { readTask } from "../src/lib/work/model";
import {
  DEFAULT_TASK_PREFS, TaskPrefs, clearTaskFilters, readTaskPrefs, readyTaskViews, taskArrangeShort, taskArrangeText, taskChips, taskCsv, taskQuick, taskTotals, taskViewOf,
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
});

test("saved preferences are read safely", () => {
  assert.deepEqual(readTaskPrefs(null), DEFAULT_TASK_PREFS);
  const r = readTaskPrefs({ show: "waiting", group: "zzz", ex: { q: 3, priority: "high", due: "soon", person: "Tom" }, jobs: false, compact: "yes" });
  assert.equal(r.show, "waiting");
  assert.equal(r.group, "client");
  assert.deepEqual(r.ex, { q: "", client: "", person: "Tom", priority: "high", due: "" });
  assert.equal(r.jobs, false);
  assert.equal(r.compact, false);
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
  assert.equal(taskArrangeText("list", p()), "Grouped by client · with jobs ready to do");
  assert.equal(taskArrangeText("list", p({ compact: true, jobs: false })), "Compact rows, sortable");
  assert.match(taskArrangeText("board", p()), /Columns by status/);
  assert.equal(taskArrangeShort("map", p({ mapGroup: "status", jobs: false })), "Status · Tasks only");
  const r = readyTaskViews("Tom", p({ jobs: false }));
  assert.deepEqual(r.map((v) => `${v.name}/${v.view}`), ["My next 7 days/list", "Waiting on clients/list", "Everything by status/board"]);
  assert.equal(r[0].prefs.ex.person, "Tom");
  assert.equal(r[0].prefs.jobs, false);
  assert.equal(readyTaskViews("", p()).length, 2);
  const csv = taskCsv([task({ Title: "Send VAT figures", DueDate: "2026-12-20", AssignedUser: "Tom", JobKey: "J1" })], () => "Acme Ltd", () => "VAT Q3");
  assert.deepEqual(csv[1], ["Send VAT figures", "Acme Ltd", "Open", "Tom", "", "2026-12-20", "VAT Q3"]);
});
