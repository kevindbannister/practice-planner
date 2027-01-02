import { test } from "node:test";
import assert from "node:assert/strict";
import { countShows, listHref, papersShows, payrollShows, taxShows, TAX_SHOW } from "../src/lib/workPanels";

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
