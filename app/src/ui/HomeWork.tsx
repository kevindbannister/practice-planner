// The Home work tiles: one tile for all the work in view and one for each type of work, with the jobs counted by how close they are
// (overdue, due very soon, due soon, OK, on hold). The chart button on a tile opens the breakdown, where the number of days can be
// changed for that tile. A switch picks whose work is counted: for a partner everyone's or their own, for a manager the jobs they own
// or their own work, for everyone else the work assigned to them. See lib/jobBands.ts for the rules.
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Row } from "../lib/schema";
import { daysBetween, fmtDate, todayIso } from "../lib/domain";
import { stageAt } from "../lib/waiting";
import { svcClass } from "../lib/serviceColour";
import { GROUP_NAME, workGroupOf } from "../lib/invoicing";
import { BANDS, BAND_LABEL, Band, Counts, DEFAULT_WINDOW, SCOPE_LABEL, START_KEY, Scope, StartRule, WorkGroup, accessFor, bandLink, bandsOf, bandsShown, emptyCounts, inScope, jobsForBand, nextOn, readStartRules, startRuleFor, tally } from "../lib/jobBands";
import { SECTION_WIDGETS, SectionWidget, StageView, countLevel, dueText, progressLevel, stageLink, stageView } from "../lib/stageView";
import { useHomeWidgets } from "./homeWidgetStore";
import { Icon } from "./bits";
import { readSetting, useData, useIndex } from "./data";
import { useStaff } from "./staffKit";

/** How Work by type is drawn, chosen in the profile menu and remembered on this device. */
export type WorkView = "table" | "cards" | "bars" | "summary";
export const WORK_VIEWS: [WorkView, string][] = [["table", "Table"], ["cards", "Cards"], ["bars", "Bars"], ["summary", "Summary"]];
const VIEW_KEY = "pp.home.view";
const readView = (): WorkView => { try { const v = localStorage.getItem(VIEW_KEY); return WORK_VIEWS.some(([k]) => k === v) ? (v as WorkView) : "table"; } catch { return "table"; } };
export function useWorkView(): [WorkView, (v: WorkView) => void] {
  const [v, setV] = useState<WorkView>(readView);
  useEffect(() => {
    const f = () => setV(readView());
    window.addEventListener("pp-work-view", f);
    return () => window.removeEventListener("pp-work-view", f);
  }, []);
  return [v, (n) => { try { localStorage.setItem(VIEW_KEY, n); } catch { /* this visit only */ } setV(n); window.dispatchEvent(new Event("pp-work-view")); }];
}

const STORE = "pp.home.work.v1";
/** `until`: every tile counts work due up to this date (set by the 31 December and 31 January buttons) instead of its own days. */
/** `holds`: count jobs on hold (in their own band). Off unless turned on. */
/** `hide`: leave out the types with nothing to do (off unless turned on). `group`: statutory deadlines, other deadlines and invoices under their own headings (on unless turned off). `order`: types with jobs
 *  to do first and types with nothing to do last (on unless turned off). */
type Saved = { scope?: Scope; holds?: boolean; group?: boolean; order?: boolean; hide?: boolean; days?: Record<string, number>; until?: string };
const read = (user: string): Saved => { try { return JSON.parse(localStorage.getItem(`${STORE}:${user}`) || "{}") as Saved; } catch { return {}; } };
const write = (user: string, s: Saved) => { try { localStorage.setItem(`${STORE}:${user}`, JSON.stringify(s)); } catch { /* this visit only */ } };

const ALL = "ALL";

/** `sections`: the other Home sections this person has added, drawn by the Home page and shown under the widgets. */
export function HomeWork({ sections }: { sections?: React.ReactNode } = {}) {
  const { data, user } = useData();
  const idx = useIndex();
  const staff = useStaff();
  const today = todayIso();
  const access = useMemo(() => accessFor(staff.cfg, user || ""), [staff.cfg, user]);
  const saved = useMemo(() => read(user || ""), [user]);
  const [scope, setScope] = useState<Scope>(saved.scope && access.scopes.includes(saved.scope) ? saved.scope : access.initial);
  const [includeHolds, setIncludeHolds] = useState(saved.holds === true);
  const [groupBy, setGroupBy] = useState(saved.group !== false);
  const [orderBy, setOrderBy] = useState(saved.order !== false);
  const [hideEmpty, setHideEmpty] = useState(saved.hide === true);
  const rules = useMemo(() => readStartRules(readSetting(data.settings, START_KEY)), [data.settings]);
  const ruleFor = (k: string): StartRule => startRuleFor(rules, k);
  const bands = bandsShown(includeHolds);
  const [days, setDays] = useState<Record<string, number>>(saved.days || {});
  const [open, setOpen] = useState<string | null>(null);
  const [view] = useWorkView();
  const [until, setUntil] = useState<string | undefined>(saved.until && saved.until >= today ? saved.until : undefined);
  const [expanded, setExpanded] = useState<string | null>(null);
  useEffect(() => { write(user || "", { scope, holds: includeHolds, group: groupBy, order: orderBy, hide: hideEmpty, days, until }); }, [user, scope, includeHolds, groupBy, orderBy, hideEmpty, days, until]);
  // a role change (someone made a manager, say) can take away a view that was saved
  useEffect(() => { if (!access.scopes.includes(scope)) setScope(access.initial); }, [access, scope]);

  const stagesFor = (k: string): Row[] => idx.stagesByService.get(k) || [];
  const jobs = useMemo(
    () => idx.openJobs.filter((j) => inScope(scope, user || "", j, idx.clientByKey.get(String(j.ClientKey || "")), stagesFor(String(j.ServiceKey || "")), data.clientStages)),
    [idx, scope, user, data.clientStages], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const types = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const j of jobs) { const k = String(j.ServiceKey || ""); if (!m.has(k)) m.set(k, []); m.get(k)!.push(j); }
    return [...m.entries()].map(([key, list]) => ({ key, name: idx.serviceName.get(key) || key || "Other work", jobs: list }));
  }, [jobs, idx.serviceName]);
  const win = (k: string) => (until ? Math.max(0, daysBetween(today, until)) : days[k] ?? DEFAULT_WINDOW);
  const ahead = (k: string) => (until ? `Up to ${fmtDate(until)}` : `Next ${win(k)} days`);
  // quick ways to look ahead to a date for every tile at once: the year end, and the Self Assessment deadline
  const targets = [
    { key: "christmas", date: nextOn(today, 12, 31), icon: <TreeIcon /> },
    { key: "jan", date: nextOn(today, 1, 31), icon: <Icon name="form" size={16} /> },
  ];
  const counts = (list: Row[], k: string): Counts => tally(list, stagesFor, today, win(k), includeHolds, ruleFor);
  // the number of jobs a type has in the bands on show: "something to do" means at least one
  const shownTotal = (c: Counts) => bands.reduce((n, b) => n + c[b], 0);
  const withCounts = types.map((t) => ({ ...t, c: counts(t.jobs, t.key) }))
    .filter((t) => !hideEmpty || shownTotal(t.c) > 0)
    .sort((a, b) => (orderBy ? Number(shownTotal(b.c) > 0) - Number(shownTotal(a.c) > 0) : 0) || b.c.overdue - a.c.overdue || a.name.localeCompare(b.name));
  // statutory deadlines (filing and payment dates the law sets) first, then everything else, then invoices to raise for finished work
  const groupOf = (k: string): WorkGroup => workGroupOf(k, data.services);
  const grouped = groupBy
    ? (["statutory", "other", "invoice"] as WorkGroup[]).map((g) => [g, withCounts.filter((t) => groupOf(t.key) === g)] as const).filter(([, l]) => l.length)
    : [["all", withCounts] as const].filter(([, l]) => l.length);
  const allCounts = tally(jobs, stagesFor, today, win(ALL), includeHolds, ruleFor);
  // what the hover lists and the stage strips need: the jobs behind a number, and where each job of a type is
  const detail: WorkDetail = {
    today,
    jobsIn: (key, b) => jobsForBand({ type: key === ALL ? "" : key, band: b, days: win(key), holds: includeHolds, scope }, {
      jobs: idx.openJobs, user: user || "", today, clientOf: (k) => idx.clientByKey.get(k), stagesFor, clientStages: data.clientStages, ruleFor,
    }),
    stages: (key) => (key === ALL || !stagesFor(key).length ? null : stageView(jobs.filter((j) => String(j.ServiceKey || "") === key), stagesFor(key), today, includeHolds)),
    stageHref: (key, no) => stageLink({ type: key, stage: no, scope, holds: includeHolds }),
    clientName: (j) => String(idx.clientByKey.get(String(j.ClientKey || ""))?.Title || j.ClientName || j.Title || "Client"),
    open: expanded, setOpen: setExpanded,
  };
  // the types of work that have stages set up, for the widgets: in the order Work by type shows them, then the rest by name
  const stageTypes = useMemo(() => {
    const shown = withCounts.map((t) => t.key);
    const rest = [...idx.stagesByService.keys()].filter((k) => !shown.includes(k)).sort((a, b) => (idx.serviceName.get(a) || a).localeCompare(idx.serviceName.get(b) || b));
    return [...shown, ...rest].filter((k) => stagesFor(k).length).map((k) => ({ key: k, name: idx.serviceName.get(k) || k }));
  }, [withCounts.map((t) => t.key).join("|"), idx]); // eslint-disable-line react-hooks/exhaustive-deps
  const label = SCOPE_LABEL[scope === "everyone" ? "everyone" : scope];
  const allName = scope === "everyone" ? "All work" : label;

  return (
    <section className="hw" aria-labelledby="hw-h">
      <div className="hw-bar-head">
        <h2 id="hw-h">Work by type</h2>
        <span className="hw-tools">
        {targets.map((t) => {
          const on = until === t.date;
          return (
            <button key={t.key} type="button" className={`hw-target${on ? " on" : ""}`} aria-pressed={on} onClick={() => setUntil(on ? undefined : t.date)}
              aria-label={`Count work due up to ${fmtDate(t.date)} on every tile`}
              title={on ? `Every tile counts work due up to ${fmtDate(t.date)}. Click again to go back to each tile's own days.` : `Count work due up to ${fmtDate(t.date)} on every tile`}>
              {t.icon}
            </button>
          );
        })}
        <WorkSettings holds={includeHolds} onHolds={setIncludeHolds} group={groupBy} onGroup={setGroupBy} order={orderBy} onOrder={setOrderBy} hide={hideEmpty} onHide={setHideEmpty} />
        {access.scopes.length > 1 ? (
          <span className="seg" role="group" aria-label="Whose work to show">
            {access.scopes.map((s) => <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)}>{SCOPE_LABEL[s]}</button>)}
          </span>
        ) : <span className="muted" style={{ fontSize: 13 }}>Showing {label.toLowerCase()}</span>}
        </span>
      </div>
      {until && view === "table" && <p className="hw-until-note">Every type is counting work due up to {fmtDate(until)}. Click the button again to go back to each type's own days.</p>}
      <WorkDetailContext.Provider value={detail}>
      {jobs.length === 0 ? (
        <p className="muted hw-empty">
          {scope === "mine" ? "No work is assigned to you yet. Whoever does each stage is set on the client's Work tab." : scope === "jobs" ? "No jobs are yours yet. A job's owner is set on the job, or comes from the client's manager." : "No open work."}
        </p>
      ) : (
        <WorkDisplay view={view} bands={bands} items={[
          { key: ALL, name: allName, total: true, c: allCounts, days: win(ALL), ahead: ahead(ALL), onOpen: () => setOpen(ALL), link: (b: Band) => bandLink({ type: "", band: b, days: win(ALL), holds: includeHolds, scope }) },
          ...grouped.flatMap(([g, list]) => [
            ...(g === "all" ? [] : [{ heading: true, key: `@${g}`, name: GROUP_NAME[g as WorkGroup], c: emptyCounts(), days: 0, ahead: "", onOpen: (): void => undefined } as Item]),
            ...list.map((t) => ({ key: t.key, name: t.name, serviceKey: t.key, c: t.c, days: win(t.key), ahead: ahead(t.key), onOpen: () => setOpen(t.key), link: (b: Band) => bandLink({ type: t.key, band: b, days: win(t.key), holds: includeHolds, scope }) })),
          ]),
        ]} />
      )}
      <Widgets user={user || ""} services={stageTypes} sections={sections} />
      </WorkDetailContext.Provider>
      {open && (
        <Breakdown
          title={open === ALL ? `Breakdown by job type: ${allName.toLowerCase()}` : `Breakdown: ${idx.serviceName.get(open) || open}`}
          days={win(open)} until={until} onDays={(n) => { setUntil(undefined); setDays({ ...days, [open]: n }); }}
          includeHolds={includeHolds} onIncludeHolds={setIncludeHolds} bands={bands}
          rows={open === ALL
            ? types.map((t) => ({ label: t.name, c: tally(t.jobs, stagesFor, today, win(ALL), includeHolds, ruleFor) })).sort((x, y) => y.c.overdue - x.c.overdue || x.label.localeCompare(y.label))
            : stageRows(types.find((t) => t.key === open)?.jobs || [], stagesFor(open), today, win(open), includeHolds, ruleFor(open))}
          total={open === ALL ? allCounts : counts(types.find((t) => t.key === open)?.jobs || [], open)}
          rowHeading={open === ALL ? "Service" : "Stage"}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

/* ---------- widgets a person adds under Work by type ---------- */

/** The widgets this person has added: Stage progress (one bar per type of work they choose) and a stage card for each type of work
 *  they pick. Kept for each person on this browser, like the rest of Work by type's settings. */
function Widgets({ user, services, sections }: { user: string; services: { key: string; name: string }[]; sections?: React.ReactNode }) {
  const d = useContext(WorkDetailContext);
  const [w, save] = useHomeWidgets(user);
  const [adding, setAdding] = useState(false);
  const [choosing, setChoosing] = useState(false);
  if (!d) return null;
  const known = new Set(services.map((s) => s.key));
  const nameOf = (k: string) => services.find((s) => s.key === k)?.name || k;
  const bars = w.bars.services.filter((k) => known.has(k));
  const cards = w.cards.filter((k) => known.has(k));
  const cardChoices = services.filter((s) => !cards.includes(s.key));
  const nothing = !w.bars.on && !cards.length && !w.sections.length;
  const sectionChoices = SECTION_WIDGETS.filter(([k]) => !w.sections.includes(k));
  // added sections keep the page's own order, whatever order they were added in
  const addSection = (k: SectionWidget) => save({ ...w, sections: SECTION_WIDGETS.map(([x]) => x).filter((x) => x === k || w.sections.includes(x)) });
  const toggleBar = (k: string) => save({ ...w, bars: { ...w.bars, services: bars.includes(k) ? bars.filter((x) => x !== k) : services.map((s) => s.key).filter((x) => x === k || bars.includes(x)) } });
  return (
    <section className="hw-widgets" aria-labelledby="hw-wid-h">
      <div className="hw-wid-head">
        <div>
          <h2 id="hw-wid-h">Your widgets</h2>
          <p className="muted">{nothing ? "Add a widget to see where each job is, stage by stage." : "Added by you, on this browser. Remove one with its ×."}</p>
        </div>
        <button type="button" className="btn small" aria-expanded={adding} aria-label={adding ? "Close the widget list" : "Add a widget"} onClick={() => setAdding(!adding)}>{adding ? "Close" : <><Icon name="plus" size={14} /> Add a widget</>}</button>
      </div>
      {adding && (
        <div className="hw-wid-add" role="group" aria-label="Add a widget">
          <div>
            <h3>Stage progress</h3>
            <p className="muted">One bar for each type of work, split by stage. You choose which types it shows.</p>
            {w.bars.on
              ? <p className="muted"><em>Already on the page</em></p>
              : <button type="button" className="btn small" onClick={() => { save({ ...w, bars: { on: true, services: bars.length ? bars : services.slice(0, 4).map((s) => s.key) } }); setAdding(false); }}>Add Stage progress</button>}
          </div>
          <div>
            <h3>Stages for a type of work</h3>
            <p className="muted">A card listing every stage of one type of work, with the number of jobs at each. Add one for each type you want.</p>
            {cardChoices.length
              ? <span className="hw-picks">{cardChoices.map((s) => <button key={s.key} type="button" className="hw-pick" onClick={() => save({ ...w, cards: [...cards, s.key] })}><span className={`hw-mark ${svcClass(s.key)}`} aria-hidden="true" />{s.name}</button>)}</span>
              : <p className="muted"><em>{services.length ? "Every type of work has a card." : "No type of work has stages set up yet."}</em></p>}
          </div>
          <div className="hw-wid-more">
            <h3>More for Home</h3>
            {sectionChoices.length
              ? <ul className="hw-wid-list">{sectionChoices.map(([k, label, hint]) => (
                  <li key={k}><span><strong>{label}</strong><span className="muted">{hint}</span></span><button type="button" className="btn small" aria-label={`Add ${label}`} onClick={() => addSection(k)}><Icon name="plus" size={14} /> Add</button></li>
                ))}</ul>
              : <p className="muted"><em>All of these are on the page.</em></p>}
          </div>
        </div>
      )}
      {w.bars.on && (
        <div className="hw-board hw-wid">
          <div className="hw-wid-top">
            <h3>Stage progress</h3>
            <span className="row-wrap" style={{ gap: 6 }}>
              <button type="button" className="btn small" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>{choosing ? "Done" : `Choose types of work · ${bars.length} of ${services.length}`}</button>
              <button type="button" className="iconbtn small" aria-label="Remove Stage progress" title="Remove" onClick={() => { save({ ...w, bars: { ...w.bars, on: false } }); setChoosing(false); }}><Icon name="close" size={14} /></button>
            </span>
          </div>
          {choosing && (
            <span className="hw-picks" role="group" aria-label="Types of work to show">
              {services.map((s) => <button key={s.key} type="button" className="hw-pick" aria-pressed={bars.includes(s.key)} onClick={() => toggleBar(s.key)}><span className={`hw-mark ${svcClass(s.key)}`} aria-hidden="true" />{s.name}</button>)}
            </span>
          )}
          {bars.length ? bars.map((k) => <ProgressRow key={k} serviceKey={k} name={nameOf(k)} view={d.stages(k)} />) : <p className="muted hw-strip-note">No types of work chosen. Use Choose types of work to pick some.</p>}
          <ul className="hw-wid-key" aria-label="Key">
            <li><i className="hw-psw" aria-hidden="true" />Darker is further through</li>
            <li><i className="hw-psw wait" aria-hidden="true" />With the client</li>
            <li><i className="hw-psw late" aria-hidden="true" />A job past its deadline</li>
          </ul>
        </div>
      )}
      {cards.length > 0 && (
        <div className="hw-cards">
          {cards.map((k) => <StageCard key={k} serviceKey={k} name={nameOf(k)} view={d.stages(k)} onRemove={() => save({ ...w, cards: cards.filter((x) => x !== k) })} />)}
        </div>
      )}
      {sections}
    </section>
  );
}

/** One type of work as a bar split into its stages, each piece as wide as the number of jobs at it. */
function ProgressRow({ serviceKey, name, view }: { serviceKey: string; name: string; view: StageView | null }) {
  const d = useContext(WorkDetailContext)!;
  const cells = view?.cells.filter((c) => c.jobs.length) || [];
  const late = cells.reduce((n, c) => n + c.late, 0);
  const wait = cells.filter((c) => c.wait).reduce((n, c) => n + c.jobs.length, 0);
  const of = view?.cells.length || 1;
  return (
    <div className="hw-prow">
      <span className="hw-prow-name"><span className={`hw-mark ${svcClass(serviceKey)}`} aria-hidden="true" />{name}</span>
      <span className="hw-pbar">
        {cells.length ? cells.map((c, i) => {
          const at = view!.cells.indexOf(c);
          return (
            <span key={c.no} className="hw-pseg-wrap" style={{ flexGrow: c.jobs.length }}>
              <HoverJobs title={`${c.no}. ${c.title}${c.wait ? " · with the client" : ""} · ${c.jobs.length}`} jobs={() => c.jobs} href={d.stageHref(serviceKey, c.no)} side={i < cells.length / 2 ? "left" : "right"} wait={c.wait}>
                <a className={`hw-pseg pl${progressLevel(at, of)}${c.late ? " late" : c.wait ? " wait" : ""}`} href={d.stageHref(serviceKey, c.no)}
                  aria-label={`${name}, stage ${c.no}, ${c.title}: ${c.jobs.length}${c.wait ? ", with the client" : ""}${c.late ? `, ${c.late} late` : ""}. Show these jobs`}>{c.jobs.length}</a>
              </HoverJobs>
            </span>
          );
        }) : <span className="muted hw-bar-none">No open jobs</span>}
      </span>
      <span className="hw-prow-sum">{view?.total || 0} open{late ? ` · ${late} late` : ""}{wait ? ` · ${wait} with client` : ""}</span>
    </div>
  );
}

/** Every stage of one type of work, numbered, with the number of jobs at each. */
function StageCard({ serviceKey, name, view, onRemove }: { serviceKey: string; name: string; view: StageView | null; onRemove: () => void }) {
  const d = useContext(WorkDetailContext)!;
  const late = view?.cells.reduce((n, c) => n + c.late, 0) || 0;
  const wait = view?.cells.filter((c) => c.wait).reduce((n, c) => n + c.jobs.length, 0) || 0;
  return (
    <article className="hw-board hw-scard" aria-label={`Stages for ${name}`}>
      <div className="hw-scard-head">
        <span className={`hw-mark ${svcClass(serviceKey)}`} aria-hidden="true" />
        <h3>{name}</h3>
        <strong className="hw-scard-n" title="Open jobs">{view?.total || 0}</strong>
        <button type="button" className="iconbtn small" aria-label={`Remove the ${name} card`} title="Remove" onClick={onRemove}><Icon name="close" size={14} /></button>
      </div>
      {(late > 0 || wait > 0) && <p className="muted hw-scard-sub">{[late ? `${late} late` : "", wait ? `${wait} with the client` : ""].filter(Boolean).join(" · ")}</p>}
      <ol className="hw-slist">
        {(view?.cells || []).map((c, i, all) => (
          <li key={c.no} className={c.jobs.length ? "on" : ""}>
            <span className="hw-sno">{c.no}</span>
            <span className="hw-sname">{c.title}</span>
            {c.late ? <i className="hw-flag late" title={`${c.late} late`} aria-hidden="true" /> : c.wait && c.jobs.length ? <i className="hw-flag wait" title="With the client" aria-hidden="true" /> : null}
            {c.jobs.length
              ? <HoverJobs title={`${c.no}. ${c.title} · ${c.jobs.length}`} jobs={() => c.jobs} href={d.stageHref(serviceKey, c.no)} side={i < all.length / 2 ? "left" : "right"} wait={c.wait}>
                  <a className={`hw-scount${c.late ? " late" : ""}`} href={d.stageHref(serviceKey, c.no)} aria-label={`${c.title}: ${c.jobs.length}${c.late ? `, ${c.late} late` : ""}. Show these jobs`}>{c.jobs.length}</a>
                </HoverJobs>
              : <span className="hw-scount none" aria-label={`${c.title}: none`}>–</span>}
          </li>
        ))}
      </ol>
      {view && view.other.length > 0 && <p className="muted hw-scard-sub">{view.other.length} at a stage no longer set up</p>}
      {!view?.total && <p className="muted hw-scard-sub">No open jobs.</p>}
    </article>
  );
}

/** A service's jobs counted stage by stage, so each stage's own days show. Jobs at a stage that has gone count as "Other". */
function stageRows(jobs: Row[], stages: Row[], today: string, windowDays: number, includeHolds: boolean, rule: StartRule): { label: string; c: Counts }[] {
  const ordered = [...stages].sort((a, b) => Number(a.StageNo) - Number(b.StageNo));
  const rows = ordered.map((s) => ({ no: Number(s.StageNo), label: `${s.StageNo}. ${s.Title}`, c: emptyCounts() }));
  const other = { no: -1, label: "Other", c: emptyCounts() };
  for (const j of jobs) {
    const no = Number(j.StageNo || 1);
    const row = rows.find((r) => r.no === no) || other;
    for (const b of bandsOf(j, stageAt(ordered, no), today, windowDays, includeHolds, rule)) row.c[b] += 1;
  }
  return [...rows, ...(BANDS.some((b) => other.c[b]) ? [other] : [])].map(({ label, c }) => ({ label, c }));
}

/** `slot` sets the colour directly (the Appearance preview shows a colour before it is saved). */
/** `heading`: a group name (Statutory deadlines, Other deadlines) drawn above the types in it; it has no counts of its own. */
export type Item = { heading?: boolean; key: string; name: string; serviceKey?: string; slot?: number; link?: (b: Band) => string; total?: boolean; c: Counts; days: number; ahead: string; onOpen: () => void };

export function WorkDisplay({ view, items, bands = BANDS }: { view: WorkView; items: Item[]; bands?: Band[] }) {
  if (view === "cards") return <div className="hw-tiles">{items.map(({ key, heading, ...rest }) => heading ? <h3 key={key} className="hw-group-h">{rest.name}</h3> : <Tile key={key} {...rest} bands={bands} />)}</div>;
  if (view === "bars") return <BarsView items={items} bands={bands} />;
  if (view === "summary") return <SummaryView items={items} bands={bands} />;
  const totalOf = (c: Counts) => bands.reduce((n, b) => n + c[b], 0);
  const max = Math.max(1, ...items.filter((i) => !i.total && !i.heading).map((i) => totalOf(i.c)));
  return (
    <div className="hw-board">
      <table className="hw-grid hw-grid2">
        <caption className="sr-only">Open jobs by type of work and how close their deadlines are</caption>
        <thead>
          <tr>
            <th scope="col">Type of work</th>
            <th scope="col" className="mixcol"><span className="sr-only">Mix</span></th>
            {bands.map((b) => <th key={b} scope="col" className="num"><span className="hw-h"><i className={`hw-sw ${b}`} aria-hidden="true" />{BAND_LABEL[b]}</span></th>)}
            <th scope="col" className="ahead">Looking ahead</th>
          </tr>
        </thead>
        <tbody>{items.map(({ key, heading, ...rest }) => heading
          ? <tr key={key} className="hw-group-row"><th scope="colgroup" colSpan={bands.length + 3}>{rest.name}</th></tr>
          : <Line key={key} itemKey={key} {...rest} bands={bands} width={rest.total ? 1 : totalOf(rest.c) / max} />)}</tbody>
      </table>
    </div>
  );
}

/** What the table needs to list the jobs behind a number and to open a type into its stages. Home provides it; the preview of
 *  the layout in Settings doesn't, so there the numbers and names are plain. */
export type WorkDetail = {
  today: string; jobsIn: (key: string, b: Band) => Row[]; stages: (key: string) => StageView | null; stageHref: (key: string, no: number) => string;
  clientName: (job: Row) => string; open: string | null; setOpen: (key: string | null) => void;
};
const WorkDetailContext = createContext<WorkDetail | null>(null);

/** A list that opens over the page while the pointer is on its trigger (or the trigger has focus): the first five jobs and a
 *  link to all of them. The list is only worked out when it opens. */
function HoverJobs({ title, jobs, href, side = "right", wait, children }: { title: string; jobs: () => Row[]; href?: string; side?: "left" | "right"; wait?: boolean; children: React.ReactNode }) {
  const d = useContext(WorkDetailContext);
  const [open, setOpen] = useState(false);
  const list = open && d ? jobs() : [];
  return (
    <span className="hw-hl" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onFocus={() => setOpen(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      {children}
      {open && d && list.length > 0 && (
        <span className={`hw-pop ${side}`} role="group" aria-label={title}>
          <span className="hw-pop-h">{title}</span>
          {list.slice(0, 5).map((j) => {
            const due = dueText(j, d.today);
            return (
              <a key={String(j.Key)} className="hw-pop-row" href={`#/clients/${encodeURIComponent(String(j.ClientKey || ""))}/work`}>
                <span className="hw-pop-name">{d.clientName(j)}</span>
                <span className={`hw-pop-when${due.late ? " late" : wait ? " wait" : ""}`}>{due.text}</span>
              </a>
            );
          })}
          {href && <a className="hw-pop-more" href={href}>{list.length > 5 ? `Show all ${list.length}` : "Open as a list"}</a>}
        </span>
      )}
    </span>
  );
}

/** Where each job of a type of work is: a block for every stage with the number of jobs at it, darker for more, a red dot where
 *  one is past its deadline and an amber one where the work is with the client. Point at a block for the clients. */
export function StageStrip({ serviceKey, name, view }: { serviceKey: string; name: string; view: StageView }) {
  const d = useContext(WorkDetailContext);
  const n = view.cells.length;
  const max = Math.max(1, ...view.cells.map((c) => c.jobs.length));
  return (
    <div className="hw-strip-box">
      <div className="hw-strip" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {view.cells.map((c, i) => {
          const lv = countLevel(c.jobs.length, max);
          const label = `${name}, stage ${c.no}, ${c.title}: ${c.jobs.length} job${c.jobs.length === 1 ? "" : "s"}${c.wait ? ", with the client" : ""}${c.late ? `, ${c.late} late` : ""}`;
          const block = c.jobs.length && d
            ? <a className={`hw-blk lv${lv}`} href={d.stageHref(serviceKey, c.no)} aria-label={`${label}. Show these jobs`}>{c.jobs.length}{c.late ? <i className="hw-flag late" aria-hidden="true" /> : c.wait ? <i className="hw-flag wait" aria-hidden="true" /> : null}</a>
            : <span className="hw-blk empty" aria-label={label} />;
          return (
            <span key={c.no} className="hw-stage">
              {c.jobs.length ? <HoverJobs title={`${c.no}. ${c.title}${c.wait ? " · with the client" : ""} · ${c.jobs.length}`} jobs={() => c.jobs} href={d?.stageHref(serviceKey, c.no)} side={i < n / 2 ? "left" : "right"} wait={c.wait}>{block}</HoverJobs> : block}
              <span className={`hw-stage-name${c.wait ? " wait" : ""}`} title={`${c.no}. ${c.title}`}>{c.no}. {c.title}</span>
            </span>
          );
        })}
      </div>
      {view.other.length > 0 && <p className="muted hw-strip-note">{view.other.length} more at a stage this type of work no longer has.</p>}
    </div>
  );
}

/** The settings gear above Work by type: a small panel of switches that change what is counted and how the types are laid out. */
function WorkSettings({ holds, onHolds, group, onGroup, order, onOrder, hide, onHide }: {
  holds: boolean; onHolds: (v: boolean) => void; group: boolean; onGroup: (v: boolean) => void; order: boolean; onOrder: (v: boolean) => void; hide: boolean; onHide: (v: boolean) => void;
}) {
  const [shown, setShown] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!shown) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setShown(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShown(false);
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); window.removeEventListener("keydown", onKey); };
  }, [shown]);
  const options: [string, boolean, (v: boolean) => void, string, string][] = [
    ["hold", holds, onHolds, "Include on hold", "Count jobs that are on hold, in their own On hold column."],
    ["group", group, onGroup, "Group by statutory and other", "Keep statutory deadlines, other deadlines and invoices under their own headings."],
    ["order", order, onOrder, "Jobs to do first", "Types with jobs to do at the top, and those with nothing to do at the bottom."],
    ["hide", hide, onHide, "Hide types with nothing to do", "Leave out any type with no jobs in the columns shown. The All work total is unchanged."],
  ];
  return (
    <span className="hw-set" ref={ref}>
      <button type="button" className={`hw-target${shown ? " on" : ""}`} aria-haspopup="true" aria-expanded={shown} aria-label="Work by type settings" title="Settings" onClick={() => setShown(!shown)}>
        <Icon name="settings" size={17} />
      </button>
      {shown && (
        <div className="hw-set-panel" role="group" aria-label="Work by type settings">
          {options.map(([k, on, set, label, hint]) => (
            <label key={k} className="hw-set-row">
              <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
              <span><strong>{label}</strong><span className="muted">{hint}</span></span>
            </label>
          ))}
        </div>
      )}
    </span>
  );
}

/** A count that opens the list of the jobs behind it (on Deadlines), when there are any and the count can link. */
function Count({ n, href, className, label, children }: { n: number; href?: string; className: string; label: string; children: React.ReactNode }) {
  return n && href
    ? <a className={`${className} hw-link`} href={href} aria-label={`${label}: ${n}. Show these jobs`} title="Show these jobs">{children}</a>
    : <span className={className} aria-label={`${label}: ${n}`}>{children}</span>;
}

const markClass = (serviceKey?: string, slot?: number) => (slot !== undefined ? `svc-${slot}` : serviceKey ? svcClass(serviceKey) : "");
const Mark = ({ total, serviceKey, slot }: { total?: boolean; serviceKey?: string; slot?: number }) =>
  total ? <span className="hw-mark total" aria-hidden="true"><Icon name="layout" size={13} /></span> : <span className={`hw-mark ${markClass(serviceKey, slot)}`} aria-hidden="true" />;

const AheadButton = ({ name, ahead, onOpen }: { name: string; ahead: string; onOpen: () => void }) => (
  <button type="button" className="hw-ahead" onClick={onOpen} aria-label={`${name}: ${ahead}. Open the breakdown`} title="Breakdown, and how far ahead to look">
    <Icon name="chart" size={14} /><span>{ahead}</span>
  </button>
);

/** Bars: each type of work as one stacked bar on a shared scale (the longest bar is the busiest type), segments in band order with
 *  the count written in each, a key above, and a tooltip on each segment. */
function BarsView({ items, bands }: { items: Item[]; bands: Band[] }) {
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const totalOf = (c: Counts) => bands.reduce((n, b) => n + c[b], 0);
  const max = Math.max(1, ...items.filter((i) => !i.total && !i.heading).map((i) => totalOf(i.c)), ...items.filter((i) => i.total).map((i) => totalOf(i.c)));
  const show = (e: React.MouseEvent | React.FocusEvent, text: string) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), o = box.current!.getBoundingClientRect();
    setTip({ x: r.left - o.left + r.width / 2, y: r.top - o.top, text });
  };
  return (
    <div className="hw-board hw-bars" ref={box} onMouseLeave={() => setTip(null)}>
      <ul className="hw-key-row" aria-label="Key">
        {bands.map((b) => <li key={b}><i className={`hw-key ${b}`} />{BAND_LABEL[b]}</li>)}
      </ul>
      {items.map((i) => {
        if (i.heading) return <h3 key={i.key} className="hw-group-h">{i.name}</h3>;
        const t = totalOf(i.c);
        return (
          <div key={i.key} className={`hw-bar-row${i.total ? " total" : ""}`}>
            <div className="hw-bar-name"><Mark total={i.total} serviceKey={i.serviceKey} slot={i.slot} /><span>{i.name}</span><span className="hw-type-sum">{t} shown</span></div>
            <div className="hw-bar-track" role="img" aria-label={`${i.name}: ${bands.map((b) => `${i.c[b]} ${BAND_LABEL[b].toLowerCase()}`).join(", ")}`}>
              <div className="hw-bar-fill" style={{ width: `${(t / max) * 100}%` }}>
                {bands.filter((b) => i.c[b]).map((b) => (
                  <a key={b} className={`hw-bseg ${b}`} style={{ flexGrow: i.c[b] }} href={i.link?.(b)} aria-label={`${i.name}, ${BAND_LABEL[b].toLowerCase()}: ${i.c[b]}. Show these jobs`}
                    onMouseEnter={(e) => show(e, `${i.name} · ${BAND_LABEL[b]}: ${i.c[b]}. Click to see them`)} onFocus={(e) => show(e, `${i.name} · ${BAND_LABEL[b]}: ${i.c[b]}`)} onBlur={() => setTip(null)}>
                    <span className="hw-bseg-n">{i.c[b]}</span>
                  </a>
                ))}
              </div>
              {t === 0 && <span className="muted hw-bar-none">Nothing in view</span>}
            </div>
            <AheadButton name={i.name} ahead={i.ahead} onOpen={i.onOpen} />
          </div>
        );
      })}
      {tip && <div className="hw-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
    </div>
  );
}

/** Summary: a plain sentence for each type of work, most pressing first, with the overdue count as a badge. */
function SummaryView({ items, bands }: { items: Item[]; bands: Band[] }) {
  const words: Record<Band, string> = { overdue: "overdue", verySoon: "due very soon", soon: "due soon", ok: "on track", notYet: "not ready yet", hold: "on hold" };
  // most pressing first within each group, the groups kept in their order under their headings
  const urgent = (a: Item, b: Item) => b.c.overdue - a.c.overdue || b.c.verySoon - a.c.verySoon || b.c.soon - a.c.soon || a.name.localeCompare(b.name);
  const order: Item[] = [];
  let run: Item[] = [];
  const flush = () => { order.push(...run.sort(urgent)); run = []; };
  for (const i of items) { if (i.total || i.heading) { flush(); order.push(i); } else run.push(i); }
  flush();
  return (
    <ul className="hw-board hw-summary">
      {order.map((i) => {
        if (i.heading) return <li key={i.key} className="hw-group-li"><h3 className="hw-group-h">{i.name}</h3></li>;
        const parts = bands.filter((b) => b !== "overdue" && i.c[b]).map((b) => <Count key={b} n={i.c[b]} href={i.link?.(b)} className="hw-say-part" label={`${i.name}, ${words[b]}`}>{i.c[b]} {words[b]}</Count>);
        return (
          <li key={i.key} className={i.total ? "total" : ""}>
            {i.c.overdue && i.link
              ? <a className="hw-badge late" href={i.link("overdue")} aria-label={`${i.name}: ${i.c.overdue} overdue. Show these jobs`} title="Show these jobs">{i.c.overdue}</a>
              : <span className={`hw-badge${i.c.overdue ? " late" : " clear"}`} aria-hidden="true">{i.c.overdue ? i.c.overdue : <Icon name="check" size={16} />}</span>}
            <span className="hw-say">
              <span className="hw-say-name"><Mark total={i.total} serviceKey={i.serviceKey} slot={i.slot} />{i.name}</span>
              <span className="hw-say-text">
                {i.c.overdue ? <strong className="late"><Count n={i.c.overdue} href={i.link?.("overdue")} className="hw-say-part" label={`${i.name}, overdue`}>{i.c.overdue} overdue</Count></strong> : <strong>Nothing overdue</strong>}
                {parts.length ? <>{" · "}{parts.flatMap((x, n) => (n ? [", ", x] : [x]))}</> : " · nothing else coming up"}
              </span>
            </span>
            <AheadButton name={i.name} ahead={i.ahead} onOpen={i.onOpen} />
          </li>
        );
      })}
    </ul>
  );
}

/** One type of work as a row: a bar whose length is how much work it has (split by band), its count in each band (coloured only
 *  for overdue and due very soon; point at one for the first five jobs), and the look-ahead, which opens the breakdown. On Home
 *  the name opens the row into its stages. */
function Line({ itemKey, name, serviceKey, slot, total, c, ahead: aheadLabel, onOpen, bands, link, width }: { itemKey: string; name: string; serviceKey?: string; slot?: number; total?: boolean; c: Counts; ahead: string; onOpen: () => void; bands: Band[]; link?: (b: Band) => string; width: number }) {
  const d = useContext(WorkDetailContext);
  const sum = bands.reduce((n, b) => n + c[b], 0);
  const canOpen = !!d && !total && !!serviceKey;
  const isOpen = canOpen && d!.open === itemKey;
  const view = isOpen ? d!.stages(itemKey) : null;
  const nameBits = (
    <>
      {total ? <span className="hw-mark total" aria-hidden="true"><Icon name="layout" size={13} /></span> : <span className={`hw-mark ${markClass(serviceKey, slot)}`} aria-hidden="true" />}
      <span className="hw-type-name">{name}</span>
      <span className="hw-type-sum" title="Jobs counted in the bands for this look-ahead">{sum}</span>
    </>
  );
  return (
    <>
      <tr className={`hw-row${total ? " total" : ""}${isOpen ? " open" : ""}`}>
        <th scope="row">
          {canOpen
            ? <button type="button" className="hw-type hw-open" aria-expanded={isOpen} onClick={() => d!.setOpen(isOpen ? null : itemKey)} title={isOpen ? "Close the stages" : "Show where each job is, stage by stage"}>
                <span className="hw-chev" aria-hidden="true"><Icon name={isOpen ? "down" : "right"} size={12} /></span>{nameBits}
              </button>
            : <span className={`hw-type${d && !total ? " hw-type-pad" : ""}`}>{nameBits}</span>}
        </th>
        <td className="mixcol" aria-hidden="true">
          <span className="hw-lenbar" style={{ width: `${Math.max(sum ? 3 : 0, width * 100)}%` }}>
            {bands.filter((b) => c[b]).map((b) => <span key={b} className={`hw-lseg ${b}`} style={{ flexGrow: c[b] }} />)}
          </span>
        </td>
        {bands.map((b, i) => {
          const label = `${name}, ${BAND_LABEL[b].toLowerCase()}`;
          const count = c[b]
            ? <Count n={c[b]} href={link?.(b)} className={`hw-n ${b}`} label={label}>{c[b]}</Count>
            : <span className="hw-n none" aria-label={`${label}: none`}>–</span>;
          return (
            <td key={b} className="num" data-label={BAND_LABEL[b]}>
              {c[b] && d ? <HoverJobs title={`${name} · ${BAND_LABEL[b]} · ${c[b]}`} jobs={() => d.jobsIn(itemKey, b)} href={link?.(b)} side={i < 2 ? "left" : "right"}>{count}</HoverJobs> : count}
            </td>
          );
        })}
        <td className="ahead">
          <button type="button" className="hw-ahead2" onClick={onOpen} aria-label={`${name}: ${aheadLabel}. Open the breakdown`} title="Breakdown, and how far ahead to look">{aheadLabel}</button>
        </td>
      </tr>
      {isOpen && (
        <tr className="hw-x">
          <td colSpan={bands.length + 3}>
            {view && view.total
              ? <StageStrip serviceKey={itemKey} name={name} view={view} />
              : <p className="muted hw-strip-note">{view ? "No open jobs of this type." : "This type of work has no stages set up."}</p>}
          </td>
        </tr>
      )}
    </>
  );
}

function Tile({ name, serviceKey, slot, total, c, days, onOpen, bands, link }: { name: string; serviceKey?: string; slot?: number; total?: boolean; c: Counts; days: number; onOpen: () => void; bands: Band[]; link?: (b: Band) => string }) {
  const ahead: Band[] = bands.filter((b) => b !== "overdue");
  const SHORT: Record<Band, string> = { overdue: "overdue", verySoon: "very soon", soon: "soon", ok: "OK", notYet: "not ready", hold: "on hold" };
  const sum = ahead.reduce((n, b) => n + c[b], 0);
  return (
    <article className={`hw-tile${total ? " total" : ""}${c.overdue ? " late" : ""}`}>
      <div className="hw-head">
        <a className="hw-name" href="#/plan/deadlines" title="Open the deadlines">
          {total ? <span className="hw-mark total" aria-hidden="true"><Icon name="layout" size={13} /></span> : <span className={`hw-mark ${markClass(serviceKey, slot)}`} aria-hidden="true" />}
          <span>{name}</span>
        </a>
        <button type="button" className="hw-info" onClick={onOpen} aria-label={`Breakdown of ${name}`} title="Breakdown, and how many days to look ahead"><Icon name="chart" size={16} /></button>
      </div>
      <div className="hw-main">
        <Count n={c.overdue} href={link?.("overdue")} className="hw-big" label={`${name}, overdue`}>{c.overdue}</Count>
        <span className="hw-big-label">overdue</span>
      </div>
      <div className="hw-meter" role="img" aria-label={`Next ${days} days: ${ahead.map((b) => `${c[b]} ${SHORT[b]}`).join(", ")}`}>
        {sum ? ahead.filter((b) => c[b]).map((b) => <span key={b} className={`hw-seg ${b}`} style={{ flexGrow: c[b] }} />) : <span className="hw-seg none" />}
      </div>
      <ul className="hw-legend">
        {ahead.map((b) => <li key={b} className={c[b] ? "on" : ""}><Count n={c[b]} href={link?.(b)} className="hw-legend-n" label={`${name}, ${BAND_LABEL[b].toLowerCase()}`}><i className={`hw-key ${b}`} aria-hidden="true" /><strong>{c[b]}</strong> {SHORT[b]}</Count></li>)}
      </ul>
      <span className="hw-window">Next {days} days</span>
    </article>
  );
}

function Breakdown({ title, days, until, onDays, includeHolds, onIncludeHolds, bands, rows, total, rowHeading, onClose }: {
  title: string; days: number; until?: string; onDays: (n: number) => void; includeHolds: boolean; onIncludeHolds: (v: boolean) => void; bands: Band[];
  rows: { label: string; c: Counts }[]; total: Counts; rowHeading: string; onClose: () => void;
}) {
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const jobs = (n: number) => `${n} job${n === 1 ? "" : "s"}`;
  return (
    <div className="hw-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="hw-dialog">
        <div className="row-wrap" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button type="button" className="iconbtn small" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button>
        </div>
        <div className="hw-controls">
          <label>Overdue and due in the next{" "}
            <input ref={first} className="input" type="number" min={1} max={365} value={days} aria-label="Number of days to look ahead"
              onChange={(e) => { const n = Math.floor(Number(e.target.value)); if (Number.isFinite(n) && n >= 1 && n <= 365) onDays(n); }} />{" "}days.</label>
          <label className="row-wrap" style={{ gap: 6 }}><input type="checkbox" checked={includeHolds} onChange={(e) => onIncludeHolds(e.target.checked)} /> Include jobs on hold</label>
        </div>
        {until && <p className="hw-until-note">Every tile is counting work due up to {fmtDate(until)}. Changing the days here goes back to each tile's own setting.</p>}
        <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: "center" }}>
          These settings also apply to the tile. "Due very soon" and "due soon" are set for each stage in Settings. "Not ready yet" is work that can't be started yet (its period hasn't ended, or for payroll it's too early in the month); when it can start is set for each type of work in Settings. Jobs on hold are left out unless included.
        </p>
        <div className="table-wrap">
          <table className="hw-table">
            <thead><tr><th scope="col">{rowHeading}</th>{bands.map((b) => <th key={b} scope="col">{BAND_LABEL[b]}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}><th scope="row">{r.label}</th>{bands.map((b) => <td key={b}><span className={`hw-cell ${b}${r.c[b] ? " on" : ""}`}>{r.c[b]}</span></td>)}</tr>
              ))}
            </tbody>
            <tfoot><tr><th scope="row">TOTAL</th>{bands.map((b) => <td key={b}>{jobs(total[b])}</td>)}</tr></tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}

/** A small Christmas tree, drawn like the app's other icons (the 31 December button). */
function TreeIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <path d="M8 .6l.55 1.1 1.2.18-.87.85.2 1.2L8 3.37l-1.08.56.2-1.2-.87-.85 1.2-.18z" />
      <path d="M8 3.9L5.3 7.1h1.5L4.3 10.2h1.7L3.3 13.3h9.4L10 10.2h1.7L9.2 7.1h1.5z" />
      <rect x="7.1" y="13.3" width="1.8" height="2.1" rx=".4" />
    </svg>
  );
}
