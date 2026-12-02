import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARD, barBox, boardColumnOf, boardColumns, layoutMindMap, monthGrid, sortTasksBy, tasksByDay, timelineRange, timelineRows } from "../src/lib/work/taskViews.ts";
import { readTask } from "../src/lib/work/model.ts";

const mk = (over: Record<string, unknown>) => readTask({ Key: String(over.Key), Title: String(over.Title || over.Key), ClientKey: "C1", Status: "Open", ...over } as never);

test("board: each status has one column, cancelled has none, and cards are soonest-due first", () => {
  assert.equal(boardColumnOf("Open")?.key, "open");
  assert.equal(boardColumnOf("Requested")?.key, "client");
  assert.equal(boardColumnOf("Complete")?.key, "done");
  assert.equal(boardColumnOf("Cancelled"), undefined);
  assert.deepEqual(BOARD.map((c) => c.move), ["Open", "In progress", "On hold", "Requested", "Done"]);
  const cols = boardColumns([mk({ Key: "a", DueDate: "2026-12-10" }), mk({ Key: "b", DueDate: "2026-12-01" }), mk({ Key: "c" }), mk({ Key: "d", Status: "In progress" }), mk({ Key: "x", Status: "Cancelled" })]);
  assert.deepEqual(cols[0].tasks.map((t) => t.key), ["b", "a", "c"]);
  assert.deepEqual(cols[1].tasks.map((t) => t.key), ["d"]);
  assert.equal(cols.flatMap((c) => c.tasks).length, 4);
});

test("calendar: a month shows six Monday-to-Sunday weeks, and tasks sit on their due dates", () => {
  const g = monthGrid(2026, 12); // 1 Dec 2026 is a Tuesday
  assert.equal(g.length, 42);
  assert.equal(g[0], "2026-11-30");
  assert.equal(g[1], "2026-12-01");
  assert.equal(g[41], "2027-01-10");
  const m = tasksByDay([mk({ Key: "a", DueDate: "2026-12-10" }), mk({ Key: "b", DueDate: "2026-12-10", Status: "Done" }), mk({ Key: "c" })]);
  assert.deepEqual((m.get("2026-12-10") || []).map((t) => t.key), ["a", "b"]); // unfinished first
  assert.equal(m.size, 1);
});

test("timeline: bars run from creation to due date, undated tasks are listed apart, and the range is whole weeks", () => {
  const { rows, undated } = timelineRows([
    mk({ Key: "a", DueDate: "2026-12-20", Created: "2026-12-01T09:00:00Z" }), mk({ Key: "b", DueDate: "2026-12-05" }), mk({ Key: "c" }),
    mk({ Key: "d", DueDate: "2026-12-10", Created: "2026-12-15T09:00:00Z" }), // created after it was due: a one-day marker
  ]);
  assert.deepEqual(rows.map((r) => [r.task.key, r.from, r.to]), [["b", "2026-12-05", "2026-12-05"], ["d", "2026-12-10", "2026-12-10"], ["a", "2026-12-01", "2026-12-20"]]);
  assert.deepEqual(undated.map((t) => t.key), ["c"]);
  const r = timelineRange(rows, "2026-12-02");
  assert.equal(r.start, "2026-11-16"); // a fortnight before, back to Monday
  assert.equal(new Date(`${r.end}T00:00:00Z`).getUTCDay(), 0); // ends on a Sunday
  assert.equal(r.days % 7, 0);
  assert.deepEqual(barBox(rows[2], r.start, r.days), { left: 15, width: 20 });
  assert.deepEqual(barBox(rows[0], r.start, r.days).width, 1);
});

test("table: sorting by each column, either way", () => {
  const l = [mk({ Key: "b", Title: "Beta", Priority: "low", DueDate: "2026-12-09" }), mk({ Key: "a", Title: "Alpha", Priority: "high" }), mk({ Key: "c", Title: "Gamma", Priority: "medium", DueDate: "2026-12-01" })];
  assert.deepEqual(sortTasksBy(l, "title").map((t) => t.key), ["a", "b", "c"]);
  assert.deepEqual(sortTasksBy(l, "priority").map((t) => t.key), ["a", "c", "b"]);
  assert.deepEqual(sortTasksBy(l, "due").map((t) => t.key), ["c", "b", "a"]); // no date last
  assert.deepEqual(sortTasksBy(l, "title", -1).map((t) => t.key), ["c", "b", "a"]);
});

test("mind map: branches share two sides, every leaf has its own row, and subtasks hang off their task", () => {
  const t = [mk({ Key: "t1" }), mk({ Key: "t2" }), mk({ Key: "t3" }), mk({ Key: "s1", ParentTaskKey: "t1" }), mk({ Key: "s2", ParentTaskKey: "t1" })];
  const groups = [{ key: "j1", label: "VAT", tasks: [t[0], t[3], t[4]] }, { key: "j2", label: "Accounts", tasks: [t[1]] }, { key: "j3", label: "No job", tasks: [t[2]] }];
  const m = layoutMindMap("Acme Ltd", groups);
  assert.equal(m.nodes[0].label, "Acme Ltd");
  assert.equal(m.nodes.filter((n) => n.kind === "group").length, 3);
  assert.equal(m.nodes.filter((n) => n.kind === "task").length, 5);
  assert.equal(m.edges.length, 8); // every node but the middle one has a parent
  const depthOf = (key: string) => m.nodes.find((n) => n.id === `t:${key}`)!.depth;
  assert.deepEqual([depthOf("t1"), depthOf("s1")], [2, 3]);
  // the biggest branch (VAT, 2 leaves) takes one side; the others share the other, so the sides are balanced
  const side = (id: string) => m.nodes.find((n) => n.id === id)!.side;
  assert.notEqual(side("g:j1"), side("g:j2"));
  assert.equal(side("g:j2"), side("g:j3"));
  // no two leaves on one side share a row
  for (const s of [-1, 1]) { const ys = m.nodes.filter((n) => n.side === s && n.kind === "task" && !m.edges.some((e) => e.from === n.id)).map((n) => n.y); assert.equal(new Set(ys).size, ys.length); }
  // with no groups the tasks hang straight off the middle
  const flat = layoutMindMap("Acme Ltd", [{ key: "all", label: "", tasks: t }]);
  assert.equal(flat.nodes.filter((n) => n.kind === "group").length, 0);
  assert.equal(flat.nodes.find((n) => n.id === "t:t2")!.depth, 1);
  assert.equal(flat.nodes.find((n) => n.id === "t:s1")!.depth, 2);
});
