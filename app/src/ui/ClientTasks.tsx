// A client's Tasks tab: every outstanding action for the client in one compact list, ours and the client's, with filters, grouping, quick add and bulk entry.
// These are the same task records as everywhere else (including tasks linked to a job or a meeting): nothing is copied.
import { useMemo, useState } from "react";
import { fmtDate, todayIso } from "../lib/domain";
import { Row } from "../lib/schema";
import { WorkTask, readTask, statusLabel } from "../lib/work/model";
import { DUE_OPTIONS, Extra, NO_EXTRA, applyExtra, isFiltered, peopleOf } from "../lib/work/taskFilters";
import { blockedTaskKeys } from "../lib/work/readiness";
import { useWorld } from "./DependencyPanel";
import { FILTERS, Filter, GroupBy, childProgress, filterCounts, filterTasks, groupTasks } from "../lib/work/tasks";
import { readSetting, useData } from "./data";
import { START_KEY, readStartRules } from "../lib/jobBands";
import { isJobItem, jobKeyOf, nestUnderJobs, readyJobItems } from "../lib/work/jobItems";
import { useEditor } from "./Editors";
import { VIEWS, ViewKey, isViewKey } from "../lib/work/taskViews";
import { BulkAdd, QuickAdd, TaskLine, UndoBar, useTaskChanges } from "./taskKit";
import { BoardView, CalendarView, MindMapView, TableView, TimelineView } from "./ClientTaskViews";

const VIEW_KEY = "pp.clienttasks.view";
const readView = (): ViewKey => { try { const v = localStorage.getItem(VIEW_KEY); return isViewKey(v) ? v : "list"; } catch { return "list"; } };

const JOBS_KEY = "pp.clienttasks.jobs";
const readJobs = (): boolean => { try { return localStorage.getItem(JOBS_KEY) !== "0"; } catch { return true; } };

const GROUPS: [GroupBy, string][] = [["none", "No grouping"], ["status", "Status"], ["responsible", "Responsible party"], ["job", "Job"], ["due", "Due date"], ["priority", "Priority"]];
const GROUPS_ALL: [GroupBy, string][] = [["client", "Client"], ...GROUPS];

export const ClientTasks = ({ client, view }: { client: Row; view?: "list" | "board" }) => <TasksWorkspace scope={{ clientKey: String(client.Key), label: String(client.Title) }} fixedView={view} />;
/** Every client's tasks (and the jobs that can be worked on now) in one place, with filters. Used on the Plan side. */
export const AllClientTasks = () => <TasksWorkspace />;

/** `fixedView`: shown inside a client's Work page, which has its own List/Board switch and shows the jobs itself. */
function TasksWorkspace({ scope, fixedView }: { scope?: { clientKey: string; label: string }; fixedView?: "list" | "board" }) {
  const { data } = useData();
  const k = useTaskChanges();
  const ck = scope?.clientKey || "", today = todayIso();
  const [ex, setEx] = useState<Extra>(NO_EXTRA);
  const clientTitle = (key: string) => String(data.clients.find((c) => c.Key === key)?.Title || "");
  const [filter, setFilter] = useState<Filter>("outstanding"); const [by, setBy] = useState<GroupBy>(scope ? "status" : "client");
  const [viewState, setViewState] = useState<ViewKey>(readView);
  const view: ViewKey = fixedView || viewState; const [mapBy, setMapBy] = useState<GroupBy>("job");
  const setView = (v: ViewKey) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* this visit only */ } };
  const mineAll = useMemo(() => k.rows.filter((r) => (scope ? r.ClientKey === ck : !!r.ClientKey)).map(readTask), [k.rows, ck]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = useMemo(() => (scope ? mineAll : applyExtra(mineAll, ex, today, clientTitle)), [mineAll, ex, today, data.clients]); // eslint-disable-line react-hooks/exhaustive-deps
  const world = useWorld(); const blocked = useMemo(() => blockedTaskKeys(world), [world]);
  const counts = filterCounts(mine, today, blocked);
  const shown = filterTasks(mine, filter, today, blocked);
  const [showJobsState, setShowJobsState] = useState<boolean>(readJobs);
  const showJobs = fixedView ? false : showJobsState;
  const setShowJobs = (on: boolean) => { setShowJobsState(on); try { localStorage.setItem(JOBS_KEY, on ? "1" : "0"); } catch { /* this visit only */ } };
  const { open } = useEditor();
  const addKey = scope ? ck : ex.client;
  const rules = useMemo(() => readStartRules(readSetting(data.settings, START_KEY)), [data.settings]);
  const jobItems = useMemo(() => (showJobs && ["outstanding", "ours", "overdue"].includes(filter) ? (scope ? (x: WorkTask[]) => x : (x: WorkTask[]) => applyExtra(x, ex, today, clientTitle))(readyJobItems(data.jobs as Row[], scope ? ck : undefined, rules, today)).filter((j) => filter !== "overdue" || (!!j.dueDate && j.dueDate < today)) : []), [showJobs, filter, data.jobs, ck, rules, today, ex]);
  // the filter counts include the jobs shown under them, so a count never says 0 above a list of jobs
  const readyAll = useMemo(() => (showJobs ? (scope ? (x: WorkTask[]) => x : (x: WorkTask[]) => applyExtra(x, ex, today, clientTitle))(readyJobItems(data.jobs as Row[], scope ? ck : undefined, rules, today)) : []), [showJobs, data.jobs, ck, rules, today, ex]); // eslint-disable-line react-hooks/exhaustive-deps
  const withJobs = (f: Filter) => counts[f] + (f === "outstanding" || f === "ours" ? readyAll.length : f === "overdue" ? readyAll.filter((j) => !!j.dueDate && j.dueDate < today).length : 0);
  const itemsRaw = useMemo(() => [...jobItems, ...nestUnderJobs(shown, jobItems)], [jobItems, shown]);
  // on the all-clients page every item says whose it is (the list grouped by client already says so in its headings)
  const items = useMemo(() => (scope ? itemsRaw : itemsRaw.map((t) => (t.clientKey && !(view === "list" && by === "client") && !(view === "mindmap" && mapBy === "client") ? { ...t, title: `${clientTitle(t.clientKey)} · ${t.title}` } : t))), [itemsRaw, view, by, mapBy, data.clients]); // eslint-disable-line react-hooks/exhaustive-deps
  const jobTitle = (key: string) => { const j = data.jobs.find((x) => x.Key === key); return j ? String(j.Title || j.ServiceKey || key) : key; };
  const jobLine = (t: ReturnType<typeof readTask>) => [t.jobKey ? `Job: ${jobTitle(t.jobKey)}` : "", t.startDate && t.startDate > todayIso() ? `Starts ${fmtDate(t.startDate, { year: false })}` : "", t.followUpDate ? `Follow up ${t.followUpDate}` : "", t.blockedReason ? `Blocked: ${t.blockedReason}` : ""].filter(Boolean).join(" · ");
  const groups = groupTasks(by === "none" ? items.filter((t) => !t.parentKey || !items.some((p) => p.key === t.parentKey)) : items, by, { today, jobTitle, clientTitle });
  const kids = (key: string) => items.filter((t) => t.parentKey === key);
  const mapGroups = useMemo(() => { const g = groupTasks(items, mapBy, { today, jobTitle, clientTitle }); return mapBy === "job" && jobItems.length ? g.map((x) => ({ ...x, label: "" })) : g; }, [items, mapBy, jobItems]); // with jobs shown, each job is its own branch // eslint-disable-line react-hooks/exhaustive-deps
  const change = (key: string, spec: Parameters<typeof k.one>[1], label: string) => void k.one(key, spec, label);
  const common = { tasks: items, change, toggle: (t: ReturnType<typeof readTask>) => void k.toggle(t), jobTitle };
  const grouped = view === "list" || view === "mindmap";
  const groupValue = view === "mindmap" ? mapBy : by, setGroup = (g: GroupBy) => (view === "mindmap" ? setMapBy(g) : setBy(g));
  const line = (t: ReturnType<typeof readTask>, nested = false) => isJobItem(t) ? (
    <li key={t.key} className="row-wrap tv-jobrow clickable" style={{ gap: 8, alignItems: "center", padding: "6px 0", borderBottom: "1px solid var(--line, #e3e7ee)", cursor: "pointer" }} onClick={() => open({ kind: "job", key: jobKeyOf(t) })}>
      <span className="chip tv-jobtag">Job</span>
      <button type="button" className="linkbtn" style={{ flex: "1 1 180px", textAlign: "left", minHeight: 36, fontWeight: 600 }} onClick={(e) => { e.stopPropagation(); open({ kind: "job", key: jobKeyOf(t) }); }}>{t.title}</button>
      {t.owner && <span className="muted">{t.owner}</span>}
      {t.dueDate && <span className={`chip${t.dueDate < today ? " red" : ""}`}>{t.dueDate < today ? "Was due" : "Due"} {fmtDate(t.dueDate, { year: false })}</span>}
    </li>
  ) : <TaskLine key={t.key} t={nested ? t : { ...t, parentKey: by === "none" ? "" : t.parentKey }} onToggle={() => void k.toggle(t)} onPriority={(p) => void k.one(t.key, { priority: p }, "Priority set")} onDue={(d) => void k.one(t.key, { due: d || null }, "Due date set")} subline={jobLine(t)} childCount={childProgress(k.rows, t.key)} />;
  return (
    <div className="stack cu" style={{ gap: 12 }}>
      {!fixedView && <div className="row-wrap tv-switch" role="group" aria-label="View as">
        {VIEWS.map(([v, label]) => <button key={v} type="button" className="btn small" aria-pressed={view === v} onClick={() => setView(v)}>{label}</button>)}
        <label className="row-wrap" style={{ gap: 6, marginLeft: "auto", alignItems: "center", paddingRight: 8 }} title="Jobs for this client that can be worked on now and aren't finished"><input type="checkbox" checked={showJobs} onChange={(e) => setShowJobs(e.target.checked)} style={{ width: 18, height: 18 }} /><span>Show jobs ready to do</span></label>
      </div>}
      {addKey ? <QuickAdd key={addKey} context={{ clientKey: addKey }} placeholder={`Add a task for ${scope?.label || clientTitle(addKey)} and press Enter`} /> : <p className="muted" style={{ margin: 0, fontSize: 13 }}>To add a task, choose a client in the Client filter below.</p>}
      <div className="row-wrap" style={{ gap: 6 }} role="group" aria-label="Show">
        {FILTERS.map(([f, label]) => <button key={f} type="button" className="btn small" aria-pressed={filter === f} onClick={() => setFilter(f)}>{label} <span className="chip">{withJobs(f)}</span></button>)}
        {grouped && <label className="row-wrap" style={{ gap: 6, marginLeft: "auto" }}><span className="muted">{view === "mindmap" ? "Branches" : "Group by"}</span><select className="input" value={groupValue} onChange={(e) => setGroup(e.target.value as GroupBy)}>{(scope ? GROUPS : GROUPS_ALL).map(([g, l]) => <option key={g} value={g}>{l}</option>)}</select></label>}
      </div>
      {!scope && (
        <div className="row-wrap cu-extra" role="search" aria-label="Filter tasks" style={{ gap: 8, alignItems: "center" }}>
          <input type="search" className="input" aria-label="Search tasks" placeholder="Search tasks or clients" value={ex.q} onChange={(e) => setEx({ ...ex, q: e.target.value })} style={{ flex: "1 1 200px", minWidth: 160 }} />
          <select className="input" aria-label="Client" value={ex.client} onChange={(e) => setEx({ ...ex, client: e.target.value })}><option value="">All clients</option>{[...data.clients].sort((a, b) => String(a.Title).localeCompare(String(b.Title))).map((c) => <option key={String(c.Key)} value={String(c.Key)}>{String(c.Title)}</option>)}</select>
          <select className="input" aria-label="Person" value={ex.person} onChange={(e) => setEx({ ...ex, person: e.target.value })}><option value="">Anyone</option>{peopleOf(mineAll).map((p) => <option key={p} value={p}>{p}</option>)}</select>
          <select className="input" aria-label="Priority" value={ex.priority} onChange={(e) => setEx({ ...ex, priority: e.target.value })}><option value="">Any priority</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="none">No priority</option></select>
          <select className="input" aria-label="Due" value={ex.due} onChange={(e) => setEx({ ...ex, due: e.target.value as Extra["due"] })}>{DUE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          {isFiltered(ex) && <button type="button" className="btn small" onClick={() => setEx(NO_EXTRA)}>Clear filters</button>}
        </div>
      )}
      <UndoBar undo={k.undo} error={k.error} onUndo={() => void k.undoNow()} onClose={k.dismissUndo} />
      {items.length === 0 ? <div className="card empty">{filter === "outstanding" ? "Nothing outstanding for this client." : "Nothing in this view."}</div>
        : view === "board" ? <BoardView {...common} />
        : view === "table" ? <TableView {...common} />
        : view === "calendar" ? <CalendarView {...common} />
        : view === "timeline" ? <TimelineView {...common} />
        : view === "mindmap" ? <MindMapView client={scope?.label || "All clients"} groups={mapGroups} />
        : groups.map((g) => (
        <section key={g.key} className="cu-group" data-status={by === "status" ? g.key : undefined} aria-label={g.label || "Tasks"}>
          {g.label && <h3 className="cu-gh"><span className="cu-pill">{by === "status" ? statusLabel(g.label) : g.label}</span> <span className="cu-count">{g.tasks.length}</span></h3>}
          <ul className="plain" style={{ margin: 0 }}>{g.tasks.map((t) => <span key={t.key} style={{ display: "contents" }}>{line(t)}{by === "none" && kids(t.key).map((c) => line(c, true))}</span>)}</ul>
        </section>
      ))}
      {!fixedView && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Counts include the jobs shown (ones that can be worked on now and aren't finished; change them on the job card). A task can appear under more than one filter.</p>}
      {addKey && <BulkAdd context={{ clientKey: addKey }} />}
    </div>
  );
}
