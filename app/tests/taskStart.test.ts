import { test } from "node:test";
import assert from "node:assert/strict";
import { changeTask } from "../src/lib/work/tasks";
import { readTask } from "../src/lib/work/model";
import { timelineRows } from "../src/lib/work/taskViews";

const ctx = { user: "Demo", now: "2026-12-21T09:00:00Z" };
const row = { Key: "T1", Title: "Prepare pack", Status: "Open", DueDate: "2027-01-20", Created: "2026-12-01", Version: 1 };

test("a task can have a start date, but not one after it's due", () => {
  const ok = changeTask([row], "T1", { start: "2027-01-05" }, ctx);
  assert.ok(!("error" in ok && ok.error)); assert.equal((ok as { patch: Record<string, unknown> }).patch.StartDate, "2027-01-05");
  const bad = changeTask([row], "T1", { start: "2027-02-01" }, ctx);
  assert.equal((bad as { error: string }).error, "A task can't start after it's due.");
  const cleared = changeTask([{ ...row, StartDate: "2027-01-05" }], "T1", { start: null }, ctx);
  assert.equal((cleared as { patch: Record<string, unknown> }).patch.StartDate, "");
});

test("the timeline bar starts on the start date when there is one", () => {
  const t = readTask({ ...row, StartDate: "2027-01-05" });
  assert.equal(t.startDate, "2027-01-05");
  assert.equal(timelineRows([t]).rows[0].from, "2027-01-05");
  assert.equal(timelineRows([readTask(row)]).rows[0].from, "2026-12-01");
});
