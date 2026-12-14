// The Leads page laid out like Jobs: each lead as one line every view reads the same way: who, what kind, where they came
// from, who owns them, whether anyone has spoken to them yet, their deals and value, the next thing to do and the last contact.
// The filters, quick filters, totals and the CSV export work on those lines. Nothing here changes a record.
import { Row } from "./schema";
import { Lead, Opp, outcomeOf } from "./sales";
import { daysBetween } from "./salesFlow";
import { leadContact } from "./salesHome";
import { addDays } from "./planning";

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const day = (v: unknown) => str(v).slice(0, 10);
const same = (a: string, b: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export type LeadStatus = "open" | "converted" | "closed";
export type LeadLine = {
  key: string; lead: Lead; name: string; kind: string; source: string; owner: string; status: LeadStatus; received: string;
  contact: string; email: string; phone: string; lastContact: string; notContacted: number | null; followLate: boolean; noDeal: boolean;
  deals: number; value: number; firstDeal: string; ask: string; next: string; nextDue: string; clientKey: string; updated: string;
};

export function leadLine(l: Lead, opps: Opp[], activities: Row[], today: string): LeadLine {
  const mine = opps.filter((o) => o.LeadKey === l.Key);
  const open = mine.filter((o) => outcomeOf(o) === "open");
  const status: LeadStatus = l.Status === "converted" ? "converted" : l.Status === "closed" ? "closed" : "open";
  const last = leadContact(l, opps, activities);
  const received = day(l.Received || l.Created);
  const soonest = [...open].filter((o) => o.FollowUp).sort((a, b) => day(a.FollowUp).localeCompare(day(b.FollowUp)))[0];
  return {
    key: String(l.Key), lead: l, name: String(l.Title || "Unnamed lead"), kind: l.Kind === "individual" ? "Individual" : "Business", source: str(l.Source), owner: str(l.Owner), status, received,
    contact: str(l.ContactName), email: str(l.Email), phone: str(l.Phone), lastContact: last,
    notContacted: status === "open" && !last ? Math.max(0, daysBetween(received || today, today)) : null,
    followLate: open.some((o) => o.FollowUp && day(o.FollowUp) < today), noDeal: status === "open" && !open.length,
    deals: open.length, value: open.reduce((t, o) => t + (Number(o.Value) || 0), 0), firstDeal: open[0] ? String(open[0].Key) : "",
    ask: str(open[0]?.Title || mine[0]?.Title) || str(l.Notes).split("\n")[0].slice(0, 120),
    next: soonest ? str(soonest.NextAction) || `Follow up: ${soonest.Title}` : "", nextDue: soonest ? day(soonest.FollowUp) : "",
    clientKey: str(l.ClientKey), updated: day(l.Updated),
  };
}

export type LeadQuick = "" | "fresh" | "nodeal" | "mine" | "late";
export type LeadOrder = "newest" | "name" | "value" | "contact";
export type LeadPrefs = { view: "cards" | "list"; search: string; quick: LeadQuick; source: string; owner: string; status: LeadStatus | "all"; order: LeadOrder };
export const DEFAULT_LEAD_PREFS: LeadPrefs = { view: "cards", search: "", quick: "", source: "", owner: "", status: "open", order: "newest" };
export const CLEAR_LEAD_FILTERS: Partial<LeadPrefs> = { search: "", quick: "", source: "", owner: "", status: "open" };
export const LEAD_QUICK: [Exclude<LeadQuick, "">, string, string][] = [
  ["fresh", "Not contacted", "Nobody has spoken to them yet"], ["nodeal", "No deal yet", "Open leads with no open deal"],
  ["mine", "Mine", "Leads you own"], ["late", "Follow-up late", "A deal's follow-up date has passed"],
];
export const LEAD_ORDER: [LeadOrder, string][] = [["newest", "Newest first"], ["name", "Name"], ["value", "Value, highest first"], ["contact", "Longest since contact"]];
export const LEAD_STATUS: [LeadPrefs["status"], string][] = [["open", "Open"], ["converted", "Became clients"], ["closed", "Closed"], ["all", "All"]];

export function readLeadPrefs(v: unknown): LeadPrefs {
  const x = (v && typeof v === "object" ? v : {}) as Partial<LeadPrefs>;
  const pick = <T extends string>(val: unknown, ok: readonly T[], d: T): T => (ok.includes(val as T) ? (val as T) : d);
  return {
    view: pick(x.view, ["cards", "list"] as const, "cards"), search: typeof x.search === "string" ? x.search.slice(0, 100) : "",
    quick: pick(x.quick, ["", "fresh", "nodeal", "mine", "late"] as const, ""), source: typeof x.source === "string" ? x.source : "", owner: typeof x.owner === "string" ? x.owner : "",
    status: pick(x.status, ["open", "converted", "closed", "all"] as const, "open"), order: pick(x.order, ["newest", "name", "value", "contact"] as const, "newest"),
  };
}

const quickOk = (l: LeadLine, q: LeadQuick, me: string) =>
  !q || (q === "fresh" ? l.notContacted !== null : q === "nodeal" ? l.noDeal : q === "mine" ? same(l.owner, me) : l.followLate);
export function filterLeads(lines: LeadLine[], p: LeadPrefs, me: string): LeadLine[] {
  const q = p.search.trim().toLowerCase();
  return lines.filter((l) => (p.status === "all" || l.status === p.status)
    && (!q || `${l.name} ${l.contact} ${l.email} ${l.source} ${l.owner} ${l.ask}`.toLowerCase().includes(q))
    && quickOk(l, p.quick, me) && (!p.source || l.source === p.source) && (!p.owner || same(l.owner, p.owner)));
}
export function leadQuickCounts(lines: LeadLine[], p: LeadPrefs, me: string): Record<Exclude<LeadQuick, "">, number> {
  const n = (q: LeadQuick) => filterLeads(lines, { ...p, quick: q }, me).length;
  return { fresh: n("fresh"), nodeal: n("nodeal"), mine: n("mine"), late: n("late") };
}
export function sortLeads(lines: LeadLine[], order: LeadOrder): LeadLine[] {
  const by: Record<LeadOrder, (a: LeadLine, b: LeadLine) => number> = {
    newest: (a, b) => b.received.localeCompare(a.received),
    name: (a, b) => a.name.localeCompare(b.name),
    value: (a, b) => b.value - a.value,
    contact: (a, b) => (a.lastContact || "0000").localeCompare(b.lastContact || "0000"),
  };
  return [...lines].sort((a, b) => by[order](a, b) || a.name.localeCompare(b.name));
}
export function leadTotals(lines: LeadLine[], today: string) {
  const open = lines.filter((l) => l.status === "open");
  const since = addDays(today, -90);
  return {
    open: open.length, fresh: open.filter((l) => l.notContacted !== null).length, value: open.reduce((t, l) => t + l.value, 0),
    converted: lines.filter((l) => l.status === "converted" && (l.updated || l.received) >= since).length,
  };
}
export function leadChips(p: LeadPrefs): { key: string; label: string; value: string; clear: Partial<LeadPrefs> }[] {
  const out: { key: string; label: string; value: string; clear: Partial<LeadPrefs> }[] = [];
  if (p.search.trim()) out.push({ key: "search", label: "Search", value: p.search.trim(), clear: { search: "" } });
  if (p.quick) out.push({ key: "quick", label: "Showing", value: LEAD_QUICK.find(([k]) => k === p.quick)![1], clear: { quick: "" } });
  if (p.source) out.push({ key: "source", label: "Source", value: p.source, clear: { source: "" } });
  if (p.owner) out.push({ key: "owner", label: "Owner", value: p.owner, clear: { owner: "" } });
  if (p.status !== "open") out.push({ key: "status", label: "Status", value: LEAD_STATUS.find(([k]) => k === p.status)![1], clear: { status: "open" } });
  return out;
}
export const arrangeLeadsText = (p: LeadPrefs) => [p.view === "cards" ? "Cards" : "List", LEAD_ORDER.find(([k]) => k === p.order)![1]].join(" · ");
export function leadsCsv(lines: LeadLine[]): string[][] {
  return [["Lead", "Type", "Source", "Owner", "Status", "Received", "Contact", "Email", "Phone", "Open deals", "Value", "Last contact", "Next step", "Due"],
    ...lines.map((l) => [l.name, l.kind, l.source, l.owner, l.status, l.received, l.contact, l.email, l.phone, String(l.deals), l.value ? String(l.value) : "", l.lastContact, l.next, l.nextDue])];
}
