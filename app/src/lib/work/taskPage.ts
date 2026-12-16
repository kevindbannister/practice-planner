// The Tasks page laid out like the Jobs page: the views as buttons in the menu, search and quick filters at the top of the menu,
// filters and saved views below, the arrangement behind an icon. These are the pure parts (what each filter, chip and total says),
// so they can be tested alone. The task filters themselves are the same ones a client's Tasks tab uses (lib/work/tasks, taskFilters).
import { WorkTask, isDone, isFinished } from "./model";
import { Energy, QUADRANTS } from "../focus";
import { FILTERS, Filter, GroupBy, groupTasks, isWaiting } from "./tasks";
import { Lane, buildLanes, subLaneOf } from "../boardLanes";
import { DUE_OPTIONS, DueFilter, Extra, NO_EXTRA } from "./taskFilters";
import { addDays, whoOf } from "./taskViews";
import { CustomDef, Values } from "../customFields";
import { FieldId, canGroup, compareField, fieldDirWords, fieldGroups, fieldOf, isFieldId, readFieldList } from "../customView";

/** Your own task fields and each task's values, for grouping, ordering and showing them. */
export type TaskFields = { defs: CustomDef[]; values: (taskKey: string) => Values };
export const NO_FIELDS: TaskFields = { defs: [], values: () => ({}) };
/** How far through each task is, 0 to 100: the share of its subtasks done (cancelled ones don't count), or 0 or 100 when it has none. */
export function taskProgress(tasks: WorkTask[]): Map<string, number> {
  const kids = new Map<string, { done: number; total: number }>();
  for (const t of tasks) {
    if (!t.parentKey || t.status === "Cancelled") continue;
    const k = kids.get(t.parentKey) || { done: 0, total: 0 };
    k.total++; if (isDone(t.status)) k.done++;
    kids.set(t.parentKey, k);
  }
  return new Map(tasks.map((t) => { const k = kids.get(t.key); return [t.key, k ? Math.round((k.done / k.total) * 100) : isDone(t.status) ? 100 : 0]; }));
}

/** A grouping: the task list's own, or one of your fields ("cf:<key>"). */
export type TaskGroup = GroupBy | FieldId;

export type TaskView = "list" | "board" | "timeline" | "map";
export const TASK_VIEWS: [TaskView, string][] = [["list", "List"], ["board", "Board"], ["timeline", "Timeline"], ["map", "Mind map"]];
/** The view an address asks for. The old Table view is the list with compact rows; anything unknown (including the old Calendar, now Plan › Month) is the list. */
export function taskViewOf(seg?: string): { view: TaskView; compact?: boolean } {
  if (seg === "table") return { view: "list", compact: true };
  if (seg === "mindmap") return { view: "map" };
  return { view: TASK_VIEWS.some(([k]) => k === seg) ? (seg as TaskView) : "list" };
}
export const taskViewHref = (v: TaskView) => (v === "list" ? "#/plan/tasks" : `#/plan/tasks/${v}`);

export const TASK_GROUPS: [GroupBy, string][] = [["client", "Client"], ["none", "No grouping"], ["status", "Status"], ["responsible", "Responsible party"], ["job", "Job"], ["due", "Due date"], ["priority", "Priority"], ["energy", "Energy"]];
export const PRIORITIES: [string, string][] = [["", "Any priority"], ["high", "High"], ["medium", "Medium"], ["low", "Low"], ["none", "No priority"]];

export type TaskPrefs = {
  /** Which tasks: the status filters (All outstanding, Our actions...). */
  show: Filter;
  ex: Extra;
  /** How the list and the mind map are grouped. */
  group: TaskGroup; mapGroup: GroupBy;
  /** The list with every column on one line per task (what used to be the Table view). */
  compact: boolean;
  /** Jobs that can be worked on now, shown among the tasks. Off unless chosen ("Include jobs ready to start"). Saved as `withJobs`, so the old
   *  `jobs` setting, which was on by default, is ignored and everyone starts with tasks only. */
  withJobs: boolean;
  /** What the board's columns are: the status (cards can be dragged between them), or any other grouping. */
  columns: TaskGroup;
  /** The board split into rows (by client, say) and each row into sub-rows; "none" for a plain board. */
  lane: TaskGroup; sublane: TaskGroup;
  /** Board cards: everything, or just the title, due date and the high-priority flag. */
  cardSize: "comfortable" | "compact";
  /** Leave out board columns with nothing in them. */
  hideEmpty: boolean;
  /** The order inside each group or column, which way it runs, and a second order for ties ("" for none). */
  order: TaskSort; order2: TaskSort | ""; desc: boolean;
  /** Subtasks: under their parent in the list, as items of their own, or left out (the parent shows how many are done). */
  subtasks: SubtaskShow;
  /** Your own task fields shown on cards and rows, in this order, and whether empty ones still show. */
  fields: string[]; showEmpty: boolean;
};
export type TaskSort = TaskOrder | FieldId;
export type TaskOrder = "due" | "priority" | "title" | "created";
export const TASK_ORDER: [TaskOrder, string][] = [["due", "Due date"], ["priority", "Priority"], ["title", "Name"], ["created", "Date added"]];
export const TASK_DESC: Record<TaskOrder, [string, string]> = { due: ["Earliest first", "Latest first"], priority: ["Highest first", "Lowest first"], title: ["A to Z", "Z to A"], created: ["Oldest first", "Newest first"] };
export type SubtaskShow = "nested" | "flat" | "hidden";
export const SUBTASKS: [SubtaskShow, string][] = [["nested", "Under their parent"], ["flat", "As their own items"], ["hidden", "Hidden"]];
export const TASK_CARD_SIZES: [TaskPrefs["cardSize"], string][] = [["comfortable", "Comfortable"], ["compact", "Compact"]];
/** What the board's columns can be: any grouping but none. */
export const TASK_COLUMNS: [GroupBy, string][] = [["status", "Status"], ...TASK_GROUPS.filter(([k]) => k !== "none" && k !== "status")];
/** What the board can be split into rows by: the groupings, except status (that's the columns). */
export const TASK_ROWS: [GroupBy, string][] = TASK_GROUPS.filter(([k]) => k !== "status").map(([k, l]) => [k, k === "none" ? "No rows" : l]);
export const DEFAULT_TASK_PREFS: TaskPrefs = { show: "outstanding", ex: NO_EXTRA, group: "client", mapGroup: "job", compact: false, withJobs: false, columns: "status", lane: "none", sublane: "none", cardSize: "comfortable", hideEmpty: false, order: "due", order2: "", desc: false, subtasks: "nested", fields: [], showEmpty: false };

const oneOf = <T extends string>(v: unknown, list: [T, string][], d: T): T => (list.some(([k]) => k === v) ? (v as T) : d);
const str = (v: unknown, n = 100) => (typeof v === "string" ? v.slice(0, n) : "");

/** Saved preferences, checked field by field so a damaged or older copy can't break the page. */
export function readTaskPrefs(v: unknown): TaskPrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const e = (o.ex && typeof o.ex === "object" ? o.ex : {}) as Record<string, unknown>;
  return {
    show: oneOf(o.show, FILTERS, "outstanding"),
    ex: { q: str(e.q), client: str(e.client), person: str(e.person), priority: oneOf(e.priority, PRIORITIES, ""), due: oneOf(e.due, DUE_OPTIONS, "" as DueFilter) },
    group: isFieldId(o.group) ? o.group : oneOf(o.group, TASK_GROUPS, "client"), mapGroup: oneOf(o.mapGroup, TASK_GROUPS, "job"),
    compact: o.compact === true, withJobs: o.withJobs === true,
    cardSize: oneOf(o.cardSize, TASK_CARD_SIZES, "comfortable"), hideEmpty: o.hideEmpty === true,
    order: sortOf(o.order, "due") || "due", order2: sortOf(o.order2, "") === (sortOf(o.order, "due") || "due") ? "" : sortOf(o.order2, ""), desc: o.desc === true,
    subtasks: oneOf(o.subtasks, SUBTASKS, "nested"),
    columns: isFieldId(o.columns) ? o.columns : oneOf(o.columns, TASK_COLUMNS, "status"),
    lane: laneOf(o), sublane: laneOf(o) === "none" ? "none" : subLaneOf(laneOf(o), rowOf(o.sublane), colOf(o.columns), "none"),
    fields: readFieldList(o.fields), showEmpty: o.showEmpty === true,
  };
}
const sortOf = (v: unknown, d: TaskSort | ""): TaskSort | "" => (isFieldId(v) ? v : oneOf(v, TASK_ORDER, d as TaskOrder));
const rowOf = (v: unknown): TaskGroup => (isFieldId(v) ? v : oneOf(v, TASK_ROWS, "none"));
const colOf = (v: unknown): TaskGroup => (isFieldId(v) ? v : oneOf(v, TASK_COLUMNS, "status"));
/** Rows can't be the same as the columns. */
const laneOf = (o: Record<string, unknown>): TaskGroup => (rowOf(o.lane) === colOf(o.columns) ? "none" : rowOf(o.lane));

/** Settings naming fields that no longer exist (or can't group) fall back to the page's own. */
export function fixTaskPrefs(p: TaskPrefs, defs: CustomDef[]): TaskPrefs {
  const okG = (g: TaskGroup) => { if (!isFieldId(g)) return true; const f = fieldOf(defs, "task", g); return !!f && canGroup(f); };
  const okS = (o: TaskSort | "") => !isFieldId(o) || !!fieldOf(defs, "task", o);
  const fields = p.fields.filter((k) => defs.some((d) => d.appliesTo === "task" && d.key === k));
  if (okG(p.group) && okG(p.columns) && okG(p.lane) && okG(p.sublane) && okS(p.order) && okS(p.order2) && fields.length === p.fields.length) return p;
  return { ...p, group: okG(p.group) ? p.group : "client", columns: okG(p.columns) ? p.columns : "status", lane: okG(p.lane) ? p.lane : "none", sublane: okG(p.sublane) && okG(p.lane) ? p.sublane : "none", order: okS(p.order) ? p.order : "due", order2: okS(p.order2) ? p.order2 : "", fields };
}

/** Tasks grouped by one of the list's groupings or by a field. */
export function groupTaskList(list: WorkTask[], by: TaskGroup, i: Parameters<typeof groupTasks>[2], f: TaskFields = NO_FIELDS): { key: string; label: string; tasks: WorkTask[] }[] {
  if (!isFieldId(by)) return groupTasks(list, by, i);
  const d = fieldOf(f.defs, "task", by);
  if (!d) return groupTasks(list, "none", i);
  return fieldGroups(list, d, (t) => f.values(t.key)).map((g) => ({ key: g.key, label: g.label, tasks: g.items }));
}
const groupName = (k: TaskGroup, defs: CustomDef[], low = true): string => {
  if (isFieldId(k)) return fieldOf(defs, "task", k)?.label || "Field";
  const n = TASK_GROUPS.find(([x]) => x === k)![1];
  return low ? n.toLowerCase() : n;
};

const PRI: Record<string, number> = { high: 0, medium: 1, low: 2, "": 3 };
/** One order's comparison. Tasks without a due date stay at the end whichever way it runs. */
function cmp(k: TaskSort, desc: boolean, f: TaskFields = NO_FIELDS): (a: WorkTask, b: WorkTask) => number {
  const dir = desc ? -1 : 1;
  if (isFieldId(k)) { const d = fieldOf(f.defs, "task", k); return d ? (a, b) => compareField(d, f.values(a.key)[d.key], f.values(b.key)[d.key], dir) : () => 0; }
  if (k === "due") return (a, b) => (!a.dueDate || !b.dueDate ? (a.dueDate ? -1 : b.dueDate ? 1 : 0) : dir * a.dueDate.localeCompare(b.dueDate));
  if (k === "priority") return (a, b) => dir * ((PRI[a.priority] ?? 3) - (PRI[b.priority] ?? 3));
  if (k === "title") return (a, b) => dir * a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true });
  return (a, b) => dir * a.created.localeCompare(b.created);
}
/** Tasks in the chosen order, then the second one, then the usual order (due date, priority, date added) for anything still tied.
 *  With the defaults (due date, earliest first) this is the same order as before. */
export function orderTasks<T extends WorkTask>(list: T[], order: TaskSort, then: TaskSort | "" = "", desc = false, f: TaskFields = NO_FIELDS): T[] {
  const first = cmp(order, desc, f), second = then && then !== order ? cmp(then, false, f) : () => 0;
  const rest = [cmp("due", false), cmp("priority", false), cmp("created", false)];
  return [...list].sort((a, b) => first(a, b) || second(a, b) || rest.reduce((n, f) => n || f(a, b), 0) || a.key.localeCompare(b.key));
}
/** "due date, latest first, then priority": said only when it isn't the usual order. */
export function taskOrderText(p: Pick<TaskPrefs, "order" | "order2" | "desc">, defs: CustomDef[] = []): string {
  if (p.order === "due" && !p.desc && !p.order2) return "";
  const name = (k: TaskSort) => (isFieldId(k) ? fieldOf(defs, "task", k)?.label || "Field" : TASK_ORDER.find(([x]) => x === k)![1].toLowerCase());
  return `ordered by ${name(p.order)}${p.desc ? `, ${taskDirWords(p.order, defs)[1].toLowerCase()}` : ""}${p.order2 && p.order2 !== p.order ? `, then ${name(p.order2)}` : ""}`;
}
/** The direction button's words. */
export const taskDirWords = (k: TaskSort, defs: CustomDef[] = []): [string, string] => {
  if (!isFieldId(k)) return TASK_DESC[k];
  const d = fieldOf(defs, "task", k);
  return d ? fieldDirWords(d) : ["Ascending", "Descending"];
};
/** Subtasks left out when they're hidden. Use it on the tasks themselves, before they're put under jobs (that sets a parent too). */
export const withSubtasks = <T extends WorkTask>(list: T[], how: SubtaskShow): T[] => (how !== "hidden" ? list : list.filter((t) => !t.parentKey));

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The one-tap filters at the top of the menu. Each says whether it's on and what pressing it gives. */
export function taskQuick(p: TaskPrefs, me: string): { key: string; label: string; short: string; on: boolean; next: TaskPrefs }[] {
  const out: { key: string; label: string; short: string; on: boolean; next: TaskPrefs }[] = [];
  if (me.trim()) { const on = same(p.ex.person, me); out.push({ key: "mine", label: "My tasks", short: "My tasks", on, next: { ...p, ex: { ...p.ex, person: on ? "" : me.trim() } } }); }
  const show = (key: Filter, label: string, short: string) => { const on = p.show === key; out.push({ key, label, short, on, next: { ...p, show: on ? "outstanding" : key } }); };
  show("overdue", "Overdue", "Overdue");
  const week = p.ex.due === "week";
  out.push({ key: "week", label: "Due in 7 days", short: "7 days", on: week, next: { ...p, ex: { ...p.ex, due: week ? "" : "week" } } });
  show("waiting", "Waiting", "Waiting");
  return out;
}

/** The chips above the tasks that say which filters are on, each with what removing it gives. */
export function taskChips(p: TaskPrefs, clientTitle: (k: string) => string): { key: string; label: string; value: string; next: TaskPrefs }[] {
  const out: { key: string; label: string; value: string; next: TaskPrefs }[] = [];
  const ex = (patch: Partial<Extra>) => ({ ...p, ex: { ...p.ex, ...patch } });
  if (p.show !== "outstanding") out.push({ key: "show", label: "Showing", value: FILTERS.find(([k]) => k === p.show)![1], next: { ...p, show: "outstanding" } });
  if (p.ex.q.trim()) out.push({ key: "q", label: "Search", value: p.ex.q.trim(), next: ex({ q: "" }) });
  if (p.ex.client) out.push({ key: "client", label: "Client", value: clientTitle(p.ex.client) || p.ex.client, next: ex({ client: "" }) });
  if (p.ex.person) out.push({ key: "person", label: "Person", value: p.ex.person, next: ex({ person: "" }) });
  if (p.ex.priority) out.push({ key: "priority", label: "Priority", value: PRIORITIES.find(([k]) => k === p.ex.priority)![1], next: ex({ priority: "" }) });
  if (p.ex.due) out.push({ key: "due", label: "Due", value: DUE_OPTIONS.find(([k]) => k === p.ex.due)![1], next: ex({ due: "" }) });
  return out;
}

/** Clear the filters, keeping how the tasks are arranged. */
export const clearTaskFilters = (p: TaskPrefs): TaskPrefs => ({ ...p, show: "outstanding", ex: NO_EXTRA });

/** The totals across the top: the open tasks shown, and how many are overdue, due within 7 days, high priority and waiting. */
export function taskTotals(list: WorkTask[], today: string): { count: number; overdue: number; week: number; high: number; waiting: number } {
  const t = { count: list.length, overdue: 0, week: 0, high: 0, waiting: 0 };
  const end = addDays(today, 7);
  for (const x of list) {
    if (isFinished(x.status)) continue;
    if (x.dueDate && x.dueDate < today) t.overdue++;
    else if (x.dueDate && x.dueDate <= end) t.week++;
    if (x.priority === "high") t.high++;
    if (isWaiting(x)) t.waiting++;
  }
  return t;
}

/** "Grouped by client" for the line above the tasks. */
export function taskArrangeText(view: TaskView, p: TaskPrefs, defs: CustomDef[] = []): string {
  const g = (k: TaskGroup) => (k === "none" ? "No grouping" : `Grouped by ${groupName(k, defs)}`);
  const o = taskOrderText(p, defs);
  const jobs = `${o && view !== "timeline" && view !== "map" && !(view === "list" && p.compact) ? ` · ${o}` : ""}${p.subtasks === "hidden" ? " · subtasks hidden" : ""}${p.withJobs ? " · with jobs ready to start" : ""}`;
  if (view === "list") return `${p.compact ? `Compact rows, sortable${p.group !== "none" ? `, ${g(p.group).toLowerCase()}` : ""}` : g(p.group)}${jobs}`;
  if (view === "map") return `Branches by ${TASK_GROUPS.find(([x]) => x === p.mapGroup)![1].toLowerCase()}${jobs}`;
  if (view === "board") { const r = taskLaneText(p, defs); return `Columns by ${groupName(p.columns, defs)}${r ? ` · ${r}` : ""}${canDragTo(p.columns) ? " · drag a card to move it" : ""}${jobs}`; }
  return `Each task from its start to its due date${jobs}`;
}

/** "rows by client, then job" for a board split into rows, or "". */
export function taskLaneText(p: Pick<TaskPrefs, "lane" | "sublane"> & { columns?: TaskGroup }, defs: CustomDef[] = []): string {
  if (p.lane === "none") return "";
  const name = (k: TaskGroup) => groupName(k, defs);
  const sub = subLaneOf<TaskGroup>(p.lane, p.sublane, p.columns || "status", "none");
  return `rows by ${name(p.lane)}${sub !== "none" ? `, then ${name(sub)}` : ""}`;
}

/** The board's rows and sub-rows, using the same groups as the list (`label` names a client or a job). */
export function taskLanes(items: WorkTask[], p: Pick<TaskPrefs, "lane" | "sublane"> & { columns?: TaskGroup }, label: Parameters<typeof groupTasks>[2], f: TaskFields = NO_FIELDS): Lane<WorkTask>[] {
  const split = (by: TaskGroup) => (by === "none" ? undefined : (ts: WorkTask[]) => groupTaskList(ts, by, label, f).map((g) => ({ key: g.key, label: g.label, items: g.tasks })));
  return buildLanes(items, split(p.lane), split(subLaneOf<TaskGroup>(p.lane, p.sublane, p.columns || "status", "none")));
}

/** "Client · Grouping" for the Arrange icon's hover text. */
export function taskArrangeShort(view: TaskView, p: TaskPrefs, defs: CustomDef[] = []): string {
  const bits: string[] = [];
  if (view === "list") bits.push(p.compact ? "Compact" : groupName(p.group, defs, false));
  if (view === "map") bits.push(TASK_GROUPS.find(([k]) => k === p.mapGroup)![1]);
  if (view === "board" && p.columns !== "status") bits.push(`Columns: ${groupName(p.columns, defs, false)}`);
  if (view === "board" && taskLaneText(p, defs)) bits.push(taskLaneText(p, defs).replace(/^rows/, "Rows"));
  bits.push(p.withJobs ? "With jobs" : "Tasks only");
  return bits.join(" · ");
}

/** Ready-made views offered beside the ones people save. */
export type ReadyTaskView = { name: string; view: TaskView; prefs: TaskPrefs };
export function readyTaskViews(me: string, base: TaskPrefs): ReadyTaskView[] {
  const start: TaskPrefs = { ...DEFAULT_TASK_PREFS, withJobs: base.withJobs };
  const out: ReadyTaskView[] = [];
  if (me.trim()) out.push({ name: "My next 7 days", view: "list", prefs: { ...start, group: "due", ex: { ...NO_EXTRA, person: me.trim(), due: "week" } } });
  out.push({ name: "Waiting on clients", view: "list", prefs: { ...start, show: "client", group: "client" } });
  out.push({ name: "Everything by status", view: "board", prefs: { ...start } });
  out.push({ name: "Energy matrix", view: "board", prefs: { ...start, columns: "energy" } });
  return out;
}

/** The tasks as rows for a spreadsheet. */
export function taskCsv(list: WorkTask[], clientTitle: (k: string) => string, jobTitle: (k: string) => string): string[][] {
  return [["Task", "Client", "Status", "With", "Priority", "Due", "Job"],
    ...list.map((t) => [t.title, clientTitle(t.clientKey), t.status, whoOf(t), t.priority, t.dueDate, t.jobKey ? jobTitle(t.jobKey) : ""])];
}

/** Board columns that a card can be dragged between, changing that thing on the task. */
export const canDragTo = (by: TaskGroup): boolean => by === "status" || by === "priority" || by === "energy";

/** What a task added at the bottom of a group starts with, so it lands in that group. Groups that can't be set this way
 *  (a due-date range other than today, someone else responsible, a field) add a plain task. */
export type GroupPrefill = { clientKey?: string; category?: string; jobKey?: string; status?: string; priority?: "high" | "medium" | "low" | ""; due?: string;
  /** a box of the energy matrix: the task is due today when the box is for work needed soon, and remembered as that energy */
  focus?: { energy: Energy; soon: boolean } };
export function groupPrefill(by: TaskGroup, key: string, i: { today: string; jobClient?: (jobKey: string) => string }): GroupPrefill {
  if (by === "client") return key.startsWith("cat:") ? { category: key.slice(4) } : key && key !== "-" ? { clientKey: key } : {};
  if (by === "job") { if (!key || key === "-") return {}; const c = i.jobClient?.(key); return { jobKey: key, ...(c ? { clientKey: c } : {}) }; }
  if (by === "status") return key ? { status: key } : {};
  if (by === "priority") { const k = key.toLowerCase(); return k === "high" || k === "medium" || k === "low" ? { priority: k } : { priority: "" }; }
  if (by === "energy") { const b = QUADRANTS.find((q) => q.key === key); return b ? { focus: { energy: b.energy, soon: b.soon }, ...(b.soon ? { due: i.today } : {}) } : {}; }
  if (by === "due") return key === "Today" ? { due: i.today } : key === "This week" ? { due: addDays(i.today, 7) } : {};
  return {};
}
