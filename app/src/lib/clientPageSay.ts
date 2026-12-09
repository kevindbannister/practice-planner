// The one-line summaries at the top of a client's pages (Jobs & tasks, Tax payments, AML, Fees,
// Engagement): what needs attention, worked out from the records already held. Plain functions so
// the wording and the sums can be tested; the pages only show them.
import { Row } from "./schema";
import type { Item } from "./work/overview";
import { TaxPayment, owing, paymentLabel } from "./taxPayments";
import { isInForce, isLive } from "./engagements";

export type Tone = "ok" | "warn" | "bad" | "info";
export type Say = { tone: Tone; lead: string; rest?: string };

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const gbp = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
const DONE = new Set(["Complete", "Cancelled", "Done"]);

/**
 * Jobs & tasks: what's open, what's overdue and what's waiting on the client. Takes the same work
 * items as the Work overview table below it (lib/work/overview), so the numbers always agree.
 */
export function workSay(items: Pick<Item, "kind" | "state" | "overdue" | "waitingClient" | "due">[], today: string): Say {
  const open = items.filter((i) => i.state !== "done");
  const jobs = open.filter((i) => i.kind === "job").length;
  const tasks = open.length - jobs;
  const overdue = open.filter((i) => i.overdue);
  const waiting = open.filter((i) => i.waitingClient);
  const soon = open.filter((i) => !i.overdue && i.due && i.due >= today && i.due <= addDays(today, 14));
  if (!open.length) return { tone: "ok", lead: "Nothing open.", rest: "No jobs or tasks are in progress for this client." };
  const counts = `${plural(jobs, "job")} and ${plural(tasks, "task")} open.`;
  const waitText = waiting.length ? ` ${plural(waiting.length, "item")} waiting on the client.` : "";
  const soonText = soon.length ? ` ${plural(soon.length, "deadline")} in the next 2 weeks.` : "";
  if (overdue.length) return { tone: "bad", lead: `${plural(overdue.length, "item")} overdue.`, rest: `${counts}${waitText}${soonText}` };
  if (waiting.length) return { tone: "warn", lead: `${plural(waiting.length, "item")} waiting on the client.`, rest: `${counts} Nothing is overdue.${soonText}` };
  return { tone: "info", lead: counts, rest: `Nothing is overdue.${soonText}` };
}

export const TAX_NAME: Record<TaxPayment["Tax"], string> = { SA: "Self Assessment", CT: "Corporation tax", VAT: "VAT", PAYE: "PAYE", OTHER: "Other" };

/** Tax payments: what's overdue, and what's due in the next 90 days with the biggest one named. */
export function taxSay(payments: TaxPayment[], today: string): Say {
  const due = payments.filter(owing);
  const overdue = due.filter((p) => str(p.DueDate) < today);
  const next = due.filter((p) => str(p.DueDate) >= today && str(p.DueDate) <= addDays(today, 90));
  const sum = (l: TaxPayment[]) => l.reduce((t, p) => t + Number(p.Amount), 0);
  if (!payments.length) return { tone: "info", lead: "No tax payments recorded.", rest: "Add them below to see what's due and to send reminders." };
  const big = [...next].sort((a, b) => Number(b.Amount) - Number(a.Amount))[0];
  const nextText = next.length ? `${gbp(sum(next))} is due to HMRC in the next 90 days${big ? `; the biggest is ${paymentLabel(big)}, ${gbp(Number(big.Amount))} on ${fmtShort(str(big.DueDate))}` : ""}.` : "Nothing is due in the next 90 days.";
  if (overdue.length) return { tone: "bad", lead: `${gbp(sum(overdue))} looks overdue (${plural(overdue.length, "payment")} not marked paid).`, rest: nextText };
  if (next.length) return { tone: "warn", lead: nextText.replace(/;.*$/, "."), rest: big ? `The biggest is ${paymentLabel(big)}: ${gbp(Number(big.Amount))} on ${fmtShort(str(big.DueDate))}.` : undefined };
  return { tone: "ok", lead: "Nothing due in the next 90 days.", rest: "Every recorded payment is paid or further off." };
}

/** The next three calendar months of unpaid tax, split by tax, for the bar chart. */
export function taxMonths(payments: TaxPayment[], today: string, months = 3): { month: string; label: string; total: number; parts: { tax: TaxPayment["Tax"]; amount: number }[] }[] {
  const out = [];
  const [y, m] = today.split("-").map(Number);
  for (let i = 0; i < months; i++) {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    const key = d.toISOString().slice(0, 7);
    const these = payments.filter((p) => owing(p) && str(p.DueDate).startsWith(key) && str(p.DueDate) >= today);
    const by = new Map<TaxPayment["Tax"], number>();
    for (const p of these) by.set(p.Tax, (by.get(p.Tax) || 0) + Number(p.Amount));
    const parts = [...by].map(([tax, amount]) => ({ tax, amount })).sort((a, b) => b.amount - a.amount);
    out.push({ month: key, label: d.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }), total: parts.reduce((t, x) => t + x.amount, 0), parts });
  }
  return out;
}

function fmtShort(iso: string): string {
  return iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "";
}

/** AML: the position in words. */
export function amlSay(p: { state: string; risk: string; reviewDate: string; daysToReview: number | null }): Say {
  const risk = p.risk ? `${p.risk[0].toUpperCase()}${p.risk.slice(1)} risk` : "";
  switch (p.state) {
    case "overdue": return { tone: "bad", lead: `Review overdue by ${plural(-(p.daysToReview || 0), "day")}.`, rest: `${risk ? `${risk}. ` : ""}Start a review below.` };
    case "soon": return { tone: "warn", lead: `Review due in ${plural(p.daysToReview || 0, "day")}.`, rest: `${risk ? `${risk}. ` : ""}A short review is enough if nothing has changed.` };
    case "current": return { tone: "ok", lead: `${risk || "Checks"} up to date.`, rest: p.reviewDate ? `Next review ${fmtShort(p.reviewDate)} ${p.reviewDate.slice(0, 4)}${p.daysToReview !== null ? `, in ${plural(p.daysToReview, "day")}` : ""}.` : undefined };
    case "inprogress": return { tone: "warn", lead: "An assessment is in progress.", rest: "Finish it and send it for approval below." };
    case "declined": return { tone: "bad", lead: "The assessment wasn't approved.", rest: "See the reviewer's note below." };
    case "stopped": return { tone: "bad", lead: "Due diligence wasn't completed.", rest: "We shouldn't act until it is." };
    default: return { tone: "bad", lead: "No AML assessment on file.", rest: "Start one below before doing any work." };
  }
}

/** Fees: recovery against the firm's line, or why it can't be worked out. */
export function feesSay(agreedPence: number, pct: number | null, minutes: number): Say {
  if (!agreedPence) return { tone: "warn", lead: "No fees agreed yet.", rest: "Add the services and fees below so recovery can be worked out." };
  if (pct === null || !minutes) return { tone: "info", lead: `${gbp(agreedPence / 100)} a year agreed.`, rest: "No time recorded in the last 12 months, so recovery can't be worked out yet." };
  if (pct < 80) return { tone: "bad", lead: `Recovery ${pct}%: the fee doesn't cover the time.`, rest: `${gbp(agreedPence / 100)} a year agreed. Look at which services take longer than their fee allows.` };
  if (pct < 100) return { tone: "warn", lead: `Recovery ${pct}%: slightly under.`, rest: `${gbp(agreedPence / 100)} a year agreed, against a little more time at charge rates.` };
  return { tone: "ok", lead: `Fees are on track: recovery ${pct}%.`, rest: `${gbp(agreedPence / 100)} a year agreed, covering the time spent in the last 12 months.` };
}

export type ScopeRow = { key: string; inLetter: "signed" | "unsigned" | "none"; weDo: boolean; billed: boolean };

/**
 * Engagement scope check: each service the client has (in the schedule, a live job or any letter),
 * whether a signed letter covers it, whether we do the work, and whether a fee is set for it.
 */
export function scopeCheck(clientKey: string, engagements: Row[], clientServices: Row[], jobs: Row[]): ScopeRow[] {
  const read = (v: unknown): string[] => { try { const a = JSON.parse(str(v) || "[]"); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };
  const mine = engagements.filter((e) => str(e.ClientKey) === clientKey);
  const signed = new Set(mine.filter(isInForce).flatMap((e) => read(e.ServiceKeys)));
  const live = new Set(mine.filter(isLive).flatMap((e) => read(e.ServiceKeys)));
  const sched = clientServices.filter((s) => str(s.ClientKey) === clientKey && s.Off !== true && str(s.Off) !== "true" && !str(s.EndedOn) && str(s.ServiceKey));
  const doing = new Set([...sched.map((s) => str(s.ServiceKey)), ...jobs.filter((j) => str(j.ClientKey) === clientKey && str(j.ServiceKey) && !DONE.has(str(j.Status))).map((j) => str(j.ServiceKey))]);
  const billed = new Set(sched.filter((s) => Number(s.Fee || s.AnnualFee || 0) > 0).map((s) => str(s.ServiceKey)));
  const keys = [...new Set([...doing, ...live])].sort();
  return keys.map((key) => ({ key, inLetter: signed.has(key) ? "signed" : live.has(key) ? "unsigned" : "none", weDo: doing.has(key), billed: billed.has(key) }));
}

/** Engagement: is there a signed letter, and does it cover the work we do. */
export function engagementSay(rows: ScopeRow[], name: (k: string) => string): Say {
  const outside = rows.filter((r) => r.weDo && r.inLetter === "none");
  const waiting = rows.filter((r) => r.weDo && r.inLetter === "unsigned");
  if (!rows.length) return { tone: "info", lead: "No services recorded yet.", rest: "Add their services, then draft a letter from them." };
  if (outside.length) return { tone: "bad", lead: `${plural(outside.length, "service")} we do ${outside.length === 1 ? "isn't" : "aren't"} in any letter: ${outside.map((r) => name(r.key)).join(", ")}.`, rest: "Work outside the letter isn't covered by our terms." };
  if (waiting.length) return { tone: "warn", lead: `Waiting for a signature on ${waiting.map((r) => name(r.key)).join(", ")}.`, rest: "Everything else is covered by a signed letter." };
  return { tone: "ok", lead: "Every service we do is covered by a signed letter." };
}
