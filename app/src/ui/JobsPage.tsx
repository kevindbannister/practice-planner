// Jobs: every open job in one place, as a list (comfortable, or compact with every column), a board or a workload grid. The views, saved views,
// arrangement and filters live in the secondary menu (or a fold-out panel when that menu is folded away or on a phone);
// the page keeps the same header, totals, actions and filter chips in every view, and a job reads the same everywhere.
import { snoozeChoices, snoozePatch, snoozeText, wakePatch } from "../lib/snooze";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Row } from "../lib/schema";
import { fmtDate, initials, resumePatch, todayIso } from "../lib/domain";
import { readSettings, jobHours, mondayOf } from "../lib/planning";
import { assigneeOf, ownerOf } from "../lib/jobBands";
import { isStatutory } from "../lib/workGroups";
import { inFinalise, waitingForClient } from "../lib/waiting";
import {
  CARD_SIZES, DATE_USE, DEFAULT_PREFS, GROUP_BY, dirWords, fixPrefs, ORDER_BY, STATUSES, STATUS_LABEL, type StatusKey, VIEWS, VIEW_GROUP,
  Ctx, GroupBy, JobLine, Prefs, ViewKey, activeFilters, arrangeText, chipKind, csvTable, filterLines, groupLines,
  lineOf, viewOf, jobLanes, ROW_BY, sumFee, picksFor, CLEAR_FILTERS, arrangeShort, quickFilters, readyViews, rangeText, untilDate, poundsWhole, readPrefs, recordsText, sortLines, totals, whenText, workload,
} from "../lib/jobsView";
import { toCsv } from "../lib/timeReports";
import { subLaneOf } from "../lib/boardLanes";
import { BoardLanes } from "./BoardLanes";
import { Icon, ItemTabs, href, useRoute } from "./bits";
import { readSetting, useData, useIndex } from "./data";
import { useEditor } from "./Editors";
import { useMenuExtraSlot } from "./StripSlot";
import { useSideFolded } from "./RailExtras";
import { useMedia } from "./PageMenu";
import { useStaff } from "./staffKit";
import { currentStage, orderedStages, stageMove } from "../lib/stageMove";
import { downloadFile } from "./commsKit";
import { readFlags, saveAs, toggleDefault, togglePin, viewLink } from "../lib/viewSettings";
import { CopyViewLink, FieldChips, FieldPicker, PinnedViews, SavedViewFlags, useOpeningView } from "./ViewExtras";
import { CustomDef, displayValue } from "../lib/customFields";
import { groupFields, isFieldId, shownFields, sortFields, valuesByKey, withProgress } from "../lib/customView";
import { useCustomDefs } from "./CustomFields";
import { Figure } from "./HomeNewLook";
import { useNewLookFor } from "./newLook";

const PREFS_KEY = "pp.jobs.prefs";
const GROUPS_KEY = "pp.jobs.groups";
const FOLDS_KEY = "pp.jobs.folds";
const load = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const keep = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* this visit only */ } };

type SavedView = { name: string; view: ViewKey; group: GroupBy; prefs: Prefs; pin?: boolean; def?: boolean };
const savedKey = (user: string) => `jobviews:${user.trim().toLowerCase() || "me"}`;
const readSaved = (v: unknown): SavedView[] => (Array.isArray(v) ? v : []).filter((s) => s && typeof s.name === "string" && s.name.trim())
  .map((s) => { const v = viewOf(s.view); const prefs = readPrefs(s.prefs); return { name: String(s.name).slice(0, 60), ...readFlags(s), view: v.view, group: (isFieldId(s.group) ? s.group : GROUP_BY.find(([k]) => k === s.group)?.[0] || "type") as GroupBy, prefs: v.compact ? { ...prefs, compact: true } : prefs }; }).slice(0, 30);

/** How a job reads on a card or a row (client, type, deadline, stage, who): the same on the Jobs page and a client's Work page. */
export function useJobCtx(): Ctx {
  const { data } = useData();
  const idx = useIndex();
  const today = todayIso();
  const settings = useMemo(() => readSettings(data.settings), [data.settings]);
  const custom = useMemo(() => valuesByKey(data.customValues, "job"), [data.customValues]);
  const fieldDefs = useCustomDefs();
  return useMemo(() => {
    const stagesFor = (k: string) => idx.stagesByService.get(k) || [];
    return {
      today, tightDays: settings.tightDays,
      clientName: (k) => String(idx.clientByKey.get(k)?.Title || ""), serviceName: (k) => idx.serviceName.get(k) || "",
      statutory: (k) => isStatutory(data.services.find((s) => s.Key === k), k), stages: stagesFor,
      doer: (j, n) => assigneeOf(data.clientStages, stagesFor(String(j.ServiceKey || "")), String(j.ClientKey || ""), String(j.ServiceKey || ""), n),
      owner: (j) => ownerOf(j, idx.clientByKey.get(String(j.ClientKey || ""))), hours: (j) => jobHours(j as { EstimateHours?: number; ServiceKey?: string }, data.services),
      waitingForClient: (j) => waitingForClient(j, stagesFor(String(j.ServiceKey || ""))), finalising: (j) => inFinalise(j),
      // a progress field is the job's progress through its stages
      custom: (k, pct) => withProgress(custom.get(k) || {}, fieldDefs, "job", pct),
    };
  }, [idx, data.services, data.clientStages, settings.tightDays, today, custom, fieldDefs]);
}

export function JobsPage() {
  const { parts, query } = useRoute();
  const { view } = viewOf(parts[1]);
  // the test view (#/jobs/new): the List in Home's look, every box built on the job card
  const lookOn = useNewLookFor("jobs");
  const look3 = parts[1] === "new" || (lookOn && view === "list");
  const { data, user, saveSetting, reload } = useData();
  const idx = useIndex();
  const { open } = useEditor();
  const staff = useStaff();
  const today = todayIso();
  const settings = useMemo(() => readSettings(data.settings), [data.settings]);

  const [prefs, setPrefsState] = useState<Prefs>(() => readPrefs(load(PREFS_KEY)));
  const [groups, setGroupsState] = useState<Record<string, GroupBy>>(() => { const v = load(GROUPS_KEY); return v && typeof v === "object" ? v as Record<string, GroupBy> : {}; });
  const group: GroupBy = GROUP_BY.some(([k]) => k === groups[view]) || isFieldId(groups[view]) ? groups[view] : VIEW_GROUP[view];
  const allDefs = useCustomDefs();
  const defs = useMemo(() => allDefs.filter((d) => d.appliesTo === "job"), [allDefs]);
  // a field that's been removed since the view was set up quietly falls back to the page's own settings
  const p: Prefs = fixPrefs({ ...prefs, group }, defs, VIEW_GROUP[view]);
  const setPrefs = (patch: Partial<Prefs>) => setPrefsState((old) => { const next = { ...old, ...patch }; keep(PREFS_KEY, next); return next; });
  // old links: the Table view is the list with compact rows; jobs on a calendar are in Plan's Month view now
  useEffect(() => {
    const to = parts[1] === "table" ? "#/jobs" : parts[1] === "calendar" ? "#/plan/month" : "";
    if (!to) return;
    if (parts[1] === "table") setPrefs({ compact: true });
    window.history.replaceState(null, "", to); window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, [parts[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const setGroup = (g: GroupBy) => setGroupsState((old) => { const next = { ...old, [view]: g }; keep(GROUPS_KEY, next); return next; });

  const ctx = useJobCtx();

  // snoozed jobs (when the practice uses snoozing) stay out of the list unless you ask to see them
  const [showSnoozed, setShowSnoozed] = useState(false);
  const snoozedKeys = useMemo(() => new Set(idx.snoozedJobs.map((j) => j.Key)), [idx.snoozedJobs]);
  const all = useMemo(() => {
    const src = (prefs.showDone ? (data.jobs as Row[]) : showSnoozed ? (idx.allOpenJobs as Row[]) : (idx.openJobs as Row[]))
      .filter((j) => showSnoozed || !snoozedKeys.has(String(j.Key)));
    return src.map((j) => { const l = lineOf(j, ctx, prefs); return snoozedKeys.has(l.key) ? { ...l, snoozed: snoozeText(j) } : l; });
  }, [data.jobs, idx.openJobs, idx.allOpenJobs, snoozedKeys, showSnoozed, ctx, prefs.showDone, prefs.dateUse]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(() => sortLines(filterLines(all, p, today), p.order, p.order2, p.desc, defs), [all, p.search, p.days, p.until, p.types, p.due, p.status, p.person, p.showDone, p.ignoreHolds, p.order, p.order2, p.desc, today, defs]); // eslint-disable-line react-hooks/exhaustive-deps
  const laned = useMemo(() => (view === "board" ? jobLanes(lines, p, today, defs) : []), [view, lines, p.group, p.lane, p.sublane, today, defs]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = totals(lines);
  const typeOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of all) if (l.serviceKey && !seen.has(l.serviceKey)) seen.set(l.serviceKey, l.type);
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all]);
  const people = useMemo(() => {
    const set = new Map<string, string>();
    for (const n of [...staff.names, ...all.map((l) => l.doer), ...all.map((l) => l.owner)]) if (n.trim()) set.set(n.trim().toLowerCase(), n.trim());
    return [...set.values()].sort((a, b) => a.localeCompare(b));
  }, [staff.names, all]);

  const saved = useMemo(() => readSaved(readSetting(data.settings, savedKey(user || ""))), [data.settings, user]);
  const saveViews = (list: SavedView[]) => void saveSetting(savedKey(user || ""), list);
  const [naming, setNaming] = useState(false);
  const applySaved = (s: SavedView) => {
    setPrefsState(() => { keep(PREFS_KEY, s.prefs); return s.prefs; });
    setGroupsState((old) => { const next = { ...old, [s.view]: s.group }; keep(GROUPS_KEY, next); return next; });
    if (s.view !== view) window.location.hash = viewHref(s.view);
  };
  const sameAs = (s: SavedView) => s.view === view && s.group === group && JSON.stringify(s.prefs) === JSON.stringify(prefs);
  // a link to a view carries the page's view, its columns and every setting; the page opens with the default saved view once a visit
  const linkOf = () => viewLink(window.location.origin + window.location.pathname, viewHref(view), { view, group, prefs });
  useOpeningView("jobs", query, saved, (o) => {
    const g = (isFieldId(o.group) ? o.group : GROUP_BY.find(([k]) => k === o.group)?.[0] || VIEW_GROUP[view]) as GroupBy;
    applySaved({ name: "", view, group: g, prefs: readPrefs(o.prefs) });
  }, applySaved, viewHref(view));

  // where the controls go: the secondary menu when it's showing, else a fold-out panel above the jobs
  const menuSlot = useMenuExtraSlot();
  const folded = useSideFolded();
  const wide = useMedia("(min-width: 901px)");
  const inMenu = !!menuSlot && wide && !folded;

  const chips = activeFilters(p, (k) => idx.serviceName.get(k) || k, today);
  const ready = readyViews(user || "", prefs);
  const countWith = (patch: Partial<Prefs>) => filterLines(all, { ...p, ...patch }, today).length;
  const controls = (
    <JobsControls view={view} today={today} p={p} defs={defs} countWith={countWith} filtersOn={chips.length} ready={ready} setPrefs={setPrefs} setGroup={setGroup} typeOptions={typeOptions} people={people} me={user || ""}
      saved={saved} isSaved={sameAs} onApply={applySaved} onDelete={(s) => saveViews(saved.filter((x) => x !== s))}
      onPin={(s) => saveViews(togglePin(saved, s.name))} onDefault={(s) => saveViews(toggleDefault(saved, s.name))} linkOf={linkOf}
      naming={naming} setNaming={setNaming} onSave={(name) => { saveViews(saveAs(saved, { name, view, group, prefs })); setNaming(false); }} />
  );

  const exportCsv = () => downloadFile(new TextEncoder().encode("﻿" + toCsv(csvTable(lines, shownFields(defs, "job", p.fields)))), `Jobs ${today}.csv`, "text/csv;charset=utf-8");
  const openJob = (l: JobLine) => open({ kind: "job", key: l.key });

  return (
    <div className={`page jb-page${look3 ? " jb-look3" : ""}`}>
      <ItemTabs item="jobs" />
      {inMenu && menuSlot ? createPortal(<div className="jb-menu">{controls}</div>, menuSlot) : (
        <details className="jb-fold">
          <summary><Icon name="sliders" size={16} /> Views, filters and layout{chips.length ? <span className="jb-fold-n">{chips.length} on</span> : null}</summary>
          <div className="jb-fold-body">{controls}</div>
        </details>
      )}
      {look3 ? (
        <div className="hn hn2 hn3 jb-hn">
          <div className="hn-top">
            <div>
              <h1 className="hn-title">Jobs</h1>
              <div className="hn-sub">{p.showDone ? "Open and completed jobs" : "Open jobs"} · {rangeText(p, today)}</div>
            </div>
            <div className="jb-hn-r">
              <nav className="hn-tabs" aria-label="Jobs views">
                {parts[1] === "new" ? <><span aria-current="page">New look</span><a href="#/jobs">List</a></> : <span aria-current="page">List</span>}<a href="#/jobs/board">Board</a><a href="#/jobs/workload">Workload</a>
              </nav>
              <button type="button" className="btn" onClick={exportCsv} disabled={!lines.length}><Icon name="download" size={16} /> Export</button>
              <NewJob />
            </div>
          </div>
          <div className="hn-strip" role="list" aria-label="Totals">
            <Figure href="#/jobs/new" n={t.count} label="Open jobs" sub={rangeText(p, today)} note="" icon="briefcase"
              pills={[["blu", `${t.count} ${t.count === 1 ? "job" : "jobs"}`], ...(t.fee > 0 ? [["gry", `${poundsWhole(t.fee)} in fees`] as ["gry", string]] : [])]} />
            <Figure href="#/plan/deadlines" n={t.overdue} label="Overdue" sub="Past their deadline" note="" icon="alert" tone="late"
              pills={t.overdue ? [["red", `${t.overdue} overdue`]] : [["grn", "Nothing late"]]} />
            <Figure href="#/plan/deadlines" n={t.soon} label={`Due in ${settings.tightDays} days`} sub="Coming up next" note="" icon="calendar" tone="due"
              pills={t.soon ? [["amb", `${t.soon} due`]] : [["grn", "Nothing due"]]} />
            <Figure href="#/jobs/new" n={t.hold} label="On hold" sub="Paused or waiting" note="" icon="clock"
              pills={t.hold ? [["wait", `${t.hold} on hold`]] : [["grn", "None on hold"]]} />
          </div>
        </div>
      ) : (
      <div className="jb-head">
        <div>
          <h1>Jobs</h1>
          <p className="muted jb-sub">{p.showDone ? "Open and completed jobs" : "Open jobs"} · {rangeText(p, today)}</p>
        </div>
        <div className="jb-stats" aria-label="Totals">
          <div className="jb-stat"><b>{t.count}</b><span>{t.count === 1 ? "job" : "jobs"}</span></div>
          <div className="jb-stat"><b className={t.overdue ? "red" : ""}>{t.overdue}</b><span>overdue</span></div>
          <div className="jb-stat"><b>{t.soon}</b><span>due in {settings.tightDays} days</span></div>
          <div className="jb-stat"><b className={t.hold ? "purple" : ""}>{t.hold}</b><span>on hold</span></div>
          {t.fee > 0 && <div className="jb-stat"><b>{poundsWhole(t.fee)}</b><span>in fees</span></div>}
          {snoozedKeys.size > 0 && <button type="button" className="jb-stat jb-snz" aria-pressed={showSnoozed} onClick={() => setShowSnoozed(!showSnoozed)}
            title={showSnoozed ? "Hide snoozed jobs again" : "Show the snoozed jobs in the list"}><b>{snoozedKeys.size}</b><span>{showSnoozed ? "snoozed, shown" : "snoozed"}</span></button>}
        </div>
        <div className="jb-actions">
          <button type="button" className="btn icon-btn" aria-label="Refresh" title="Refresh" onClick={() => void reload()}><Icon name="refresh" size={16} /></button>
          <button type="button" className="btn" onClick={exportCsv} disabled={!lines.length}><Icon name="download" size={16} /> Export</button>
          <NewJob />
          <a className="jb-try" href="#/jobs/new">Try the new look</a>
        </div>
      </div>
      )}
      <div className="jb-active">
        {chips.map((c) => (
          <span key={c.key} className="jb-ac">{c.label}: <b>{c.value}</b>
            <button type="button" aria-label={`Remove the ${c.label.toLowerCase()} filter`} onClick={() => setPrefs(c.clear)}><Icon name="close" size={11} /></button>
          </span>
        ))}
        {chips.length > 1 && <button type="button" className="linkbtn" onClick={() => setPrefs(CLEAR_FILTERS)}>Clear all</button>}
        <span className="jb-arr">{arrangeText(view, p, defs)}</span>
      </div>

      {!lines.length ? (
        <div className="card empty jb-empty">
          <p><strong>{all.length ? "No jobs match these filters." : "No open jobs yet."}</strong></p>
          {all.length > 0 && chips.length > 0 && <button type="button" className="btn" onClick={() => setPrefs(CLEAR_FILTERS)}>Clear the filters</button>}
        </div>
      ) : view === "board" ? (laned.length
        ? <BoardLanes lanes={laned} noun={["job", "jobs"]} render={(ls) => <BoardView lines={ls} colsFrom={lines} p={p} defs={defs} today={today} onOpen={openJob} />} />
        : <BoardView lines={lines} p={p} defs={defs} today={today} onOpen={openJob} />)
          : view === "workload" ? <WorkloadView lines={lines} today={today} weekHours={Object.values(settings.hours).reduce((s, h) => s + Number(h || 0), 0)} onOpen={openJob} />
              : p.compact ? <CompactList lines={lines} p={p} defs={defs} today={today} onOpen={openJob} /> : <ListView lines={lines} p={p} defs={defs} today={today} onOpen={openJob} />}
    </div>
  );
}

const viewHref = (v: ViewKey) => (v === "list" ? "#/jobs" : `#/jobs/${v}`);

/* ---------------- the controls: in the secondary menu or the fold-out panel ---------------- */

function JobsControls(props: {
  view: ViewKey; today: string; p: Prefs; defs: CustomDef[]; setPrefs: (x: Partial<Prefs>) => void; setGroup: (g: GroupBy) => void; typeOptions: [string, string][]; people: string[]; me: string;
  countWith: (patch: Partial<Prefs>) => number; filtersOn: number; ready: SavedView[];
  saved: SavedView[]; isSaved: (s: SavedView) => boolean; onApply: (s: SavedView) => void; onDelete: (s: SavedView) => void;
  onPin: (s: SavedView) => void; onDefault: (s: SavedView) => void; linkOf: () => string;
  naming: boolean; setNaming: (b: boolean) => void; onSave: (name: string) => void;
}) {
  const { view, today, p, defs, setPrefs, setGroup, typeOptions, people, me } = props;
  const fieldGroupOpts = groupFields(defs, "job"), fieldSortOpts = sortFields(defs, "job");
  const fieldOpts = (list: [string, string][], skip: (k: string) => boolean) => list.length > 0 && list.some(([k]) => !skip(k)) && (
    <optgroup label="Your fields">{list.filter(([k]) => !skip(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
  );
  const dir = dirWords(p.order, defs);
  const byDate = p.until !== "";
  const [name, setName] = useState("");
  const [folds, setFoldsState] = useState<Record<string, boolean>>(() => { const v = load(FOLDS_KEY); return v && typeof v === "object" ? v as Record<string, boolean> : {}; });
  const isOpenFold = (k: string, d: boolean) => (typeof folds[k] === "boolean" ? folds[k] : d);
  const toggleFold = (k: string, d: boolean) => setFoldsState((old) => { const next = { ...old, [k]: !isOpenFold(k, d) }; keep(FOLDS_KEY, next); return next; });
  const groupable = view === "list" || view === "board";
  const toggleType = (k: string) => setPrefs({ types: p.types.includes(k) ? p.types.filter((x) => x !== k) : [...p.types, k] });
  const quick = quickFilters(p, me);
  const [arranging, setArranging] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  useDismiss(topRef, arranging, () => setArranging(false));
  const arrangeChanged = (view === "board" && p.lane !== "none" && p.lane !== p.group) || (groupable && p.group !== VIEW_GROUP[view]) || (groupable && (p.order !== DEFAULT_PREFS.order || p.desc || p.order2 !== "")) || (view === "board" && (p.cardSize !== "comfortable" || p.hideEmpty)) || SHOW_OPTIONS.some(([k]) => !p.show[k]) || p.fields.length > 0 || p.dateUse !== "next" || p.ignoreHolds || (view === "list" && p.compact) || (view !== "workload" && p.showDone);
  const fold = (k: string, d: boolean, title: string, summary: string, extra: ReactNode, body: ReactNode) => {
    const isOpen = isOpenFold(k, d);
    return (
      <section className={`jb-sec jb-fsec${isOpen ? " open" : ""}`}>
        <h2 className="jb-sec-t jb-sec-row">
          <button type="button" className="jb-fbtn" aria-expanded={isOpen} aria-controls={`jb-f-${k}`} onClick={() => toggleFold(k, d)}>
            <span className="jb-chev" aria-hidden="true"><Icon name="right" size={12} /></span>{title}{summary && <small>{summary}</small>}
          </button>
          {extra}
        </h2>
        {isOpen && <div className="jb-fbody" id={`jb-f-${k}`}>{body}</div>}
      </section>
    );
  };
  return (
    <div className="jb-ctl">
      <div className="jb-top" ref={topRef}>
        <div className="jb-toprow">
          <label className="jb-search"><Icon name="search" size={14} />
            <input className="input" aria-label="Search" type="search" value={p.search} onChange={(e) => setPrefs({ search: e.target.value })} placeholder="Search" title="Search clients or jobs" />
          </label>
          <button type="button" className={`jb-arrbtn${arrangeChanged ? " changed" : ""}`} aria-label="Arrange" aria-expanded={arranging} aria-controls="jb-arrp" title={`Arrange: ${arrangeShort(view, p, defs)}`} onClick={() => setArranging(!arranging)}><Icon name="sliders" size={16} /></button>
        </div>
        {arranging && (
          <div className="jb-arrp" id="jb-arrp" role="group" aria-label="Arrange">
            <div className="jb-arrh"><b>Arrange</b><button type="button" className="jb-x" aria-label="Close arrange" onClick={() => setArranging(false)}><Icon name="close" size={11} /></button></div>
            {groupable && (
              <label className="jb-field"><span>{view === "board" ? "Columns" : "Group by"}</span>
                <select className="input" aria-label={view === "board" ? "Columns" : "Group by"} value={p.group} onChange={(e) => setGroup(e.target.value as GroupBy)}>{GROUP_BY.map(([k, l]) => <option key={k} value={k}>{k === "none" && view === "board" ? "One column" : l}</option>)}{fieldOpts(fieldGroupOpts, () => false)}</select>
              </label>
            )}
            {view === "board" && (
              <label className="jb-field"><span>Rows</span>
                <select className="input" aria-label="Rows" value={p.lane === p.group ? "none" : p.lane} onChange={(e) => setPrefs({ lane: e.target.value as GroupBy, sublane: "none" })}>
                  {ROW_BY.filter(([k]) => k === "none" || k !== p.group).map(([k, l]) => <option key={k} value={k}>{l}</option>)}{fieldOpts(fieldGroupOpts, (k) => k === p.group)}
                </select>
              </label>
            )}
            {view === "board" && p.lane !== "none" && p.lane !== p.group && (
              <label className="jb-field"><span>Then by</span>
                <select className="input" aria-label="Then by" value={subLaneOf(p.lane, p.sublane, p.group, "none")} onChange={(e) => setPrefs({ sublane: e.target.value as GroupBy })}>
                  {ROW_BY.filter(([k]) => k === "none" || (k !== p.group && k !== p.lane)).map(([k, l]) => <option key={k} value={k}>{k === "none" ? "No sub-rows" : l}</option>)}{fieldOpts(fieldGroupOpts, (k) => k === p.group || k === p.lane)}
                </select>
              </label>
            )}
            {view === "board" && p.lane !== "none" && p.lane !== p.group && (
              <Switch label="Hide empty columns in each row" on={p.hideEmpty} set={(v) => setPrefs({ hideEmpty: v })} />
            )}
            {groupable && (
              <div className="jb-field"><span>Order by</span>
                <div className="vx-order">
                  <select className="input" aria-label="Order by" value={p.order} onChange={(e) => { const order = e.target.value as Prefs["order"]; setPrefs({ order, ...(p.order2 === order ? { order2: "" as const } : {}) }); }}>{ORDER_BY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}{fieldOpts(fieldSortOpts, () => false)}</select>
                  <button type="button" className="btn small vx-dir" aria-label={`Direction: ${dir[p.desc ? 1 : 0]}. Reverse it`} title="Reverse the order" onClick={() => setPrefs({ desc: !p.desc })}>{dir[p.desc ? 1 : 0]}</button>
                </div>
              </div>
            )}
            {groupable && (
              <label className="jb-field"><span>Then order by</span>
                <select className="input" aria-label="Then order by" value={p.order2} onChange={(e) => setPrefs({ order2: e.target.value as Prefs["order2"] })}>
                  <option value="">Nothing else</option>{ORDER_BY.filter(([k]) => k !== p.order).map(([k, l]) => <option key={k} value={k}>{l}</option>)}{fieldOpts(fieldSortOpts, (k) => k === p.order)}
                </select>
              </label>
            )}
            {view === "board" && (
              <div className="jb-field"><span id="jb-size-l">Card size</span>
                <div className="jb-seg jb-seg2" role="group" aria-labelledby="jb-size-l">
                  {CARD_SIZES.map(([k, l]) => <button key={k} type="button" aria-pressed={p.cardSize === k} onClick={() => setPrefs({ cardSize: k })}>{l}</button>)}
                </div>
              </div>
            )}
            <div className="jb-field"><span id="jb-date-l">Date to use</span>
              <div className="jb-seg" role="group" aria-labelledby="jb-date-l">
                {DATE_USE.map(([k, l]) => <button key={k} type="button" aria-pressed={p.dateUse === k} title={DATE_HELP[k]} onClick={() => setPrefs({ dateUse: k })}>{l}</button>)}
              </div>
              <small className="muted jb-help">{DATE_HELP[p.dateUse]}</small>
            </div>
            <Switch label="Ignore on-hold jobs" on={p.ignoreHolds} set={(v) => setPrefs(v && p.status.includes("hold") ? { ignoreHolds: v, status: p.status.filter((x) => x !== "hold") } : { ignoreHolds: v })} />
            {view === "list" && <Switch label="Compact rows, every column" on={p.compact} set={(v) => setPrefs({ compact: v })} />}
            {view !== "workload" && <Switch label="Show completed jobs" on={p.showDone} set={(v) => setPrefs({ showDone: v })} />}
            {view !== "workload" && (
              <fieldset className="vx-show">
                <legend>{view === "board" ? "Show on cards" : "Show in rows"}</legend>
                {SHOW_OPTIONS.map(([k, l]) => <label key={k}><input type="checkbox" checked={p.show[k]} onChange={(e) => setPrefs({ show: { ...p.show, [k]: e.target.checked } })} />{l}</label>)}
              </fieldset>
            )}
            {view !== "workload" && <FieldPicker defs={defs} chosen={p.fields} set={(fields) => setPrefs({ fields })} showEmpty={p.showEmpty} setShowEmpty={(showEmpty) => setPrefs({ showEmpty })} where={view === "board" ? "on cards" : "in rows"} />}
            <div className="vx-foot"><CopyViewLink link={props.linkOf} /></div>
          </div>
        )}
        <div className="jb-quick" role="group" aria-label="Quick filters">
          {quick.map((q) => {
            const n = q.on ? props.countWith({}) : props.countWith(q.patch);
            return <button key={q.key} type="button" className="jb-qf" aria-pressed={q.on} aria-label={`${q.label}, ${n} ${n === 1 ? "job" : "jobs"}`} title={q.label} onClick={() => setPrefs(q.patch)}><span>{q.short}</span><b>{n}</b></button>;
          })}
        </div>
      </div>
      <PinnedViews saved={props.saved} isOn={props.isSaved} onApply={props.onApply} />

      {fold("saved", true, "Saved views", props.saved.length ? String(props.saved.length) : "",
        <button type="button" className="jb-add" aria-label="Save this view" title="Save this view" aria-expanded={props.naming} onClick={() => { props.setNaming(!props.naming); if (!isOpenFold("saved", true)) toggleFold("saved", true); }}><Icon name="plus" size={14} /></button>,
        <>
          {props.naming ? (
            <form className="jb-name" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { props.onSave(name.trim().slice(0, 60)); setName(""); } }}>
              <label className="sr-only" htmlFor="jb-view-name">Name for this view</label>
              <input id="jb-view-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. My year-end accounts" autoFocus />
              <button type="submit" className="btn small primary" disabled={!name.trim()}>Save</button>
              <button type="button" className="btn small" onClick={() => props.setNaming(false)}>Cancel</button>
            </form>
          ) : null}
          <ul className="jb-saved">
            {props.saved.map((s) => (
              <li key={s.name}>
                <button type="button" className={props.isSaved(s) ? "on" : ""} aria-pressed={props.isSaved(s)} onClick={() => props.onApply(s)}><Icon name="star" size={14} /><span>{s.name}</span><small>{VIEWS.find(([k]) => k === s.view)![1]}</small></button>
                <SavedViewFlags s={s} onPin={() => props.onPin(s)} onDefault={() => props.onDefault(s)} />
                <button type="button" className="jb-x" aria-label={`Delete the saved view ${s.name}`} onClick={() => props.onDelete(s)}><Icon name="close" size={11} /></button>
              </li>
            ))}
          </ul>
          {props.saved.length === 0 && !props.naming && <p className="muted jb-note">Set the view up as you like it, then press + to save it. Or start from one of these:</p>}
          <ul className="jb-saved jb-ready" aria-label="Ready-made views">
            {props.ready.filter((r) => !props.saved.some((s) => s.name === r.name)).map((s) => (
              <li key={s.name}>
                <button type="button" className={props.isSaved(s) ? "on" : ""} aria-pressed={props.isSaved(s)} onClick={() => props.onApply(s)}><Icon name="spark" size={14} /><span>{s.name}</span><small>{VIEWS.find(([k]) => k === s.view)![1]}</small></button>
              </li>
            ))}
          </ul>
        </>)}

      {fold("filters", true, "Filters", props.filtersOn ? `${props.filtersOn} on` : "",
        props.filtersOn ? <button type="button" className="jb-clear" onClick={() => setPrefs(CLEAR_FILTERS)}>Clear</button> : null,
        <>
          <div className="jb-field"><span id="jb-range-l">Show jobs due</span>
            <div className="jb-seg jb-seg2" role="group" aria-labelledby="jb-range-l">
              <button type="button" aria-pressed={!byDate} onClick={() => setPrefs({ until: "" })}>Days ahead</button>
              <button type="button" aria-pressed={byDate} onClick={() => { if (!byDate) setPrefs({ until: untilDate(p, today) }); }}>By a date</button>
            </div>
            {byDate
              ? <input className="input" aria-label="Due by" type="date" min={today} value={untilDate(p, today)} onChange={(e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setPrefs({ until: e.target.value }); }} />
              : <input className="input" aria-label="Days ahead" type="number" min={1} max={3650} value={p.days} onChange={(e) => { const n = Number(e.target.value); if (n > 0) setPrefs({ days: Math.min(Math.round(n), 3650) }); }} />}
            {picksFor(today).length > 0 && <div className="jb-picks" role="group" aria-label="Quick dates">
              {picksFor(today).map((u) => (
                <button key={u.key} type="button" className="jb-pick" aria-label={`Due by ${u.label}`} aria-pressed={p.until === u.key} title={`Jobs due by ${u.label} (${fmtDate(untilDate({ days: p.days, until: u.key }, today))})`}
                  onClick={() => setPrefs({ until: p.until === u.key ? "" : u.key })}><Icon name={u.icon} size={15} />{u.short}</button>
              ))}
            </div>}
          </div>
          {typeOptions.length > 1 && (
            <TypePicker options={typeOptions} chosen={p.types} toggle={toggleType} clear={() => setPrefs({ types: [] })} />
          )}
          <TypePicker label="Status" id="jb-status" all="Any status" many="statuses"
            options={STATUSES.filter(([k]) => (k !== "done" || p.showDone) && (k !== "hold" || !p.ignoreHolds))}
            chosen={p.status} toggle={(k) => setPrefs({ status: p.status.includes(k as StatusKey) ? p.status.filter((x) => x !== k) : [...p.status, k as StatusKey] })} clear={() => setPrefs({ status: [] })} />
          <label className="jb-field"><span>Someone else's jobs</span>
            <select className="input" aria-label="Person" value={p.person} onChange={(e) => setPrefs({ person: e.target.value })}>
              <option value="">Anyone</option>
              {me && !people.some((n) => n.toLowerCase() === me.toLowerCase()) && <option value={me}>Me ({me})</option>}
              {people.map((n) => <option key={n} value={n}>{n}{me && n.toLowerCase() === me.toLowerCase() ? " (me)" : ""}</option>)}
            </select>
          </label>
        </>)}

      <button type="button" className="linkbtn jb-reset" onClick={() => setPrefs({ ...DEFAULT_PREFS, show: p.show })}>Reset everything</button>
    </div>
  );
}

const DATE_HELP: Record<Prefs["dateUse"], string> = {
  next: "The internal deadline when it comes first, otherwise the statutory one.",
  statutory: "The statutory or filing deadline only, ignoring internal ones.",
  planned: "The day the work is planned for.",
};

/** Closes a pop-out when you click outside it or press Escape. */
export function useDismiss(ref: { current: HTMLElement | null }, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A drop-down box of tick boxes (job types, statuses): none ticked means all. */
function TypePicker({ options, chosen, toggle, clear, label = "Job types", id = "jb-types", all = "All job types", many = "job types" }: { options: [string, string][]; chosen: string[]; toggle: (k: string) => void; clear: () => void; label?: string; id?: string; all?: string; many?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  const names = options.filter(([k]) => chosen.includes(k)).map(([, l]) => l);
  const text = !names.length ? all : names.length === 1 ? names[0] : `${names.length} ${many}`;
  return (
    <div className="jb-field jb-tp" ref={ref}><span id={`${id}-l`}>{label}</span>
      <button type="button" className="input jb-tpbtn" aria-haspopup="true" aria-expanded={open} aria-labelledby={`${id}-l ${id}-v`} onClick={() => setOpen(!open)}>
        <span id={`${id}-v`}>{text}</span><Icon name="down" size={12} />
      </button>
      {open && (
        <div className="jb-tpl" role="group" aria-label={label}>
          {options.map(([k, l]) => <label key={k}><input type="checkbox" checked={chosen.includes(k)} onChange={() => toggle(k)} /><span>{l}</span></label>)}
          {chosen.length > 0 && <button type="button" className="jb-clear jb-tpc" onClick={clear}>Show {all.replace(/^All /, "all ")}</button>}
        </div>
      )}
    </div>
  );
}

const NUM_TYPES = ["number", "money", "progress"];

/** What each job shows: in Arrange, on every view. */
const SHOW_OPTIONS: [keyof Prefs["show"], string][] = [["stage", "Stage and progress"], ["records", "Records"], ["status", "Status"], ["team", "Who's doing it"], ["fee", "Fee"]];

export function Switch({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="jb-sw"><span>{label}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} /></label>;
}

/* ---------------- a job, the same in every view ---------------- */

export function DueChip({ l }: { l: JobLine }) {
  const kind = chipKind(l);
  const when = whenText(l);
  const icon = l.state === "overdue" ? "alert" : l.state === "done" ? "check" : "clock";
  if (!l.date && l.state !== "hold" && l.state !== "done") return <span className="jb-dl none">No deadline</span>;
  return (
    <span className={`jb-dl ${l.state}`}>
      <Icon name={icon} size={12} />
      {kind && <span className="jb-dk">{kind}</span>}
      {l.date && <b>{fmtDate(l.date, { year: false })}</b>}
      {when && <span>{when}</span>}
    </span>
  );
}

const Who = ({ l }: { l: JobLine }) => (l.doer ? <span className="jb-av" title={`${l.doer}${l.owner && l.owner !== l.doer ? ` · owner ${l.owner}` : ""}`} aria-label={l.doer}>{initials(l.doer)}</span> : <span className="muted jb-none">Not assigned</span>);
const Records = ({ l }: { l: JobLine }) => <span className={`jb-rec${l.recordsIn ? "" : " no"}`}><Icon name="box" size={13} />{recordsText(l)}</span>;
const Stage = ({ l, slim }: { l: JobLine; slim?: boolean }) => (
  <div className="jb-stage">
    {!slim && <div className="jb-stage-t"><span>{l.stageName}</span><span className="muted">{l.stageNo}/{l.stageCount}</span></div>}
    <span className="jb-bar" role="img" aria-label={`Stage ${l.stageNo} of ${l.stageCount}`}><i style={{ width: `${Math.max(l.progress, 4)}%` }} /></span>
    {slim && <span className="muted jb-stage-s">{l.stageName} · {l.stageNo}/{l.stageCount}</span>}
  </div>
);

/** The same menu of things to do from every card and row; the status button opens it too. */
function JobActions({ l, children, label, className }: { l: JobLine; children: ReactNode; label: string; className: string }) {
  const { update } = useData();
  const { open } = useEditor();
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const today = todayIso();
  useEffect(() => {
    if (!shown) return;
    const off = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setShown(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setShown(false); ref.current?.querySelector<HTMLButtonElement>("button")?.focus(); } };
    document.addEventListener("mousedown", off); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [shown]);
  useEffect(() => { if (shown) ref.current?.querySelector<HTMLElement>(".jb-qm [role=menuitem]")?.focus(); }, [shown]);
  const save = async (patch: Row) => { setBusy(true); try { await update("Jobs", l.job, patch); } finally { setBusy(false); setShown(false); } };
  const { snoozeOn } = useIndex();
  const [snoozing, setSnoozing] = useState(false);
  const openIt = () => { setShown(false); open({ kind: "job", key: l.key }); };
  const chase = `#/comms/new?kind=email&client=${encodeURIComponent(l.clientKey)}&job=${encodeURIComponent(l.key)}&brief=${encodeURIComponent(`Chase the records for ${l.title}${l.periodEnd ? `, period to ${fmtDate(l.periodEnd)}` : ""}`)}`;
  const done = l.state === "done";
  return (
    <span className="jb-qwrap" ref={ref}>
      <button type="button" className={className} aria-haspopup="menu" aria-expanded={shown} aria-label={label} onClick={(e) => { e.stopPropagation(); setShown((s) => !s); }}>{children}</button>
      {shown && (
        <span className="jb-qm" role="menu" aria-label={`${l.client}: ${l.type}`} onClick={(e) => e.stopPropagation()}>
          <button type="button" role="menuitem" onClick={openIt}><Icon name="edit" size={14} /><span>Open job</span></button>
          {!done && l.status === "hold" && <button type="button" role="menuitem" disabled={busy} onClick={() => void save(resumePatch(l.job as Parameters<typeof resumePatch>[0], today))}><Icon name="refresh" size={14} /><span>Take off hold</span></button>}
          {!done && l.status !== "hold" && <button type="button" role="menuitem" onClick={openIt}><Icon name="clock" size={14} /><span>Put on hold…<small>Opens the job to give a reason</small></span></button>}
          {!done && snoozeOn && (l.snoozed
            ? <button type="button" role="menuitem" disabled={busy} onClick={() => void save(wakePatch(l.job as Row, today))}><Icon name="refresh" size={14} /><span>Wake up now<small>{l.snoozed}</small></span></button>
            : <button type="button" role="menuitem" onClick={() => { setShown(false); setSnoozing(true); }}><Icon name="clock" size={14} /><span>Snooze…<small>Hide it until a date</small></span></button>)}
          {!done && !l.recordsIn && <button type="button" role="menuitem" disabled={busy} onClick={() => void save({ RecordsReceived: today })}><Icon name="box" size={14} /><span>Records received today</span></button>}
          {!done && !l.recordsIn && <a role="menuitem" href={chase}><Icon name="mail" size={14} /><span>Chase records{l.lastChased ? <small>Last chased {fmtDate(l.lastChased, { year: false })}</small> : null}</span></a>}
          {!done && <button type="button" role="menuitem" disabled={busy} onClick={() => void save({ Priority: l.urgent ? "" : "urgent" })}><Icon name="flag" size={14} /><span>{l.urgent ? "Not urgent" : "Mark as urgent"}</span></button>}
          <span className="jb-qsep" aria-hidden="true" />
          <a role="menuitem" href={href("clients", l.clientKey, "work")}><Icon name="user" size={14} /><span>Client's work</span></a>
        </span>
      )}
      {snoozing && <SnoozeForm l={l} close={() => setSnoozing(false)} save={save} />}
    </span>
  );
}

/** Snoozing a job: until when, and why (shown while it's snoozed and kept in its notes when it wakes). */
function SnoozeForm({ l, close, save }: { l: JobLine; close: () => void; save: (patch: Row) => Promise<void> }) {
  const today = todayIso();
  const choices = snoozeChoices(today);
  const [until, setUntil] = useState(choices[0][1]);
  const [reason, setReason] = useState("");
  const patch = snoozePatch(until, reason, today);
  return (
    <span className="jb-qm jb-snzf" role="dialog" aria-label={`Snooze ${l.client}: ${l.type}`} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
      <strong>Snooze until</strong>
      <span className="row-wrap" style={{ gap: 6 }}>{choices.map(([lab, d]) => <button key={d} type="button" className="btn small" aria-pressed={until === d} onClick={() => setUntil(d)}>{lab}</button>)}</span>
      <input className="input" type="date" aria-label="Snooze until" min={today} value={until} onChange={(e) => setUntil(e.target.value)} />
      <input className="input" aria-label="Why it's snoozed" placeholder="Why (e.g. out for signing)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      <span className="row-wrap" style={{ gap: 6 }}>
        <button type="button" className="btn small primary" disabled={!patch} onClick={() => { if (patch) void save(patch).then(close); }}>Snooze</button>
        <button type="button" className="btn small" onClick={close}>Cancel</button>
      </span>
      {l.deadline && <small className="muted">The deadline ({fmtDate(l.deadline)}) still shows on the deadline calendar.</small>}
    </span>
  );
}

/** The status button: a menu of the job's stages. Choosing one moves the job there (the status follows from the stage). */
function Status({ l }: { l: JobLine }) {
  const { update, data } = useData();
  const { open } = useEditor();
  const idx = useIndex();
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const today = todayIso();
  useDismiss(ref, shown, () => setShown(false));
  useEffect(() => { if (shown) ref.current?.querySelector<HTMLElement>(".jb-qm [aria-current=step], .jb-qm [role=menuitem]")?.focus(); }, [shown]);
  const stages = orderedStages(idx.stagesByService.get(l.serviceKey) || []);
  const current = currentStage(l.job, stages);
  const done = l.state === "done";
  const openIt = () => { setShown(false); open({ kind: "job", key: l.key }); };
  const choose = async (n: number) => {
    const m = stageMove(l.job, stages, n, today, data.services);
    if (m.kind === "none") { setShown(false); return; }
    setBusy(true);
    try { await update("Jobs", l.job, m.patch); } finally { setBusy(false); setShown(false); }
  };
  // the button reads "Not started" until work begins, then the stage the job is on ("On hold" and "Complete" say so)
  const label = l.status === "start" || l.status === "hold" || l.status === "done" ? STATUS_LABEL[l.status] : l.stageName;
  return (
    <span className="jb-qwrap" ref={ref}>
      <button type="button" className={`jb-st st-${l.status}`} aria-haspopup="menu" aria-expanded={shown} aria-label={`${label}, stage ${current} of ${Math.max(stages.length, 1)}. Change the stage`}
        title={label} onClick={(e) => { e.stopPropagation(); setShown((x) => !x); }}><span className="jb-stl">{label}</span><Icon name="down" size={11} /></button>
      {shown && (
        <span className="jb-qm jb-stm" role="menu" aria-label={`Stages for ${l.client}: ${l.type}`} onClick={(e) => e.stopPropagation()}>
          <span className="jb-qh" aria-hidden="true">Move to stage</span>
          {l.status === "hold" && !done && <button type="button" role="menuitem" disabled={busy} onClick={() => { setBusy(true); void update("Jobs", l.job, resumePatch(l.job as Parameters<typeof resumePatch>[0], today)).finally(() => { setBusy(false); setShown(false); }); }}><Icon name="refresh" size={14} /><span>Take off hold</span></button>}
          {stages.length === 0 && <span className="jb-qnote">This type of work has no stages set up.</span>}
          {stages.map((st, i) => {
            const n = i + 1;
            const at = n === current && !done;
            const past = done || n < current;
            return (
              <button key={n} type="button" role="menuitem" className={`jb-sti${at ? " at" : ""}${past ? " past" : ""}`} aria-current={at ? "step" : undefined} disabled={busy || done} onClick={() => void choose(n)}>
                <span className="jb-stn" aria-hidden="true">{past ? <Icon name="check" size={11} /> : n}</span>
                <span>{String(st.Title || `Stage ${n}`)}{at ? <small>Current stage</small> : null}</span>
              </button>
            );
          })}
          <span className="jb-qsep" aria-hidden="true" />
          {done
            ? <button type="button" role="menuitem" onClick={openIt}><Icon name="edit" size={14} /><span>Open job<small>This job is complete</small></span></button>
            : <button type="button" role="menuitem" onClick={openIt}><Icon name="check" size={14} /><span>Complete the job…<small>Opens the job to finish it</small></span></button>}
        </span>
      )}
    </span>
  );
}
const More = ({ l }: { l: JobLine }) => <JobActions l={l} className="jb-more" label={`Actions for ${l.client}, ${l.type}`}><Icon name="menu" size={16} /></JobActions>;

/** On a client's own page every job is theirs: the card leads with the job, not the client's name. */
const head = (l: JobLine, inClient?: boolean) => (inClient ? { main: l.type, sub: l.period || l.title } : { main: l.client, sub: `${l.type}${l.period ? ` · ${l.period}` : ""}` });

export function JobCard({ l, p, onOpen, inClient, fields = [] }: { l: JobLine; p: Prefs; onOpen: (l: JobLine) => void; inClient?: boolean; fields?: CustomDef[] }) {
  const h = head(l, inClient);
  return (
    // a click anywhere on the card opens the job; its own buttons and menus keep doing their own thing
    <article className={`jb-card${l.urgent ? " urgent" : ""}${p.cardSize === "compact" ? " small" : ""}`} onClick={(e) => {
      if ((e.target as HTMLElement).closest("button, a, input, select, textarea, label, [role=menu], [role=menuitem]")) return;
      if (window.getSelection()?.toString()) return; // selecting text to copy isn't a click
      onOpen(l);
    }}>
      <div className="jb-c1">
        <div className="jb-who">
          <button type="button" className="jb-cn" onClick={() => onOpen(l)}>{h.main}</button>
          {h.sub && <div className="jb-jl">{h.sub}</div>}
        </div>
        {p.show.team && <Who l={l} />}
        <More l={l} />
      </div>
      <div className="jb-c2"><DueChip l={l} />{l.urgent && <span className="jb-urgent"><Icon name="flag" size={11} />Urgent</span>}</div>
      {fields.length > 0 && <FieldChips fields={fields} values={l.custom} showEmpty={p.showEmpty} />}
      {p.show.stage && p.cardSize !== "compact" && <Stage l={l} />}
      {p.cardSize !== "compact" && (p.show.records || p.show.status || p.show.fee) && (
        <div className="jb-c3">
          {p.show.records && <Records l={l} />}
          {p.show.fee && l.fee > 0 && <span className="jb-fee">{poundsWhole(l.fee)}</span>}
          {p.show.status && <Status l={l} />}
        </div>
      )}
    </article>
  );
}

/** A task drawn like a job card, for lists that mix the two (Home's Today). It only reads the task: it has none of the job
 *  card's status menu or actions, which work on jobs, so nothing on it can change the wrong record. `l` is the task read as a
 *  job (for its due date); `name` is the client or business project it is for. */
export function TaskCard({ l, name, assigned, subtasks, hours, onOpen }: { l: JobLine; name: string; assigned: string; subtasks: { done: number; total: number }; hours: string; onOpen: () => void }) {
  return (
    <article className={`jb-card jb-task${l.urgent ? " urgent" : ""}`} onClick={(e) => {
      if ((e.target as HTMLElement).closest("button, a, input, select, textarea, label")) return;
      if (window.getSelection()?.toString()) return;
      onOpen();
    }}>
      <div className="jb-c1">
        <div className="jb-who">
          <button type="button" className="jb-cn" onClick={onOpen}>{name}</button>
          <div className="jb-jl">Task · {l.title}</div>
        </div>
        {assigned ? <span className="jb-av" title={assigned} aria-label={assigned}>{initials(assigned)}</span> : null}
      </div>
      <div className="jb-c2"><DueChip l={l} />{l.urgent && <span className="jb-urgent"><Icon name="flag" size={11} />Urgent</span>}</div>
      {subtasks.total > 0 && (
        <div className="jb-stage">
          <div className="jb-stage-t"><span>Subtasks</span><span className="muted">{subtasks.done}/{subtasks.total}</span></div>
          <span className="jb-bar" role="img" aria-label={`${subtasks.done} of ${subtasks.total} subtasks done`}><i style={{ width: `${Math.max((subtasks.done / subtasks.total) * 100, 4)}%` }} /></span>
        </div>
      )}
      {(hours || l.state === "hold") && (
        <div className="jb-c3">
          {hours && <span className="jb-rec"><Icon name="clock" size={13} />{hours} estimated</span>}
          {l.state === "hold" && <span className="muted">On hold</span>}
        </div>
      )}
    </article>
  );
}

/* ---------------- the views ---------------- */

/** `defs`: the job fields, for grouping by one and showing the chosen ones. */
type ViewProps = { lines: JobLine[]; p: Prefs; today: string; onOpen: (l: JobLine) => void; inClient?: boolean; defs?: CustomDef[] };

/** `colsFrom`: every job on the page, so each row of a board split into rows shows the same columns in the same order. */
export function BoardView({ lines, p, today, onOpen, inClient, colsFrom, defs = [] }: ViewProps & { colsFrom?: JobLine[] }) {
  const mine = colsFrom ? new Set(lines.map((l) => l.key)) : undefined;
  const fields = shownFields(defs, "job", p.fields);
  const all = mine ? groupLines(colsFrom!, p.group, today, defs).map((g) => { const ls = g.lines.filter((l) => mine.has(l.key)); return { ...g, lines: ls, fee: sumFee(ls) }; }) : groupLines(lines, p.group, today, defs);
  const groups = mine && p.hideEmpty ? all.filter((g) => g.lines.length) : all;
  return (
    <div className="jb-board" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(232px, 1fr))`, ["--cols" as string]: groups.length }}>
      {groups.map((g) => (
        <section key={g.key} className={`jb-col${g.tone ? " " + g.tone : ""}`} aria-label={g.label}>
          <div className="jb-col-h"><h3>{g.label}</h3><span className="jb-cnt">{g.lines.length}</span>{p.show.fee && g.fee > 0 && <span className="jb-colv">{poundsWhole(g.fee)}</span>}</div>
          {g.lines.map((l) => <JobCard key={l.key} l={l} p={p} onOpen={onOpen} inClient={inClient} fields={fields} />)}
        </section>
      ))}
    </div>
  );
}

export function ListView({ lines, p, today, onOpen, inClient, defs = [] }: ViewProps) {
  const groups = groupLines(lines, p.group, today, defs);
  const fields = shownFields(defs, "job", p.fields);
  return (
    <div className="jb-list">
      {groups.map((g) => (
        <section key={g.key} className="jb-lgroup">
          {p.group !== "none" && <div className={`jb-gh${g.tone ? " " + g.tone : ""}`}><h3>{g.label}</h3><span className="muted">{g.lines.length} {g.lines.length === 1 ? "job" : "jobs"}{g.fee > 0 ? ` · ${poundsWhole(g.fee)}` : ""}</span></div>}
          <div className="jb-tw">
            <table className="jb-t">
              <thead><tr>
                <th scope="col">{inClient ? "Job" : "Client and job"}</th><th scope="col">Next deadline</th>
                {p.show.stage && <th scope="col">Stage</th>}{p.show.records && <th scope="col">Records</th>}{p.show.status && <th scope="col">Status</th>}
                {p.show.team && <th scope="col">Who</th>}{p.show.fee && <th scope="col" className="num">Fee</th>}{fields.map((d) => <th key={d.key} scope="col" className={NUM_TYPES.includes(d.type) ? "num" : ""}>{d.label}</th>)}<th scope="col"><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody>
                {g.lines.map((l) => (
                  <tr key={l.key}>
                    <th scope="row"><button type="button" className="jb-cn" onClick={() => onOpen(l)}>{head(l, inClient).main}</button>{head(l, inClient).sub && <span className="jb-jl">{head(l, inClient).sub}</span>}</th>
                    <td><DueChip l={l} />{l.urgent && <span className="jb-urgent"><Icon name="flag" size={11} />Urgent</span>}</td>
                    {p.show.stage && <td className="jb-stage-cell"><Stage l={l} /></td>}
                    {p.show.records && <td><Records l={l} /></td>}
                    {p.show.status && <td><Status l={l} /></td>}
                    {p.show.team && <td><Who l={l} /></td>}
                    {p.show.fee && <td className="num">{l.fee ? poundsWhole(l.fee) : ""}</td>}
                    {fields.map((d) => <td key={d.key} className={NUM_TYPES.includes(d.type) ? "num" : ""}>{displayValue(d, l.custom[d.key] || "")}</td>)}
                    <td className="jb-act"><More l={l} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

/** The list with compact rows: every column on one line per job (once a separate Table view). */
function CompactList({ lines, p, today, onOpen, defs = [] }: ViewProps) {
  const groups = groupLines(lines, p.group, today, defs);
  const fields = shownFields(defs, "job", p.fields);
  const d = (iso: string) => (iso ? fmtDate(iso) : "");
  return (
    <div className="jb-list">
      {groups.map((g) => (
        <section key={g.key} className="jb-lgroup">
          {p.group !== "none" && <div className={`jb-gh${g.tone ? " " + g.tone : ""}`}><h3>{g.label}</h3><span className="muted">{g.lines.length} {g.lines.length === 1 ? "job" : "jobs"}{g.fee > 0 ? ` · ${poundsWhole(g.fee)}` : ""}</span></div>}
          <div className="jb-tw">
            <table className="jb-t jb-tt">
              <thead><tr>
                <th scope="col">Client</th><th scope="col">Job type</th><th scope="col">Period end</th><th scope="col">Next deadline</th><th scope="col">Internal</th><th scope="col">Statutory</th>
                {p.show.stage && <><th scope="col">Stage</th><th scope="col">Last done</th></>}{p.show.records && <th scope="col">Records</th>}{p.show.status && <th scope="col">Status</th>}
                {p.show.team && <><th scope="col">Who</th><th scope="col">Owner</th></>}<th scope="col" className="num">Fee</th>{fields.map((d) => <th key={d.key} scope="col" className={NUM_TYPES.includes(d.type) ? "num" : ""}>{d.label}</th>)}<th scope="col"><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody>
                {g.lines.map((l) => (
                  <tr key={l.key}>
                    <th scope="row"><button type="button" className="jb-cn" onClick={() => onOpen(l)}>{l.client}</button></th>
                    <td>{l.type}</td><td>{d(l.periodEnd)}</td><td><DueChip l={l} />{l.urgent && <span className="jb-urgent"><Icon name="flag" size={11} />Urgent</span>}</td>
                    <td className={l.dateKind === "Internal" && l.state === "overdue" ? "jb-late" : ""}>{d(l.internal)}</td>
                    <td className={l.dateKind !== "Internal" && l.state === "overdue" ? "jb-late" : ""}>{d(l.deadline)}</td>
                    {p.show.stage && <><td className="jb-stage-cell"><Stage l={l} slim /></td><td>{l.lastStage}</td></>}
                    {p.show.records && <td><Records l={l} /></td>}
                    {p.show.status && <td><Status l={l} /></td>}
                    {p.show.team && <><td>{l.doer || <span className="muted">Not assigned</span>}</td><td>{l.owner}</td></>}
                    <td className="num">{l.fee ? poundsWhole(l.fee) : ""}</td>
                    {fields.map((d) => <td key={d.key} className={NUM_TYPES.includes(d.type) ? "num" : ""}>{displayValue(d, l.custom[d.key] || "")}</td>)}
                    <td className="jb-act"><More l={l} /></td>
                  </tr>
                ))}
              </tbody>
              {groups.length === 1 && <tfoot><tr><th scope="row">{g.lines.length} jobs</th><td colSpan={5 + (p.show.stage ? 2 : 0) + (p.show.records ? 1 : 0) + (p.show.status ? 1 : 0) + (p.show.team ? 2 : 0)} /><td className="num">{poundsWhole(g.fee)}</td><td /></tr></tfoot>}
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

function WorkloadView({ lines, today, weekHours, onOpen }: { lines: JobLine[]; today: string; weekHours: number; onOpen: (l: JobLine) => void }) {
  const { columns, rows, undated } = workload(lines, today, 6, () => weekHours);
  const thisWeek = mondayOf(today);
  // late work still has to be done, so it counts towards this week
  const nowHours = (r: (typeof rows)[number]) => Math.round((r.cells[0].hours + r.cells[1].hours) * 10) / 10;
  const over = rows.filter((r) => nowHours(r) > r.cells[1].capacity && r.person !== "Not assigned");
  return (
    <>
      {over.length > 0 && <div className="jb-alert" role="status"><Icon name="alert" size={16} /><span><b>{over.map((r) => r.person).join(", ")} {over.length === 1 ? "has" : "have"} more booked this week than {weekHours} hours.</b> Open a job to move it to someone else.</span></div>}
      <div className="jb-tw">
        <table className="jb-t jb-wl">
          <thead><tr><th scope="col">Person</th>{columns.map((c) => <th key={c.key} scope="col" aria-current={c.monday === thisWeek ? "date" : undefined}>{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.person}>
                <th scope="row"><span className="jb-pers">{r.person !== "Not assigned" ? <span className="jb-av">{initials(r.person)}</span> : null}<b>{r.person}</b></span></th>
                {r.cells.map((c, i) => {
                  const hrs = i === 1 ? nowHours(r) : c.hours;
                  const pc = c.capacity ? Math.min(100, Math.round((hrs / c.capacity) * 100)) : 0;
                  const lvl = hrs > c.capacity ? "over" : pc >= 75 ? "mid" : "";
                  return (
                    <td key={columns[i].key}>
                      <div className="jb-wcell">
                        {i === 0 ? (c.hours > 0 && <div className="jb-hrs over">{c.hours}h late</div>) : <div className={`jb-hrs${lvl === "over" ? " over" : ""}`}>{hrs}h of {c.capacity}h{i === 1 && r.cells[0].hours > 0 ? " (with late work)" : ""}</div>}
                        {i > 0 && <span className={`jb-hb ${lvl}`} role="img" aria-label={`${pc}% booked`}><i style={{ width: `${pc}%` }} /></span>}
                        {c.lines.map((l) => <button key={l.key} type="button" className={`jb-ev ${l.state}`} title={`${l.client} · ${l.type} · ${l.hours}h`} onClick={() => onOpen(l)}>{l.client} · {l.type}</button>)}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted jb-note">Hours come from each job's estimate; a week holds {weekHours} hours, from the working hours in Settings. Jobs on hold{undated ? `, and ${undated} with no date,` : ""} aren't shown.</p>
    </>
  );
}

function NewJob() {
  const { data } = useData();
  const { open } = useEditor();
  const [asking, setAsking] = useState(false);
  const [client, setClient] = useState("");
  const clients = useMemo(() => data.clients.filter((c) => c.Status !== "Archived" && c.Archived !== true).sort((a, b) => String(a.Title).localeCompare(String(b.Title))), [data.clients]);
  if (!asking) return <button type="button" className="btn primary" onClick={() => setAsking(true)}><Icon name="plus" size={16} /> New job</button>;
  return (
    <form className="jb-new" onSubmit={(e) => { e.preventDefault(); if (client) { open({ kind: "newJob", clientKey: client }); setAsking(false); setClient(""); } }}>
      <label className="sr-only" htmlFor="jb-new-client">Client for the new job</label>
      <select id="jb-new-client" className="input" value={client} onChange={(e) => setClient(e.target.value)} autoFocus>
        <option value="">Choose a client…</option>
        {clients.map((c) => <option key={String(c.Key)} value={String(c.Key)}>{String(c.Title)}</option>)}
      </select>
      <button type="submit" className="btn primary" disabled={!client}>Next</button>
      <button type="button" className="btn" onClick={() => setAsking(false)}>Cancel</button>
    </form>
  );
}
