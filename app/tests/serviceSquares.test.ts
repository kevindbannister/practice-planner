import { test } from "node:test";
import assert from "node:assert/strict";
import { latestTaxYearEnd, latestYearEnd, periodText, plusMonths, squaresFromJobs, squaresFromWhatWeKnow, stateFor } from "../src/lib/serviceSquares";
import { clientStage } from "../src/lib/clientStage";

const T = "2026-12-03";

test("colour: green when done, grey, orange inside six weeks, red only once late", () => {
  assert.equal(stateFor(true, "2026-12-05", T).state, "done");
  assert.equal(stateFor(false, "2027-03-31", T).state, "todo");
  assert.equal(stateFor(false, "2027-01-14", T).state, "soon"); // 42 days
  assert.equal(stateFor(false, "2026-12-17", T).state, "soon"); // 14 days: not late yet
  assert.equal(stateFor(false, "2026-12-03", T).state, "soon"); // due today
  assert.equal(stateFor(false, "2026-12-02", T).state, "late"); // a day late
  assert.equal(stateFor(false, "2026-11-30", T).state, "late");
  assert.equal(stateFor(false, "", T).state, "todo");
});

test("only the latest period that has ended shows; earlier ones are history and later ones are coming up", () => {
  const jobs = [
    { Key: "a24", ServiceKey: "ACCS_LTD", PeriodEnd: "2024-03-31", Deadline: "2024-12-31", Status: "Complete", CompletedDate: "2025-01-10" },
    { Key: "a25", ServiceKey: "ACCS_LTD", PeriodEnd: "2025-03-31", Deadline: "2025-12-31", Status: "Complete", CompletedDate: "2025-09-12" },
    { Key: "a26", ServiceKey: "ACCS_LTD", PeriodEnd: "2026-03-31", Deadline: "2026-12-31", Status: "Complete", CompletedDate: "2026-11-14" },
    { Key: "a27", ServiceKey: "ACCS_LTD", PeriodEnd: "2027-03-31", Deadline: "2027-12-31", Status: "Open" },
    { Key: "v1", ServiceKey: "VAT", PeriodEnd: "2026-10-31", Deadline: "2026-12-07", Status: "Open" },
    { Key: "x", ServiceKey: "VAT", PeriodEnd: "2026-07-31", Deadline: "2026-09-07", Status: "Cancelled" },
  ];
  const { now, coming } = squaresFromJobs(["VAT", "ACCS_LTD"], jobs, T);
  assert.deepEqual(now.map((s) => [s.service, s.periodEnd, s.state]), [["ACCS_LTD", "2026-03-31", "done"], ["VAT", "2026-10-31", "soon"]]);
  assert.equal(now[0].period, "Year end 31 Mar 2026");
  assert.equal(now[0].note, "Done 14 Nov 2026");
  assert.equal(now[1].note, "Due 7 Dec 2026 · 4 days");
  assert.deepEqual(now[0].past.map((p) => [p.periodEnd, p.late]), [["2025-03-31", false], ["2024-03-31", true]]);
  assert.deepEqual(coming.map((c) => c.periodEnd), ["2027-03-31"]);
});

test("a prospect's squares use Companies House where it can, and assume the worst elsewhere", () => {
  const ch = { accountsMadeUpTo: "2026-06-30", csMadeUpTo: "2026-09-02", csNextMadeUpTo: "2027-09-02", csNextDue: "2027-09-16" };
  const { now, coming } = squaresFromWhatWeKnow({ services: [], jobs: [], today: T, yearEnd: "06-30", company: true, ch });
  const by = Object.fromEntries(now.map((s) => [s.service, s]));
  assert.equal(by.ACCS_LTD.state, "done");
  assert.equal(by.ACCS_LTD.source, "companies-house");
  assert.equal(by.CT600.source, "assumed");
  assert.equal(by.CT600.state, "todo");
  assert.match(by.CT600.note, /assumed not done/);
  assert.equal(by.CS01.state, "done");
  assert.ok(coming.some((c) => c.service === "CS01" && c.periodEnd === "2027-09-02"));
});

test("an individual being onboarded shows the latest tax year only", () => {
  const { now, coming } = squaresFromWhatWeKnow({ services: ["SA100"], jobs: [], today: T, company: false });
  assert.deepEqual(now.map((s) => [s.service, s.periodEnd, s.deadline]), [["SA100", "2026-04-05", "2027-01-31"]]);
  assert.equal(coming[0].periodEnd, "2027-04-05");
});

test("period names and date sums", () => {
  assert.equal(periodText("PAYROLL", "2026-11-30"), "November 2026");
  assert.equal(periodText("VAT", "2026-10-31"), "Quarter to 31 Oct 2026");
  assert.equal(periodText("CS01", "2026-01-14"), "Made up to 14 Jan 2026");
  assert.equal(plusMonths("2026-02-28", 9), "2026-11-30");
  assert.equal(plusMonths("2026-03-31", 9), "2026-12-31");
  assert.equal(latestYearEnd("03-31", T), "2026-03-31");
  assert.equal(latestYearEnd("12-31", T), "2025-12-31");
  assert.equal(latestTaxYearEnd("2026-04-04"), "2025-04-05");
});

test("client stage: archived, onboarding, prospect, active", () => {
  const none = { onboardings: [], opportunities: [], jobs: [], clientServices: [] };
  assert.equal(clientStage({ Key: "a", Status: "Archived" }, none), "archived");
  assert.equal(clientStage({ Key: "a" }, { ...none, onboardings: [{ ClientKey: "a", Status: "draft" }] }), "onboarding");
  assert.equal(clientStage({ Key: "a" }, { ...none, onboardings: [{ ClientKey: "a", Status: "activated" }] }), "active");
  assert.equal(clientStage({ Key: "a", Status: "prospect" }, none), "prospect");
  assert.equal(clientStage({ Key: "a" }, { ...none, opportunities: [{ ClientKey: "a" }] }), "prospect");
  assert.equal(clientStage({ Key: "a" }, { ...none, opportunities: [{ ClientKey: "a" }], jobs: [{ ClientKey: "a" }] }), "active");
  assert.equal(clientStage({ Key: "a" }, none), "active");
});
