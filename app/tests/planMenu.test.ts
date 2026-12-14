import { test } from "node:test";
import assert from "node:assert/strict";
import { firstFreeDay, quickCounts, quickMatch, readQuick, trayTotal } from "../src/lib/work/planMenu";

const today = "2026-12-14";
const week = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];

test("quick filters: late, due this week, everything", () => {
  const list = [{ deadline: "2026-12-07" }, { deadline: "2026-12-18T00:00:00Z" }, { deadline: "2026-12-31" }, {}];
  assert.deepEqual(quickCounts(list, today, "2026-12-18"), { all: 4, late: 1, week: 2 });
  assert.equal(quickMatch({}, "late", today, "2026-12-18"), false);
  assert.equal(quickMatch({ deadline: "2026-12-14" }, "late", today, "2026-12-18"), false); // due today isn't late yet
  assert.equal(readQuick("week"), "week");
  assert.equal(readQuick("bogus"), "all");
});

test("Plan › finds the first day from today with room", () => {
  const load: Record<string, number> = { "2026-12-14": 7, "2026-12-15": 4, "2026-12-16": 0 };
  const l = (d: string) => load[d] || 0;
  assert.equal(firstFreeDay(week, today, 3, l, () => 7.5), "2026-12-15");
  assert.equal(firstFreeDay(week, today, 0.5, l, () => 7.5), "2026-12-14");
  // only from today on
  assert.equal(firstFreeDay(week, "2026-12-16", 1, l, () => 7.5), "2026-12-16");
  // the fill share keeps a day from being packed to the brim
  assert.equal(firstFreeDay(week, today, 3, l, () => 7.5, 0.5), "2026-12-16");
});

test("Plan › with no room anywhere picks the emptiest day, and nothing for a past week", () => {
  const l = (d: string) => (d === "2026-12-17" ? 5 : 7);
  assert.equal(firstFreeDay(week, today, 4, l, () => 7.5), "2026-12-17");
  assert.equal(firstFreeDay(week, "2026-12-21", 1, l, () => 7.5), undefined);
});

test("tray total", () => {
  assert.equal(trayTotal(1, "3h"), "1 item · 3h");
  assert.equal(trayTotal(6, ""), "6 items");
});
