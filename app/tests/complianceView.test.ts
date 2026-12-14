import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_C_PREFS, boardColumns, cChips, cTotals, complianceCsv, complianceItems, dueText, filterItems, listGroups, quickCounts, readCPrefs,
} from "../src/lib/complianceView";

const today = "2026-12-14";
const ob = (Key: string, x: any = {}): any => ({ Key, Title: `Date ${Key}`, Repeat: "yearly", Status: "active", ...x });
const cl = (Key: string, x: any = {}): any => ({ Key, Title: `Client ${Key}`, Status: "", AMLReview: "2028-01-01", ...x });
const entry = (Key: string, x: any = {}): any => ({ Key, Kind: "sar", Status: "open", Opened: "2026-12-01", Due: "2027-01-01", Owner: "Sam", Summary: `Request ${Key}`, ...x });

const items = complianceItems({
  obligations: [
    ob("pi", { Title: "PI renewal", Due: "2026-12-01", Owner: "Kevin" }), ob("aml", { Due: "2026-12-31", Owner: "Sam" }), ob("train", { Due: "" }),
    ob("policy", { Due: "2027-03-31", Owner: "Kevin" }), ob("old", { Status: "ended", Due: "2026-01-01" }), ob("once", { Status: "done", LastDone: "2026-12-11", Repeat: "none" }),
  ],
  log: [
    entry("b1", { Kind: "breach", Due: "2026-12-16", Reported: "", ClientKey: "C1", Owner: "Kevin" }), entry("s1", { Person: "Alex Morgan" }),
    entry("c1", { Kind: "complaint", Status: "closed", Closed: "2026-12-02" }), entry("c0", { Kind: "complaint", Status: "closed", Closed: "2025-01-02" }),
  ],
  clients: [cl("C1"), cl("C2", { AMLReview: "" }), cl("C3", { AMLReview: "2026-11-20" }), cl("C4", { AMLReview: "2027-01-20" }), cl("X1", { Status: "Archived", CeasedOn: "2020-12-01", AMLReview: "" })],
  assessments: [], onboardings: [], practiceYears: 6, today,
});
const by = (k: string) => items.find((i) => i.key === k)!;

test("every kind of item lands in the right column with the right chip and action", () => {
  assert.deepEqual([by("ob:pi").col, by("ob:pi").chip, by("ob:pi").action?.kind], ["now", "13 days late", "done"]);
  assert.deepEqual([by("ob:aml").col, by("ob:aml").chip], ["month", "Due 31 Dec"]);
  assert.deepEqual([by("ob:train").col, by("ob:train").chip, by("ob:train").action?.label], ["later", "Set a date", "Set a date"]);
  assert.equal(by("ob:policy").col, "later");
  assert.equal(items.some((i) => i.key === "ob:old"), false, "ended dates are left out");
  assert.deepEqual([by("ob:once").col, by("ob:once").chip], ["done", "Done 11 Dec"]);
  assert.deepEqual([by("cl:b1").col, by("cl:b1").ico, by("cl:b1").chip, by("cl:b1").detail], ["now", true, "ICO decision · 2 days left", "Client C1"]);
  assert.deepEqual([by("cl:s1").col, by("cl:s1").detail, by("cl:s1").action?.label], ["month", "Alex Morgan", "Close"]);
  assert.equal(by("cl:c1").col, "done");
  assert.equal(items.some((i) => i.key === "cl:c0"), false, "closed long ago is left out");
  assert.equal(items.some((i) => i.key === "aml:C1"), false, "an AML review well ahead is not an item");
  assert.deepEqual([by("aml:C2").col, by("aml:C2").chip, by("aml:C2").to], ["now", "No assessment", "#/clients/C2/aml"]);
  assert.deepEqual([by("aml:C3").col, by("aml:C3").chip], ["now", "Review 24 days late"]);
  assert.deepEqual([by("aml:C4").col, by("aml:C4").chip], ["month", "Review 20 Jan"]);
  assert.deepEqual([by("ret:X1").col, by("ret:X1").chip, by("ret:X1").action?.label], ["now", "Review due", "Review"]);
  assert.equal(items.some((i) => i.key === "aml:X1"), false, "ceased clients have no AML item");
});

test("filters, quick counts, totals and grouping", () => {
  const p = DEFAULT_C_PREFS;
  assert.equal(filterItems(items, p, "Kevin", today).some((i) => i.col === "done"), false);
  assert.equal(filterItems(items, { ...p, showDone: true }, "Kevin", today).filter((i) => i.col === "done").length, 2);
  assert.deepEqual(quickCounts(items, p, "Kevin", today), { overdue: 5, week: 5, mine: 3, ico: 1 });
  assert.deepEqual(filterItems(items, { ...p, area: "dates" }, "", today).map((i) => i.key).sort(), ["ob:aml", "ob:pi", "ob:policy", "ob:train"]);
  assert.deepEqual(filterItems(items, { ...p, search: "alex" }, "", today).map((i) => i.key), ["cl:s1"]);
  assert.deepEqual(cTotals(items), { now: 5, month: 3, ico: 1, amlGaps: 2, records: 1 });
  const cols = boardColumns(filterItems(items, p, "", today), false);
  assert.deepEqual(cols.map((c) => c.key), ["now", "month", "later"]);
  assert.equal(cols[0].items[0].key, "cl:b1", "an ICO decision comes first");
  assert.deepEqual(listGroups(filterItems(items, p, "", today), "area").map((g) => g.key), ["dates", "requests", "aml", "retention"]);
  assert.deepEqual(cChips({ ...p, quick: "ico", area: "aml" }).map((c) => `${c.label}: ${c.value}`), ["Showing: Breaches", "Area: AML reviews"]);
  assert.deepEqual(readCPrefs({ quick: "nope", group: "when", showDone: true, area: "aml" }), { ...p, group: "when", showDone: true, area: "aml" });
  assert.equal(dueText("2026-12-14", today), "Due today");
  assert.equal(dueText("2027-12-01", today), "Due 1 Dec 2027", "a date a year off shows its year");
  assert.equal(by("aml:C2").detail, "Risk not assessed yet");
  const csv = complianceCsv([by("cl:b1")], (k) => `Name ${k}`);
  assert.deepEqual(csv[1].slice(0, 4), ["Requests and incidents", "Personal data breach", "Request b1", "Name C1"]);
});
