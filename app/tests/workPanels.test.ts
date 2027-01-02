import { test } from "node:test";
import assert from "node:assert/strict";
import { FREEDOM_SHOW, TAXPLAN_SHOW, freedomShows, taxPlanShows, countShows, listHref, papersShows, payrollShows, taxShows, TAX_SHOW } from "../src/lib/workPanels";

test("a list's address carries only the filters that are set", () => {
  assert.equal(listHref("tax", { year: 2025, show: "" }), "#/tax?year=2025");
  assert.equal(listHref("papers", {}), "#/papers");
});

test("tax returns are counted by where they have got to", () => {
  const rows = [{}, { state: "draft" }, { state: "final" }, { state: "submitted", late: true }];
  assert.deepEqual(countShows(rows, TAX_SHOW, taxShows), { "not-started": 1, "in-progress": 1, ready: 1, submitted: 1, overdue: 1 });
  assert.equal(taxShows({ state: "draft" }, ""), true);
});

test("working papers: not started needs a year end; one without a year end is its own filter", () => {
  assert.equal(papersShows({ done: 0, total: 28, yearEnd: "10-31" }, "not-started"), true);
  assert.equal(papersShows({ done: 0, total: 28 }, "not-started"), false);
  assert.equal(papersShows({ done: 0, total: 28 }, "no-year-end"), true);
  assert.equal(papersShows({ done: 5, total: 28, yearEnd: "10-31" }, "in-progress"), true);
  assert.equal(papersShows({ done: 28, total: 28, yearEnd: "10-31" }, "finished"), true);
});

test("payrolls", () => {
  assert.equal(payrollShows({ bad: 1, waiting: 0, anyPayday: true }, "problems"), true);
  assert.equal(payrollShows({ bad: 0, waiting: 0, anyPayday: false }, "no-paydays"), true);
});

test("tax plans: not started, draft or agreed", () => {
  assert.deepEqual(countShows([{}, { status: "draft" }, { status: "agreed" }], TAXPLAN_SHOW, taxPlanShows), { "not-started": 1, draft: 1, agreed: 1 });
});

test("Freedom Plans: short, there, not filled in, and not looked at for six months", () => {
  const rows = [{ need: 100, shortLevers: 20, updated: "2026-12-01" }, { need: 100, shortLevers: -5, updated: "2026-06-30" }, { need: 0, shortLevers: 0 }];
  assert.deepEqual(countShows(rows, FREEDOM_SHOW, (r, s) => freedomShows(r, s, "2027-01-02")), { short: 1, there: 1, "not-filled": 1, stale: 2 });
  assert.equal(freedomShows({ need: 1, shortLevers: 0, updated: "2026-07-03" }, "stale", "2027-01-02"), false);
});
