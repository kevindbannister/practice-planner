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
