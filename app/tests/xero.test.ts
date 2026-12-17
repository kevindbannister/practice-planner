// Reading a year's books from Xero: the trial balance, the nominal ledger (from the Account Data
// API, or rebuilt from documents), debtors and creditors listings, bank, VAT and payroll. Runs the
// real import against the demo stand-in, which answers in Xero's formats with invented books.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeXero } from "../src/lib/fakeXero";
import { acctKey } from "../src/lib/papers";
import {
  DEFAULT_OPTIONS, XeroError, ImportPart, contactBalances, ledgerCheck, parseTrialBalance, payrollByMonth, r2, readFromXero, outstandingFromInvoices, registerFromAssets, scopesFor, vatByQuarter, vatPeriods, xDate, yearStart, matchClient,
} from "../src/lib/xero";

const connected = (groups = [...DEFAULT_OPTIONS.groups, "ledger"]) => {
  let sealed: string | undefined = "demo:" + btoa(JSON.stringify(scopesFor({ groups, classic: false })));
  return new FakeXero({ read: () => sealed, write: (s) => void (sealed = s) });
};
const ALL: Set<ImportPart> = new Set(["tb", "ledger", "lists", "bank", "vat", "payroll"]);
const T = { tenantId: "d300d300-0000-4000-8000-000000000083", tenantName: "The Kent Stove Company Ltd (demo figures)" };

test("dates and years", () => {
  assert.equal(yearStart("2026-04-30"), "2025-05-01");
  assert.equal(yearStart("2026-12-31"), "2026-01-01");
  assert.equal(yearStart("2024-02-29"), "2023-03-01");
  assert.equal(xDate("/Date(1556035526223+0000)/"), "2019-04-23");
  assert.equal(xDate("2026-04-30T00:00:00"), "2026-04-30");
  assert.deepEqual(vatPeriods("2025-05-01", "2026-04-30", [3, 6, 9, 12]).map((p) => p.label), ["May 25 to Jun 25", "Jul 25 to Sep 25", "Oct 25 to Dec 25", "Jan 26 to Mar 26", "Apr 26"]);
});

test("scopes: granular by default, the older broad ones for older apps", () => {
  const s = scopesFor(DEFAULT_OPTIONS);
  assert.ok(s.includes("accounting.reports.trialbalance.read") && !s.includes("accountdata.transactions.read") && s.includes("payroll.payslip.read"));
  assert.ok(!s.includes("accounting.journals.read") && !s.includes("accounting.reports.aged.read") && !s.includes("payroll.employees.read"));
  assert.ok(scopesFor({ ...DEFAULT_OPTIONS, groups: [...DEFAULT_OPTIONS.groups, "ledger"] }).includes("accountdata.transactions.read"));
  const old = scopesFor({ ...DEFAULT_OPTIONS, classic: true });
  assert.ok(old.includes("accounting.reports.read") && old.includes("accounting.transactions.read") && !old.includes("accounting.invoices.read"));
});

test("the trial balance report reads codes, names, types and the YTD balance", () => {
  const report = { Reports: [{ Rows: [
    { RowType: "Header", Cells: [{ Value: "Account" }, { Value: "Debit" }, { Value: "Credit" }, { Value: "YTD Debit" }, { Value: "YTD Credit" }] },
    { RowType: "Section", Title: "Revenue", Rows: [
      { RowType: "Row", Cells: [{ Value: "Sales (200)", Attributes: [{ Id: "account", Value: "acc-1" }] }, { Value: "" }, { Value: "100.00" }, { Value: "" }, { Value: "1,250.50" }] },
      { RowType: "Row", Cells: [{ Value: "Business Bank Account" }, { Value: "5.00" }, { Value: "" }, { Value: "1,250.50" }, { Value: "" }] },
      { RowType: "SummaryRow", Cells: [{ Value: "Total" }, { Value: "" }, { Value: "" }, { Value: "1,250.50" }, { Value: "1,250.50" }] },
    ] },
  ] }] };
  const lines = parseTrialBalance(report, [{ id: "acc-1", code: "200", name: "Sales", type: "REVENUE", cls: "REVENUE", sys: "", key: "200|sales" }]);
  assert.deepEqual(lines, [
    { Code: "200", Detail: "Sales", f: { dr: undefined, cr: 1250.5, type: "Revenue", xid: "acc-1" } },
    { Code: "", Detail: "Business Bank Account", f: { dr: 1250.5, cr: undefined, type: "Revenue", xid: undefined } },
  ]);
});

test("a full import from the Account Data API agrees to the trial balance, account by account", async () => {
  const x = await readFromXero(connected(), T, "2026-04-30", ALL, { quarterEnds: [3, 6, 9, 12] });
  assert.deepEqual(x.problems, []);
  assert.equal(x.book.source, "accountdata");
  // the trial balance balances
  const dr = r2(x.tb.reduce((a, l) => a + (l.f.dr || 0), 0)), cr = r2(x.tb.reduce((a, l) => a + (l.f.cr || 0), 0));
  assert.equal(dr, cr);
  assert.ok(x.tb.length > 20 && x.priorTb.length > 20);
  // every account's transactions reach its trial balance figure
  const off = [...ledgerCheck(x.book).entries()].filter(([, c]) => Math.abs(c.diff) > 0.005);
  assert.deepEqual(off.map(([k]) => k), []);
  // listings agree to the control accounts
  const sum = (l: { balance: number }[]) => r2(l.reduce((a, b) => a + b.balance, 0));
  assert.equal(sum(x.debtors), x.book.closing[acctKey("610", "Accounts Receivable")]);
  assert.equal(sum(x.creditors), -x.book.closing[acctKey("800", "Accounts Payable")]);
  assert.ok(x.debtors.length >= 2);
  // the aged reports come from the invoices, agree to the control accounts, and know what's been paid since
  assert.equal(sum(x.agedDebtors.map((i) => ({ balance: i.left }))), x.book.closing[acctKey("610", "Accounts Receivable")]);
  assert.equal(sum(x.agedCreditors.map((i) => ({ balance: i.left }))), -x.book.closing[acctKey("800", "Accounts Payable")]);
  const old = x.agedDebtors.find((i) => i.number === "INV-1020")!;
  assert.ok(old && old.after === 0 && old.due && old.vat > 0, "the unpaid September 2024 invoice is there, with its due date and VAT");
  assert.ok(x.agedDebtors.some((i) => i.after > 0 && i.afterOn! > "2026-04-30"), "payments since the year end");
  // the bank summary closes on the trial balance
  const bank = x.book.bank.find((b) => b.account === "Business Bank Account")!;
  assert.equal(r2(bank.closing), x.book.closing[acctKey("090", "Business Bank Account")]);
  assert.equal(r2(bank.opening + bank.received - bank.spent), r2(bank.closing));
  assert.ok(x.book.unreconciled.length >= 1);
  // VAT: owed at the year end = the VAT account's balance
  assert.equal(x.vat.length, 5);
  const owed = r2(x.vat.reduce((a, q) => a + q.out - q.inp - q.paid, 0) - x.book.opening[acctKey("820", "VAT")]);
  assert.equal(owed, -x.book.closing[acctKey("820", "VAT")]);
  assert.ok(x.vat.every((q) => q.other === 0));
  // payroll: twelve months
  assert.equal(x.payroll.length, 12);
  assert.equal(x.payroll[0].label, "May 2025");
  assert.equal(x.payroll[0].gross, 4850);
});

test("without the Account Data API the ledger is rebuilt from documents, and says where it falls short", async () => {
  const x = await readFromXero(connected(DEFAULT_OPTIONS.groups.filter((g) => g !== "ledger")), T, "2026-04-30", ALL, { quarterEnds: [3, 6, 9, 12] });
  assert.equal(x.book.source, "rebuilt");
  assert.deepEqual(x.problems, []);
  const off = new Set([...ledgerCheck(x.book).entries()].filter(([, c]) => Math.abs(c.diff) > 0.005).map(([k]) => k));
  // sales, purchases, overheads, VAT and the control accounts are complete
  for (const k of [acctKey("200", "Sales"), acctKey("310", "Cost of Goods Sold"), acctKey("445", "Light, Power, Heating"), acctKey("610", "Accounts Receivable"), acctKey("800", "Accounts Payable"), acctKey("820", "VAT"), acctKey("810", "Accruals")]) assert.ok(!off.has(k), k);
  // payroll isn't a document, so wages and the bank (which pays them) fall short
  assert.ok(off.has(acctKey("477", "Salaries")));
  assert.ok(x.book.notes.some((n) => /payroll postings/.test(n)));
  // the listings come from invoices instead, and still agree
  const sum = (l: { balance: number }[]) => r2(l.reduce((a, b) => a + b.balance, 0));
  assert.equal(sum(x.debtors), x.book.closing[acctKey("610", "Accounts Receivable")]);
});

test("a part Xero won't give is reported, not fatal", async () => {
  const x = await readFromXero(connected(["core", "reports"]), T, "2026-04-30", new Set<ImportPart>(["tb", "payroll"]), { quarterEnds: [3, 6, 9, 12] });
  assert.ok(x.tb.length > 0);
  assert.equal(x.payroll.length, 0);
  assert.ok(x.problems.some((p) => /Payroll/.test(p)));
});

test("contact balances, VAT and payroll from their own lines", () => {
  const lines = [
    { d: "2026-01-02", a: "610|ar", amt: 120, c: "A" }, { d: "2026-01-20", a: "610|ar", amt: -120, c: "A" }, { d: "2026-02-02", a: "610|ar", amt: 60, c: "B" },
  ];
  assert.deepEqual(contactBalances(lines, "610|ar"), [{ contact: "B", balance: 60 }]);
  const v = vatByQuarter([
    { d: "2026-01-05", a: "v", amt: -20, t: "ACCREC", x: "VAT" }, { d: "2026-01-06", a: "v", amt: 8, t: "ACCPAY", x: "VAT" },
    { d: "2026-02-07", a: "v", amt: 30, t: "SPEND", rate: "No VAT" }, { d: "2026-03-31", a: "v", amt: 1, t: "MANJOURNAL" },
  ], "v", "2026-01-01", "2026-03-31", [3, 6, 9, 12]);
  assert.deepEqual(v.map((q) => [q.out, q.inp, q.paid, q.other]), [[20, 8, 30, 1]]);
  const p = payrollByMonth([{ paymentDate: "2026-01-25", slips: [{ grossEarnings: 2000, totalPay: 1600, employeeTaxLines: [{ description: "PAYE", amount: 200 }, { description: "Student Loan", amount: 50 }, { description: "National Insurance", amount: 100 }], employerTaxLines: [{ amount: 150 }], deductionLines: [{ amount: 50 }], benefitLines: [{ displayName: "Pension", amount: 30 }] }] }]);
  assert.deepEqual(p.map((m) => [m.label, m.gross, m.paye, m.studentLoan, m.eeni, m.erni, m.eepen, m.erpen, m.net]), [["Jan 2026", 2000, 200, 50, 100, 150, 50, 30, 1600]]);
});

test("a Xero organisation finds its client by name", () => {
  const clients = [{ Key: "C1", Title: "Kent Stove Company Limited" }, { Key: "C2", Title: "Rye Builders Ltd" }];
  assert.equal(matchClient("The Kent Stove Company Ltd (demo figures)", clients)?.Key, "C1");
  assert.equal(matchClient("RYE BUILDERS LIMITED", clients)?.Key, "C2");
  assert.equal(matchClient("Someone Else Ltd", clients), undefined);
});

test("debtors and creditors from documents include the minus balances: unused credit notes, prepayments, overpayments", () => {
  const invs = [
    { Type: "ACCREC", Status: "AUTHORISED", Date: "2026-03-01", Total: 100, Contact: { Name: "Acme" } },
    { Type: "ACCPAY", Status: "AUTHORISED", Date: "2026-03-01", Total: 60, Contact: { Name: "Bolt" } },
  ];
  const credits = [
    { Type: "ACCRECCREDIT", Status: "AUTHORISED", Date: "2026-03-10", Total: 30, Contact: { Name: "Acme" }, Allocations: [{ Amount: 10, Date: "2026-03-15" }] },
    { Type: "ACCRECCREDIT", Status: "AUTHORISED", Date: "2026-04-10", Total: 40, Contact: { Name: "Zed Ltd" } },
    { Type: "RECEIVE-OVERPAYMENT", Status: "PAID", Date: "2026-02-01", Total: 25, Contact: { Name: "Zed Ltd" }, Allocations: [{ Amount: 25, Date: "2026-05-20" }] },
    { Type: "ACCPAYCREDIT", Status: "AUTHORISED", Date: "2026-03-12", Total: 15, Contact: { Name: "Bolt" } },
    { Type: "SPEND-PREPAYMENT", Status: "AUTHORISED", Date: "2026-03-12", Total: 5, Contact: { Name: "Cog" } },
    { Type: "ACCRECCREDIT", Status: "AUTHORISED", Date: "2026-05-10", Total: 99, Contact: { Name: "Late" } },
  ];
  const deb = outstandingFromInvoices(invs, "ACCREC", "2026-04-30", credits);
  const get = (l: { contact: string; balance: number }[], n: string) => l.find((x) => x.contact === n)?.balance;
  assert.equal(get(deb, "Acme"), 80); // 100 less 20 of the credit note still unused
  assert.equal(get(deb, "Zed Ltd"), -65); // 40 credit note plus 25 overpayment not yet allocated at the year end
  assert.equal(get(deb, "Late"), undefined);
  const cred = outstandingFromInvoices(invs, "ACCPAY", "2026-04-30", credits);
  assert.equal(get(cred, "Bolt"), -45); // debit-signed: 60 owed less the 15 credit (the caller flips it to 45 owing)
  assert.equal(get(cred, "Cog"), 5);
});

test("fixed assets: Xero's register becomes the papers' registers, by asset type, for the year", () => {
  const types = [{ assetTypeId: "t1", assetTypeName: "Computer Equipment" }, { assetTypeId: "t2", assetTypeName: "Motor Vehicles" }];
  const assets = [
    { assetName: "Laptop", assetNumber: "FA-1", purchaseDate: "2024-06-01T00:00:00", purchasePrice: 1200, assetStatus: "Registered", assetTypeId: "t1", bookDepreciationDetail: { priorAccumDepreciationAmount: 300, currentAccumDepreciationAmount: 600 } },
    { assetName: "New PC", assetNumber: "FA-2", purchaseDate: "2025-08-10T00:00:00", purchasePrice: 900, assetStatus: "Registered", assetTypeId: "t1", bookDepreciationDetail: { priorAccumDepreciationAmount: 0, currentAccumDepreciationAmount: 180 } },
    { assetName: "Van", assetNumber: "FA-3", purchaseDate: "2022-01-01T00:00:00", purchasePrice: 10000, assetStatus: "Disposed", disposalDate: "2025-12-01T00:00:00", disposalPrice: 4000, assetTypeId: "t2", bookDepreciationDetail: { priorAccumDepreciationAmount: 6000, currentAccumDepreciationAmount: 7000 } },
    { assetName: "Old car", assetNumber: "FA-4", purchaseDate: "2018-01-01T00:00:00", purchasePrice: 5000, assetStatus: "Disposed", disposalDate: "2024-01-01T00:00:00", assetTypeId: "t2", bookDepreciationDetail: {} },
    { assetName: "Draft thing", purchaseDate: "2025-09-01T00:00:00", purchasePrice: 50, assetStatus: "Draft", assetTypeId: "t1", bookDepreciationDetail: {} },
    { assetName: "Next year", purchaseDate: "2026-06-01T00:00:00", purchasePrice: 70, assetStatus: "Registered", assetTypeId: "t1", bookDepreciationDetail: {} },
  ];
  const g = registerFromAssets(assets, types, "2025-05-01", "2026-04-30");
  assert.deepEqual(g.map((x) => x.sub), ["motor", "computer"]);
  const comp = g.find((x) => x.sub === "computer")!;
  assert.equal(comp.lines.length, 2);
  assert.deepEqual([comp.costCf, comp.depCf, comp.nbvCf], [2100, 780, 1320]);
  const laptop = comp.lines[0].f;
  assert.deepEqual([laptop.costBf, laptop.add, laptop.depBf, laptop.chargeOver], [1200, 0, 300, 300]);
  const pc = comp.lines[1].f;
  assert.deepEqual([pc.costBf, pc.add, pc.depBf, pc.chargeOver], [0, 900, 0, 180]);
  const van = g.find((x) => x.sub === "motor")!;
  assert.equal(van.lines.length, 1);
  assert.deepEqual([van.lines[0].f.disp, van.lines[0].f.depDisp, van.lines[0].f.chargeOver], [10000, 7000, 1000]);
  assert.equal(van.nbvCf, 0);
  assert.match(van.lines[0].Remark, /Sold 2025-12-01 for 4000.00/);
});

test("fixed assets: a full read from the demo Xero fills the plant register and agrees to the trial balance", async () => {
  const x = await readFromXero(connected(), T, "2026-04-30", new Set<ImportPart>(["tb", "assets"]), { quarterEnds: [3, 6, 9, 12] });
  assert.equal(x.problems.length, 0, x.problems.join(" "));
  assert.equal(x.fixedAssets.length, 1);
  const plant = x.fixedAssets[0];
  assert.equal(plant.sub, "plant");
  assert.equal(plant.lines.length, 3);
  assert.equal(plant.costCf, 30000);
  assert.ok(!x.book.notes.some((n) => /differs from the trial balance/.test(n)), x.book.notes.join(" | "));
});

test("fixed assets: refused by Xero, the import says which tick to use", async () => {
  const x = await readFromXero(connected(DEFAULT_OPTIONS.groups.filter((g) => g !== "assets")), T, "2026-04-30", new Set<ImportPart>(["assets"]), { quarterEnds: [3, 6, 9, 12] });
  assert.equal(x.fixedAssets.length, 0);
  assert.ok(x.problems.some((p) => /Fixed asset register/.test(p)));
});

test("fixed assets: a 404 from Xero (no asset register) is reported, and the rest of the import still comes back", async () => {
  const fake: any = connected(DEFAULT_OPTIONS.groups);
  const get = fake.get.bind(fake);
  fake.get = (id: string, api: string, path: string, q?: any) =>
    api === "assets" ? Promise.reject(new XeroError("not-found", "Xero returned an error (404).")) : get(id, api, path, q);
  const x = await readFromXero(fake, T, "2026-04-30", new Set<ImportPart>(["assets", "bank"]), { quarterEnds: [3, 6, 9, 12] });
  assert.equal(x.fixedAssets.length, 0);
  assert.ok(x.problems.some((p) => /fixed asset register/i.test(p)), x.problems.join(" | "));
});

test("a ledger line links to its transaction in Xero", async () => {
  const { xeroLink } = await import("../src/lib/xero");
  const id = "5d1c0000-0000-4000-8000-000000000007";
  const u = xeroLink("!AB12C", { t: "ACCPAY", id })!;
  assert.ok(u.startsWith("https://go.xero.com/organisationlogin/default.aspx?shortcode=!AB12C") || u.includes("shortcode=!AB12C") || u.includes("shortcode=%21AB12C"));
  assert.ok(decodeURIComponent(u).includes(`/AccountsPayable/View.aspx?InvoiceID=${id}`));
  assert.ok(decodeURIComponent(xeroLink(undefined, { t: "ACCREC", id })!).startsWith(`https://go.xero.com/AccountsReceivable/View.aspx?InvoiceID=${id}`));
  assert.ok(xeroLink("!A", { t: "SPEND", id })!.includes("ViewTransaction"));
  assert.ok(xeroLink("!A", { t: "ACCRECPAYMENT", ii: id })!.includes("AccountsReceivable"));
  assert.equal(xeroLink("!A", { t: "ACCRECPAYMENT", id }), undefined);
  assert.equal(xeroLink("!A", { t: "PAYRUN", id }), undefined);
  assert.equal(xeroLink("!A", { t: "ACCREC" }), undefined);
});
