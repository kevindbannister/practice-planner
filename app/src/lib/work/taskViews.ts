// Ways of looking at a client's tasks: list, board, table, calendar, timeline and mind map. Everything here is a pure function over the tasks
// (see model.ts), so each view can be tested without a screen. The views change nothing themselves; moving a card or a date goes through
// the same task changes as the list (see ui/taskKit.tsx).
import { WorkTask, isFinished } from "./model";

export type ViewKey = "list" | "board" | "table" | "calendar" | "timeline" | "mindmap";
export const VIEWS: [ViewKey, string][] = [["list", "List"], ["board", "Board"], ["table", "Table"], ["calendar", "Calendar"], ["timeline", "Timeline"], ["mindmap", "Mind map"]];
export const isViewKey = (v: unknown): v is ViewKey => VIEWS.some(([k]) => k === v);

const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
export const addDays = (s: string, n: number) => iso(new Date(parse(s).getTime() + n * 86400000));
const dayDiff = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}/.test(s);
const day = (s: string) => s.slice(0, 10);

/* ---------- board ---------- */

export type BoardColumn = { key: string; label: string; statuses: string[]; /** the status a card dropped here is given */ move: string };
export const BOARD: BoardColumn[] = [
  { key: "open", label: "To do", statuses: ["Open", "Not requested"], move: "Open" },
  { key: "doing", label: "In progress", statuses: ["In progress"], move: "In progress" },
  { key: "hold", label: "On hold", statuses: ["On hold"], move: "On hold" },
  { key: "client", label: "With the client", statuses: ["Requested", "Submitted", "Under review", "Needs more"], move: "Requested" },
  { key: "done", label: "Done", statuses: ["Done", "Complete"], move: "Done" },
];
export const boardColumnOf = (status: string): BoardColumn | undefined => BOARD.find((c) => c.statuses.includes(status));
/** The tasks in each column, soonest due first; cancelled tasks have no column. The "With the client" column is left out when nothing is in it and nothing could go there. */
export function boardColumns(tasks: WorkTask[]): { col: BoardColumn; tasks: WorkTask[] }[] {
  const by = (a: WorkTask, b: WorkTask) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.title.localeCompare(b.title);
  return BOARD.map((col) => ({ col, tasks: tasks.filter((t) => col.statuses.includes(t.status)).sort(by) }));
}

/* ---------- table ---------- */

export type SortKey = "title" | "status" | "who" | "priority" | "due" | "estimate";
const PRI: Record<string, number> = { high: 0, medium: 1, low: 2, "": 3 };
export const whoOf = (t: WorkTask) => (t.ownerType === "user" ? t.owner || "Us" : t.responsible || "Client");
export function sortTasksBy(list: WorkTask[], key: SortKey, dir: 1 | -1 = 1): WorkTask[] {
  const val = (t: WorkTask): string | number => key === "title" ? t.title.toLowerCase() : key === "status" ? t.status : key === "who" ? whoOf(t).toLowerCase()
    : key === "priority" ? PRI[t.priority] ?? 3 : key === "due" ? t.dueDate || "9999-99-99" : t.estimateMinutes ?? 1e9;
  return [...list].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.title.localeCompare(b.title); });
}

/* ---------- calendar ---------- */

/** The 42 days (six Monday-to-Sunday weeks) that show a month. */
export function monthGrid(year: number, month: number): string[] {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const lead = (parse(first).getUTCDay() + 6) % 7;
  const start = addDays(first, -lead);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
export function tasksByDay(tasks: WorkTask[]): Map<string, WorkTask[]> {
  const m = new Map<string, WorkTask[]>();
  for (const t of tasks) if (isDate(t.dueDate)) { const k = day(t.dueDate); (m.get(k) || m.set(k, []).get(k)!).push(t); }
  for (const l of m.values()) l.sort((a, b) => Number(isFinished(a.status)) - Number(isFinished(b.status)) || a.title.localeCompare(b.title));
  return m;
}

/* ---------- timeline ---------- */

export type TimelineRow = { task: WorkTask; from: string; to: string };
/** A task's bar runs from its start date (or, without one, when it was created or its internal target, if that's earlier) to its due date. Tasks with no due date go in `undated`. */
export function timelineRows(tasks: WorkTask[]): { rows: TimelineRow[]; undated: WorkTask[] } {
  const rows: TimelineRow[] = [], undated: WorkTask[] = [];
  for (const task of tasks) {
    if (!isDate(task.dueDate)) { undated.push(task); continue; }
    const to = day(task.dueDate);
    const starts = (isDate(task.startDate) && day(task.startDate) <= to ? [task.startDate] : [task.created, task.internalTarget]).filter(isDate).map(day).filter((d) => d <= to);
    rows.push({ task, from: starts.length ? starts.sort()[0] : to, to });
  }
  rows.sort((a, b) => a.to.localeCompare(b.to) || a.from.localeCompare(b.from) || a.task.title.localeCompare(b.task.title));
  return { rows, undated };
}
/** The dates the timeline covers: whole weeks, from a fortnight before today (or the earliest bar) to six weeks after (or the latest), at most about eight months. */
export function timelineRange(rows: TimelineRow[], today: string): { start: string; end: string; days: number } {
  let start = addDays(today, -14), end = addDays(today, 42);
  for (const r of rows) { if (r.from < start) start = r.from; if (r.to > end) end = r.to; }
  if (dayDiff(start, today) > 120) start = addDays(today, -120);
  if (dayDiff(today, end) > 120) end = addDays(today, 120);
  start = addDays(start, -((parse(start).getUTCDay() + 6) % 7));
  end = addDays(end, 6 - ((parse(end).getUTCDay() + 6) % 7));
  return { start, end, days: dayDiff(start, end) + 1 };
}
/** Where a bar sits on the timeline: its first day (0-based) and how many days it covers (at least one). Bars off the left edge are clipped to it. */
export function barBox(r: TimelineRow, start: string, days: number): { left: number; width: number } {
  const left = Math.max(0, dayDiff(start, r.from)), right = Math.min(days - 1, dayDiff(start, r.to));
  return { left, width: Math.max(1, right - left + 1) };
}

/* ---------- mind map ---------- */

export type MapNode = { id: string; label: string; depth: number; x: number; y: number; side: -1 | 0 | 1; kind: "root" | "group" | "task"; task?: WorkTask };
export type MapEdge = { from: string; to: string };
type TN = { id: string; label: string; kind: "group" | "task"; task?: WorkTask; kids: TN[] };

export const MAP_ROW = 34;
export const MAP_COL = [0, 200, 450, 700, 950];
/** Lay the tasks out as a mind map: the client in the middle, groups (or the tasks themselves when there are no groups) to either side, tasks beyond them and
 *  smaller tasks beyond those. Each side is stacked top to bottom, one row per leaf, and centred on the middle. */
export function layoutMindMap(rootLabel: string, groups: { key: string; label: string; tasks: WorkTask[] }[]): { nodes: MapNode[]; edges: MapEdge[]; bounds: { minX: number; maxX: number; minY: number; maxY: number } } {
  const all = groups.flatMap((g) => g.tasks);
  const present = new Set(all.map((t) => t.key));
  const kidsOf = (key: string, seen: Set<string>): TN[] => all.filter((t) => t.parentKey === key && !seen.has(t.key)).map((t) => taskNode(t, new Set([...seen, t.key])));
  const taskNode = (t: WorkTask, seen: Set<string>): TN => ({ id: `t:${t.key}`, label: t.title, kind: "task", task: t, kids: kidsOf(t.key, seen) });
  const top = (tasks: WorkTask[]) => tasks.filter((t) => !t.parentKey || !present.has(t.parentKey)).map((t) => taskNode(t, new Set([t.key])));
  const branches: TN[] = groups.every((g) => !g.label)
    ? top(groups.flatMap((g) => g.tasks))
    : groups.filter((g) => g.tasks.length).map((g) => ({ id: `g:${g.key}`, label: g.label, kind: "group" as const, kids: top(g.tasks) }));
  const leaves = (n: TN): number => (n.kids.length ? n.kids.reduce((a, k) => a + leaves(k), 0) : 1);
  // share the branches between the two sides so their heights stay close
  const sides: Record<"1" | "-1", TN[]> = { "1": [], "-1": [] }; const used = { "1": 0, "-1": 0 };
  for (const b of [...branches].sort((a, c) => leaves(c) - leaves(a))) { const s = used["1"] <= used["-1"] ? "1" : "-1"; sides[s].push(b); used[s] += leaves(b); }
  const nodes: MapNode[] = [{ id: "root", label: rootLabel, depth: 0, x: 0, y: 0, side: 0, kind: "root" }];
  const edges: MapEdge[] = [];
  for (const sk of ["1", "-1"] as const) {
    const side = Number(sk) as 1 | -1;
    const order = sides[sk].sort((a, b) => branches.indexOf(a) - branches.indexOf(b));
    let row = 0;
    const place = (n: TN, depth: number, parent: string): number => {
      let y: number;
      if (n.kids.length) { const ys = n.kids.map((k) => place(k, depth + 1, n.id)); y = (ys[0] + ys[ys.length - 1]) / 2; } else { y = row * MAP_ROW; row++; }
      nodes.push({ id: n.id, label: n.label, depth, x: side * MAP_COL[Math.min(depth, MAP_COL.length - 1)], y, side, kind: n.kind, task: n.task });
      edges.push({ from: parent, to: n.id });
      return y;
    };
    const start = nodes.length;
    order.forEach((n) => place(n, 1, "root"));
    const height = Math.max(0, row - 1) * MAP_ROW;
    for (let i = start; i < nodes.length; i++) nodes[i].y -= height / 2;
  }
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  return { nodes, edges, bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) } };
}
