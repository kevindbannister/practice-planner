// Jobs: one way of reading a job, shown as a list (comfortable, or compact with every column), a board or a workload grid. Every view is built
// from the same JobLine (client, work, next deadline, stage, records, status, who, fee), filtered and grouped the same
// way; a view only changes how the lines are laid out.
import { Row } from "./schema";
import { daysBetween, fmtDate, holdLabel, isOnHold, isOpen } from "./domain";
import { addDays, mondayOf } from "./planning";
import { Lane, buildLanes, subLaneOf } from "./boardLanes";
import { CustomDef, Values, displayValue } from "./customFields";
import { FieldId, canGroup, compareField, fieldDirWords, fieldGroups, fieldOf, isFieldId, readFieldList } from "./customView";

export type ViewKey = "list" | "board" | "workload";
export const VIEWS: [ViewKey, string][] = [["list", "List"], ["board", "Board"], ["workload", "Workload"]];
/** The old Table view is the List with compact rows: its links and saved views land there. */
export const viewOf = (v: unknown): { view: ViewKey; compact?: true } => (v === "table" ? { view: "list", compact: true } : { view: (VIEWS.find(([k]) => k === v)?.[0] || "list") as ViewKey });

export type DueState = "overdue" | "soon" | "hold" | "later" | "none" | "done";
export const DUE_LABEL: Record<DueState, string> = { overdue: "Overdue", soon: "Due soon", hold: "On hold", later: "Later", none: "No deadline", done: "Complete" };

export type StatusKey = "start" | "progress" | "client" | "finalise" | "hold" | "done";
export const STATUSES: [StatusKey, string][] = [["start", "Not started"], ["progress", "In progress"], ["client", "With the client"], ["finalise", "Ready to finalise"], ["hold", "On hold"], ["done", "Complete"]];
export const STATUS_LABEL = Object.fromEntries(STATUSES) as Record<StatusKey, string>;
/** The status filter: any number of statuses (an older saved copy holds just one, as a word). */
export function readStatuses(v: unknown): StatusKey[] {
  const keys = STATUSES.map(([k]) => k);
  const list = Array.isArray(v) ? v : typeof v === "string" && v ? [v] : [];
  return keys.filter((k) => list.includes(k));
}

/** The page's own groupings, or one of your own fields ("cf:<key>"). */
export type GroupBy = BuiltGroup | FieldId;
export type BuiltGroup = "type" | "client" | "week" | "status" | "person" | "none";
export const GROUP_BY: [BuiltGroup, string][] = [["type", "Job type"], ["client", "Client"], ["week", "Week due"], ["status", "Status"], ["person", "Person"], ["none", "No grouping"]];
/** What a board can be split into rows by (the same groupings; "none" is a board with no rows). */
export const ROW_BY: [BuiltGroup, string][] = GROUP_BY.map(([k, l]) => [k, k === "none" ? "No rows" : l]);
export type OrderBy = OrderKey | FieldId;
export type OrderKey = "deadline" | "priority" | "period" | "client";
export const ORDER_BY: [OrderKey, string][] = [["deadline", "Deadline"], ["priority", "Priority"], ["period", "Period end"], ["client", "Client"]];
export type DateUse = "next" | "statutory" | "planned";
export const DATE_USE: [DateUse, string][] = [["next", "Next"], ["statutory", "Statutory"], ["planned", "Planned"]];
export type DueFilter = "all" | "overdue" | "week" | "soon" | "hold";
export const DUE_FILTERS: [DueFilter, string][] = [["all", "All due + on hold"], ["overdue", "Overdue only"], ["week", "Due this week"], ["soon", "Overdue and due soon"], ["hold", "On hold only"]];

export type Prefs = {
  group: GroupBy; order: OrderBy; dateUse: DateUse; ignoreHolds: boolean; showDone: boolean;
  /** The list with every column on one line per job (what used to be the Table view). */
  compact: boolean;
  search: string; days: number;
  /** Show jobs due up to a date instead of a number of days ahead: "" (use days), "xmas", "jan31" (the next one each time) or a yyyy-mm-dd date. */
  until: string;
  types: string[]; due: DueFilter; status: StatusKey[]; person: string;
  show: { stage: boolean; records: boolean; status: boolean; team: boolean; fee: boolean };
  /** The board split into rows (by client, say) and each row into sub-rows; "none" for a plain board. Only the board uses these. */
  lane: GroupBy; sublane: GroupBy;
  /** Cards with the essentials only (client, job and date), or everything chosen to show. */
  cardSize: CardSize;
  /** On a board with rows, leave out the columns a row has no jobs in. */
  hideEmpty: boolean;
  /** A second order for jobs that tie on the first ("" for none), and whether the first runs newest or largest first. */
  order2: OrderBy | ""; desc: boolean;
  /** Your own job fields shown on cards and as list columns, in this order (their keys), and whether a field with nothing in it still shows. */
  fields: string[]; showEmpty: boolean;
};
export type CardSize = "comfortable" | "compact";
export const CARD_SIZES: [CardSize, string][] = [["comfortable", "Comfortable"], ["compact", "Compact"]];
export const DEFAULT_PREFS: Prefs = {
  group: "type", order: "deadline", dateUse: "next", ignoreHolds: false, showDone: false, compact: false,
  search: "", days: 365, until: "", types: [], due: "all", status: [], person: "",
  show: { stage: true, records: true, status: true, team: true, fee: false },
  lane: "none", sublane: "none", cardSize: "comfortable", hideEmpty: false, order2: "", desc: false, fields: [], showEmpty: false,
};
/** The view's own grouping when nothing has been chosen for it (a board by job type, a list by week). */
export const VIEW_GROUP: Record<ViewKey, GroupBy> = { list: "week", board: "type", workload: "person" };

const oneOf = <T extends string>(v: unknown, list: [T, string][], d: T): T => (list.some(([k]) => k === v) ? (v as T) : d);
/** A grouping or order: one of the page's own, or a field id (checked against the fields later, by fixPrefs). */
const grp = (v: unknown, d: GroupBy): GroupBy => (isFieldId(v) ? v : oneOf(v, GROUP_BY, d as BuiltGroup));
const ord = (v: unknown, d: OrderBy | ""): OrderBy | "" => (isFieldId(v) ? v : oneOf(v, ORDER_BY, d as OrderKey));

/** Saved preferences, checked field by field so a damaged or older copy can't break the page. */
export function readPrefs(v: unknown): Prefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const s = (o.show && typeof o.show === "object" ? o.show : {}) as Record<string, unknown>;
  const days = Number(o.days);
  return {
    group: grp(o.group, DEFAULT_PREFS.group), order: ord(o.order, "deadline") || "deadline",
    // "Ignore internal deadlines" was the same as using the statutory deadline, so an old copy with it on reads as that
    dateUse: o.ignoreInternal === true && oneOf(o.dateUse, DATE_USE, "next") === "next" ? "statutory" : oneOf(o.dateUse, DATE_USE, "next"),
    ignoreHolds: o.ignoreHolds === true, showDone: o.showDone === true, compact: o.compact === true,
    search: typeof o.search === "string" ? o.search.slice(0, 100) : "",
    days: Number.isFinite(days) && days > 0 ? Math.min(Math.round(days), 3650) : DEFAULT_PREFS.days,
    until: o.until === "xmas" || o.until === "jan31" || (typeof o.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.until)) ? (o.until as string) : "",
    types: Array.isArray(o.types) ? o.types.filter((t): t is string => typeof t === "string").slice(0, 100) : [],
    due: oneOf(o.due, DUE_FILTERS, "all"), status: readStatuses(o.status),
    person: typeof o.person === "string" ? o.person.slice(0, 100) : "",
    show: { stage: s.stage !== false, records: s.records !== false, status: s.status !== false, team: s.team !== false, fee: s.fee === true },
    lane: grp(o.lane, "none"),
    sublane: grp(o.lane, "none") === "none" ? "none" : grp(o.sublane, "none"),
    cardSize: oneOf(o.cardSize, CARD_SIZES, "comfortable"), hideEmpty: o.hideEmpty === true,
    order2: ord(o.order2, "") === (ord(o.order, "deadline") || "deadline") ? "" : ord(o.order2, ""),
    desc: o.desc === true,
    fields: readFieldList(o.fields), showEmpty: o.showEmpty === true,
  };
}

/** Settings that name fields which no longer exist (or can't group) fall back to the page's own, so a removed field can't break a view. */
export function fixPrefs(p: Prefs, defs: CustomDef[], viewGroup: GroupBy): Prefs {
  const okGroup = (g: GroupBy) => { if (!isFieldId(g)) return true; const f = fieldOf(defs, "job", g); return !!f && canGroup(f); };
  const okOrder = (o: OrderBy | "") => !isFieldId(o) || !!fieldOf(defs, "job", o);
  const group = okGroup(p.group) ? p.group : viewGroup;
  const lane = okGroup(p.lane) ? p.lane : "none";
  const fields = p.fields.filter((k) => defs.some((d) => d.appliesTo === "job" && d.key === k));
  const same = group === p.group && lane === p.lane && okGroup(p.sublane) && okOrder(p.order) && okOrder(p.order2) && fields.length === p.fields.length;
  return same ? p : { ...p, group, lane, sublane: okGroup(p.sublane) ? p.sublane : "none", order: okOrder(p.order) ? p.order : "deadline", order2: okOrder(p.order2) ? p.order2 : "", fields };
}

/** A grouping's name: "Job type", or a field's own name. */
export const groupName = (k: GroupBy, defs: CustomDef[] = []): string => (isFieldId(k) ? fieldOf(defs, "job", k)?.label || "Field" : GROUP_BY.find(([x]) => x === k)![1]);
export const orderName = (k: OrderBy, defs: CustomDef[] = []): string => (isFieldId(k) ? fieldOf(defs, "job", k)?.label || "Field" : ORDER_BY.find(([x]) => x === k)![1]);

export type JobLine = {
  key: string; job: Row; client: string; clientKey: string; title: string; type: string; serviceKey: string;
  period: string; periodEnd: string;
  /** The date the views use (the next deadline, the statutory one or the planned day) and what kind it is. */
  date: string; dateKind: "Internal" | "Statutory" | "Deadline" | "Planned" | "";
  internal: string; deadline: string; planned: string;
  state: DueState; days?: number; holdText: string;
  /** "Snoozed until 4 Mar: out for signing" while the job is snoozed and snoozed jobs are being shown. */
  snoozed?: string;
  stageNo: number; stageCount: number; stageName: string; lastStage: string; progress: number;
  recordsIn: string; recordsExpected: string; chased: number; lastChased: string;
  status: StatusKey; urgent: boolean; owner: string; doer: string; fee: number; hours: number; completed: string;
  /** The job's values for your own fields. */
  custom: Values;
};

export type Ctx = {
  today: string; tightDays: number;
  clientName: (key: string) => string; serviceName: (key: string) => string; statutory: (serviceKey: string) => boolean;
  stages: (serviceKey: string) => Row[]; doer: (job: Row, stageNo: number) => string; owner: (job: Row) => string;
  hours: (job: Row) => number; waitingForClient: (job: Row) => boolean; finalising: (job: Row) => boolean;
  /** The job's own-field values (none when not given); `progress` is the job's own, for progress fields. */
  custom?: (jobKey: string, progress: number) => Values;
};

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v)).trim();
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** One job, read the same way for every view. */
export function lineOf(job: Row, c: Ctx, p: Pick<Prefs, "dateUse">): JobLine {
  const serviceKey = str(job.ServiceKey);
  const stages = c.stages(serviceKey);
  const stageNo = Math.max(1, num(job.StageNo) || 1);
  const stageCount = Math.max(stages.length, stageNo);
  const at = (n: number) => stages.find((s) => num(s.StageNo) === n);
  const open = isOpen(job as { Status?: string });
  const held = isOnHold(job as { Status?: string });
  const deadline = str(job.Deadline);
  const internal = str(job.InternalDeadline);
  const planned = str(job.PlannedDate);
  let date = "", dateKind: JobLine["dateKind"] = "";
  const statKind = c.statutory(serviceKey) ? "Statutory" : "Deadline";
  if (p.dateUse === "planned") { date = planned; dateKind = planned ? "Planned" : ""; }
  else if (p.dateUse === "statutory" || !internal || (deadline && internal >= deadline)) { date = deadline; dateKind = deadline ? statKind : ""; }
  else { date = internal; dateKind = "Internal"; }
  const days = date ? daysBetween(c.today, date) : undefined;
  let state: DueState;
  if (!open) state = "done";
  else if (held) state = "hold";
  else if (days === undefined) state = "none";
  else if (days < 0) state = "overdue";
  else if (days <= c.tightDays) state = "soon";
  else state = "later";
  const waiting = open && c.waitingForClient(job);
  const status: StatusKey = !open ? "done" : held ? "hold" : waiting ? "client" : c.finalising(job) ? "finalise"
    : stageNo <= 1 && !str(job.RecordsReceived) && !num(job.ActualHours) ? "start" : "progress";
  const progress = !open ? 100 : Math.round(((stageNo - 1) / stageCount) * 100);
  return {
    key: str(job.Key), job, client: c.clientName(str(job.ClientKey)) || str(job.ClientName) || "Unknown client", clientKey: str(job.ClientKey),
    title: str(job.Title), type: c.serviceName(serviceKey) || str(job.Title) || "Other work", serviceKey,
    period: job.PeriodEnd ? `Period to ${fmtDate(str(job.PeriodEnd))}` : "", periodEnd: str(job.PeriodEnd),
    date, dateKind, internal, deadline, planned, state, days, holdText: held ? holdLabel(job as { Status?: string; HoldKind?: unknown }) + (str(job.HoldReason) ? `: ${str(job.HoldReason)}` : "") : "",
    stageNo, stageCount, stageName: str(at(stageNo)?.Title) || str(job.StageName) || (open ? `Stage ${stageNo}` : "Complete"),
    lastStage: stageNo > 1 ? str(at(stageNo - 1)?.Title) || `Stage ${stageNo - 1}` : "", progress,
    recordsIn: str(job.RecordsReceived), recordsExpected: str(job.RecordsExpected), chased: num(job.ChaseCount), lastChased: str(job.LastChased),
    status, urgent: str(job.Priority) === "urgent", owner: c.owner(job), doer: c.doer(job, stageNo) || c.owner(job), fee: num(job.Fee), hours: c.hours(job),
    completed: str(job.CompletedDate), custom: c.custom?.(str(job.Key), progress) || {},
  };
}

/** "in 4 days", "3 days late", "today", or the hold reason when the job is on hold. */
export function whenText(l: JobLine): string {
  if (l.snoozed) return l.snoozed;
  if (l.state === "hold") return l.holdText.includes(":") ? l.holdText.slice(l.holdText.indexOf(":") + 1).trim() : "";
  if (l.state === "done") return l.completed ? `done ${fmtDate(l.completed, { year: false })}` : "done";
  if (l.days === undefined) return "";
  if (l.days < 0) return `${-l.days} day${l.days === -1 ? "" : "s"} late`;
  if (l.days === 0) return "today";
  return `in ${l.days} day${l.days === 1 ? "" : "s"}`;
}

/** The deadline chip's small label: what kind of date, or that it is on hold. */
export const chipKind = (l: JobLine): string => (l.state === "hold" ? (l.holdText.startsWith("Waiting") ? l.holdText.split(":")[0] : "On hold") : l.dateKind);

export function recordsText(l: JobLine): string {
  if (l.recordsIn) return `Received ${fmtDate(l.recordsIn, { year: false })}`;
  if (l.chased) return `Chased ${l.chased} time${l.chased === 1 ? "" : "s"}`;
  if (l.recordsExpected) return `Expected ${fmtDate(l.recordsExpected, { year: false })}`;
  return "Not received";
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The quick picks for "due by": the year end (31 December, shown as Xmas) and the 31 January self assessment deadline.
 *  Each is offered from September until its date has passed, and always means the next one. */
export const UNTIL_PICKS: { key: "xmas" | "jan31"; label: string; short: string; icon: "tree" | "cal31"; mmdd: string }[] = [
  { key: "xmas", label: "Xmas", short: "Xmas", icon: "tree", mmdd: "12-31" },
  { key: "jan31", label: "31 January", short: "31 Jan", icon: "cal31", mmdd: "01-31" },
];

/** The quick picks to offer today: from 1 September up to and including each one's date (so Xmas until 31 Dec, 31 Jan through January). */
export function picksFor(today: string): typeof UNTIL_PICKS {
  const m = Number(today.slice(5, 7));
  const md = today.slice(5, 10);
  return UNTIL_PICKS.filter((u) => (m >= 9 ? true : m === 1 ? u.mmdd.startsWith("01") && md <= u.mmdd : false));
}

/** The next 31 December or 31 January on or after today. */
function nextOn(today: string, mmdd: string): string {
  const y = Number(today.slice(0, 4));
  const d = `${y}-${mmdd}`;
  return d >= today ? d : `${y + 1}-${mmdd}`;
}

/** The last day shown: a chosen due date (a quick pick rolls on to next year once passed), or today plus the days ahead. */
export function untilDate(p: Pick<Prefs, "days" | "until">, today: string): string {
  if (p.until === "xmas") return nextOn(today, "12-31");
  if (p.until === "jan31") return nextOn(today, "01-31");
  if (p.until) return p.until;
  return addDays(today, p.days);
}

/** "next 365 days", "due by Xmas (31 Dec 2026)" or "due by 20 Feb 2027" for the line under the title and the filter chip. */
export function rangeText(p: Pick<Prefs, "days" | "until">, today: string): string {
  if (!p.until) return `next ${p.days} days`;
  const pick = UNTIL_PICKS.find((u) => u.key === p.until);
  const d = fmtDate(untilDate(p, today));
  return pick ? `due by ${pick.label} (${d})` : `due by ${d}`;
}

/** The lines that pass the filters (search, days ahead, job types, due state, status, person). */
export function filterLines(lines: JobLine[], p: Prefs, today: string): JobLine[] {
  const q = p.search.trim().toLowerCase();
  const until = untilDate(p, today);
  const sunday = addDays(mondayOf(today), 6);
  return lines.filter((l) => {
    if (l.state === "done" && !p.showDone) return false;
    // "Ignore on-hold jobs": they're left out altogether
    if (p.ignoreHolds && l.state === "hold") return false;
    if (q && ![l.client, l.type, l.title].some((t) => t.toLowerCase().includes(q))) return false;
    if (p.types.length && !p.types.includes(l.serviceKey)) return false;
    if (p.status.length && !p.status.includes(l.status)) return false;
    if (p.person && !same(l.doer, p.person) && !same(l.owner, p.person)) return false;
    if (l.state !== "done") {
      if (p.due === "overdue" && l.state !== "overdue") return false;
      if (p.due === "week" && (l.state === "overdue" || l.state === "hold" || !l.date || l.date > sunday)) return false;
      if (p.due === "soon" && l.state !== "overdue" && l.state !== "soon") return false;
      if (p.due === "hold" && l.state !== "hold") return false;
      // the cut-off applies to every open job, on hold or not; a job with no date at all only shows while counting days ahead
      if (l.date ? l.date > until : p.until !== "") return false;
    }
    return true;
  });
}

const STATE_RANK: Record<DueState, number> = { overdue: 0, soon: 1, hold: 2, later: 3, none: 4, done: 5 };
/**
 * Jobs in order: by `order` (reversed when `desc`), then by `then` for ties, then by date and client so the order is always the same.
 * Jobs with no date stay at the end whichever way the dates run.
 */
export function sortLines(lines: JobLine[], order: OrderBy, then: OrderBy | "" = "", desc = false, defs: CustomDef[] = []): JobLine[] {
  const dated = (x: string, y: string, dir: number) => (!x && !y ? 0 : !x ? 1 : !y ? -1 : dir * x.localeCompare(y));
  const builtIn: Record<OrderKey, (a: JobLine, b: JobLine, dir: number) => number> = {
    deadline: (a, b, dir) => dated(a.date, b.date, dir),
    priority: (a, b, dir) => dir * (Number(b.urgent) - Number(a.urgent) || STATE_RANK[a.state] - STATE_RANK[b.state]),
    period: (a, b, dir) => dated(a.periodEnd, b.periodEnd, dir),
    client: (a, b, dir) => dir * a.client.localeCompare(b.client),
  };
  const key = (k: OrderBy): ((a: JobLine, b: JobLine, dir: number) => number) => {
    if (!isFieldId(k)) return builtIn[k];
    const d = fieldOf(defs, "job", k);
    return d ? (a, b, dir) => compareField(d, a.custom[d.key], b.custom[d.key], dir) : () => 0;
  };
  const dir = desc ? -1 : 1;
  return [...lines].sort((a, b) => key(order)(a, b, dir) || (then && then !== order ? key(then)(a, b, 1) : 0) || dated(a.date, b.date, 1) || a.client.localeCompare(b.client));
}

export type Group = { key: string; label: string; lines: JobLine[]; fee: number; tone?: "overdue" };

const weekLabel = (monday: string, today: string) => `Week of ${fmtDate(monday, { weekday: true, year: false }).replace(/^Mon /, "Monday ")}${monday === mondayOf(today) ? " (this week)" : ""}`;

/** Lines in groups, each group in the order the lines are sorted. Week groups run in date order with anything late first. */
export function groupLines(lines: JobLine[], by: GroupBy, today: string, defs: CustomDef[] = []): Group[] {
  if (isFieldId(by)) {
    const d = fieldOf(defs, "job", by);
    if (d) return fieldGroups(lines, d, (l) => l.custom).map((g) => ({ key: g.key, label: g.label, lines: g.items, fee: sumFee(g.items) }));
    by = "none";
  }
  if (by === "none") return lines.length ? [{ key: "all", label: "All jobs", lines, fee: sumFee(lines) }] : [];
  const map = new Map<string, Group>();
  const order: string[] = [];
  const put = (key: string, label: string, l: JobLine, tone?: "overdue") => {
    if (!map.has(key)) { map.set(key, { key, label, lines: [], fee: 0, tone }); order.push(key); }
    const g = map.get(key)!; g.lines.push(l); g.fee += l.fee;
  };
  for (const l of lines) {
    if (by === "type") put(`t:${l.type}`, l.type, l);
    else if (by === "client") put(`c:${l.clientKey || l.client}`, l.client || "No client", l);
    else if (by === "status") put(`s:${l.status}`, STATUS_LABEL[l.status], l);
    else if (by === "person") put(`p:${l.doer.toLowerCase()}`, l.doer || "Not assigned", l);
    else if (l.state === "overdue") put("w:0late", "Overdue", l, "overdue");
    else if (!l.date) put("w:none", "No deadline", l);
    else { const m = mondayOf(l.date); put(`w:${m}`, weekLabel(m, today), l); }
  }
  const groups = order.map((k) => map.get(k)!);
  if (by === "week") groups.sort((a, b) => a.key.localeCompare(b.key));
  if (by === "status") { const rank = STATUSES.map(([k]) => `s:${k}`); groups.sort((a, b) => rank.indexOf(a.key) - rank.indexOf(b.key)); }
  if (by === "client") groups.sort((a, b) => (a.label === "No client" ? 1 : b.label === "No client" ? -1 : a.label.localeCompare(b.label)));
  if (by === "type" || by === "person") groups.sort((a, b) => (a.label === "Not assigned" ? 1 : b.label === "Not assigned" ? -1 : a.label.localeCompare(b.label)));
  return groups;
}

/** The board's rows and sub-rows. Rows that match the columns, or sub-rows that match either, are ignored (they would add nothing). */
export function jobLanes(lines: JobLine[], p: Pick<Prefs, "group" | "lane" | "sublane">, today: string, defs: CustomDef[] = []): Lane<JobLine>[] {
  const lane = p.lane === p.group ? "none" : p.lane;
  const sub = subLaneOf(lane, p.sublane, p.group, "none");
  const split = (by: GroupBy) => (by === "none" ? undefined : (ls: JobLine[]) => groupLines(ls, by, today, defs).map((g) => ({ key: g.key, label: g.label, items: g.lines })));
  return buildLanes(lines, split(lane), split(sub));
}

/** "rows by client, then job type" (or "" for a board without rows). */
export function laneText(lane: GroupBy, sub: GroupBy, columns: GroupBy, defs: CustomDef[] = []): string {
  const l = lane === columns ? "none" : lane, s = subLaneOf(l, sub, columns, "none");
  if (l === "none") return "";
  const name = (k: GroupBy) => (isFieldId(k) ? groupName(k, defs) : groupName(k).toLowerCase());
  return `rows by ${name(l)}${s !== "none" ? `, then ${name(s)}` : ""}`;
}

export const sumFee = (lines: JobLine[]) => lines.reduce((s, l) => s + l.fee, 0);

export type Totals = { count: number; overdue: number; soon: number; hold: number; fee: number };
export function totals(lines: JobLine[]): Totals {
  const t: Totals = { count: lines.length, overdue: 0, soon: 0, hold: 0, fee: 0 };
  for (const l of lines) { if (l.state === "overdue") t.overdue++; if (l.state === "soon") t.soon++; if (l.state === "hold") t.hold++; t.fee += l.fee; }
  return t;
}

/** The chips that say which filters are on, each with what clearing it resets. */
export function activeFilters(p: Prefs, typeName: (k: string) => string, today: string): { key: string; label: string; value: string; clear: Partial<Prefs> }[] {
  const out: { key: string; label: string; value: string; clear: Partial<Prefs> }[] = [];
  if (p.search.trim()) out.push({ key: "search", label: "Search", value: p.search.trim(), clear: { search: "" } });
  if (p.due !== "all") out.push({ key: "due", label: "Due", value: DUE_FILTERS.find(([k]) => k === p.due)![1], clear: { due: "all" } });
  if (p.types.length) out.push({ key: "types", label: "Job types", value: p.types.length === 1 ? typeName(p.types[0]) : `${p.types.length} chosen`, clear: { types: [] } });
  if (p.status.length) out.push({ key: "status", label: "Status", value: p.status.map((k) => STATUS_LABEL[k]).join(", "), clear: { status: [] } });
  if (p.person) out.push({ key: "person", label: "Person", value: p.person, clear: { person: "" } });
  if (p.until) out.push({ key: "days", label: "Due by", value: rangeText(p, today).replace(/^due by /, ""), clear: { until: "" } });
  else if (p.days !== DEFAULT_PREFS.days) out.push({ key: "days", label: "Days ahead", value: String(p.days), clear: { days: DEFAULT_PREFS.days } });
  if (p.ignoreHolds) out.push({ key: "holds", label: "Hiding", value: "on-hold jobs", clear: { ignoreHolds: false } });
  if (p.showDone) out.push({ key: "done", label: "Showing", value: "completed jobs", clear: { showDone: false } });
  return out;
}

/** What the Filters heading's "Clear" and the page's "Clear all" reset: the filters, not how the jobs are arranged or shown. */
export const CLEAR_FILTERS: Partial<Prefs> = { search: "", due: "all", types: [], status: [], person: "", days: DEFAULT_PREFS.days, until: "", showDone: false, ignoreHolds: false };

/** The one-tap filters at the top of the menu. Each says whether it's on and what pressing it changes. */
export function quickFilters(p: Prefs, me: string): { key: string; label: string; short: string; on: boolean; patch: Partial<Prefs> }[] {
  const out: { key: string; label: string; short: string; on: boolean; patch: Partial<Prefs> }[] = [];
  if (me.trim()) { const on = same(p.person, me); out.push({ key: "mine", label: "My jobs", short: "My jobs", on, patch: { person: on ? "" : me.trim() } }); }
  const due = (key: "overdue" | "week", label: string, short: string) => { const on = p.due === key; out.push({ key, label, short, on, patch: { due: on ? "all" : key } }); };
  due("overdue", "Overdue", "Overdue");
  due("week", "Due this week", "This week");
  const client = p.status.length === 1 && p.status[0] === "client";
  out.push({ key: "client", label: "With the client", short: "With client", on: client, patch: { status: client ? [] : ["client"] } });
  return out;
}

/** Ready-made views offered beside the ones people save. "me" fills in the person for "My week". */
export type ReadyView = { name: string; view: ViewKey; group: GroupBy; prefs: Prefs };
export function readyViews(me: string, base: Prefs): ReadyView[] {
  const start = { ...DEFAULT_PREFS, show: base.show, ignoreHolds: base.ignoreHolds };
  const out: ReadyView[] = [];
  if (me.trim()) out.push({ name: "My week", view: "list", group: "none", prefs: { ...start, person: me.trim(), due: "week", order: "deadline" } });
  out.push({ name: "Waiting on clients", view: "board", group: "person", prefs: { ...start, status: ["client"] } });
  out.push({ name: "Up to 31 January", view: "list", group: "type", prefs: { ...start, until: "jan31", dateUse: "statutory" } });
  return out;
}

/** Which way each order runs when reversed. */
export const DESC_WORDS: Record<OrderKey, [string, string]> = { deadline: ["Earliest first", "Latest first"], priority: ["Most urgent first", "Least urgent first"], period: ["Earliest first", "Latest first"], client: ["A to Z", "Z to A"] };
/** "deadline, latest first, then client" (or "Deadline" in short). The direction is only mentioned when it's been reversed. */
export function orderWords(p: Pick<Prefs, "order" | "order2" | "desc">, long: boolean, defs: CustomDef[] = []): string {
  const name = (k: OrderBy, low: boolean) => (low && !isFieldId(k) ? orderName(k).toLowerCase() : orderName(k, defs));
  const first = name(p.order, long);
  const dir = p.desc ? `, ${dirWords(p.order, defs)[1].toLowerCase()}` : "";
  const then = p.order2 && p.order2 !== p.order ? `, then ${name(p.order2, true)}` : "";
  return `${first}${dir}${then}`;
}

/** The direction button's words for an order. */
export const dirWords = (k: OrderBy, defs: CustomDef[] = []): [string, string] => {
  if (!isFieldId(k)) return DESC_WORDS[k];
  const d = fieldOf(defs, "job", k);
  return d ? fieldDirWords(d) : ["Ascending", "Descending"];
};

/** "Week due · Deadline" for the folded Arrange heading. */
export function arrangeShort(view: ViewKey, p: Prefs, defs: CustomDef[] = []): string {
  const bits: string[] = [];
  if (view === "list" || view === "board") bits.push(groupName(p.group, defs), orderWords(p, false, defs));
  if (view === "board" && laneText(p.lane, p.sublane, p.group, defs)) bits.push(laneText(p.lane, p.sublane, p.group, defs).replace(/^rows/, "Rows"));
  if (p.dateUse !== "next") bits.push(p.dateUse === "statutory" ? "Statutory" : "Planned");
  if (view === "list" && p.compact) bits.push("Compact");
  if (p.ignoreHolds) bits.push("On-hold hidden");
  if (p.showDone && view !== "workload") bits.push("With completed");
  return bits.join(" · ") || "Next deadline";
}

/** "Grouped by job type · ordered by deadline" for the line above the jobs. */
export function arrangeText(view: ViewKey, p: Prefs, defs: CustomDef[] = []): string {
  const order = `ordered by ${orderWords(p, true, defs)}`;
  const date = p.dateUse === "next" ? "next deadline" : p.dateUse === "statutory" ? "statutory deadline" : "planned day";
  if (view === "workload") return `By person · jobs sit in the week of their ${date} · hours from each job's estimate`;
  const g = p.group === "none" ? (view === "board" ? "One column" : "No grouping") : `${view === "board" ? "Columns" : "Grouped"} by ${isFieldId(p.group) ? groupName(p.group, defs) : groupName(p.group).toLowerCase()}`;
  const rows = view === "board" ? laneText(p.lane, p.sublane, p.group, defs) : "";
  return `${view === "list" && p.compact ? "Compact rows · " : ""}${g} · ${order}${rows ? ` · ${rows}` : ""}`;
}


export type LoadCell = { lines: JobLine[]; hours: number; capacity: number };
export type LoadRow = { person: string; cells: LoadCell[] };

/** Who has what, week by week: an Overdue column, then `weeks` weeks from this one. Jobs with no date or on hold are left out. */
export function workload(lines: JobLine[], today: string, weeks: number, capacityFor: (monday: string) => number): { columns: { key: string; label: string; monday?: string }[]; rows: LoadRow[]; undated: number } {
  const first = mondayOf(today);
  const mondays = Array.from({ length: weeks }, (_, i) => addDays(first, i * 7));
  const columns: { key: string; label: string; monday?: string }[] = [{ key: "late", label: "Overdue" }, ...mondays.map((m, i) => ({ key: m, monday: m, label: i === 0 ? "This week" : `w/c ${fmtDate(m, { year: false })}` }))];
  const rows = new Map<string, LoadRow>();
  let undated = 0;
  const thisWeekCap = capacityFor(first);
  for (const l of lines) {
    if (l.state === "hold" || l.state === "done") continue;
    if (!l.date) { undated++; continue; }
    const col = l.state === "overdue" ? 0 : mondays.indexOf(mondayOf(l.date)) + 1;
    if (col <= 0 && l.state !== "overdue") continue; // further ahead than the grid shows
    const person = l.doer || "Not assigned";
    const k = person.toLowerCase();
    if (!rows.has(k)) rows.set(k, { person, cells: columns.map((c, i) => ({ lines: [], hours: 0, capacity: i === 0 ? thisWeekCap : capacityFor(c.monday!) })) });
    const cell = rows.get(k)!.cells[col];
    cell.lines.push(l); cell.hours += l.hours;
  }
  const out = [...rows.values()].sort((a, b) => (a.person === "Not assigned" ? 1 : b.person === "Not assigned" ? -1 : a.person.localeCompare(b.person)));
  for (const r of out) for (const c of r.cells) c.hours = Math.round(c.hours * 10) / 10;
  return { columns, rows: out, undated };
}

/** The visible lines as a spreadsheet (first row is the headings). */
export function csvTable(lines: JobLine[], fields: CustomDef[] = []): string[][] {
  return [
    ["Client", "Job type", "Period end", "Next deadline", "Kind", "Internal deadline", "Statutory deadline", "Due state", "Stage", "Stage no.", "Records", "Status", "Who", "Owner", "Fee", "Urgent", ...fields.map((d) => d.label)],
    ...lines.map((l) => [l.client, l.type, l.periodEnd, l.date, l.dateKind, l.internal, l.deadline, DUE_LABEL[l.state], l.stageName, `${l.stageNo} of ${l.stageCount}`, recordsText(l), STATUS_LABEL[l.status], l.doer, l.owner, l.fee ? String(l.fee) : "", l.urgent ? "Yes" : "", ...fields.map((d) => displayValue(d, l.custom[d.key] || ""))]),
  ];
}

export const poundsWhole = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
