import { test } from "node:test";
import assert from "node:assert/strict";
import { addMonths, agedRows, badDebtJournal, bucketOf, openItemsFromInvoices, provisionFrom, vatReliefFrom } from "../src/lib/agedDebts";

const inv = (n: string, contact: string, date: string, due: string, total: number, tax: number, pays: [string, number][] = []) => ({
  Type: "ACCREC", Status: pays.length ? "PAID" : "AUTHORISED", InvoiceID: `id-${n}`, InvoiceNumber: n, Contact: { Name: contact },
  DateString: `${date}T00:00:00`, DueDateString: `${due}T00:00:00`, Total: total, TotalTax: tax, Payments: pays.map(([d, a]) => ({ Date: `${d}T00:00:00`, Amount: a })),
});

test("open items at the year end, with what's been paid since", () => {
  const items = openItemsFromInvoices([
    inv("INV-1", "Ash", "2025-09-01", "2025-10-01", 1200, 200),
    inv("INV-2", "Ash", "2026-04-01", "2026-05-01", 600, 100, [["2026-05-20", 600]]),
    inv("INV-3", "Bee", "2026-01-10", "2026-02-10", 300, 50, [["2026-02-01", 100]]),
    inv("INV-4", "Bee", "2026-02-01", "2026-03-01", 240, 40, [["2026-03-01", 240]]),
    inv("INV-5", "Cat", "2026-05-02", "2026-06-02", 999, 0),
  ], "ACCREC", "2026-04-30", [{ Type: "ACCRECCREDIT", Status: "AUTHORISED", CreditNoteNumber: "CN-1", Contact: { Name: "Dee" }, DateString: "2026-04-10", Total: 50, Allocations: [] }]);
  assert.deepEqual(items.map((i) => [i.number, i.left, i.after]), [["INV-1", 1200, 0], ["INV-2", 600, 600], ["INV-3", 200, 0], ["CN-1", -50, 0]]);
  assert.equal(items.find((i) => i.number === "INV-3")!.vat, 33.33);
  assert.equal(items.find((i) => i.number === "INV-2")!.afterOn, "2026-05-20");
  const at = "2026-04-30";
  assert.deepEqual(items.map((i) => bucketOf(i, at)), ["91", "due", "61", "due"]);
  const { rows, total, totals, after } = agedRows(items, at);
  assert.equal(total, 1950); assert.equal(after, 600); assert.equal(totals["91"], 1200);
  assert.deepEqual(rows.map((r) => [r.contact, r.total]), [["Ash", 1800], ["Bee", 200], ["Dee", -50]]);
});

test("VAT bad debt relief is due six months after the due date", () => {
  assert.equal(addMonths("2025-08-31", 6), "2026-02-28");
  assert.equal(vatReliefFrom({ date: "2025-09-01", due: "2025-10-01" }), "2026-04-01");
});

test("the bad debt journal: write off with VAT relief, provide, release last year's, move credits", () => {
  const items = openItemsFromInvoices([
    inv("INV-1", "Ash", "2025-09-01", "2025-10-01", 1200, 200),
    inv("INV-3", "Bee", "2026-01-10", "2026-02-10", 300, 50),
  ], "ACCREC", "2026-04-30", [{ Type: "ACCRECCREDIT", Status: "AUTHORISED", CreditNoteNumber: "CN-1", Contact: { Name: "Dee" }, DateString: "2026-04-10", Total: 50 }]);
  const accounts = { debtors: { code: "610", name: "Accounts Receivable" }, vat: { code: "820", name: "VAT" } };
  const j = badDebtJournal({ items, at: "2026-04-30", dateText: "30 April 2026", accounts, priorProvision: 80, moveCredits: true,
    picks: { "INV-1|Ash": { amount: 1200, mode: "write", vat: true }, "INV-3|Bee": { amount: 300, mode: "provide" } } });
  const dr = j.lines.reduce((a, l) => a + l.dr, 0), cr = j.lines.reduce((a, l) => a + l.cr, 0);
  assert.equal(Math.round((dr - cr) * 100), 0, "balances");
  assert.equal(j.writtenOff, 1200); assert.equal(j.vatRelief, 200); assert.equal(j.provided, 300); assert.equal(j.released, 80); assert.equal(j.credits, 50);
  assert.deepEqual(j.lines.slice(0, 3).map((l) => [l.Detail, l.dr, l.cr]), [["Bad debts", 1000, 0], ["VAT", 200, 0], ["Accounts Receivable", 0, 1200]]);
  assert.deepEqual(j.newAccounts.map((a) => [a.name, a.dest]), [["Bad debts", "expenditure/tb"], ["Provision for doubtful debts", "debtors/trade"], ["Customers in credit", "creditors/other"]]);
  // the amount is capped at what's owed, and no relief under cash accounting or before six months
  const cash = badDebtJournal({ items, at: "2026-04-30", dateText: "", accounts, cashVat: true, picks: { "INV-1|Ash": { amount: 5000, mode: "write", vat: true } } });
  assert.equal(cash.writtenOff, 1200); assert.equal(cash.vatRelief, 0);
  const early = badDebtJournal({ items, at: "2026-03-31", dateText: "", accounts, picks: { "INV-1|Ash": { amount: 1200, mode: "write", vat: true } } });
  assert.equal(early.vatRelief, 0);
  assert.deepEqual(badDebtJournal({ items, at: "2026-04-30", dateText: "", accounts, picks: {} }).lines, []);
  assert.equal(provisionFrom(items, { "INV-3|Bee": { amount: 150, mode: "provide" } }, "2026-04-30"), 150);
});
