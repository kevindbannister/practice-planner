// The Compliance page laid out like Jobs: everything with a compliance deadline (the practice's own dates, data requests,
// breaches and complaints, AML reviews and ceased clients' records) as one kind of line, so the board (Act now, This month,
// Later, Done) and the list (grouped by area or by when) read them the same way. Nothing here changes a record.
import { POSITION_LABEL, position } from "./amlAssessment";
import {
  RETENTION_SOON_DAYS, breachUndecided, entryState, isCeased, isEntryKind, kindLabel, obligationState, readEntry, readObligation, retentionRows,
} from "./compliance";
import { daysBetween, fmtDate } from "./domain";
import { Row } from "./schema";

export type CArea = "dates" | "requests" | "aml" | "retention";
export const AREAS: [CArea, string][] = [["dates", "Our dates"], ["requests", "Requests and incidents"], ["aml", "AML reviews"], ["retention", "Retention"]];
export type CCol = "now" | "month" | "later" | "done";
export const COLS: [CCol, string][] = [["now", "Act now"], ["month", "This month"], ["later", "Later"], ["done", "Done"]];
export type CTone = "overdue" | "soon" | "later" | "none" | "done";
/** What the card's one button does: mark one of the practice's dates done, or open the page where the decision is made. */
export type CAction = { kind: "done"; label: string } | { kind: "link"; label: string; to: string };
export type CItem = {
  key: string; area: CArea; kind: string; title: string; detail: string; clientKey: string; owner: string;
  due: string; col: CCol; tone: CTone; chip: string; ico: boolean; action?: CAction; to: string; rowKey: string;
};

const str = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
const short = (d: string) => fmtDate(d, { year: false });
/** A date in a chip: the year only when it is far enough off to be mistaken for this one. */
const when = (d: string, today: string) => fmtDate(d, { year: Math.abs(daysBetween(today, d)) > 300 });
const DONE_DAYS = 90;
const MONTH_DAYS = 30;

/** "13 days late", "Due today", "Due 31 Dec". */
export function dueText(due: string, today: string, word = "Due"): string {
  if (!due) return "Set a date";
  const n = daysBetween(today, due);
  return n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : n === 0 ? `${word} today` : `${word} ${when(due, today)}`;
}
const toneOf = (due: string, today: string): CTone => {
  if (!due) return "none";
  const n = daysBetween(today, due);
  return n < 0 ? "overdue" : n <= 7 ? "soon" : "later";
};
const colOf = (due: string, today: string): CCol => (!due ? "later" : daysBetween(today, due) < 0 ? "now" : daysBetween(today, due) <= MONTH_DAYS ? "month" : "later");

export type CInput = { obligations: Row[]; log: Row[]; clients: Row[]; assessments: Row[]; onboardings: Row[]; practiceYears: number; today: string };

export function complianceItems(i: CInput): CItem[] {
  const t = i.today;
  const out: CItem[] = [];
  const name = (k: string) => str(i.clients.find((c) => str(c.Key) === k)?.Title) || k;
  const recent = (d: string) => !!d && daysBetween(d.slice(0, 10), t) <= DONE_DAYS;

  for (const r of i.obligations) {
    const o = readObligation(r);
    if (o.status === "ended") continue;
    const base = { key: `ob:${o.key}`, area: "dates" as const, kind: "Our date", title: o.title, clientKey: "", owner: o.owner, rowKey: o.key, ico: false, to: "#/compliance/obligations" };
    if (o.status === "done") {
      if (recent(o.lastDone)) out.push({ ...base, detail: "Once", due: o.lastDone, col: "done", tone: "done", chip: `Done ${short(o.lastDone)}` });
      continue;
    }
    const st = obligationState(o, t);
    const detail = [o.repeat === "none" ? "Once" : o.repeat === "yearly" ? "Every year" : o.repeat === "6months" ? "Every 6 months" : o.repeat === "quarterly" ? "Every 3 months" : "Every month", o.lastDone ? `last done ${fmtDate(o.lastDone)}` : ""].filter(Boolean).join(" · ");
    out.push({
      ...base, detail, due: st.state === "undated" ? "" : o.due, col: st.state === "undated" ? "later" : colOf(o.due, t), tone: st.state === "undated" ? "none" : toneOf(o.due, t),
      chip: dueText(st.state === "undated" ? "" : o.due, t), action: st.state === "undated" ? { kind: "link", label: "Set a date", to: "#/compliance/obligations" } : { kind: "done", label: "Done today" },
    });
  }

  for (const r of i.log.filter(isEntryKind)) {
    const e = readEntry(r);
    const st = entryState(e, t);
    const base = { key: `cl:${e.key}`, area: "requests" as const, kind: kindLabel(e.kind), title: e.summary || kindLabel(e.kind), clientKey: e.clientKey, owner: e.owner, rowKey: e.key, to: "#/compliance/requests" };
    const detail = [e.clientKey ? name(e.clientKey) : "", e.person].filter(Boolean).join(" · ");
    if (st.state === "closed") {
      if (recent(e.closed)) out.push({ ...base, detail, due: e.closed, col: "done", tone: "done", chip: `Closed ${short(e.closed)}`, ico: false });
      continue;
    }
    const ico = breachUndecided(e);
    const n = e.due ? daysBetween(t, e.due) : null;
    const chip = ico ? `ICO decision · ${n === null ? "no deadline" : n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : n === 0 ? "today" : `${n} day${n === 1 ? "" : "s"} left`}` : dueText(e.due, t);
    out.push({
      ...base, detail, due: e.due, ico, col: ico || st.state === "overdue" ? "now" : colOf(e.due, t), tone: ico ? "overdue" : toneOf(e.due, t), chip,
      action: { kind: "link", label: ico ? "Decide on the ICO" : "Close", to: "#/compliance/requests" },
    });
  }

  for (const c of i.clients.filter((x) => !isCeased(x))) {
    const ck = str(c.Key);
    const p = position(c, i.assessments, i.onboardings, t);
    if (p.state === "current") continue;
    const to = `#/clients/${encodeURIComponent(ck)}/aml`;
    const gap = p.state === "none" || p.state === "declined" || p.state === "stopped" || p.state === "overdue";
    const chip = p.state === "overdue" ? `Review ${dueText(p.reviewDate, t).toLowerCase()}` : p.state === "soon" ? `Review ${when(p.reviewDate, t)}` : POSITION_LABEL[p.state];
    out.push({
      key: `aml:${ck}`, area: "aml", kind: "AML", title: str(c.Title) || ck, detail: p.risk ? `${p.risk[0].toUpperCase()}${p.risk.slice(1)} risk${p.state === "inprogress" || p.state === "declined" ? " · new assessment started" : ""}` : "Risk not assessed yet",
      clientKey: ck, owner: str(c.Manager) || str(c.Partner), due: p.reviewDate, col: gap ? "now" : "month", tone: gap ? "overdue" : "soon", chip, ico: false, rowKey: ck, to,
      action: { kind: "link", label: "Open AML", to },
    });
  }

  for (const r of retentionRows(i.clients, i.log, i.practiceYears, t)) {
    const base = { key: `ret:${r.clientKey}`, area: "retention" as const, kind: "Records review", title: name(r.clientKey), clientKey: r.clientKey, owner: r.decidedBy, rowKey: r.clientKey, ico: false, to: "#/compliance/retention" };
    const detail = `Left ${fmtDate(r.ceasedOn)} · kept ${r.years} years`;
    if (r.state === "done") { if (recent(r.decidedOn)) out.push({ ...base, detail, due: r.decidedOn, col: "done", tone: "done", chip: `Deleted ${short(r.decidedOn)}` }); continue; }
    if (r.state === "approved") { out.push({ ...base, detail, due: r.decidedOn, col: "month", tone: "soon", chip: "Deletion approved", action: { kind: "link", label: "Mark as deleted", to: base.to } }); continue; }
    out.push({
      ...base, detail, due: r.reviewOn, col: r.state === "due" ? "now" : r.state === "soon" && r.days <= MONTH_DAYS ? "month" : "later",
      tone: r.state === "due" ? "overdue" : r.state === "soon" ? (r.days <= 7 ? "soon" : "later") : "later",
      chip: r.state === "due" ? "Review due" : `Review ${when(r.reviewOn, t)}`, action: r.state === "due" || (r.state === "soon" && r.days <= RETENTION_SOON_DAYS) ? { kind: "link", label: "Review", to: base.to } : undefined,
    });
  }
  return out;
}

export type CView = "board" | "list";
export type CQuick = "" | "overdue" | "week" | "mine" | "ico";
export type CGroup = "area" | "when";
export type CPrefs = { search: string; quick: CQuick; area: "" | CArea; owner: string; group: CGroup; showDone: boolean };
export const DEFAULT_C_PREFS: CPrefs = { search: "", quick: "", area: "", owner: "", group: "area", showDone: false };
export const CLEAR_C_FILTERS: Partial<CPrefs> = { search: "", quick: "", area: "", owner: "" };
export const C_QUICK: [Exclude<CQuick, "">, string, string][] = [
  ["overdue", "Overdue", "Past the date or deadline"], ["week", "This week", "Due in the next 7 days, or already late"],
  ["mine", "Mine", "Looked after by you"], ["ico", "Breaches", "Breaches where nobody has decided whether to tell the ICO"],
];

export function readCPrefs(v: unknown): CPrefs {
  const x = (v && typeof v === "object" ? v : {}) as Partial<CPrefs>;
  const pick = <T extends string>(val: unknown, ok: readonly T[], d: T): T => (ok.includes(val as T) ? (val as T) : d);
  return {
    search: typeof x.search === "string" ? x.search.slice(0, 100) : "", quick: pick(x.quick, ["", "overdue", "week", "mine", "ico"] as const, ""),
    area: pick(x.area, ["", "dates", "requests", "aml", "retention"] as const, ""), owner: typeof x.owner === "string" ? x.owner : "",
    group: pick(x.group, ["area", "when"] as const, "area"), showDone: x.showDone === true,
  };
}

const quickMatch = (it: CItem, q: CQuick, me: string, today: string) =>
  !q || (q === "overdue" ? it.col !== "done" && it.tone === "overdue"
    : q === "week" ? it.col !== "done" && (it.tone === "overdue" || (!!it.due && daysBetween(today, it.due) <= 7))
      : q === "mine" ? !!me && it.owner.toLowerCase() === me.toLowerCase() : it.ico);

export function filterItems(items: CItem[], p: CPrefs, me: string, today: string): CItem[] {
  const q = p.search.trim().toLowerCase();
  return items.filter((it) => (p.showDone || it.col !== "done")
    && (!q || `${it.kind} ${it.title} ${it.detail} ${it.owner} ${it.chip}`.toLowerCase().includes(q))
    && quickMatch(it, p.quick, me, today)
    && (!p.area || it.area === p.area)
    && (!p.owner || it.owner.toLowerCase() === p.owner.toLowerCase()));
}

export function quickCounts(items: CItem[], p: CPrefs, me: string, today: string): Record<Exclude<CQuick, "">, number> {
  const n = (q: CQuick) => filterItems(items, { ...p, quick: q }, me, today).length;
  return { overdue: n("overdue"), week: n("week"), mine: n("mine"), ico: n("ico") };
}

/** Soonest first, undated last; done items most recent first. */
export function sortItems(items: CItem[]): CItem[] {
  return [...items].sort((a, b) => (a.col === "done" && b.col === "done" ? b.due.localeCompare(a.due) : (Number(b.ico) - Number(a.ico)) || (a.due || "9999").localeCompare(b.due || "9999")) || a.title.localeCompare(b.title));
}

export type CGroupOut = { key: string; label: string; items: CItem[] };
export function boardColumns(items: CItem[], showDone: boolean): CGroupOut[] {
  return COLS.filter(([k]) => showDone || k !== "done").map(([k, label]) => ({ key: k, label, items: sortItems(items.filter((it) => it.col === k)) }));
}
export function listGroups(items: CItem[], group: CGroup): CGroupOut[] {
  const defs = group === "area" ? AREAS : COLS;
  return defs.map(([k, label]) => ({ key: k, label, items: sortItems(items.filter((it) => (group === "area" ? it.area : it.col) === k)) })).filter((g) => g.items.length);
}

export type CTotals = { now: number; month: number; ico: number; amlGaps: number; records: number };
export function cTotals(items: CItem[]): CTotals {
  const open = items.filter((it) => it.col !== "done");
  return {
    now: open.filter((it) => it.col === "now").length, month: open.filter((it) => it.col === "month").length, ico: open.filter((it) => it.ico).length,
    amlGaps: open.filter((it) => it.area === "aml" && it.col === "now").length, records: open.filter((it) => it.area === "retention" && (it.col === "now" || it.col === "month")).length,
  };
}

export type CChip = { key: string; label: string; value: string; clear: Partial<CPrefs> };
export function cChips(p: CPrefs): CChip[] {
  const out: CChip[] = [];
  if (p.search.trim()) out.push({ key: "search", label: "Search", value: p.search.trim(), clear: { search: "" } });
  if (p.quick) out.push({ key: "quick", label: "Showing", value: C_QUICK.find(([k]) => k === p.quick)![1], clear: { quick: "" } });
  if (p.area) out.push({ key: "area", label: "Area", value: AREAS.find(([k]) => k === p.area)![1], clear: { area: "" } });
  if (p.owner) out.push({ key: "owner", label: "Looked after by", value: p.owner, clear: { owner: "" } });
  return out;
}

export function arrangeCText(view: CView, p: CPrefs): string {
  return [view === "board" ? "Board" : `List by ${p.group === "area" ? "area" : "when"}`, "Soonest first", p.showDone ? "With done" : ""].filter(Boolean).join(" · ");
}

export function complianceCsv(items: CItem[], nameOf: (k: string) => string): string[][] {
  const area = (a: CArea) => AREAS.find(([k]) => k === a)![1];
  const col = (c: CCol) => COLS.find(([k]) => k === c)![1];
  return [["Area", "What", "Item", "Client", "Detail", "Due", "When", "Status", "Looked after by"],
    ...items.map((it) => [area(it.area), it.kind, it.title, it.clientKey ? nameOf(it.clientKey) : "", it.detail, it.due, col(it.col), it.chip, it.owner])];
}
