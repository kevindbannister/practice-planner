// The Tasks page laid out like the Jobs page: the views as buttons in the menu, search and quick filters at the top of the menu,
// filters and saved views below, the arrangement behind an icon. These are the pure parts (what each filter, chip and total says),
// so they can be tested alone. The task filters themselves are the same ones a client's Tasks tab uses (lib/work/tasks, taskFilters).
import { WorkTask, isFinished } from "./model";
import { FILTERS, Filter, GroupBy, groupTasks, isWaiting } from "./tasks";
import { Lane, buildLanes, subLaneOf } from "../boardLanes";
import { DUE_OPTIONS, DueFilter, Extra, NO_EXTRA } from "./taskFilters";
import { addDays, whoOf } from "./taskViews";

export type TaskView = "list" | "board" | "timeline" | "map";
export const TASK_VIEWS: [TaskView, string][] = [["list", "List"], ["board", "Board"], ["timeline", "Timeline"], ["map", "Mind map"]];
/** The view an address asks for. The old Table view is the list with compact rows; anything unknown (including the old Calendar, now Plan › Month) is the list. */
export function taskViewOf(seg?: string): { view: TaskView; compact?: boolean } {
  if (seg === "table") return { view: "list", compact: true };
  if (seg === "mindmap") return { view: "map" };
  return { view: TASK_VIEWS.some(([k]) => k === seg) ? (seg as TaskView) : "list" };
}
export const taskViewHref = (v: TaskView) => (v === "list" ? "#/plan/tasks" : `#/plan/tasks/${v}`);

export const TASK_GROUPS: [GroupBy, string][] = [["client", "Client"], ["none", "No grouping"], ["status", "Status"], ["responsible", "Responsible party"], ["job", "Job"], ["due", "Due date"], ["priority", "Priority"]];
export const PRIORITIES: [string, string][] = [["", "Any priority"], ["high", "High"], ["medium", "Medium"], ["low", "Low"], ["none", "No priority"]];

export type TaskPrefs = {
  /** Which tasks: the status filters (All outstanding, Our actions...). */
  show: Filter;
  ex: Extra;
  /** How the list and the mind map are grouped. */
  group: GroupBy; mapGroup: GroupBy;
  /** The list with every column on one line per task (what used to be the Table view). */
  compact: boolean;
  /** Jobs that can be worked on now, shown among the tasks. Off unless chosen ("Include jobs ready to start"). Saved as `withJobs`, so the old
   *  `jobs` setting, which was on by default, is ignored and everyone starts with tasks only. */
  withJobs: boolean;
  /** The board split into rows (by client, say) and each row into sub-rows; "none" for a plain board. The board's columns are always the status. */
  lane: GroupBy; sublane: GroupBy;
  /** Board cards: everything, or just the title, due date and the high-priority flag. */
  cardSize: "comfortable" | "compact";
  /** Leave out board columns with nothing in them. */
  hideEmpty: boolean;
  /** The order inside each group or column, which way it runs, and a second order for ties ("" for none). */
  order: TaskOrder; order2: TaskOrder | ""; desc: boolean;
  /** Subtasks: under their parent in the list, as items of their own, or left out (the parent shows how many are done). */
  subtasks: SubtaskShow;
};
export type TaskOrder = "due" | "priority" | "title" | "created";
export const TASK_ORDER: [TaskOrder, string][] = [["due", "Due date"], ["priority", "Priority"], ["title", "Name"], ["created", "Date added"]];
export const TASK_DESC: Record<TaskOrder, [string, string]> = { due: ["Earliest first", "Latest first"], priority: ["Highest first", "Lowest first"], title: ["A to Z", "Z to A"], created: ["Oldest first", "Newest first"] };
export type SubtaskShow = "nested" | "flat" | "hidden";
export const SUBTASKS: [SubtaskShow, string][] = [["nested", "Under their parent"], ["flat", "As their own items"], ["hidden", "Hidden"]];
export const TASK_CARD_SIZES: [TaskPrefs["cardSize"], string][] = [["comfortable", "Comfortable"], ["compact", "Compact"]];
/** What the board can be split into rows by: the groupings, except status (that's the columns). */
export const TASK_ROWS: [GroupBy, string][] = TASK_GROUPS.filter(([k]) => k !== "status").map(([k, l]) => [k, k === "none" ? "No rows" : l]);
export const DEFAULT_TASK_PREFS: TaskPrefs = { show: "outstanding", ex: NO_EXTRA, group: "client", mapGroup: "job", compact: false, withJobs: false, lane: "none", sublane: "none", cardSize: "comfortable", hideEmpty: false, order: "due", order2: "", desc: false, subtasks: "nested" };

const oneOf = <T extends string>(v: unknown, list: [T, string][], d: T): T => (list.some(([k]) => k === v) ? (v as T) : d);
const str = (v: unknown, n = 100) => (typeof v === "string" ? v.slice(0, n) : "");

/** Saved preferences, checked field by field so a damaged or older copy can't break the page. */
export function readTaskPrefs(v: unknown): TaskPrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const e = (o.ex && typeof o.ex === "object" ? o.ex : {}) as Record<string, unknown>;
  return {
    show: oneOf(o.show, FILTERS, "outstanding"),
    ex: { q: str(e.q), client: str(e.client), person: str(e.person), priority: oneOf(e.priority, PRIORITIES, ""), due: oneOf(e.due, DUE_OPTIONS, "" as DueFilter) },
    group: oneOf(o.group, TASK_GROUPS, "client"), mapGroup: oneOf(o.mapGroup, TASK_GROUPS, "job"),
    compact: o.compact === true, withJobs: o.withJobs === true,
    cardSize: oneOf(o.cardSize, TASK_CARD_SIZES, "comfortable"), hideEmpty: o.hideEmpty === true,
    order: oneOf(o.order, TASK_ORDER, "due"), order2: o.order2 === oneOf(o.order, TASK_ORDER, "due") ? "" : oneOf(o.order2, TASK_ORDER, "" as TaskOrder | ""), desc: o.desc === true,
    subtasks: oneOf(o.subtasks, SUBTASKS, "nested"),
    lane: oneOf(o.lane, TASK_ROWS, "none"), sublane: oneOf(o.lane, TASK_ROWS, "none") === "none" ? "none" : subLaneOf(oneOf(o.lane, TASK_ROWS, "none"), oneOf(o.sublane, TASK_ROWS, "none"), "status", "none"),
  };
}

const PRI: Record<string, number> = { high: 0, medium: 1, low: 2, "": 3 };
/** One order's comparison. Tasks without a due date stay at the end whichever way it runs. */
function cmp(k: TaskOrder, desc: boolean): (a: WorkTask, b: WorkTask) => number {
  const dir = desc ? -1 : 1;
  if (k === "due") return (a, b) => (!a.dueDate || !b.dueDate ? (a.dueDate ? -1 : b.dueDate ? 1 : 0) : dir * a.dueDate.localeCompare(b.dueDate));
  if (k === "priority") return (a, b) => dir * ((PRI[a.priority] ?? 3) - (PRI[b.priority] ?? 3));
  if (k === "title") return (a, b) => dir * a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true });
  return (a, b) => dir * a.created.localeCompare(b.created);
}
/** Tasks in the chosen order, then the second one, then the usual order (due date, priority, date added) for anything still tied.
 *  With the defaults (due date, earliest first) this is the same order as before. */
export function orderTasks<T extends WorkTask>(list: T[], order: TaskOrder, then: TaskOrder | "" = "", desc = false): T[] {
  const first = cmp(order, desc), second = then && then !== order ? cmp(then, false) : () => 0;
  const rest = [cmp("due", false), cmp("priority", false), cmp("created", false)];
  return [...list].sort((a, b) => first(a, b) || second(a, b) || rest.reduce((n, f) => n || f(a, b), 0) || a.key.localeCompare(b.key));
}
/** "due date, latest first, then priority": said only when it isn't the usual order. */
export function taskOrderText(p: Pick<TaskPrefs, "order" | "order2" | "desc">): string {
  if (p.order === "due" && !p.desc && !p.order2) return "";
  const name = (k: TaskOrder) => TASK_ORDER.find(([x]) => x === k)![1].toLowerCase();
  return `ordered by ${name(p.order)}${p.desc ? `, ${TASK_DESC[p.order][1].toLowerCase()}` : ""}${p.order2 && p.order2 !== p.order ? `, then ${name(p.order2)}` : ""}`;
}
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
export function taskArrangeText(view: TaskView, p: TaskPrefs): string {
  const g = (k: GroupBy) => (k === "none" ? "No grouping" : `Grouped by ${TASK_GROUPS.find(([x]) => x === k)![1].toLowerCase()}`);
  const o = taskOrderText(p);
  const jobs = `${o && view !== "timeline" && view !== "map" && !(view === "list" && p.compact) ? ` · ${o}` : ""}${p.subtasks === "hidden" ? " · subtasks hidden" : ""}${p.withJobs ? " · with jobs ready to start" : ""}`;
  if (view === "list") return `${p.compact ? "Compact rows, sortable" : g(p.group)}${jobs}`;
  if (view === "map") return `Branches by ${TASK_GROUPS.find(([x]) => x === p.mapGroup)![1].toLowerCase()}${jobs}`;
  if (view === "board") { const r = taskLaneText(p); return `Columns by status${r ? ` · ${r}` : ""} · drag a card to move it${jobs}`; }
  return `Each task from its start to its due date${jobs}`;
}

/** "rows by client, then job" for a board split into rows, or "". */
export function taskLaneText(p: Pick<TaskPrefs, "lane" | "sublane">): string {
  if (p.lane === "none") return "";
  const name = (k: GroupBy) => TASK_GROUPS.find(([x]) => x === k)![1].toLowerCase();
  const sub = subLaneOf(p.lane, p.sublane, "status", "none");
  return `rows by ${name(p.lane)}${sub !== "none" ? `, then ${name(sub)}` : ""}`;
}

/** The board's rows and sub-rows, using the same groups as the list (`label` names a client or a job). */
export function taskLanes(items: WorkTask[], p: Pick<TaskPrefs, "lane" | "sublane">, label: Parameters<typeof groupTasks>[2]): Lane<WorkTask>[] {
  const split = (by: GroupBy) => (by === "none" ? undefined : (ts: WorkTask[]) => groupTasks(ts, by, label).map((g) => ({ key: g.key, label: g.label, items: g.tasks })));
  return buildLanes(items, split(p.lane), split(subLaneOf(p.lane, p.sublane, "status", "none")));
}

/** "Client · Grouping" for the Arrange icon's hover text. */
export function taskArrangeShort(view: TaskView, p: TaskPrefs): string {
  const bits: string[] = [];
  if (view === "list") bits.push(p.compact ? "Compact" : TASK_GROUPS.find(([k]) => k === p.group)![1]);
  if (view === "map") bits.push(TASK_GROUPS.find(([k]) => k === p.mapGroup)![1]);
  if (view === "board" && taskLaneText(p)) bits.push(taskLaneText(p).replace(/^rows/, "Rows"));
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
  return out;
}

/** The tasks as rows for a spreadsheet. */
export function taskCsv(list: WorkTask[], clientTitle: (k: string) => string, jobTitle: (k: string) => string): string[][] {
  return [["Task", "Client", "Status", "With", "Priority", "Due", "Job"],
    ...list.map((t) => [t.title, clientTitle(t.clientKey), t.status, whoOf(t), t.priority, t.dueDate, t.jobKey ? jobTitle(t.jobKey) : ""])];
}
