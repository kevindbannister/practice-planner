// Aged debtors (and creditors) worked out from the invoices in the accounts software, and the bad debt journal made
// from the invoices ticked on the report: written off, provided for, last year's provision released, VAT bad debt
// relief where it's due, and customers in credit moved to creditors. Nothing here changes the client's books: the
// journal goes into the working papers, to be posted in the software by hand.

export type OpenItem = {
  contact: string;
  number: string;
  /** invoice (or credit note) date */
  date: string;
  /** due date, when the software has one */
  due?: string;
  total: number;
  /** still owed at the year end (a credit not yet used is negative) */
  left: number;
  /** the VAT within what's left */
  vat: number;
  /** paid since the year end, and when it was last paid */
  after: number;
  afterOn?: string;
  id?: string;
  credit?: boolean;
};

export type Bucket = { key: string; label: string; short: string };
export const BUCKETS: Bucket[] = [
  { key: "due", label: "Not yet due", short: "Current" },
  { key: "1", label: "1–30 days overdue", short: "1–30" },
  { key: "31", label: "31–60 days overdue", short: "31–60" },
  { key: "61", label: "61–90 days overdue", short: "61–90" },
  { key: "91", label: "Over 90 days overdue", short: "90+" },
];

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
const dayMs = 86400000;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs);
/** Xero's dates: "2026-04-30T00:00:00", "/Date(1556035526223+0000)/" or "2026-04-30". */
const xDate = (v: unknown): string => { const s = String(v ?? ""); const m = s.match(/\/Date\((-?\d+)/); return m ? new Date(Number(m[1])).toISOString().slice(0, 10) : s.slice(0, 10); };
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

/** The key a tick is kept under: the invoice number and customer, so it survives reading the invoices again. */
export const itemKey = (i: Pick<OpenItem, "number" | "contact">) => `${i.number}|${i.contact}`;

/** When the item fell due: its due date, else its date. */
export const dueOf = (i: Pick<OpenItem, "date" | "due">) => (i.due && i.due > i.date ? i.due : i.date);

/** How overdue an item is at a date. Credits sit with the current ones. */
export function bucketOf(i: OpenItem, at: string): string {
  if (i.credit || i.left < 0) return "due";
  const late = days(dueOf(i), at);
  return late <= 0 ? "due" : late <= 30 ? "1" : late <= 60 ? "31" : late <= 90 ? "61" : "91";
}

/**
 * What was owed at the year end from Xero's invoices (or bills): each one's total less what was paid or credited by then, with
 * what's been paid since. Credit notes, prepayments and overpayments not yet used by the year end come in as credits.
 */
export function openItemsFromInvoices(invoices: Record<string, any>[], type: "ACCREC" | "ACCPAY", to: string, credits: Record<string, any>[] = []): OpenItem[] {
  const out: OpenItem[] = [];
  for (const inv of invoices) {
    if (inv.Type !== type || !["AUTHORISED", "PAID"].includes(inv.Status)) continue;
    const date = xDate(inv.DateString || inv.Date);
    if (!date || date > to) continue;
    const total = num(inv.Total);
    let left = total, after = 0, afterOn: string | undefined;
    for (const p of inv.Payments || []) {
      const d = xDate(p.Date || p.DateString), a = num(p.Amount);
      if (d <= to) left -= a;
      else { after += a; if (!afterOn || d > afterOn) afterOn = d; }
    }
    for (const cn of [...(inv.CreditNotes || []), ...(inv.Prepayments || []), ...(inv.Overpayments || [])]) {
      const d = xDate(cn.Date || cn.DateString), a = num(cn.AppliedAmount ?? cn.Total);
      if (d <= to) left -= a; else { after += a; if (!afterOn || d > afterOn) afterOn = d; }
    }
    left = r2(left);
    if (Math.abs(left) < 0.005) continue;
    const tax = num(inv.TotalTax);
    out.push({
      contact: String(inv.Contact?.Name || "(no contact)"), number: String(inv.InvoiceNumber || inv.Reference || ""), date,
      due: inv.DueDateString || inv.DueDate ? xDate(inv.DueDateString || inv.DueDate) : undefined,
      total: r2(total), left, vat: total ? r2((tax * left) / total) : 0, after: r2(Math.min(after, left)), afterOn, id: inv.InvoiceID ? String(inv.InvoiceID) : undefined,
    });
  }
  for (const c of credits) {
    const t = String(c.Type || "");
    if (!(type === "ACCREC" ? /^(ACCRECCREDIT|RECEIVE-)/ : /^(ACCPAYCREDIT|SPEND-)/).test(t)) continue;
    if (!["AUTHORISED", "PAID"].includes(c.Status)) continue;
    const date = xDate(c.DateString || c.Date);
    if (!date || date > to) continue;
    let left = num(c.Total);
    for (const a of c.Allocations || []) if (xDate(a.Date || a.DateString) <= to) left -= num(a.Amount);
    for (const p of c.Payments || []) if (xDate(p.Date || p.DateString) <= to) left -= num(p.Amount);
    left = r2(left);
    if (Math.abs(left) < 0.005) continue;
    out.push({ contact: String(c.Contact?.Name || "(no contact)"), number: String(c.CreditNoteNumber || c.Reference || t.toLowerCase()), date, total: r2(-num(c.Total)), left: -left, vat: 0, after: 0, credit: true, id: c.CreditNoteID ? String(c.CreditNoteID) : undefined });
  }
  return out.sort((a, b) => a.contact.localeCompare(b.contact) || a.date.localeCompare(b.date));
}

export type AgedRow = { contact: string; items: OpenItem[]; buckets: Record<string, number>; total: number; after: number };

/** The report: a row a customer, their invoices under it, and what's in each age column. */
export function agedRows(items: OpenItem[], at: string): { rows: AgedRow[]; totals: Record<string, number>; total: number; after: number } {
  const by = new Map<string, AgedRow>();
  const totals: Record<string, number> = Object.fromEntries(BUCKETS.map((b) => [b.key, 0]));
  for (const i of items) {
    const row = by.get(i.contact) || { contact: i.contact, items: [], buckets: Object.fromEntries(BUCKETS.map((b) => [b.key, 0])), total: 0, after: 0 };
    const k = bucketOf(i, at);
    row.items.push(i);
    row.buckets[k] = r2(row.buckets[k] + i.left);
    row.total = r2(row.total + i.left);
    row.after = r2(row.after + i.after);
    totals[k] = r2(totals[k] + i.left);
    by.set(i.contact, row);
  }
  const rows = [...by.values()].sort((a, b) => b.total - a.total);
  return { rows, totals, total: r2(rows.reduce((a, r) => a + r.total, 0)), after: r2(rows.reduce((a, r) => a + r.after, 0)) };
}

/** VAT bad debt relief: a debt written off in the accounts can have its VAT back once it is six months past its due date. */
export function vatReliefFrom(i: Pick<OpenItem, "date" | "due">): string {
  return addMonths(dueOf(i), 6);
}

export type BadPick = { amount: number; mode: "write" | "provide"; vat?: boolean };
export type Picks = Record<string, BadPick>;
export type Acct = { code: string; name: string };
export type JournalLine = { Code: string; Detail: string; dr: number; cr: number; Remark?: string };

/** What a tick means for one item: the amount (capped at what's owed), and how much VAT relief comes with it. */
export function pickFor(i: OpenItem, p: BadPick | undefined, at: string, cashVat = false): { amount: number; vat: number; reliefOk: boolean } | undefined {
  if (!p || i.left <= 0) return undefined;
  const amount = r2(Math.max(0, Math.min(p.amount || i.left, i.left)));
  if (!amount) return undefined;
  const reliefOk = !cashVat && i.vat > 0 && vatReliefFrom(i) <= at;
  const vat = p.mode === "write" && p.vat && reliefOk ? r2((i.vat * amount) / i.left) : 0;
  return { amount, vat, reliefOk };
}

export type BadDebtInput = {
  items: OpenItem[];
  picks: Picks;
  at: string;
  cashVat?: boolean;
  /** last year's provision, released this year (and the new one put in its place) */
  priorProvision?: number;
  /** customers whose balance is a credit, moved to creditors */
  moveCredits?: boolean;
  accounts: { debtors?: Acct; badDebts?: Acct; vat?: Acct; provision?: Acct; customersInCredit?: Acct };
  dateText: string;
};
export type BadDebtJournal = { lines: JournalLine[]; newAccounts: (Acct & { dest: string })[]; writtenOff: number; provided: number; vatRelief: number; released: number; credits: number };

/** The bad debt journal for the ticked items. Empty when nothing is ticked and there's nothing to release or move. */
export function badDebtJournal(x: BadDebtInput): BadDebtJournal {
  const newAccounts: BadDebtJournal["newAccounts"] = [];
  const acctOr = (a: Acct | undefined, fallback: Acct, dest: string): Acct => {
    if (a) return a;
    if (!newAccounts.some((n) => n.name === fallback.name)) newAccounts.push({ ...fallback, dest });
    return fallback;
  };
  const lines: JournalLine[] = [];
  let writtenOff = 0, provided = 0, vatRelief = 0;
  const offs: JournalLine[] = [];
  for (const i of x.items) {
    const p = pickFor(i, x.picks[itemKey(i)], x.at, x.cashVat);
    if (!p) continue;
    if (x.picks[itemKey(i)].mode === "write") {
      writtenOff = r2(writtenOff + p.amount);
      vatRelief = r2(vatRelief + p.vat);
      const d = acctOr(x.accounts.debtors, { code: "", name: "Trade debtors" }, "debtors/trade");
      offs.push({ Code: d.code, Detail: d.name, dr: 0, cr: p.amount, Remark: `Write off ${i.number} ${i.contact}` });
    } else {
      provided = r2(provided + p.amount);
    }
  }
  const released = r2(Math.max(0, x.priorProvision || 0));
  const creditTotal = x.moveCredits ? r2(-agedRows(x.items, x.at).rows.filter((r) => r.total < 0).reduce((a, r) => a + r.total, 0)) : 0;
  if (!writtenOff && !provided && !released && !creditTotal) return { lines: [], newAccounts: [], writtenOff, provided, vatRelief, released, credits: 0 };

  const bad = () => acctOr(x.accounts.badDebts, { code: "", name: "Bad debts" }, "expenditure/tb");
  const prov = () => acctOr(x.accounts.provision, { code: "", name: "Provision for doubtful debts" }, "debtors/trade");
  if (writtenOff) {
    const b = bad();
    lines.push({ Code: b.code, Detail: b.name, dr: r2(writtenOff - vatRelief), cr: 0, Remark: `Being bad debts written off at ${x.dateText}` });
    if (vatRelief) { const v = acctOr(x.accounts.vat, { code: "", name: "VAT" }, "creditors/ssot"); lines.push({ Code: v.code, Detail: v.name, dr: vatRelief, cr: 0, Remark: "VAT bad debt relief" }); }
    lines.push(...offs);
  }
  // the provision is put at what's needed now: last year's comes off, this year's goes on (shown as both, so it reads clearly)
  if (released) {
    const p = prov(), b = bad();
    lines.push({ Code: p.code, Detail: p.name, dr: released, cr: 0, Remark: "Release of last year's provision" });
    lines.push({ Code: b.code, Detail: b.name, dr: 0, cr: released });
  }
  if (provided) {
    const p = prov(), b = bad();
    lines.push({ Code: b.code, Detail: b.name, dr: provided, cr: 0, Remark: `Being provision for doubtful debts at ${x.dateText}` });
    lines.push({ Code: p.code, Detail: p.name, dr: 0, cr: provided });
  }
  if (creditTotal) {
    const d = acctOr(x.accounts.debtors, { code: "", name: "Trade debtors" }, "debtors/trade");
    const c = acctOr(x.accounts.customersInCredit, { code: "", name: "Customers in credit" }, "creditors/other");
    lines.push({ Code: d.code, Detail: d.name, dr: creditTotal, cr: 0, Remark: "Customers in credit shown as creditors" });
    lines.push({ Code: c.code, Detail: c.name, dr: 0, cr: creditTotal });
  }
  return { lines, newAccounts, writtenOff, provided, vatRelief, released, credits: creditTotal };
}

/** The provision at the year end from a year's ticks: carried to next year, to be released there. */
export function provisionFrom(items: OpenItem[], picks: Picks, at: string): number {
  return r2(items.reduce((a, i) => { const p = picks[itemKey(i)]; const f = p?.mode === "provide" ? pickFor(i, p, at) : undefined; return a + (f?.amount || 0); }, 0));
}
