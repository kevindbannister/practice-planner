import { test } from "node:test";
import assert from "node:assert/strict";
import { focusSection } from "../src/lib/workFocus";

test("with every client showing, no section moves", () => {
  for (const p of [["papers"], ["cosec"], ["cosec", "filings"], ["reporting"]]) assert.equal(focusSection(p, ""), "");
});

test("a section's list of every client is recognised, Co Sec's three tabs included", () => {
  for (const s of ["papers", "tax", "payroll", "reporting", "advisory", "taxplan"]) assert.equal(focusSection([s], "C1"), s);
  for (const p of [["cosec"], ["cosec", "filings"], ["cosec", "companies"]]) assert.equal(focusSection(p, "C1"), "cosec");
});

test("a client's own page, an item, or a page outside the sections stays", () => {
  for (const p of [["papers", "C2"], ["cosec", "filing", "T1"], ["cosec", "company", "C2"], ["payroll", "S1"], ["work"], ["advisory-overview"], ["clients"], ["plan"]]) assert.equal(focusSection(p, "C1"), "", p.join("/"));
});

import { countBySection, crumbOf } from "../src/lib/workFocus";

test("open work is counted in the section it is done in", () => {
  const n = countBySection([{ family: 1, late: true }, { family: 5, late: false }, { family: 2, late: false }, { family: 3, late: true }, { family: 0, late: true }]);
  assert.deepEqual(n, { papers: { open: 2, late: 1 }, tax: { open: 1, late: 0 }, cosec: { open: 1, late: 1 } });
});

test("the trail names the mode, the section and the tab", () => {
  assert.deepEqual(crumbOf(["cosec", "company", "C1", "filings"], "Work"), { mode: "Work", section: "Co Sec", tab: "Filings" });
  assert.deepEqual(crumbOf(["cosec", "company", "C1"], "Work"), { mode: "Work", section: "Co Sec", tab: "Overview" });
  assert.deepEqual(crumbOf(["cosec", "filings"], "Work"), { mode: "Work", section: "Co Sec", tab: "Filings" });
  assert.deepEqual(crumbOf(["payroll"], "Work"), { mode: "Work", section: "Payroll", tab: "" });
  assert.deepEqual(crumbOf(["reporting", "C1"], "Advisory"), { mode: "Advisory", section: "Reporting", tab: "Financials" });
  assert.deepEqual(crumbOf(["work"], "Work"), { mode: "Work", section: "", tab: "" });
});
