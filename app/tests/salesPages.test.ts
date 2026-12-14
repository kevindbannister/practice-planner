import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STAGES, Lead, Opp } from "../src/lib/sales";
import { filterFlow, flowColumns, flowItems, flowQuickCounts, flowTotals, DEFAULT_FLOW_PREFS } from "../src/lib/salesFlow";
import { salesHome } from "../src/lib/salesHome";
import { DEFAULT_LEAD_PREFS, filterLeads, leadLine, leadQuickCounts, leadTotals } from "../src/lib/leadsView";
import { PRACTICE_ITEMS, locate } from "../src/lib/navItems";

const today = "2026-12-14";
const leads = [
  { Key: "L1", Title: "Bright Bakes", Kind: "business", Source: "Referral", Owner: "Kim", Status: "open", Received: "2026-12-10", Created: "2026-12-10" },
  { Key: "L2", Title: "Orchard Physio", Kind: "business", Source: "Website", Owner: "Sam", Status: "open", Received: "2026-12-01", Created: "2026-12-01" },
  { Key: "L3", Title: "Acme Ltd", Kind: "business", Source: "Referral", Owner: "Kim", Status: "converted", ClientKey: "C1", Received: "2026-10-01", Created: "2026-10-01", Updated: "2026-11-20" },
  { Key: "L4", Title: "Hill & Co", Kind: "individual", Source: "", Owner: "Kim", Status: "open", Received: "2026-12-12", Created: "2026-12-12" },
] as Lead[];
const opps = [
  { Key: "O1", Title: "Annual accounts", LeadKey: "L1", Stage: "contacted", Value: 1800, Owner: "Kim", FollowUp: "2026-12-11", NextAction: "Call about bank access", LastContact: "2026-12-08", Created: "2026-12-10", Outcome: "open" },
  { Key: "O2", Title: "Payroll", LeadKey: "L2", Stage: "qualified", Value: 900, Owner: "Sam", FollowUp: "2026-12-17", Created: "2026-12-01", Outcome: "open" },
  { Key: "O3", Title: "VAT registration", LeadKey: "L3", ClientKey: "C1", Stage: "accepted", Value: 600, Owner: "Kim", Outcome: "won", Created: "2026-10-01", StageSince: "2026-10-19", Updated: "2026-12-02" },
  { Key: "O4", Title: "Self assessment", LeadKey: "L2", Stage: "sent", Value: 300, Owner: "Sam", Outcome: "lost", LostReason: "Price", Created: "2026-11-01", Updated: "2026-12-05" },
] as Opp[];
const proposals = [
  { Key: "P1", Title: "Tax planning", LeadKey: "L1", OppKey: "O1", CreatedBy: "Kim" },
  { Key: "P2", Title: "Bookkeeping", ClientKey: "C1", CreatedBy: "Kim" },
  { Key: "P3", Title: "Draft one", LeadKey: "L2", CreatedBy: "Sam" },
  { Key: "P4", Title: "Onboard me", ClientKey: "C2", CreatedBy: "Sam" },
];
const versions = [
  { ProposalKey: "P1", Version: 1, Status: "sent", SentOn: "2026-12-05T10:00:00Z", FirstYearGross: 1200, ValidUntil: "2027-01-30" },
  { ProposalKey: "P2", Version: 1, Status: "accepted", AcceptedAt: "2026-12-01", FirstYearGross: 2400 },
  { ProposalKey: "P3", Version: 2, Status: "draft", Updated: "2026-12-13" },
  { ProposalKey: "P3", Version: 1, Status: "superseded" },
  { ProposalKey: "P4", Version: 1, Status: "accepted", FirstYearGross: 500 },
];
const engagements = [{ Key: "E1", ProposalKey: "P2", Status: "out", SentOn: "2026-12-11T09:00:00Z" }];
const onboardings = [{ Key: "B1", ProposalKey: "P4", ClientKey: "C2", Status: "active", Created: "2026-12-01T09:00:00Z" }];
const flow = flowItems({ proposals, versions, engagements, onboardings, clientName: (k) => ({ C1: "Acme Ltd", C2: "Hill Farm" } as Record<string, string>)[k] || "", leadName: (k) => leads.find((l) => l.Key === k)?.Title || "", today });

test("each proposal sits at one step from draft to client, waiting on someone", () => {
  const at = Object.fromEntries(flow.map((x) => [x.key, x]));
  assert.equal(at.P1.col, "sent"); assert.equal(at.P1.chip, "Sent 9 days, no reply"); assert.equal(at.P1.stuck, true); assert.equal(at.P1.waiting, "client");
  assert.equal(at.P2.col, "letter"); assert.equal(at.P2.days, 3); assert.equal(at.P2.stuck, false);
  assert.equal(at.P3.col, "draft"); assert.equal(at.P3.waiting, "me");
  assert.equal(at.P4.col, "onboarding"); assert.equal(at.P4.stuck, true); assert.equal(at.P4.party, "Hill Farm");
  assert.deepEqual(flowColumns(flow).map((c) => c.items.length), [1, 1, 0, 1, 1, 0]);
  assert.deepEqual(flowQuickCounts(flow, DEFAULT_FLOW_PREFS, "Kim"), { me: 2, client: 3, mine: 2, stuck: 2 });
  assert.equal(filterFlow(flow, { ...DEFAULT_FLOW_PREFS, search: "acme" }, "Kim").length, 1);
  assert.deepEqual(flowTotals(flow), { proposed: 1200, undecided: 2, me: 2, client: 3, clients: 0 });
});

test("the Sales home adds up the pipeline, the funnel and what to do next", () => {
  const h = salesHome({ opps, leads, activities: [], flow, stages: DEFAULT_STAGES, today, nameOf: (o) => leads.find((l) => l.Key === o.LeadKey)?.Title || "", me: "Kim", mine: false, versions });
  assert.deepEqual(h.stats, { open: 2, value: 2700, late: 1, winRate: 50, leadToWon: 18 });
  assert.deepEqual(h.funnel.map((f) => f.n), [3, 2, 1, 1, 1, 0]);
  assert.equal(h.funnel[0].sub, "2 not contacted");
  // late things first, the longest waiting at the top; upcoming follow-ups after
  assert.equal(h.todo[0].title, "First contact: Orchard Physio");
  assert.ok(h.todo.some((t) => t.title === "Call about bank access" && t.chip === "3 days late" && t.tone === "late"));
  assert.equal(h.todo[h.todo.length - 1].key, "fu:O2");
  assert.ok(h.todo.some((t) => t.title === "Chase the proposal: Bright Bakes"));
  assert.ok(h.todo.some((t) => t.title === "First contact: Orchard Physio" && t.chip === "Not contacted 13 days"));
  assert.ok(h.todo.some((t) => t.key === "fu:O2" && t.tone === "none"));
  assert.deepEqual(h.decided.map((d) => d.chip), ["Lost · price", "Won £600"]);
  assert.deepEqual(h.thisMonth, { leads: 3, sent: 1, won: 0, wonValue: 0, lost: 1 });
  assert.deepEqual(h.sources[0], { label: "Referral", n: 2 });
  const mine = salesHome({ opps, leads, activities: [], flow, stages: DEFAULT_STAGES, today, nameOf: () => "", me: "Kim", mine: true, versions });
  assert.equal(mine.stats.open, 1);
});

test("leads show who hasn't been contacted, who has no deal and whose follow-up is late", () => {
  const lines = leads.map((l) => leadLine(l, opps, [{ LeadKey: "L4", Type: "call", At: "2026-12-13T10:00:00Z" }], today));
  const by = Object.fromEntries(lines.map((l) => [l.key, l]));
  assert.equal(by.L1.notContacted, null); assert.equal(by.L1.followLate, true); assert.equal(by.L1.next, "Call about bank access");
  assert.equal(by.L2.notContacted, 13); assert.equal(by.L2.noDeal, false);
  assert.equal(by.L4.lastContact, "2026-12-13"); assert.equal(by.L4.noDeal, true);
  assert.equal(by.L3.status, "converted");
  assert.deepEqual(filterLeads(lines, DEFAULT_LEAD_PREFS, "Kim").map((l) => l.key).sort(), ["L1", "L2", "L4"]);
  assert.deepEqual(leadQuickCounts(lines, DEFAULT_LEAD_PREFS, "Kim"), { fresh: 1, nodeal: 1, mine: 2, late: 1 });
  assert.deepEqual(filterLeads(lines, { ...DEFAULT_LEAD_PREFS, status: "converted" }, "Kim").map((l) => l.key), ["L3"]);
  assert.deepEqual(leadTotals(lines, today), { open: 3, fresh: 1, value: 2700, converted: 1 });
});

test("Sales's six pages are menu views", () => {
  const sales = PRACTICE_ITEMS.find((i) => i.key === "sales")!;
  assert.deepEqual(sales.views[0].items.map((i) => i.label), ["Home", "Pipeline", "Leads", "Proposals", "Billing", "Reports"]);
  const at = (h: string) => locate(h.replace(/^#\/?/, "").split("/").filter(Boolean));
  assert.deepEqual(at("#/sales"), { item: "sales", key: "overview" });
  assert.deepEqual(at("#/sales/reports"), { item: "sales", key: "s-reports" });
  assert.deepEqual(at("#/sales/opp/O1"), { item: "sales", key: "pipeline" });
});

test("logging on a deal can set the next step and its date in the same change", async () => {
  const { logActivity } = await import("../src/lib/sales");
  const ctx = { actor: "Kim", now: "2026-12-14T10:00:00Z", pid: "P", newKey: (p: string) => `${p}1` };
  const r = logActivity(opps[0], { kind: "email", text: "Sent the fee summary", followUp: "2026-12-17", nextAction: " Check they got it " }, ctx);
  assert.ok(!("error" in r));
  if (!("error" in r)) {
    assert.deepEqual({ ...r.patches[0].patch }, { Updated: ctx.now, LastContact: "2026-12-14", FollowUp: "2026-12-17", NextAction: "Check they got it" });
    assert.equal(r.log.length, 1); assert.equal(r.activities[0].Summary, "Sent the fee summary");
  }
});

test("Billing's pages and every proposal stay under their menu buttons", () => {
  const at = (h: string) => locate(h.replace(/^#\/?/, "").split("/").filter(Boolean));
  assert.deepEqual(at("#/sales/billing/invoice"), { item: "sales", key: "billing" });
  assert.deepEqual(at("#/sales/proposals/all"), { item: "sales", key: "proposals" });
});
