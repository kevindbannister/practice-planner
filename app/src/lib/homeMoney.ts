// The two money tiles on Home. "Work not yet billed": agreed one-off charges not yet invoiced. "Owed over 60 days": unpaid
// invoices more than 60 days past due, as last read from Xero on the Billing page. Home never reads Xero itself; it shows the
// figure from the last read, with when that was. Only totals and a count are kept, never invoice or client details.
import { daysLate, toInvoice } from "./collections";
import { readCharge } from "./fees";
import type { Row } from "./schema";
import type { InvoiceRow } from "./xeroInvoices";

const r2 = (n: number) => Math.round(n * 100) / 100;
const daysSince = (from: string, to: string) => Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86400000);

/** Agreed charges waiting to be invoiced, net of VAT: the total, how many, and how much was agreed more than `old` days ago. */
export function unbilled(charges: Row[], today: string, old = 60): { total: number; count: number; oldTotal: number } {
  let total = 0, oldTotal = 0, count = 0;
  for (const r of toInvoice(charges)) {
    const c = readCharge(r);
    total += c.amount; count++;
    if (c.agreedOn && /^\d{4}-\d{2}-\d{2}/.test(c.agreedOn) && daysSince(c.agreedOn, today) > old) oldTotal += c.amount;
  }
  return { total: r2(total), count, oldTotal: r2(oldTotal) };
}

export type OwedSummary = { at: string; total: number; clients: number };

/** Unpaid invoices more than `days` past their due date: the balance owed and how many clients owe it. */
export function owedOver(debts: (Pick<InvoiceRow, "due" | "balance"> & { clientKey?: string; contact?: string })[], today: string, at: string, days = 60): OwedSummary {
  const late = debts.filter((d) => d.balance > 0 && daysLate(d, today) > days);
  return { at, total: r2(late.reduce((a, d) => a + d.balance, 0)), clients: new Set(late.map((d) => d.clientKey || d.contact || "")).size };
}

export function readOwed(raw: unknown): OwedSummary | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const total = Number(o.total), clients = Number(o.clients);
  if (typeof o.at !== "string" || !Number.isFinite(Date.parse(o.at)) || !Number.isFinite(total) || !Number.isFinite(clients)) return undefined;
  return { at: o.at, total, clients: Math.max(0, Math.floor(clients)) };
}

export const gbp0 = (n: number) => "£" + Math.round(n).toLocaleString("en-GB");
