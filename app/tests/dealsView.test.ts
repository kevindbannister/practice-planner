import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DEAL_PREFS, dealChips, dealLine, dealTotals, dealsCsv, filterDeals, followText, groupDeals, quickCounts, readDealPrefs, sortDeals } from "../src/lib/dealsView";
import { DEFAULT_STAGES, Opp } from "../src/lib/sales";

const today = "2026-12-14";
const o = (Key: string, x: Partial<Opp> = {}): Opp => ({ Key, Title: `Deal ${Key}`, Stage: "new", ...x } as Opp);
const name = (x: Opp) => (x.ClientKey ? "Acme Ltd" : x.LeadKey ? "Bright Bakes" : "");
const lines = [
  o("a", { ClientKey: "C1", Stage: "qualified", Value: 1200, Owner: "Kevin", FollowUp: "2026-12-10", StageSince: "2026-12-01", Order: 2 }),
  o("b", { LeadKey: "L1", Stage: "qualified", Value: 3000, Owner: "Sam", FollowUp: "2026-12-17", Order: 1 }),
  o("c", { LeadKey: "L1", Stage: "sent", Value: 500, FollowUp: "2027-01-20" }),
  o("d", { LeadKey: "L1", Stage: "new" }),
  o("w", { ClientKey: "C1", Stage: "accepted", Outcome: "won", Value: 900 }),
  o("l", { LeadKey: "L1", Stage: "sent", Outcome: "lost", LostReason: "Price" }),
].map((x) => dealLine(x, DEFAULT_STAGES, today, name));

test("a deal line: follow-up state, stage progress, days in stage", () => {
  const [a, b, c, d, w, l] = lines;
  assert.deepEqual([a.state, b.state, c.state, d.state, w.state, l.state], ["late", "soon", "later", "none", "won", "lost"]);
  assert.equal(a.stageName, "Qualified"); assert.equal(a.stageNo, 3); assert.equal(a.stageCount, 8); assert.equal(a.progress, 38);
  assert.equal(a.daysInStage, 13); assert.equal(b.daysInStage, null);
  assert.equal(w.progress, 100); assert.equal(d.name, "Bright Bakes");
  assert.equal(followText(a, today), "4 days late"); assert.equal(followText(b, today), "in 3 days"); assert.equal(followText(d, today), "No follow-up"); assert.equal(followText(l, today), "Lost · Price");
});

test("filters, quick filters and grouping", () => {
  const p = DEFAULT_DEAL_PREFS;
  assert.deepEqual(filterDeals(lines, p, "kevin").map((l) => l.key), ["a", "b", "c", "d", "w"]); // lost hidden, won shown
  assert.deepEqual(filterDeals(lines, { ...p, showWon: false }, "").map((l) => l.key), ["a", "b", "c", "d"]);
  assert.deepEqual(filterDeals(lines, { ...p, quick: "mine" }, "Kevin").map((l) => l.key), ["a"]);
  assert.deepEqual(filterDeals(lines, { ...p, quick: "week" }, "").map((l) => l.key), ["a", "b"]);
  assert.deepEqual(filterDeals(lines, { ...p, kind: "client" }, "").map((l) => l.key), ["a", "w"]);
  assert.deepEqual(filterDeals(lines, { ...p, search: "bright" }, "").map((l) => l.key), ["b", "c", "d"]);
  assert.deepEqual(quickCounts(lines, p, "Kevin"), { mine: 1, late: 1, week: 2, none: 1 });
  const g = groupDeals(filterDeals(lines, { ...p, showClosed: true }, ""), DEFAULT_STAGES, { ...p, showClosed: true });
  assert.equal(g.length, 9);
  assert.deepEqual(g.find((x) => x.key === "qualified")!.lines.map((l) => l.key), ["b", "a"]); // board order
  assert.equal(g.find((x) => x.key === "qualified")!.value, 4200);
  assert.deepEqual(g.find((x) => x.key === "accepted")!.lines.map((l) => l.key), ["w"]);
  assert.equal(g[8].label, "Lost"); assert.equal(g[8].drop, false);
  assert.deepEqual(sortDeals(lines.slice(0, 4), "value").map((l) => l.key), ["b", "a", "c", "d"]);
  assert.deepEqual(sortDeals(lines.slice(0, 4), "follow").map((l) => l.key), ["a", "b", "c", "d"]);
});

test("totals, chips, prefs and export", () => {
  assert.deepEqual(dealTotals(lines), { open: 4, value: 4700, late: 1, week: 1, won: 1, wonValue: 900, closed: 1 });
  assert.deepEqual(dealChips({ ...DEFAULT_DEAL_PREFS, quick: "late", stage: "sent" }, () => "Proposal sent").map((c) => `${c.label}: ${c.value}`), ["Showing: Late", "Stage: Proposal sent"]);
  assert.deepEqual(readDealPrefs({ view: "list", quick: "bogus", showWon: false }), { ...DEFAULT_DEAL_PREFS, view: "list", showWon: false });
  const csv = dealsCsv(lines.slice(0, 1));
  assert.equal(csv[1][0], "Acme Ltd"); assert.equal(csv[1][3], "Qualified"); assert.equal(csv[1][10], "13");
});
