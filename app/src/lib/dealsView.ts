// The Pipeline page laid out like Jobs: each deal (opportunity) as one line that every view reads the same way: who it's
// with, what it's for, its follow-up date (late, this week, later or none), how far along the stages it is, its value and
// owner. The filters, quick filters, totals and the CSV export work on those lines. Nothing here changes a record.
import { Opp, Stage, outcomeOf } from "./sales";
import { addDays } from "./planning";

export type DealState = "late" | "soon" | "later" | "none" | "won" | "lost" | "deferred";
export type DealLine = {
  key: string; opp: Opp; name: string; title: string; services: string; stage: string; stageName: string; stageNo: number; stageCount: number; progress: number;
  value: number; owner: string; follow: string; state: DealState; nextAction: string; lastContact: string; since: string; daysInStage: number | null; outcome: ReturnType<typeof outcomeOf>;
  reason: string; clientKey: string; leadKey: string;
};

const day = (v: unknown) => String(v || "").slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export function dealLine(o: Opp, stages: Stage[], today: string, nameOf: (o: Opp) => string): DealLine {
  const out = outcomeOf(o);
  const i = Math.max(0, stages.findIndex((s) => s.key === o.Stage));
  const st = stages[i] || stages[0];
  const follow = day(o.FollowUp);
  const state: DealState = out !== "open" ? out : !follow ? "none" : follow < today ? "late" : follow <= addDays(today, 7) ? "soon" : "later";
  const since = day(o.StageSince);
  return {
    key: String(o.Key), opp: o, name: nameOf(o) || "No client or lead", title: String(o.Title || ""), services: String(o.Services || ""),
    stage: st?.key || String(o.Stage || ""), stageName: st?.label || String(o.Stage || ""), stageNo: i + 1, stageCount: Math.max(stages.length, 1),
    progress: out === "won" ? 100 : Math.round(((i + 1) / Math.max(stages.length, 1)) * 100),
    value: Number(o.Value) || 0, owner: String(o.Owner || ""), follow, state, nextAction: String(o.NextAction || ""), lastContact: day(o.LastContact),
    since, daysInStage: since && out === "open" ? Math.max(0, daysBetween(since, today)) : null, outcome: out,
    reason: out === "lost" ? String(o.LostReason || "") : out === "deferred" && o.DeferUntil ? `Until ${day(o.DeferUntil)}` : "",
    clientKey: String(o.ClientKey || ""), leadKey: String(o.LeadKey || ""),
  };
}

export type DealView = "board" | "list";
export type Quick = "" | "mine" | "late" | "week" | "none";
export type DealOrder = "board" | "follow" | "value" | "name";
export type DealPrefs = { view: DealView; search: string; quick: Quick; owner: string; stage: string; kind: "" | "client" | "lead"; order: DealOrder; showWon: boolean; showClosed: boolean };
export const DEFAULT_DEAL_PREFS: DealPrefs = { view: "board", search: "", quick: "", owner: "", stage: "", kind: "", order: "board", showWon: true, showClosed: false };
export const DEAL_ORDER: [DealOrder, string][] = [["board", "Board position"], ["follow", "Follow-up date"], ["value", "Value, highest first"], ["name", "Client or lead"]];
export const QUICK: [Exclude<Quick, "">, string, string][] = [["mine", "Mine", "Deals you own"], ["late", "Late", "Follow-up date has passed"], ["week", "This week", "Follow up in the next 7 days"], ["none", "No date", "No follow-up date set"]];
export const CLEAR_DEAL_FILTERS: Partial<DealPrefs> = { search: "", quick: "", owner: "", stage: "", kind: "" };

export function readDealPrefs(v: unknown): DealPrefs {
  const x = (v && typeof v === "object" ? v : {}) as Partial<DealPrefs>;
  const pick = <T extends string>(val: unknown, ok: readonly T[], d: T): T => (ok.includes(val as T) ? (val as T) : d);
  return {
    view: pick(x.view, ["board", "list"] as const, "board"), search: typeof x.search === "string" ? x.search.slice(0, 100) : "",
    quick: pick(x.quick, ["", "mine", "late", "week", "none"] as const, ""), owner: typeof x.owner === "string" ? x.owner : "", stage: typeof x.stage === "string" ? x.stage : "",
    kind: pick(x.kind, ["", "client", "lead"] as const, ""), order: pick(x.order, ["board", "follow", "value", "name"] as const, "board"),
    showWon: typeof x.showWon === "boolean" ? x.showWon : true, showClosed: x.showClosed === true,
  };
}

const quickMatch = (l: DealLine, q: Quick, me: string) =>
  !q || (q === "mine" ? !!me && l.owner.toLowerCase() === me.toLowerCase() : q === "late" ? l.state === "late" : q === "week" ? l.state === "late" || l.state === "soon" : l.state === "none");

/** The deals a set of preferences shows. Won deals stay on the board (in the won stage) unless hidden; lost and deferred only when asked. */
export function filterDeals(lines: DealLine[], p: DealPrefs, me: string): DealLine[] {
  const q = p.search.trim().toLowerCase();
  return lines.filter((l) =>
    (l.outcome === "open" || (l.outcome === "won" ? p.showWon : p.showClosed))
    && (!q || `${l.name} ${l.title} ${l.services} ${l.owner} ${l.nextAction}`.toLowerCase().includes(q))
    && quickMatch(l, p.quick, me)
    && (!p.owner || l.owner.toLowerCase() === p.owner.toLowerCase())
    && (!p.stage || l.stage === p.stage)
    && (!p.kind || (p.kind === "client" ? !!l.clientKey : !l.clientKey)));
}

/** How many deals each quick filter would show, with everything else as it is. */
export function quickCounts(lines: DealLine[], p: DealPrefs, me: string): Record<Exclude<Quick, "">, number> {
  const n = (q: Quick) => filterDeals(lines, { ...p, quick: q }, me).length;
  return { mine: n("mine"), late: n("late"), week: n("week"), none: n("none") };
}

export function sortDeals(lines: DealLine[], order: DealOrder): DealLine[] {
  const byBoard = (a: DealLine, b: DealLine) => (Number(a.opp.Order) || 0) - (Number(b.opp.Order) || 0) || a.key.localeCompare(b.key);
  const cmp: Record<DealOrder, (a: DealLine, b: DealLine) => number> = {
    board: byBoard,
    follow: (a, b) => (a.follow || "9999").localeCompare(b.follow || "9999") || byBoard(a, b),
    value: (a, b) => b.value - a.value || byBoard(a, b),
    name: (a, b) => a.name.localeCompare(b.name) || byBoard(a, b),
  };
  return [...lines].sort(cmp[order]);
}

export type DealGroup = { key: string; label: string; lines: DealLine[]; value: number; tone?: string; drop: boolean };
/** Board columns and list sections: one per stage (won deals in the won stage), then Lost and Deferred when shown. */
export function groupDeals(lines: DealLine[], stages: Stage[], p: DealPrefs): DealGroup[] {
  const sum = (ls: DealLine[]) => ls.reduce((t, l) => t + l.value, 0);
  const out: DealGroup[] = stages.map((s) => {
    const ls = sortDeals(lines.filter((l) => (l.outcome === "open" || l.outcome === "won") && l.stage === s.key), p.order);
    return { key: s.key, label: s.label, lines: ls, value: sum(ls), tone: s.won ? "won" : undefined, drop: true };
  });
  // a won deal whose stage isn't the won stage still shows, in the won column
  const won = stages.find((s) => s.won) || stages[stages.length - 1];
  const stray = lines.filter((l) => l.outcome === "won" && !stages.some((s) => s.key === l.stage));
  if (stray.length && won) { const g = out.find((x) => x.key === won.key)!; g.lines = [...g.lines, ...stray]; g.value = sum(g.lines); }
  if (p.showClosed) {
    for (const [k, label] of [["lost", "Lost"], ["deferred", "Deferred"]] as const) {
      const ls = sortDeals(lines.filter((l) => l.outcome === k), p.order);
      if (ls.length) out.push({ key: `x-${k}`, label, lines: ls, value: sum(ls), tone: k, drop: false });
    }
  }
  return out;
}

export type DealTotals = { open: number; value: number; late: number; week: number; won: number; wonValue: number; closed: number };
export function dealTotals(lines: DealLine[]): DealTotals {
  const open = lines.filter((l) => l.outcome === "open");
  const won = lines.filter((l) => l.outcome === "won");
  return {
    open: open.length, value: open.reduce((t, l) => t + l.value, 0), late: open.filter((l) => l.state === "late").length,
    week: open.filter((l) => l.state === "soon").length, won: won.length, wonValue: won.reduce((t, l) => t + l.value, 0),
    closed: lines.filter((l) => l.outcome === "lost" || l.outcome === "deferred").length,
  };
}

/** The follow-up chip's words. */
export function followText(l: DealLine, today: string): string {
  if (l.state === "won") return "Won";
  if (l.state === "lost") return l.reason ? `Lost · ${l.reason}` : "Lost";
  if (l.state === "deferred") return l.reason ? `Deferred · ${l.reason.toLowerCase()}` : "Deferred";
  if (!l.follow) return "No follow-up";
  const n = daysBetween(today, l.follow);
  return n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
}

export type DealChip = { key: string; label: string; value: string; clear: Partial<DealPrefs> };
export function dealChips(p: DealPrefs, stageName: (k: string) => string): DealChip[] {
  const out: DealChip[] = [];
  if (p.search.trim()) out.push({ key: "search", label: "Search", value: p.search.trim(), clear: { search: "" } });
  if (p.quick) out.push({ key: "quick", label: "Showing", value: QUICK.find(([k]) => k === p.quick)![1], clear: { quick: "" } });
  if (p.owner) out.push({ key: "owner", label: "Owner", value: p.owner, clear: { owner: "" } });
  if (p.stage) out.push({ key: "stage", label: "Stage", value: stageName(p.stage), clear: { stage: "" } });
  if (p.kind) out.push({ key: "kind", label: "With", value: p.kind === "client" ? "Clients" : "Leads", clear: { kind: "" } });
  return out;
}

export function arrangeDealsText(p: DealPrefs): string {
  return [p.view === "board" ? "Board" : "List", DEAL_ORDER.find(([k]) => k === p.order)![1], p.showWon ? "" : "Won hidden", p.showClosed ? "With lost and deferred" : ""].filter(Boolean).join(" · ");
}

export function dealsCsv(lines: DealLine[]): string[][] {
  return [["Client or lead", "Deal", "Services", "Stage", "Outcome", "Value", "Owner", "Follow up", "Next action", "Last contact", "Days in stage"],
    ...lines.map((l) => [l.name, l.title, l.services, l.stageName, l.outcome, l.value ? String(l.value) : "", l.owner, l.follow, l.nextAction, l.lastContact, l.daysInStage === null ? "" : String(l.daysInStage)])];
}
