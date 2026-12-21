// The Tasks page, laid out like Jobs: the views (List, Board, Calendar, Timeline, Mind map) are buttons in the secondary menu, with
// search, one-tap filters, saved views and filters under them, and the arrangement behind an icon beside search. The page has a heading
// with totals, the filters that are on as removable chips, and the tasks. Tasks are the same records as everywhere else and change only
// through useTaskChanges (so undo and the rules about who can move a task where still apply). Pure logic is in lib/work/taskPage.ts.
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fmtDate, todayIso } from "../lib/domain";
import { Row } from "../lib/schema";
import { WorkTask, readTask, statusLabel } from "../lib/work/model";
import { boxesOf, taskQuadrant } from "../lib/focus";
import { changeFocus, useFocus } from "./focusStore";
import { DUE_OPTIONS, Extra, applyExtra, peopleOf } from "../lib/work/taskFilters";
import { blockedTaskKeys } from "../lib/work/readiness";
import { FILTERS, GroupBy, boxLabel, childProgress, filterCounts, filterTasks, groupTasks } from "../lib/work/tasks";
import { START_KEY, readStartRules } from "../lib/jobBands";
import { isJobItem, jobKeyOf, nestUnderJobs, readyJobItems } from "../lib/work/jobItems";
import {
  DEFAULT_TASK_PREFS, GroupPrefill, TASK_COLUMNS, TaskGroup, canDragTo, groupPrefill, PRIORITIES, SUBTASKS, TASK_CARD_SIZES, TASK_ORDER, TaskFields, fixTaskPrefs, groupTaskList, taskProgress, orderTasks, taskDirWords, withSubtasks, TASK_GROUPS, TASK_ROWS, taskLanes, TASK_VIEWS, TaskPrefs, TaskView, clearTaskFilters, readTaskPrefs, readyTaskViews,
  taskArrangeShort, taskArrangeText, taskChips, taskCsv, taskQuick, taskTotals, taskViewHref, taskViewOf,
} from "../lib/work/taskPage";
import { toCsv } from "../lib/timeReports";
import { Icon, ItemTabs, useRoute } from "./bits";
import { readSetting, useData } from "./data";
import { useWorld } from "./DependencyPanel";
import { useEditor } from "./Editors";
import { useMenuExtraSlot } from "./StripSlot";
import { useSideFolded } from "./RailExtras";
import { useMedia } from "./PageMenu";
import { downloadFile } from "./commsKit";
import { WhoSearch, useCategories } from "./WhoSearch";
import { whoOfValue } from "../lib/work/categories";
import { AddToGroup, BulkAdd, QuickAdd, TaskLine, TaskLineHead, UndoBar, useTaskChanges } from "./taskKit";
import { BoardView, MindMapView, TableView, TimelineView } from "./ClientTaskViews";
import { BoardLanes } from "./BoardLanes";
import { Switch, useDismiss } from "./JobsPage";
import { readFlags, saveAs, toggleDefault, togglePin, viewLink } from "../lib/viewSettings";
import { CopyViewLink, FieldChips, FieldPicker, PinnedViews, SavedViewFlags, useOpeningView } from "./ViewExtras";
import { CustomDef } from "../lib/customFields";
import { fieldBits, groupFields, shownFields, sortFields, valuesByKey, withProgress } from "../lib/customView";
import { useCustomDefs } from "./CustomFields";

const PREFS_KEY = "pp.tasks.prefs";
const load = (k: string): unknown => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : undefined; } catch { return undefined; } };
const keep = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* this visit only */ } };

type SavedView = { name: string; view: TaskView; prefs: TaskPrefs; pin?: boolean; def?: boolean };
const savedKey = (user: string) => `taskviews:${user.trim().toLowerCase() || "me"}`;
const readSaved = (v: unknown): SavedView[] => (Array.isArray(v) ? v : []).filter((s) => s && typeof s.name === "string" && s.name.trim())
  .map((s) => { const v = taskViewOf(s.view); const prefs = readTaskPrefs(s.prefs); return { name: String(s.name).slice(0, 60), ...readFlags(s), view: v.view, prefs: v.compact ? { ...prefs, compact: true } : prefs }; }).slice(0, 30);

export function TasksPage() {
  const { parts, query } = useRoute();
  const { view } = taskViewOf(parts[2]);
  const { data, user, saveSetting, reload } = useData();
  const k = useTaskChanges();
  const { open } = useEditor();
  const today = todayIso();
  const me = user || "";

  const [raw, setP] = useState<TaskPrefs>(() => readTaskPrefs(load(PREFS_KEY)));
  const allDefs = useCustomDefs();
  const defs = useMemo(() => allDefs.filter((d) => d.appliesTo === "task"), [allDefs]);
  const taskValues = useMemo(() => valuesByKey(data.customValues, "task"), [data.customValues]);
  // a progress field is worked out from the task's subtasks
  const progress = useMemo(() => taskProgress(k.rows.map(readTask)), [k.rows]);
  const f: TaskFields = useMemo(() => ({ defs, values: (key: string) => withProgress(taskValues.get(key) || {}, defs, "task", progress.get(key) ?? 0) }), [defs, taskValues, progress]);
  // a field removed since the view was set up quietly falls back to the page's own settings
  const p = useMemo(() => fixTaskPrefs(raw, defs), [raw, defs]);
  const setPrefs = (next: TaskPrefs) => { setP(next); keep(PREFS_KEY, next); };
  const patch = (x: Partial<TaskPrefs>) => setPrefs({ ...p, ...x });
  const setEx = (x: Partial<Extra>) => setPrefs({ ...p, ex: { ...p.ex, ...x } });
  // old links to the Table, Mind map and Calendar views (tasks on a calendar are in Plan's Month view now)
  useEffect(() => {
    if (parts[2] === "calendar") { window.history.replaceState(null, "", "#/plan/month"); window.dispatchEvent(new HashChangeEvent("hashchange")); }
    else if (parts[2] === "table") { setPrefs({ ...p, compact: true }); window.history.replaceState(null, "", "#/plan/tasks"); window.dispatchEvent(new HashChangeEvent("hashchange")); }
    else if (parts[2] === "mindmap") { window.history.replaceState(null, "", "#/plan/tasks/map"); window.dispatchEvent(new HashChangeEvent("hashchange")); }
  }, [parts[2]]); // eslint-disable-line react-hooks/exhaustive-deps

  const clientTitle = (key: string) => key.startsWith("cat:") ? key.slice(4) : String(data.clients.find((c) => c.Key === key)?.Title || "");
  const jobTitle = (key: string) => { const j = data.jobs.find((x) => x.Key === key); return j ? String(j.Title || j.ServiceKey || key) : key; };
  const rules = useMemo(() => readStartRules(readSetting(data.settings, START_KEY)), [data.settings]);
  const world = useWorld();
  const blocked = useMemo(() => blockedTaskKeys(world), [world]);
  // the Energy grouping is the Focus page's energy matrix, with this person's own box names and energy choices
  const { prefs: focus } = useFocus();
  const boxes = useMemo(() => boxesOf(focus.boxes), [focus.boxes]);
  const typeOf = useMemo(() => new Map(k.rows.map((r) => [String(r.Key), String(r.Type || "").trim()])), [k.rows]);
  const gi = { today, jobTitle, clientTitle, boxes, quadrant: (t: WorkTask) => isJobItem(t) ? taskQuadrant({ ...t, key: jobKeyOf(t) || t.key }, "", focus, today, "job") : taskQuadrant(t, typeOf.get(t.key) || "", focus, today) };
  const allTasks = useMemo(() => k.rows.filter((r) => !!r.ClientKey || !!r.Category).map(readTask), [k.rows]);
  const allJobs = useMemo(() => readyJobItems(data.jobs as Row[], undefined, rules, today), [data.jobs, rules, today]);

  /** The tasks (and jobs ready to do) that a set of preferences shows: the same rules as a client's Tasks tab. */
  const pick = (q: TaskPrefs) => {
    const tasks = filterTasks(applyExtra(allTasks, q.ex, today, clientTitle), q.show, today, blocked);
    const jobs = q.withJobs && ["outstanding", "ours", "overdue"].includes(q.show)
      ? applyExtra(allJobs, q.ex, today, clientTitle).filter((j) => q.show !== "overdue" || (!!j.dueDate && j.dueDate < today)) : [];
    return { tasks, jobs };
  };
  const { tasks: picked, jobs: jobItems } = useMemo(() => pick(p), [allTasks, allJobs, p, blocked, data.clients, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => withSubtasks(picked, p.subtasks), [picked, p.subtasks]);
  const countWith = (q: TaskPrefs) => { const r = pick(q); return r.tasks.length + r.jobs.length; };
  const itemsRaw = useMemo(() => [...jobItems, ...nestUnderJobs(shown, jobItems)], [jobItems, shown]);
  // every item says whose it is, except where a heading already names the client (the list grouped by client, the board's columns or rows by client)
  const byClient = (view === "list" && p.group === "client") || (view === "map" && p.mapGroup === "client") || (view === "board" && (p.columns === "client" || p.lane === "client"));
  const items = useMemo(() => itemsRaw.map((t) => ((t.clientKey || t.category) && !byClient ? { ...t, title: `${t.clientKey ? clientTitle(t.clientKey) : t.category} · ${t.title}` } : t)), [itemsRaw, byClient, data.clients]); // eslint-disable-line react-hooks/exhaustive-deps
  const sortIt = <T extends WorkTask>(ts: T[]) => orderTasks(ts, p.order, p.order2, p.desc, f);
  const fields = shownFields(defs, "task", p.fields);
  const fieldText = (x: WorkTask) => fieldBits(fields, f.values(x.key), p.showEmpty).map((b) => `${b.label}: ${b.text}`).join(" · ");
  const t = taskTotals(itemsRaw, today);
  const counts = filterCounts(applyExtra(allTasks, p.ex, today, clientTitle), today, blocked);

  const saved = useMemo(() => readSaved(readSetting(data.settings, savedKey(me))), [data.settings, me]);
  const saveViews = (list: SavedView[]) => void saveSetting(savedKey(me), list);
  const [naming, setNaming] = useState(false);
  const ready = readyTaskViews(me, p);
  const applySaved = (s: SavedView) => { setPrefs(s.prefs); if (s.view !== view) window.location.hash = taskViewHref(s.view); };
  const sameAs = (s: SavedView) => s.view === view && JSON.stringify(s.prefs) === JSON.stringify(p);
  const linkOf = () => viewLink(window.location.origin + window.location.pathname, taskViewHref(view), { view, prefs: p });
  useOpeningView("tasks", query, saved, (o) => setPrefs(readTaskPrefs(o.prefs)), applySaved, taskViewHref(view));

  const menuSlot = useMenuExtraSlot();
  const folded = useSideFolded();
  const wide = useMedia("(min-width: 901px)");
  const inMenu = !!menuSlot && wide && !folded;
  const chips = taskChips(p, clientTitle);

  const controls = (
    <TasksControls view={view} p={p} defs={defs} setPrefs={setPrefs} patch={patch} setEx={setEx} me={me} countWith={countWith} filtersOn={chips.length} counts={counts}
      clients={data.clients} people={peopleOf(allTasks)} ready={ready} saved={saved} isSaved={sameAs} onApply={applySaved}
      onDelete={(s) => saveViews(saved.filter((x) => x !== s))} naming={naming} setNaming={setNaming}
      onPin={(s) => saveViews(togglePin(saved, s.name))} onDefault={(s) => saveViews(toggleDefault(saved, s.name))} linkOf={linkOf}
      onSave={(name) => { saveViews(saveAs(saved, { name, view, prefs: p })); setNaming(false); }} />
  );

  const exportCsv = () => downloadFile(new TextEncoder().encode("﻿" + toCsv(taskCsv(itemsRaw, clientTitle, jobTitle))), `Tasks ${today}.csv`, "text/csv;charset=utf-8");
  const change = (key: string, spec: Parameters<typeof k.one>[1], label: string) => void k.one(key, spec, label);
  const board = { sortBy: sortIt, hideEmpty: p.hideEmpty, small: p.cardSize === "compact", extra: fields.length ? (x: WorkTask) => <FieldChips fields={fields} values={f.values(x.key)} showEmpty={p.showEmpty} /> : undefined };
  const common = { tasks: items, change, toggle: (x: WorkTask) => void k.toggle(x), jobTitle };
  const jobLine = (x: WorkTask) => [x.jobKey ? `Job: ${jobTitle(x.jobKey)}` : "", fields.length ? fieldText(x) : "", x.startDate && x.startDate > todayIso() ? `Starts ${fmtDate(x.startDate, { year: false })}` : "", x.followUpDate ? `Follow up ${x.followUpDate}` : "", x.blockedReason ? `Blocked: ${x.blockedReason}` : ""].filter(Boolean).join(" · ");
  const nest = p.group === "none" && p.subtasks === "nested";
  const groups = groupTaskList(nest ? items.filter((x) => !x.parentKey || !items.some((q) => q.key === x.parentKey)) : items, p.group, gi, f).map((g) => ({ ...g, tasks: sortIt(g.tasks) }));
  const kids = (key: string) => sortIt(items.filter((x) => x.parentKey === key));
  // "Add task" at the foot of each group or column starts the task in it; the client filter fills in the client if nothing else does
  const jobClient = (key: string) => String(data.jobs.find((j) => j.Key === key)?.ClientKey || "");
  const [shut, setShut] = useState<Set<string>>(new Set()), [addTo, setAddTo] = useState({ key: "", n: 0 });
  const exWho = p.ex.client.startsWith("cat:") ? { category: p.ex.client.slice(4) } : { clientKey: p.ex.client };
  const prefillFor = (...at: [TaskGroup, string][]): GroupPrefill => {
    const out: GroupPrefill = { ...whoOfValue(p.ex.client.startsWith("cat:") ? p.ex.client : p.ex.client ? `c:${p.ex.client}` : "") };
    for (const [by, key] of at) Object.assign(out, groupPrefill(by, key, { today, jobClient }));
    return out;
  };
  const colGroups = view === "board" && p.columns !== "status" ? (ts: WorkTask[]) => groupTaskList(ts, p.columns, gi, f) : undefined;
  // the energy matrix always shows its four boxes, empty or not, so there's somewhere to add to and drop on
  const energyCols = (ts: WorkTask[]) => { const g = groupTaskList(ts, "energy", gi, f); return boxes.map((b) => g.find((x) => x.key === b.key) || { key: b.key, label: boxLabel(b), tasks: [] }); };
  const moveTo = (t: WorkTask, colKey: string, colLabel: string) => {
    if (p.columns === "priority") { const pr = groupPrefill("priority", colKey, { today }).priority ?? ""; change(t.key, { priority: pr }, `Priority: ${colLabel}`); }
    if (p.columns === "energy") {
      // the column (routine or thinking) is the energy, remembered for this task as on the Focus page. The row is how soon it's
      // needed: dropping on a top box with no date coming makes it due today; dropping on a bottom box when its date says soon
      // remembers that you've put it there (the date isn't changed; a new date sorts it again).
      const b = boxes.find((x) => x.key === colKey); if (!b) return;
      const job = isJobItem(t), key = job ? jobKeyOf(t) || t.key : t.key, due = t.dueDate || t.internalTarget;
      const top = (q: string) => q === "urgent" || q === "deadline";
      const byDate = top(taskQuadrant({ ...t, key }, job ? "" : typeOf.get(t.key) || "", { ...focus, notSoon: {} }, today, job ? "job" : "task"));
      changeFocus((q) => {
        const notSoon = { ...q.notSoon }; if (!b.soon && byDate) notSoon[key] = due; else delete notSoon[key];
        return { ...q, updated: new Date().toISOString(), energyByItem: { ...q.energyByItem, [key]: b.energy }, notSoon };
      });
      if (b.soon && !byDate && !job) change(t.key, { due: today }, `${b.label}: due today`);
    }
  };
  const boardFor = (ts: WorkTask[], at: [TaskGroup, string][]) => (
    <BoardView {...common} {...board} tasks={ts} groups={p.columns === "energy" ? energyCols(ts) : colGroups?.(ts)} layout={p.columns === "energy" ? "grid" : undefined} onMove={canDragTo(p.columns) && p.columns !== "status" ? moveTo : undefined}
      foot={(key, label, move) => <AddToGroup where={label} prefill={{ ...prefillFor(...at, ...(p.columns === "status" ? [] : [[p.columns, key] as [TaskGroup, string]])), ...(p.columns === "status" && move ? { status: move } : {}) }} />} />
  );
  const laneAt = (at: { lane: string; sub?: string }): [TaskGroup, string][] => {
    const sub = p.lane === "none" ? "none" : p.sublane;
    return [[p.lane, at.lane], ...(at.sub !== undefined && sub !== "none" ? [[sub, at.sub] as [TaskGroup, string]] : [])];
  };
  const mapGroups = useMemo(() => { const g = groupTasks(items, p.mapGroup, gi); return p.mapGroup === "job" && jobItems.length ? g.map((x) => ({ ...x, label: "" })) : g; }, [items, p.mapGroup, jobItems]); // eslint-disable-line react-hooks/exhaustive-deps
  const line = (x: WorkTask, nested = false) => isJobItem(x) ? (
    <li key={x.key} className="tk-jobrow" onClick={() => open({ kind: "job", key: jobKeyOf(x) })}>
      <span className="chip tv-jobtag">Job</span>
      <button type="button" className="linkbtn tk-jobt" onClick={(e) => { e.stopPropagation(); open({ kind: "job", key: jobKeyOf(x) }); }}>{x.title}</button>
      {x.owner && <span className="muted">{x.owner}</span>}
      {x.dueDate && <span className={`chip${x.dueDate < today ? " red" : ""}`}>{x.dueDate < today ? "Was due" : "Due"} {fmtDate(x.dueDate, { year: false })}</span>}
    </li>
  ) : <TaskLine key={x.key} t={nested ? x : { ...x, parentKey: nest ? "" : x.parentKey }} onToggle={() => void k.toggle(x)} onPriority={(pr) => void k.one(x.key, { priority: pr }, "Priority set")} onDue={(d) => void k.one(x.key, { due: d || null }, "Due date set")} subline={jobLine(x)} childCount={childProgress(k.rows, x.key)} />;

  return (
    <div className="page jb-page tk-page">
      <ItemTabs item="tasks" />
      {inMenu && menuSlot ? createPortal(<div className="jb-menu">{controls}</div>, menuSlot) : (
        <details className="jb-fold">
          <summary><Icon name="sliders" size={16} /> Views, filters and layout{chips.length ? <span className="jb-fold-n">{chips.length} on</span> : null}</summary>
          <div className="jb-fold-body">{controls}</div>
        </details>
      )}
      <div className="jb-head">
        <div>
          <h1>Tasks</h1>
          <p className="muted jb-sub">{FILTERS.find(([f]) => f === p.show)![1]} for every client{p.withJobs ? ", with jobs ready to start" : ""}</p>
        </div>
        <div className="jb-stats" aria-label="Totals">
          <div className="jb-stat"><b>{t.count}</b><span>{t.count === 1 ? "item" : "items"}</span></div>
          <div className="jb-stat"><b className={t.overdue ? "red" : ""}>{t.overdue}</b><span>overdue</span></div>
          <div className="jb-stat"><b>{t.week}</b><span>due in 7 days</span></div>
          <div className="jb-stat"><b className={t.high ? "red" : ""}>{t.high}</b><span>high priority</span></div>
          <div className="jb-stat"><b className={t.waiting ? "purple" : ""}>{t.waiting}</b><span>waiting</span></div>
        </div>
        <div className="jb-actions">
          <button type="button" className="btn icon-btn" aria-label="Refresh" title="Refresh" onClick={() => void reload()}><Icon name="refresh" size={16} /></button>
          <button type="button" className="btn" onClick={exportCsv} disabled={!itemsRaw.length}><Icon name="download" size={16} /> Export</button>
          <NewTask chosen={p.ex.client} />
        </div>
      </div>
      <div className="jb-active">
        {chips.map((c) => (
          <span key={c.key} className="jb-ac">{c.label}: <b>{c.value}</b>
            <button type="button" aria-label={`Remove the ${c.label.toLowerCase()} filter`} onClick={() => setPrefs(c.next)}><Icon name="close" size={11} /></button>
          </span>
        ))}
        {chips.length > 1 && <button type="button" className="linkbtn" onClick={() => setPrefs(clearTaskFilters(p))}>Clear all</button>}
        {(view === "list" || view === "board") && (
          <label className="tk-groupby">
            <span>{view === "board" ? "Columns" : "Group by"}</span>
            <select className="input" aria-label={view === "board" ? "Board columns" : "Group the list by"} value={view === "board" ? p.columns : p.group}
              onChange={(e) => { const v = e.target.value as TaskGroup; setPrefs(view === "board" ? { ...p, columns: v, ...(p.lane === v ? { lane: "none" as TaskGroup, sublane: "none" as TaskGroup } : {}), ...(p.sublane === v ? { sublane: "none" as TaskGroup } : {}) } : { ...p, group: v }); }}>
              {(view === "board" ? TASK_COLUMNS : TASK_GROUPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              {groupFields(defs, "task").length > 0 && <optgroup label="Your fields">{groupFields(defs, "task").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>}
            </select>
          </label>
        )}
        <span className="jb-arr">{taskArrangeText(view, p, defs)}</span>
      </div>
      {p.ex.client && <QuickAdd key={p.ex.client} context={exWho} placeholder={`Add a task for ${clientTitle(p.ex.client)} and press Enter`} />}
      <UndoBar undo={k.undo} error={k.error} onUndo={() => void k.undoNow()} onClose={k.dismissUndo} />

      {items.length === 0 ? (
        <div className="card empty jb-empty">
          <p><strong>{allTasks.length || allJobs.length ? "Nothing matches these filters." : "No tasks yet."}</strong></p>
          {chips.length > 0 && <button type="button" className="btn" onClick={() => setPrefs(clearTaskFilters(p))}>Clear the filters</button>}
          <AddToGroup where="the list" prefill={prefillFor()} />
        </div>
      ) : view === "board" ? (p.lane !== "none"
        ? <BoardLanes lanes={taskLanes(items, p, gi, f)} noun={["item", "items"]} render={(ts, at) => boardFor(ts, laneAt(at))} />
        : boardFor(items, []))
        : view === "timeline" ? <TimelineView {...common} />
            : view === "map" ? <MindMapView client="All clients" groups={mapGroups} />
              : p.compact ? (p.group === "none" ? <><TableView {...common} /><AddToGroup where="the list" prefill={prefillFor()} /></> : (
                <div className="tk-list">
                  {groupTaskList(items, p.group, gi, f).map((g) => (
                    <section key={g.key} className="cu-group tk-group" aria-label={g.label || "Tasks"}>
                      <h3 className="cu-gh"><span className="cu-pill">{p.group === "status" ? statusLabel(g.label) : g.label}</span> <span className="cu-count">{g.tasks.length}</span></h3>
                      <TableView {...common} tasks={g.tasks} />
                      <AddToGroup where={g.label} prefill={prefillFor([p.group, g.key])} />
                    </section>
                  ))}
                </div>
              ))
                : (
                  <div className="tk-list tl-list">
                    <TaskLineHead />
                    {groups.map((g) => {
                      const name = p.group === "status" ? statusLabel(g.label) : g.label, isShut = shut.has(g.key);
                      return (
                        <section key={g.key} className={`cu-group tk-group${isShut ? " shut" : ""}`} data-status={p.group === "status" ? g.key : undefined} aria-label={g.label || "Tasks"}>
                          {g.label && (
                            <h3 className="cu-gh">
                              <button type="button" className="tl-fold" aria-expanded={!isShut} aria-label={`${isShut ? "Show" : "Hide"} ${name}`} onClick={() => setShut((x) => { const n = new Set(x); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}><Icon name={isShut ? "right" : "down"} size={13} /></button>
                              <span className="cu-pill">{name}</span> <span className="cu-count">{g.tasks.length}</span>
                              <button type="button" className="tl-gadd" title={`Add a task to ${name}`} aria-label={`Quick add to ${name}`} onClick={() => { setShut((x) => { const n = new Set(x); n.delete(g.key); return n; }); setAddTo((a) => ({ key: g.key, n: a.n + 1 })); }}><Icon name="plus" size={14} /></button>
                            </h3>
                          )}
                          {!isShut && <ul className="plain" style={{ margin: 0 }}>{g.tasks.map((x) => <span key={x.key} style={{ display: "contents" }}>{line(x)}{nest && kids(x.key).map((c) => line(c, true))}</span>)}</ul>}
                          {!isShut && <AddToGroup where={g.label || "the list"} prefill={prefillFor([p.group, g.key])} opener={addTo.key === g.key ? addTo.n : 0} />}
                        </section>
                      );
                    })}
                  </div>
                )}
      {p.ex.client && <BulkAdd context={exWho} />}
    </div>
  );
}

/* ---------------- the controls: in the secondary menu or the fold-out panel ---------------- */

const FOLDS_KEY = "pp.tasks.folds";

function TasksControls(props: {
  view: TaskView; p: TaskPrefs; defs: CustomDef[]; setPrefs: (x: TaskPrefs) => void; patch: (x: Partial<TaskPrefs>) => void; setEx: (x: Partial<Extra>) => void; me: string;
  countWith: (q: TaskPrefs) => number; filtersOn: number; counts: Record<string, number>; clients: Row[]; people: string[];
  ready: SavedView[]; saved: SavedView[]; isSaved: (s: SavedView) => boolean; onApply: (s: SavedView) => void; onDelete: (s: SavedView) => void;
  naming: boolean; setNaming: (b: boolean) => void; onSave: (name: string) => void;
  onPin: (s: SavedView) => void; onDefault: (s: SavedView) => void; linkOf: () => string;
}) {
  const { view, p, setPrefs, patch, setEx, me } = props;
  const cats = useCategories();
  const sorts = view === "list" ? !p.compact : view === "board";
  const defs = props.defs;
  const fieldGroupOpts = groupFields(defs, "task"), fieldSortOpts = sortFields(defs, "task");
  const fieldOpts = (list: [string, string][], skip: (k: string) => boolean) => list.length > 0 && list.some(([k]) => !skip(k)) && (
    <optgroup label="Your fields">{list.filter(([k]) => !skip(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
  );
  const dir = taskDirWords(p.order, defs);
  const [name, setName] = useState("");
  const [folds, setFoldsState] = useState<Record<string, boolean>>(() => { const v = load(FOLDS_KEY); return v && typeof v === "object" ? v as Record<string, boolean> : {}; });
  const isOpenFold = (k: string, d: boolean) => (typeof folds[k] === "boolean" ? folds[k] : d);
  const toggleFold = (k: string, d: boolean) => setFoldsState((old) => { const next = { ...old, [k]: !isOpenFold(k, d) }; keep(FOLDS_KEY, next); return next; });
  const [arranging, setArranging] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  useDismiss(topRef, arranging, () => setArranging(false));
  const arrangeChanged = (view === "list" && (p.compact || p.group !== DEFAULT_TASK_PREFS.group)) || (view === "map" && p.mapGroup !== DEFAULT_TASK_PREFS.mapGroup) || (view === "board" && (p.columns !== "status" || p.lane !== "none" || p.hideEmpty || p.cardSize !== "comfortable")) || (sorts && (p.order !== "due" || p.desc || p.order2 !== "")) || p.subtasks !== "nested" || p.fields.length > 0 || p.withJobs;
  const quick = taskQuick(p, me);
  const clients = useMemo(() => [...props.clients].filter((c) => c.Status !== "Archived" && c.Archived !== true).sort((a, b) => String(a.Title).localeCompare(String(b.Title))), [props.clients]);
  const fold = (k: string, d: boolean, title: string, summary: string, extra: ReactNode, body: ReactNode) => {
    const isOpen = isOpenFold(k, d);
    return (
      <section className={`jb-sec jb-fsec${isOpen ? " open" : ""}`}>
        <h2 className="jb-sec-t jb-sec-row">
          <button type="button" className="jb-fbtn" aria-expanded={isOpen} aria-controls={`tk-f-${k}`} onClick={() => toggleFold(k, d)}>
            <span className="jb-chev" aria-hidden="true"><Icon name="right" size={12} /></span>{title}{summary && <small>{summary}</small>}
          </button>
          {extra}
        </h2>
        {isOpen && <div className="jb-fbody" id={`tk-f-${k}`}>{body}</div>}
      </section>
    );
  };
  const savedItem = (s: SavedView, own: boolean) => (
    <li key={s.name}>
      <button type="button" className={props.isSaved(s) ? "on" : ""} aria-pressed={props.isSaved(s)} onClick={() => props.onApply(s)}><Icon name={own ? "star" : "spark"} size={14} /><span>{s.name}</span><small>{TASK_VIEWS.find(([k]) => k === s.view)![1]}</small></button>
      {own && <SavedViewFlags s={s} onPin={() => props.onPin(s)} onDefault={() => props.onDefault(s)} />}
      {own && <button type="button" className="jb-x" aria-label={`Delete the saved view ${s.name}`} onClick={() => props.onDelete(s)}><Icon name="close" size={11} /></button>}
    </li>
  );
  return (
    <div className="jb-ctl">
      <div className="jb-top" ref={topRef}>
        <div className="jb-toprow">
          <label className="jb-search"><Icon name="search" size={14} />
            <input className="input" aria-label="Search" type="search" value={p.ex.q} onChange={(e) => setEx({ q: e.target.value })} placeholder="Search" title="Search tasks or clients" />
          </label>
          <button type="button" className={`jb-arrbtn${arrangeChanged ? " changed" : ""}`} aria-label="Arrange" aria-expanded={arranging} aria-controls="tk-arrp" title={`Arrange: ${taskArrangeShort(view, p, defs)}`} onClick={() => setArranging(!arranging)}><Icon name="sliders" size={16} /></button>
        </div>
        {arranging && (
          <div className="jb-arrp" id="tk-arrp" role="group" aria-label="Arrange">
            <div className="jb-arrh"><b>Arrange</b><button type="button" className="jb-x" aria-label="Close arrange" onClick={() => setArranging(false)}><Icon name="close" size={11} /></button></div>
            {view === "list" && (
              <label className="jb-field"><span>Group by</span>
                <select className="input" aria-label="Group by" value={p.group} onChange={(e) => patch({ group: e.target.value as TaskPrefs["group"] })}>{TASK_GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}{fieldOpts(fieldGroupOpts, () => false)}</select>
              </label>
            )}
            {view === "board" && (
              <label className="jb-field"><span>Columns</span>
                <select className="input" aria-label="Columns" value={p.columns} onChange={(e) => { const columns = e.target.value as TaskGroup; patch({ columns, ...(p.lane === columns ? { lane: "none" as TaskGroup, sublane: "none" as TaskGroup } : {}), ...(p.sublane === columns ? { sublane: "none" as TaskGroup } : {}) }); }}>
                  {TASK_COLUMNS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}{fieldOpts(fieldGroupOpts, () => false)}
                </select>
              </label>
            )}
            {view === "board" && (
              <label className="jb-field"><span>Rows</span>
                <select className="input" aria-label="Rows" value={p.lane} onChange={(e) => patch({ lane: e.target.value as TaskPrefs["lane"], sublane: "none" })}>{TASK_ROWS.filter(([k]) => k !== p.columns).map(([k, l]) => <option key={k} value={k}>{l}</option>)}{fieldOpts(fieldGroupOpts, (k) => k === p.columns)}</select>
              </label>
            )}
            {view === "board" && p.lane !== "none" && (
              <label className="jb-field"><span>Then by</span>
                <select className="input" aria-label="Then by" value={p.sublane} onChange={(e) => patch({ sublane: e.target.value as TaskPrefs["sublane"] })}>
                  {TASK_ROWS.filter(([k]) => k !== p.lane && k !== p.columns).map(([k, l]) => <option key={k} value={k}>{k === "none" ? "No sub-rows" : l}</option>)}{fieldOpts(fieldGroupOpts, (k) => k === p.lane || k === p.columns)}
                </select>
              </label>
            )}
            {view === "map" && (
              <label className="jb-field"><span>Branches</span>
                <select className="input" aria-label="Branches" value={p.mapGroup} onChange={(e) => patch({ mapGroup: e.target.value as GroupBy })}>{TASK_GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              </label>
            )}
            {view === "board" && <Switch label="Hide empty columns" on={p.hideEmpty} set={(v) => patch({ hideEmpty: v })} />}
            {sorts && (
              <div className="jb-field"><span>Order by</span>
                <div className="vx-order">
                  <select className="input" aria-label="Order by" value={p.order} onChange={(e) => { const order = e.target.value as TaskPrefs["order"]; patch({ order, ...(p.order2 === order ? { order2: "" as const } : {}) }); }}>{TASK_ORDER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}{fieldOpts(fieldSortOpts, () => false)}</select>
                  <button type="button" className="btn small vx-dir" aria-label={`Direction: ${dir[p.desc ? 1 : 0]}. Reverse it`} title="Reverse the order" onClick={() => patch({ desc: !p.desc })}>{dir[p.desc ? 1 : 0]}</button>
                </div>
              </div>
            )}
            {sorts && (
              <label className="jb-field"><span>Then order by</span>
                <select className="input" aria-label="Then order by" value={p.order2} onChange={(e) => patch({ order2: e.target.value as TaskPrefs["order2"] })}>
                  <option value="">Nothing else</option>{TASK_ORDER.filter(([k]) => k !== p.order).map(([k, l]) => <option key={k} value={k}>{l}</option>)}{fieldOpts(fieldSortOpts, (k) => k === p.order)}
                </select>
              </label>
            )}
            {view === "board" && (
              <div className="jb-field"><span id="tk-size-l">Card size</span>
                <div className="jb-seg jb-seg2" role="group" aria-labelledby="tk-size-l">
                  {TASK_CARD_SIZES.map(([k, l]) => <button key={k} type="button" aria-pressed={p.cardSize === k} onClick={() => patch({ cardSize: k })}>{l}</button>)}
                </div>
              </div>
            )}
            <label className="jb-field"><span>Subtasks</span>
              <select className="input" aria-label="Subtasks" value={p.subtasks} onChange={(e) => patch({ subtasks: e.target.value as TaskPrefs["subtasks"] })}>{SUBTASKS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            {view === "list" && <Switch label="Compact rows, every column" on={p.compact} set={(v) => patch({ compact: v })} />}
            <Switch label="Include jobs ready to start" on={p.withJobs} set={(v) => patch({ withJobs: v })} />
            <small className="muted jb-help">Jobs that can be worked on now and aren't finished. Change them on the job.</small>
            {(view === "list" || view === "board") && <FieldPicker defs={defs} chosen={p.fields} set={(fields) => patch({ fields })} showEmpty={p.showEmpty} setShowEmpty={(showEmpty) => patch({ showEmpty })} where={view === "board" ? "on cards" : "in rows"} />}
            <div className="vx-foot"><CopyViewLink link={props.linkOf} /></div>
          </div>
        )}
        <div className="jb-quick" role="group" aria-label="Quick filters">
          {quick.map((q) => {
            const n = q.on ? props.countWith(p) : props.countWith(q.next);
            return <button key={q.key} type="button" className="jb-qf" aria-pressed={q.on} aria-label={`${q.label}, ${n}`} title={q.label} onClick={() => setPrefs(q.next)}><span>{q.short}</span><b>{n}</b></button>;
          })}
        </div>
      </div>
      <PinnedViews saved={props.saved} isOn={props.isSaved} onApply={props.onApply} />

      {fold("saved", true, "Saved views", props.saved.length ? String(props.saved.length) : "",
        <button type="button" className="jb-add" aria-label="Save this view" title="Save this view" aria-expanded={props.naming} onClick={() => { props.setNaming(!props.naming); if (!isOpenFold("saved", true)) toggleFold("saved", true); }}><Icon name="plus" size={14} /></button>,
        <>
          {props.naming ? (
            <form className="jb-name" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { props.onSave(name.trim().slice(0, 60)); setName(""); } }}>
              <label className="sr-only" htmlFor="tk-view-name">Name for this view</label>
              <input id="tk-view-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. My client chasers" autoFocus />
              <button type="submit" className="btn small primary" disabled={!name.trim()}>Save</button>
              <button type="button" className="btn small" onClick={() => props.setNaming(false)}>Cancel</button>
            </form>
          ) : null}
          <ul className="jb-saved">{props.saved.map((s) => savedItem(s, true))}</ul>
          {props.saved.length === 0 && !props.naming && <p className="muted jb-note">Set the view up as you like it, then press + to save it. Or start from one of these:</p>}
          <ul className="jb-saved jb-ready" aria-label="Ready-made views">{props.ready.filter((r) => !props.saved.some((s) => s.name === r.name)).map((s) => savedItem(s, false))}</ul>
        </>)}

      {fold("filters", true, "Filters", props.filtersOn ? `${props.filtersOn} on` : "",
        props.filtersOn ? <button type="button" className="jb-clear" onClick={() => setPrefs(clearTaskFilters(p))}>Clear</button> : null,
        <>
          <label className="jb-field"><span>Show</span>
            <select className="input" aria-label="Show" value={p.show} onChange={(e) => patch({ show: e.target.value as TaskPrefs["show"] })}>
              {FILTERS.map(([f, l]) => <option key={f} value={f}>{l} ({props.counts[f] ?? 0})</option>)}
            </select>
          </label>
          <label className="jb-field"><span>Client</span>
            <select className="input" aria-label="Client" value={p.ex.client} onChange={(e) => setEx({ client: e.target.value })}>
              <option value="">All clients</option>{clients.map((c) => <option key={String(c.Key)} value={String(c.Key)}>{String(c.Title)}</option>)}
              {cats.length > 0 && <optgroup label="Not for a client">{cats.map((n) => <option key={n} value={`cat:${n}`}>{n}</option>)}</optgroup>}
            </select>
          </label>
          <label className="jb-field"><span>Someone else's tasks</span>
            <select className="input" aria-label="Person" value={p.ex.person} onChange={(e) => setEx({ person: e.target.value })}>
              <option value="">Anyone</option>{props.people.map((n) => <option key={n} value={n}>{n}{me && n.toLowerCase() === me.toLowerCase() ? " (me)" : ""}</option>)}
            </select>
          </label>
          <div className="jb-two">
            <label className="jb-field"><span>Priority</span>
              <select className="input" aria-label="Priority" value={p.ex.priority} onChange={(e) => setEx({ priority: e.target.value })}>{PRIORITIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label className="jb-field"><span>Due</span>
              <select className="input" aria-label="Due" value={p.ex.due} onChange={(e) => setEx({ due: e.target.value as Extra["due"] })}>{DUE_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
          </div>
        </>)}

      <button type="button" className="linkbtn jb-reset" onClick={() => setPrefs({ ...DEFAULT_TASK_PREFS })}>Reset everything</button>
    </div>
  );
}

/** "New task": type to find the client (or one of the practice's categories), then type the task. */
function NewTask({ chosen }: { chosen: string }) {
  const start = chosen.startsWith("cat:") ? chosen : chosen ? `c:${chosen}` : "";
  const [asking, setAsking] = useState(false);
  const [who, setWho] = useState(start);
  const { data } = useData();
  if (!asking) return <button type="button" className="btn primary" onClick={() => { setWho(start); setAsking(true); }}><Icon name="plus" size={16} /> New task</button>;
  const w = whoOfValue(who);
  const name = w.category || String((data.clients as Row[]).find((c) => c.Key === w.clientKey)?.Title || "");
  return (
    <div className="jb-new tk-new">
      <WhoSearch label="Client for the new task" value={who} onChange={setWho} autoFocus={!who} />
      {who && <QuickAdd key={who} context={w} placeholder={`A task for ${name}, then Enter`} />}
      <button type="button" className="btn" onClick={() => setAsking(false)}>Done</button>
    </div>
  );
}
