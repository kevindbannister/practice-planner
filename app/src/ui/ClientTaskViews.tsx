// The other ways of looking at a client's tasks: board, table, calendar, timeline and mind map (the list is in ClientTasks.tsx). Each takes the tasks
// already filtered by the Tasks tab and changes them only through `change`, which is the same task change the list uses (so undo and the rules about
// who can move a task where apply everywhere). Logic is in lib/work/taskViews.ts.
import { useMemo, useState } from "react";
import { fmtDate, todayIso } from "../lib/domain";
import { CORE_STATUSES, EXTERNAL_STATUSES, WorkTask, isDone, isFinished, statusLabel } from "../lib/work/model";
import type { Spec } from "../lib/work/tasks";
import {
  BOARD, SortKey, addDays, barBox, boardColumnOf, boardColumns, layoutMindMap, monthGrid, sortTasksBy, tasksByDay, timelineRange, timelineRows, whoOf,
} from "../lib/work/taskViews";
import { isJobItem, jobKeyOf } from "../lib/work/jobItems";
import { useEditor } from "./Editors";

export type Change = (key: string, spec: Spec, label: string) => void;
type Common = { tasks: WorkTask[]; change: Change; toggle: (t: WorkTask) => void; jobTitle: (key: string) => string };

const overdue = (t: WorkTask, today: string) => !isFinished(t.status) && !!t.dueDate && t.dueDate.slice(0, 10) < today;
const tone = (t: WorkTask, today: string) => (isFinished(t.status) ? "done" : overdue(t, today) ? "late" : t.status === "In progress" ? "doing" : t.status === "On hold" ? "hold" : "");
/** Open a task in its editor, or a job in its job card. */
const useOpenItem = () => { const { open } = useEditor(); return (t: WorkTask) => open(isJobItem(t) ? { kind: "job", key: jobKeyOf(t) } : { kind: "task", key: t.key }); };
const JobTag = ({ t }: { t: WorkTask }) => (isJobItem(t) ? <span className="chip tv-jobtag">Job</span> : null);
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/* ---------- board ---------- */

/** `sortBy` orders each column (the Tasks page's Order by); `hideEmpty` leaves out empty columns; `small` gives slimmer cards.
 *  `groups` swaps the status columns for others (client, priority...); `onMove` then says what dropping a card on a column does (none: no dragging).
 *  `foot` adds something under each column, such as "Add task". */
export function BoardView({ tasks, change, sortBy, hideEmpty, small, extra, groups, onMove, foot, layout }: Common & {
  sortBy?: (ts: WorkTask[]) => WorkTask[]; hideEmpty?: boolean; small?: boolean; extra?: (t: WorkTask) => React.ReactNode;
  groups?: { key: string; label: string; tasks: WorkTask[] }[]; onMove?: (t: WorkTask, colKey: string, colLabel: string) => void;
  foot?: (colKey: string, colLabel: string, move?: string) => React.ReactNode;
  /** "grid": four columns laid out two by two (the energy matrix: Urgent, Deadline / Admin, Creative). */
  layout?: "grid";
}) {
  const open = useOpenItem();
  const today = todayIso();
  type Col = { key: string; label: string; move?: string; tasks: WorkTask[] };
  const all: Col[] = groups
    ? groups.map((g) => ({ key: g.key, label: g.label || "Tasks", tasks: g.tasks }))
    : boardColumns(tasks).map((c) => ({ key: c.col.key, label: c.col.label, move: c.col.move, tasks: c.tasks }));
  const cols = all.map((c) => (sortBy ? { ...c, tasks: sortBy(c.tasks) } : c)).filter((c) => !hideEmpty || c.tasks.length);
  const drags = !groups || !!onMove;
  const [over, setOver] = useState("");
  const drop = (colKey: string, e: React.DragEvent) => {
    e.preventDefault(); setOver("");
    const key = e.dataTransfer.getData("text/task");
    if (key.startsWith("job:")) return;
    const col = cols.find((c) => c.key === colKey), t = tasks.find((x) => x.key === key);
    if (!col || !t) return;
    if (groups) { if (onMove && !col.tasks.some((x) => x.key === key)) onMove(t, col.key, col.label); return; }
    if (col.move && boardColumnOf(t.status)?.key !== col.key) change(key, { status: col.move }, `Moved to ${col.label}`);
  };
  return (
    <div className={`tv-board${small ? " small" : ""}${layout === "grid" && cols.length === 4 ? " tv-grid" : ""}`} role="list" aria-label="Task board" style={{ ["--cols" as string]: Math.max(cols.length, 1) }}>
      {cols.map((col) => (
        <section key={col.key} role="listitem" className={`tv-col${over === col.key ? " over" : ""}`} aria-label={`${col.label}: ${col.tasks.length}`}
          onDragOver={drags ? (e) => { e.preventDefault(); setOver(col.key); } : undefined} onDragLeave={() => setOver("")} onDrop={drags ? (e) => drop(col.key, e) : undefined}>
          <h3>{col.label} <span className="chip">{col.tasks.length}</span></h3>
          <ul className="plain">
            {col.tasks.map((t) => (
              <li key={t.key} className={`tv-card ${tone(t, today)}${isJobItem(t) ? " job" : ""}`} draggable={drags && !isJobItem(t)} onDragStart={(e) => e.dataTransfer.setData("text/task", t.key)}>
                <button type="button" className="linkbtn tv-title" onClick={() => open(t)}>{t.title}</button>
                <div className="tv-meta">
                  <JobTag t={t} />
                  {t.dueDate && <span className={`chip${overdue(t, today) ? " red" : ""}`}>{fmtDate(t.dueDate, { year: false })}</span>}
                  {t.priority === "high" && <span className="chip red">High</span>}
                  {t.ownerType !== "user" && <span className="chip">{whoOf(t)}</span>}
                  {(groups ? !isDone(t.status) && t.status !== "Open" : t.status !== col.move && !isDone(t.status)) && <span className="chip">{statusLabel(t.status)}</span>}
                </div>
                {extra && !isJobItem(t) && extra(t)}
                {!groups && !isJobItem(t) && <select className="input tv-move" aria-label={`Move ${t.title} to`} value={col.key} onChange={(e) => { const c = BOARD.find((x) => x.key === e.target.value); if (c) change(t.key, { status: c.move }, `Moved to ${c.label}`); }}>
                  {BOARD.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>}
              </li>
            ))}
            {col.tasks.length === 0 && <li className="tv-empty muted">{drags ? "Drop a card here" : "Nothing here"}</li>}
          </ul>
          {foot?.(col.key, col.label, col.move)}
        </section>
      ))}
    </div>
  );
}

/* ---------- table ---------- */

const COLS: [SortKey, string][] = [["title", "Task"], ["status", "Status"], ["who", "Who"], ["priority", "Priority"], ["due", "Due"], ["estimate", "Time"]];
const hours = (m?: number) => (m ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : "");

export function TableView({ tasks, change, toggle, jobTitle }: Common) {
  const open = useOpenItem();
  const today = todayIso();
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "due", dir: 1 });
  const rows = useMemo(() => sortTasksBy(tasks, sort.key, sort.dir), [tasks, sort]);
  return (
    <div className="table-wrap">
      <table className="grid tv-table">
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">Done</span></th>
            {COLS.map(([k, label]) => (
              <th key={k} scope="col" aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                <button type="button" className="tv-sort" onClick={() => setSort({ key: k, dir: sort.key === k && sort.dir === 1 ? -1 : 1 })}>{label}{sort.key === k ? (sort.dir === 1 ? " ↑" : " ↓") : ""}</button>
              </th>
            ))}
            <th scope="col">Job</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const done = isDone(t.status);
            return (
              <tr key={t.key} className={`${tone(t, today)}${isJobItem(t) ? " job" : ""}`}>
                <td>{isJobItem(t) ? <span className="chip tv-jobtag">Job</span> : <input type="checkbox" aria-label={`${done ? "Reopen" : "Complete"} ${t.title}`} checked={done} onChange={() => toggle(t)} style={{ width: 20, height: 20 }} />}</td>
                <td><button type="button" className="linkbtn" style={{ textAlign: "left", textDecoration: done ? "line-through" : "none" }} onClick={() => open(t)}>{t.title}</button></td>
                {isJobItem(t) ? <><td className="muted">{statusLabel(t.status)}</td><td>{whoOf(t)}</td><td /><td style={{ color: overdue(t, today) ? "var(--red-ink)" : undefined }}>{t.dueDate ? fmtDate(t.dueDate) : ""}</td><td /><td className="muted">Job</td></> : <><td>
                  <select className="input" aria-label={`Status of ${t.title}`} value={t.status} onChange={(e) => change(t.key, { status: e.target.value }, "Status changed")}>
                    {[...new Set([t.status, ...(t.ownerType === "user" ? CORE_STATUSES : EXTERNAL_STATUSES)])].map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                  </select>
                </td>
                <td>{whoOf(t)}</td>
                <td>
                  <select className="input" aria-label={`Priority of ${t.title}`} value={t.priority} onChange={(e) => change(t.key, { priority: e.target.value as WorkTask["priority"] }, "Priority set")}>
                    <option value="">None</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
                  </select>
                </td>
                <td><input type="date" className="input" aria-label={`Due date of ${t.title}`} style={{ color: overdue(t, today) ? "var(--red-ink)" : undefined }} value={t.dueDate ? t.dueDate.slice(0, 10) : ""} onChange={(e) => change(t.key, { due: e.target.value || null }, "Due date set")} /></td>
                <td className="mono">{hours(t.estimateMinutes)}</td>
                <td className="muted">{t.jobKey ? jobTitle(t.jobKey) : ""}</td></>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- calendar ---------- */

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarView({ tasks, change }: Common) {
  const open = useOpenItem();
  const today = todayIso();
  const [ym, setYm] = useState({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) });
  const [more, setMore] = useState<string>("");
  const grid = useMemo(() => monthGrid(ym.y, ym.m), [ym]);
  const byDay = useMemo(() => tasksByDay(tasks), [tasks]);
  const undated = tasks.filter((t) => !t.dueDate && !isFinished(t.status));
  const step = (n: number) => { const d = new Date(Date.UTC(ym.y, ym.m - 1 + n, 1)); setYm({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 }); };
  const title = new Date(Date.UTC(ym.y, ym.m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const drop = (date: string, e: React.DragEvent) => { e.preventDefault(); const key = e.dataTransfer.getData("text/task"); if (key && !key.startsWith("job:")) change(key, { due: date }, "Due date moved"); };
  const chip = (t: WorkTask) => (
    <button key={t.key} type="button" draggable={!isJobItem(t)} onDragStart={(e) => e.dataTransfer.setData("text/task", t.key)} className={`tv-chip ${tone(t, today)}${isJobItem(t) ? " job" : ""}`} title={t.title} onClick={() => open(t)}>{isJobItem(t) ? "▣ " : ""}{short(t.title, 26)}</button>
  );
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
        <button type="button" className="btn small" aria-label="Previous month" onClick={() => step(-1)}>‹</button>
        <strong style={{ minWidth: 150, textAlign: "center" }}>{title}</strong>
        <button type="button" className="btn small" aria-label="Next month" onClick={() => step(1)}>›</button>
        <button type="button" className="btn small" onClick={() => setYm({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) })}>Today</button>
        <span className="muted" style={{ fontSize: 13 }}>Drag a task to another day to change its due date. Jobs (▣) are moved on the job card.</span>
      </div>
      <div className="tv-cal" role="grid" aria-label={title}>
        {WEEKDAYS.map((d) => <div key={d} className="tv-cal-h" role="columnheader">{d}</div>)}
        {grid.map((date) => {
          const list = byDay.get(date) || [];
          const out = Number(date.slice(5, 7)) !== ym.m;
          const shown = more === date ? list : list.slice(0, 3);
          return (
            <div key={date} role="gridcell" className={`tv-day${out ? " out" : ""}${date === today ? " today" : ""}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(date, e)}>
              <span className="tv-num">{Number(date.slice(8, 10))}</span>
              {shown.map(chip)}
              {list.length > 3 && <button type="button" className="linkbtn tv-more" onClick={() => setMore(more === date ? "" : date)}>{more === date ? "Show less" : `+${list.length - 3} more`}</button>}
            </div>
          );
        })}
      </div>
      {undated.length > 0 && (
        <section className="card pad stack" aria-label="No due date" style={{ gap: 6 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>No due date <span className="chip">{undated.length}</span></h3>
          <div className="row-wrap" style={{ gap: 6 }}>{undated.map(chip)}</div>
        </section>
      )}
    </div>
  );
}

/* ---------- timeline ---------- */

const DAY_W = 18, LABEL_W = 230;

export function TimelineView({ tasks }: Common) {
  const open = useOpenItem();
  const today = todayIso();
  const { rows, undated } = useMemo(() => timelineRows(tasks), [tasks]);
  const range = useMemo(() => timelineRange(rows, today), [rows, today]);
  const weeks = Array.from({ length: range.days / 7 }, (_, i) => addDays(range.start, i * 7));
  const todayX = ((new Date(`${today}T00:00:00Z`).getTime() - new Date(`${range.start}T00:00:00Z`).getTime()) / 86400000) * DAY_W + DAY_W / 2;
  if (!rows.length && !undated.length) return <div className="card empty">Nothing to show on a timeline.</div>;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="tv-tl-scroll">
        <div className="tv-tl" style={{ width: LABEL_W + range.days * DAY_W }}>
          <div className="tv-tl-head">
            <div className="tv-tl-label" />
            <div className="tv-tl-weeks" style={{ width: range.days * DAY_W }}>
              {weeks.map((w, i) => <span key={w} style={{ left: i * 7 * DAY_W, width: 7 * DAY_W }}>{i === 0 || w.slice(8, 10) <= "07" ? new Date(`${w}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : Number(w.slice(8, 10))}</span>)}
            </div>
          </div>
          {rows.map((r) => {
            const box = barBox(r, range.start, range.days);
            return (
              <div key={r.task.key} className={`tv-tl-row${isJobItem(r.task) ? " job" : ""}`}>
                <button type="button" className="linkbtn tv-tl-label" title={r.task.title} onClick={() => open(r.task)} style={{ textDecoration: isDone(r.task.status) ? "line-through" : "none" }}>{isJobItem(r.task) ? "▣ " : ""}{short(r.task.title, 30)}</button>
                <div className="tv-tl-track" style={{ width: range.days * DAY_W }}>
                  <button type="button" className={`tv-bar ${tone(r.task, today)}${isJobItem(r.task) ? " job" : ""}`} style={{ left: box.left * DAY_W, width: box.width * DAY_W - 2 }}
                    title={`${r.task.title}: ${r.from === r.to ? fmtDate(r.to) : `${fmtDate(r.from, { year: false })} to ${fmtDate(r.to)}`}`} onClick={() => open(r.task)}>
                    <span>{box.width > 4 ? fmtDate(r.to, { year: false }) : ""}</span>
                  </button>
                </div>
              </div>
            );
          })}
          <div className="tv-today" style={{ left: LABEL_W + todayX }} aria-hidden="true"><span>Today</span></div>
        </div>
      </div>
      {undated.length > 0 && (
        <section className="card pad stack" aria-label="No due date" style={{ gap: 6 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>No due date <span className="chip">{undated.length}</span></h3>
          <div className="row-wrap" style={{ gap: 6 }}>{undated.map((t) => <button key={t.key} type="button" className="tv-chip" onClick={() => open(t)}>{short(t.title, 30)}</button>)}</div>
        </section>
      )}
    </div>
  );
}

/* ---------- mind map ---------- */

const W = { root: 160, group: 150, task: 220 }, H = 26, PAD = 30;

export function MindMapView({ client, groups }: { client: string; groups: { key: string; label: string; tasks: WorkTask[] }[] }) {
  const open = useOpenItem();
  const today = todayIso();
  const map = useMemo(() => layoutMindMap(client, groups), [client, groups]);
  if (map.nodes.length === 1) return <div className="card empty">No tasks to map.</div>;
  const wOf = (n: (typeof map.nodes)[number]) => (n.kind === "root" ? W.root : n.kind === "group" ? W.group : W.task);
  const left = (n: (typeof map.nodes)[number]) => (n.side === 0 ? -W.root / 2 : n.side === 1 ? n.x : n.x - wOf(n));
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const minX = Math.min(...map.nodes.map(left)) - PAD, maxX = Math.max(...map.nodes.map((n) => left(n) + wOf(n))) + PAD;
  const minY = map.bounds.minY - H / 2 - PAD, maxY = map.bounds.maxY + H / 2 + PAD;
  const edge = (a: (typeof map.nodes)[number], b: (typeof map.nodes)[number]) => {
    const dir = b.side as 1 | -1;
    const ax = a.side === 0 ? (dir === 1 ? W.root / 2 : -W.root / 2) : dir === 1 ? left(a) + wOf(a) : left(a);
    const bx = dir === 1 ? left(b) : left(b) + wOf(b);
    const mx = (ax + bx) / 2;
    return `M ${ax} ${a.y} C ${mx} ${a.y}, ${mx} ${b.y}, ${bx} ${b.y}`;
  };
  return (
    <div className="tv-map-scroll">
      <svg className="tv-map" style={{ width: "100%", maxWidth: maxX - minX, minWidth: 760, height: "auto" }} width={maxX - minX} height={maxY - minY} viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} role="group" aria-label={`Mind map of ${client}'s tasks`}>
        {map.edges.map((e) => { const a = byId.get(e.from)!, b = byId.get(e.to)!; return <path key={e.to} className="tv-edge" d={edge(a, b)} fill="none" />; })}
        {map.nodes.map((n) => {
          const t = n.task;
          const cls = `tv-node ${n.kind}${t ? ` ${tone(t, today)}${isJobItem(t) ? " job" : ""}` : ""}`;
          const label = short(n.label, n.kind === "task" ? 32 : 22);
          return t ? (
            <g key={n.id} className={cls} transform={`translate(${left(n)} ${n.y - H / 2})`} role="button" tabIndex={0} aria-label={t.title} onClick={() => open(t)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open(t)}>
              <title>{`${t.title}${t.dueDate ? `, due ${fmtDate(t.dueDate)}` : ""}, ${statusLabel(t.status)}`}</title>
              <rect width={wOf(n)} height={H} rx={13} /><text x={12} y={H / 2 + 4}>{isJobItem(t) ? "▣ " : ""}{label}</text>
            </g>
          ) : (
            <g key={n.id} className={cls} transform={`translate(${left(n)} ${n.y - H / 2})`}>
              <title>{n.label}</title>
              <rect width={wOf(n)} height={n.kind === "root" ? H + 8 : H} y={n.kind === "root" ? -4 : 0} rx={n.kind === "root" ? 17 : 13} /><text x={wOf(n) / 2} y={H / 2 + 4} textAnchor="middle">{label}</text>
            </g>
          );
        })}
      </svg>
      <p className="muted" style={{ margin: "6px 0 0", fontSize: 13 }}>Click a task to open it. Use the Branches menu above to change the branches.</p>
    </div>
  );
}
