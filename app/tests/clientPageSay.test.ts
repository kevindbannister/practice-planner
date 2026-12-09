import test from "node:test";
import assert from "node:assert/strict";
import { amlSay, engagementSay, feesSay, scopeCheck, taxMonths, taxSay, workSay } from "../src/lib/clientPageSay";

const T = "2026-12-09";

test("work: overdue first, then waiting on the client", () => {
  const it = (o: any) => ({ kind: "job", state: "ready", overdue: false, waitingClient: false, due: "", ...o });
  const s = workSay([it({ overdue: true }), it({ waitingClient: true }), it({ state: "done", overdue: true }), it({ kind: "task", due: "2026-12-15" })], T);
  assert.equal(s.tone, "bad"); assert.equal(s.lead, "1 item overdue."); assert.match(s.rest!, /2 jobs and 1 task open\. 1 item waiting on the client\. 1 deadline in the next 2 weeks/);
  const w = workSay([it({ waitingClient: true })], T);
  assert.equal(w.tone, "warn"); assert.match(w.rest!, /Nothing is overdue/);
  assert.equal(workSay([], T).tone, "ok");
});

test("tax: next 90 days, the biggest named, and overdue first", () => {
  const p = (o: any) => ({ Key: o.k, ClientKey: "C", Kind: "other", Label: o.k, ...o });
  const list: any[] = [p({ k: "PAYE Dec", Tax: "PAYE", Amount: 1860, DueDate: "2026-12-22" }), p({ k: "CT", Tax: "CT", Amount: 10450, DueDate: "2027-01-01" }), p({ k: "Paid", Tax: "VAT", Amount: 999, DueDate: "2026-12-30", PaidOn: "2026-12-01" })];
  const s = taxSay(list, T);
  assert.equal(s.tone, "warn"); assert.match(s.lead, /£12,310 is due to HMRC in the next 90 days/); assert.match(s.rest!, /£10,450 on 1 Jan/);
  const o = taxSay([...list, p({ k: "Old", Tax: "SA", Amount: 500, DueDate: "2026-11-30" })], T);
  assert.equal(o.tone, "bad"); assert.match(o.lead, /£500 looks overdue/);
  const m = taxMonths(list, T);
  assert.deepEqual(m.map((x) => [x.month, x.total]), [["2026-12", 1860], ["2027-01", 10450], ["2027-02", 0]]);
});

test("aml, fees: words for each state", () => {
  assert.equal(amlSay({ state: "overdue", risk: "low", reviewDate: "2026-12-01", daysToReview: -8 }).lead, "Review overdue by 8 days.");
  assert.equal(amlSay({ state: "current", risk: "low", reviewDate: "2027-02-28", daysToReview: 81 }).lead, "Low risk up to date.");
  assert.equal(amlSay({ state: "none", risk: "", reviewDate: "", daysToReview: null }).tone, "bad");
  assert.equal(feesSay(420000, 119, 600).tone, "ok");
  assert.equal(feesSay(420000, 70, 600).tone, "bad");
  assert.equal(feesSay(0, null, 0).tone, "warn");
});

test("engagement scope: work outside any letter, waiting for a signature, all covered", () => {
  const eng: any[] = [{ ClientKey: "C", Status: "signed", ServiceKeys: '["ACCS_LTD","VAT"]' }, { ClientKey: "C", Status: "out", ServiceKeys: '["PAYROLL"]' }];
  const sched: any[] = [{ ClientKey: "C", ServiceKey: "ACCS_LTD", Fee: 2100 }, { ClientKey: "C", ServiceKey: "VAT", Fee: 600 }, { ClientKey: "C", ServiceKey: "BOOKKEEPING", Fee: 150 }];
  const jobs: any[] = [{ ClientKey: "C", ServiceKey: "PAYROLL", Status: "Open" }];
  const rows = scopeCheck("C", eng, sched, jobs);
  assert.deepEqual(rows.map((r) => [r.key, r.inLetter, r.weDo, r.billed]), [["ACCS_LTD", "signed", true, true], ["BOOKKEEPING", "none", true, true], ["PAYROLL", "unsigned", true, false], ["VAT", "signed", true, true]]);
  assert.match(engagementSay(rows, (k) => k.toLowerCase()).lead, /1 service we do isn't in any letter: bookkeeping/);
  assert.equal(engagementSay(rows.filter((r) => r.key !== "BOOKKEEPING"), (k) => k).tone, "warn");
  assert.equal(engagementSay(rows.filter((r) => r.inLetter === "signed"), (k) => k).tone, "ok");
});
