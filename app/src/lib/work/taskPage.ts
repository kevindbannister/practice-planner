// The Tasks page laid out like the Jobs page: the views as buttons in the menu, search and quick filters at the top of the menu,
// filters and saved views below, the arrangement behind an icon. These are the pure parts (what each filter, chip and total says),
// so they can be tested alone. The task filters themselves are the same ones a client's Tasks tab uses (lib/work/tasks, taskFilters).
import { WorkTask, isFinished } from "./model";
import { FILTERS, Filter, GroupBy, isWaiting } from "./tasks";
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
};
export const DEFAULT_TASK_PREFS: TaskPrefs = { show: "outstanding", ex: NO_EXTRA, group: "client", mapGroup: "job", compact: false, withJobs: false };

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
  };
}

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
  const jobs = p.withJobs ? " · with jobs ready to start" : "";
  if (view === "list") return `${p.compact ? "Compact rows, sortable" : g(p.group)}${jobs}`;
  if (view === "map") return `Branches by ${TASK_GROUPS.find(([x]) => x === p.mapGroup)![1].toLowerCase()}${jobs}`;
  if (view === "board") return `Columns by status · drag a card to move it${jobs}`;
  return `Each task from its start to its due date${jobs}`;
}

/** "Client · Grouping" for the Arrange icon's hover text. */
export function taskArrangeShort(view: TaskView, p: TaskPrefs): string {
  const bits: string[] = [];
  if (view === "list") bits.push(p.compact ? "Compact" : TASK_GROUPS.find(([k]) => k === p.group)![1]);
  if (view === "map") bits.push(TASK_GROUPS.find(([k]) => k === p.mapGroup)![1]);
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
