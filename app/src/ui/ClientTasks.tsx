// A client's Tasks tab: every outstanding action for the client in one compact list, ours and the client's, with filters, grouping, quick add and bulk entry.
// These are the same task records as everywhere else (including tasks linked to a job or a meeting): nothing is copied.
import { useMemo, useState } from "react";
import { fmtDate, todayIso } from "../lib/domain";
import { Row } from "../lib/schema";
import { readTask, statusLabel } from "../lib/work/model";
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

export function ClientTasks({ client }: { client: Row }) {
  const { data } = useData();
  const k = useTaskChanges();
  const ck = String(client.Key), today = todayIso();
  const [filter, setFilter] = useState<Filter>("outstanding"); const [by, setBy] = useState<GroupBy>("status");
  const [view, setViewState] = useState<ViewKey>(readView); const [mapBy, setMapBy] = useState<GroupBy>("job");
  const setView = (v: ViewKey) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* this visit only */ } };
  const mine = useMemo(() => k.rows.filter((r) => r.ClientKey === ck).map(readTask), [k.rows, ck]);
  const world = useWorld(); const blocked = useMemo(() => blockedTaskKeys(world), [world]);
  const counts = filterCounts(mine, today, blocked);
  const shown = filterTasks(mine, filter, today, blocked);
  const [showJobs, setShowJobsState] = useState<boolean>(readJobs);
  const setShowJobs = (on: boolean) => { setShowJobsState(on); try { localStorage.setItem(JOBS_KEY, on ? "1" : "0"); } catch { /* this visit only */ } };
  const { open } = useEditor();
  const rules = useMemo(() => readStartRules(readSetting(data.settings, START_KEY)), [data.settings]);
  const jobItems = useMemo(() => (showJobs && ["outstanding", "ours", "overdue"].includes(filter) ? readyJobItems(data.jobs as Row[], ck, rules, today).filter((j) => filter !== "overdue" || (!!j.dueDate && j.dueDate < today)) : []), [showJobs, filter, data.jobs, ck, rules, today]);
  const items = useMemo(() => [...jobItems, ...nestUnderJobs(shown, jobItems)], [jobItems, shown]);
  const jobTitle = (key: string) => { const j = data.jobs.find((x) => x.Key === key); return j ? String(j.Title || j.ServiceKey || key) : key; };
  const jobLine = (t: ReturnType<typeof readTask>) => [t.jobKey ? `Job: ${jobTitle(t.jobKey)}` : "", t.followUpDate ? `Follow up ${t.followUpDate}` : "", t.blockedReason ? `Blocked: ${t.blockedReason}` : ""].filter(Boolean).join(" · ");
  const groups = groupTasks(by === "none" ? items.filter((t) => !t.parentKey || !items.some((p) => p.key === t.parentKey)) : items, by, { today, jobTitle });
  const kids = (key: string) => items.filter((t) => t.parentKey === key);
  const mapGroups = useMemo(() => { const g = groupTasks(items, mapBy, { today, jobTitle }); return mapBy === "job" && jobItems.length ? g.map((x) => ({ ...x, label: "" })) : g; }, [items, mapBy, jobItems]); // with jobs shown, each job is its own branch // eslint-disable-line react-hooks/exhaustive-deps
  const change = (key: string, spec: Parameters<typeof k.one>[1], label: string) => void k.one(key, spec, label);
  const common = { tasks: items, change, toggle: (t: ReturnType<typeof readTask>) => void k.toggle(t), jobTitle };
  const grouped = view === "list" || view === "mindmap";
  const groupValue = view === "mindmap" ? mapBy : by, setGroup = (g: GroupBy) => (view === "mindmap" ? setMapBy(g) : setBy(g));
  const line = (t: ReturnType<typeof readTask>, nested = false) => isJobItem(t) ? (
    <li key={t.key} className="row-wrap tv-jobrow" style={{ gap: 8, alignItems: "center", padding: "6px 0", borderBottom: "1px solid var(--line, #e3e7ee)" }}>
      <span className="chip tv-jobtag">Job</span>
      <button type="button" className="linkbtn" style={{ flex: "1 1 180px", textAlign: "left", minHeight: 36, fontWeight: 600 }} onClick={() => open({ kind: "job", key: jobKeyOf(t) })}>{t.title}</button>
      {t.owner && <span className="muted">{t.owner}</span>}
      {t.dueDate && <span className={`chip${t.dueDate < today ? " red" : ""}`}>{t.dueDate < today ? "Was due" : "Due"} {fmtDate(t.dueDate, { year: false })}</span>}
      <button type="button" className="btn small" onClick={() => open({ kind: "job", key: jobKeyOf(t) })}>Open job</button>
    </li>
  ) : <TaskLine key={t.key} t={nested ? t : { ...t, parentKey: by === "none" ? "" : t.parentKey }} onToggle={() => void k.toggle(t)} onPriority={(p) => void k.one(t.key, { priority: p }, "Priority set")} onDue={(d) => void k.one(t.key, { due: d || null }, "Due date set")} subline={jobLine(t)} childCount={childProgress(k.rows, t.key)} />;
  return (
    <div className="stack cu" style={{ gap: 12 }}>
      <QuickAdd context={{ clientKey: ck }} placeholder={`Add a task for ${String(client.Title)} and press Enter`} />
      <div className="row-wrap tv-switch" role="group" aria-label="View as">
        {VIEWS.map(([v, label]) => <button key={v} type="button" className="btn small" aria-pressed={view === v} onClick={() => setView(v)}>{label}</button>)}
        <label className="row-wrap" style={{ gap: 6, marginLeft: "auto", alignItems: "center", paddingRight: 8 }} title="Jobs for this client that can be worked on now and aren't finished"><input type="checkbox" checked={showJobs} onChange={(e) => setShowJobs(e.target.checked)} style={{ width: 18, height: 18 }} /><span>Show jobs ready to do</span></label>
      </div>
      <div className="row-wrap" style={{ gap: 6 }} role="group" aria-label="Show">
        {FILTERS.map(([f, label]) => <button key={f} type="button" className="btn small" aria-pressed={filter === f} onClick={() => setFilter(f)}>{label} <span className="chip">{counts[f]}</span></button>)}
        {grouped && <label className="row-wrap" style={{ gap: 6, marginLeft: "auto" }}><span className="muted">{view === "mindmap" ? "Branches" : "Group by"}</span><select className="input" value={groupValue} onChange={(e) => setGroup(e.target.value as GroupBy)}>{GROUPS.map(([g, l]) => <option key={g} value={g}>{l}</option>)}</select></label>}
      </div>
      <UndoBar undo={k.undo} error={k.error} onUndo={() => void k.undoNow()} onClose={k.dismissUndo} />
      {items.length === 0 ? <div className="card empty">{filter === "outstanding" ? "Nothing outstanding for this client." : "Nothing in this view."}</div>
        : view === "board" ? <BoardView {...common} />
        : view === "table" ? <TableView {...common} />
        : view === "calendar" ? <CalendarView {...common} />
        : view === "timeline" ? <TimelineView {...common} />
        : view === "mindmap" ? <MindMapView client={String(client.Title)} groups={mapGroups} />
        : groups.map((g) => (
        <section key={g.key} className="cu-group" data-status={by === "status" ? g.key : undefined} aria-label={g.label || "Tasks"}>
          {g.label && <h3 className="cu-gh"><span className="cu-pill">{by === "status" ? statusLabel(g.label) : g.label}</span> <span className="cu-count">{g.tasks.length}</span></h3>}
          <ul className="plain" style={{ margin: 0 }}>{g.tasks.map((t) => <span key={t.key} style={{ display: "contents" }}>{line(t)}{by === "none" && kids(t.key).map((c) => line(c, true))}</span>)}</ul>
        </section>
      ))}
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Counts are tasks only. Jobs shown are ones that can be worked on now and aren't finished; change them on the job card. A task can appear under more than one filter.</p>
      <BulkAdd context={{ clientKey: ck }} />
    </div>
  );
}
