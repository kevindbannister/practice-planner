import { test } from "node:test";
import assert from "node:assert/strict";
import { monthWeeks, shiftMonth } from "../src/lib/monthGrid";

test("a month is shown as whole weeks, Monday first", () => {
  const w = monthWeeks("2026-12"); // 1 Dec 2026 is a Tuesday
  assert.equal(w[0][0], "2026-11-30");
  assert.equal(w[0][1], "2026-12-01");
  assert.ok(w.every((x) => x.length === 7));
  assert.equal(w[w.length - 1][6], "2027-01-03");
  assert.equal(w.length, 5);
  const feb = monthWeeks("2027-02"); // 1 Feb 2027 is a Monday, 28 days
  assert.equal(feb[0][0], "2027-02-01"); assert.equal(feb.length, 4);
});

test("months move across years", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
});
