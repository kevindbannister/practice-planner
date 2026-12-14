// The sales pipeline laid out like Jobs: a board (a column per stage, drag a card to move it) or a list (a table per stage),
// with search, quick filters, filters and arrangement in the secondary menu (or a fold-out panel when that menu is folded
// away or on a phone), and the same header, totals and filter chips in both views. Every change to a deal still goes
// through lib/sales.ts, which writes the audit line and the timeline entry.
import { ReactNode, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fmtDate, initials } from "../lib/domain";
import { moveStage } from "../lib/sales";
import {
  CLEAR_DEAL_FILTERS, DEAL_ORDER, DEFAULT_DEAL_PREFS, DealGroup, DealLine, DealPrefs, QUICK, arrangeDealsText, dealChips, dealLine, dealTotals, dealsCsv,
  filterDeals, followText, groupDeals, quickCounts, readDealPrefs,
} from "../lib/dealsView";
import { toCsv } from "../lib/timeReports";
import { Icon, href } from "./bits";
import { useData } from "./data";
import { useBoardDrag } from "./useBoardDrag";
import { useMenuExtraSlot } from "./StripSlot";
import { useSideFolded } from "./RailExtras";
import { useMedia } from "./PageMenu";
import { Switch, useDismiss } from "./JobsPage";
import { downloadFile } from "./commsKit";
import { money, useSales } from "./salesKit";

const PREFS_KEY = "pp.deals.prefs";
const load = (): unknown => { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); } catch { return null; } };

const pounds = (n: number) => money(n) || "£0";

export function DealsPage({ newLead }: { newLead: (close: () => void) => ReactNode }) {
  const s = useSales();
  const { reload } = useData();
  const [p, setP] = useState<DealPrefs>(() => readDealPrefs(load()));
  const setPrefs = (patch: Partial<DealPrefs>) => setP((old) => { const next = { ...old, ...patch }; try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* this visit only */ } return next; });
  const [error, setError] = useState<string>();
  const [adding, setAdding] = useState(false);
  const work = s.can("work");

  const all = useMemo(() => s.opps.map((o) => dealLine(o, s.stages, s.today, s.nameOf)), [s.opps, s.stages, s.today, s.data.clients, s.leads]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(() => filterDeals(all, p, s.me), [all, p, s.me]);
  const groups = useMemo(() => groupDeals(lines, s.stages, p), [lines, s.stages, p]);
  const t = dealTotals(filterDeals(all, { ...p, showWon: true, showClosed: true }, s.me));
  const counts = quickCounts(all, p, s.me);
  const owners = useMemo(() => [...new Set([s.me, ...all.map((l) => l.owner)].filter(Boolean))].sort((a, b) => a.localeCompare(b)), [all, s.me]);
  const stageName = (k: string) => s.stages.find((x) => x.key === k)?.label || k;
  const chips = dealChips(p, stageName);

  const move = async (key: string, target: string, at?: number) => {
    setError(undefined);
    if (!work) { setError("Your role can view the pipeline but not change it."); return; }
    const opp = s.opps.find((o) => o.Key === key);
    if (!opp || !target.startsWith("stage:")) return;
    // the drop position only means something when the cards are in board order
    const r = moveStage(opp, target.slice(6), p.order === "board" ? at : undefined, s.opps, s.stages, s.ctx());
    if ("error" in r) { setError(r.error); return; }
    try { await s.apply(r); } catch { setError("That change didn't save. Try again."); }
  };

  const menuSlot = useMenuExtraSlot();
  const folded = useSideFolded();
  const wide = useMedia("(min-width: 901px)");
  const inMenu = !!menuSlot && wide && !folded;
  const controls = <DealsControls p={p} setPrefs={setPrefs} counts={counts} owners={owners} stages={s.stages} me={s.me} filtersOn={chips.length} />;
  const exportCsv = () => downloadFile(new TextEncoder().encode("﻿" + toCsv(dealsCsv(lines))), `Pipeline ${s.today}.csv`, "text/csv;charset=utf-8");

  return (
    <div className="dl-wrap">
      {inMenu && menuSlot ? createPortal(<div className="jb-menu">{controls}</div>, menuSlot) : (
        <details className="jb-fold">
          <summary><Icon name="sliders" size={16} /> Views, filters and layout{chips.length ? <span className="jb-fold-n">{chips.length} on</span> : null}</summary>
          <div className="jb-fold-body">{controls}</div>
        </details>
      )}
      <div className="jb-head">
        <div>
          <h1>Pipeline</h1>
          <p className="muted jb-sub">{work ? (p.view === "board" ? "Open deals · drag a card to another stage to move it" : "Open deals, stage by stage") : "Open deals · view only"}</p>
        </div>
        <div className="jb-stats" aria-label="Totals">
          <div className="jb-stat"><b>{t.open}</b><span>{t.open === 1 ? "open deal" : "open deals"}</span></div>
          <div className="jb-stat"><b>{pounds(t.value)}</b><span>in the pipeline</span></div>
          <div className="jb-stat"><b className={t.late ? "red" : ""}>{t.late}</b><span>follow-ups late</span></div>
          <div className="jb-stat"><b>{t.week}</b><span>follow up this week</span></div>
          <div className="jb-stat"><b className={t.won ? "green" : ""}>{t.won}</b><span>won{t.wonValue ? ` · ${pounds(t.wonValue)}` : ""}</span></div>
        </div>
        <div className="jb-actions">
          <button type="button" className="btn icon-btn" aria-label="Refresh" title="Refresh" onClick={() => void reload()}><Icon name="refresh" size={16} /></button>
          <button type="button" className="btn" onClick={exportCsv} disabled={!lines.length}><Icon name="download" size={16} /> Export</button>
          <a className="btn" href="#/sales/leads"><Icon name="user" size={16} /> Leads</a>
          {work && <button type="button" className="btn primary" aria-expanded={adding} onClick={() => setAdding(!adding)}><Icon name="plus" size={16} /> New lead</button>}
        </div>
      </div>
      {adding && <div className="dl-new">{newLead(() => setAdding(false))}</div>}
      <div className="jb-active">
        {chips.map((c) => (
          <span key={c.key} className="jb-ac">{c.label}: <b>{c.value}</b>
            <button type="button" aria-label={`Remove the ${c.label.toLowerCase()} filter`} onClick={() => setPrefs(c.clear)}><Icon name="close" size={11} /></button>
          </span>
        ))}
        {chips.length > 1 && <button type="button" className="linkbtn" onClick={() => setPrefs(CLEAR_DEAL_FILTERS)}>Clear all</button>}
        <span className="jb-arr">{arrangeDealsText(p)}</span>
      </div>
      {error && <p role="alert" className="error-text" style={{ margin: "0 0 10px" }}>{error}</p>}

      {!lines.length && (chips.length > 0 || all.length > 0) ? (
        <div className="card empty jb-empty">
          <p><strong>{all.length ? "No deals match these filters." : "No deals yet."}</strong></p>
          {chips.length > 0 && <button type="button" className="btn" onClick={() => setPrefs(CLEAR_DEAL_FILTERS)}>Clear the filters</button>}
        </div>
      ) : p.view === "list" ? <DealList groups={groups} today={s.today} />
        : <DealBoard groups={groups} today={s.today} work={work} onMove={(k, tg, at) => void move(k, tg, at)} empty={!all.length} />}
    </div>
  );
}

/* ---------------- the controls ---------------- */

function DealsControls({ p, setPrefs, counts, owners, stages, me, filtersOn }: {
  p: DealPrefs; setPrefs: (x: Partial<DealPrefs>) => void; counts: Record<string, number>; owners: string[]; stages: { key: string; label: string }[]; me: string; filtersOn: number;
}) {
  const [arranging, setArranging] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  useDismiss(topRef, arranging, () => setArranging(false));
  const changed = p.order !== DEFAULT_DEAL_PREFS.order || !p.showWon || p.showClosed;
  return (
    <div className="jb-ctl">
      <div className="jb-top" ref={topRef}>
        <div className="jb-seg jb-seg2 dl-views" role="group" aria-label="View">
          <button type="button" aria-pressed={p.view === "board"} onClick={() => setPrefs({ view: "board" })}><Icon name="layout" size={14} /> Board</button>
          <button type="button" aria-pressed={p.view === "list"} onClick={() => setPrefs({ view: "list" })}><Icon name="list" size={14} /> List</button>
        </div>
        <div className="jb-toprow">
          <label className="jb-search"><Icon name="search" size={14} />
            <input className="input" aria-label="Search deals" type="search" value={p.search} onChange={(e) => setPrefs({ search: e.target.value })} placeholder="Search" title="Search clients, leads or deals" />
          </label>
          <button type="button" className={`jb-arrbtn${changed ? " changed" : ""}`} aria-label="Arrange" aria-expanded={arranging} aria-controls="dl-arrp" title={`Arrange: ${arrangeDealsText(p)}`} onClick={() => setArranging(!arranging)}><Icon name="sliders" size={16} /></button>
        </div>
        {arranging && (
          <div className="jb-arrp" id="dl-arrp" role="group" aria-label="Arrange">
            <div className="jb-arrh"><b>Arrange</b><button type="button" className="jb-x" aria-label="Close arrange" onClick={() => setArranging(false)}><Icon name="close" size={11} /></button></div>
            <label className="jb-field"><span>Order cards by</span>
              <select className="input" aria-label="Order by" value={p.order} onChange={(e) => setPrefs({ order: e.target.value as DealPrefs["order"] })}>{DEAL_ORDER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              {p.order !== "board" && <small className="muted jb-help">Dropping a card puts it at the end of its new stage.</small>}
            </label>
            <Switch label="Show won deals" on={p.showWon} set={(v) => setPrefs({ showWon: v })} />
            <Switch label="Show lost and deferred" on={p.showClosed} set={(v) => setPrefs({ showClosed: v })} />
          </div>
        )}
        <div className="jb-quick" role="group" aria-label="Quick filters">
          {QUICK.map(([k, label, help]) => {
            const on = p.quick === k;
            return <button key={k} type="button" className="jb-qf" aria-pressed={on} aria-label={`${label}, ${counts[k]} ${counts[k] === 1 ? "deal" : "deals"}`} title={help} onClick={() => setPrefs({ quick: on ? "" : k })}><span>{label}</span><b>{counts[k]}</b></button>;
          })}
        </div>
      </div>
      <section className="jb-sec jb-fsec open">
        <h2 className="jb-sec-t jb-sec-row"><span className="dl-sec-t">Filters{filtersOn ? <small>{filtersOn} on</small> : null}</span>
          {filtersOn ? <button type="button" className="jb-clear" onClick={() => setPrefs(CLEAR_DEAL_FILTERS)}>Clear</button> : null}
        </h2>
        <div className="jb-fbody">
          <label className="jb-field"><span>Stage</span>
            <select className="input" aria-label="Stage" value={p.stage} onChange={(e) => setPrefs({ stage: e.target.value })}>
              <option value="">Every stage</option>{stages.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
          </label>
          <label className="jb-field"><span>Owner</span>
            <select className="input" aria-label="Owner" value={p.owner} onChange={(e) => setPrefs({ owner: e.target.value })}>
              <option value="">Anyone</option>{owners.map((n) => <option key={n} value={n}>{n}{me && n.toLowerCase() === me.toLowerCase() ? " (me)" : ""}</option>)}
            </select>
          </label>
          <div className="jb-field"><span id="dl-kind-l">With</span>
            <div className="jb-seg" role="group" aria-labelledby="dl-kind-l">
              {([["", "Anyone"], ["client", "Clients"], ["lead", "Leads"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={p.kind === k} onClick={() => setPrefs({ kind: k })}>{l}</button>)}
            </div>
          </div>
        </div>
      </section>
      <button type="button" className="linkbtn jb-reset" onClick={() => setPrefs({ ...DEFAULT_DEAL_PREFS, view: p.view })}>Reset everything</button>
    </div>
  );
}

/* ---------------- a deal, the same in both views ---------------- */

function FollowChip({ l, today }: { l: DealLine; today: string }) {
  const cls = l.state === "late" ? "overdue" : l.state === "soon" ? "soon" : l.state === "won" ? "done" : l.state === "lost" || l.state === "deferred" ? "hold" : l.state === "none" ? "none" : "later";
  const icon = l.state === "late" ? "alert" : l.state === "won" ? "check" : "clock";
  if (l.state === "none") return <span className="jb-dl none">No follow-up</span>;
  return (
    <span className={`jb-dl ${cls}`}>
      <Icon name={icon} size={12} />
      {l.outcome === "open" && <span className="jb-dk">Follow up</span>}
      {l.outcome === "open" && l.follow && <b>{fmtDate(l.follow, { year: false })}</b>}
      <span>{followText(l, today)}</span>
    </span>
  );
}
const Owner = ({ l }: { l: DealLine }) => (l.owner ? <span className="jb-av" title={`Owner: ${l.owner}`} aria-label={`Owner ${l.owner}`}>{initials(l.owner)}</span> : <span className="muted jb-none">No owner</span>);
const StageBar = ({ l }: { l: DealLine }) => (
  <div className="jb-stage">
    <div className="jb-stage-t"><span>{l.stageName}</span><span className="muted">{l.outcome === "won" ? "Won" : `${l.stageNo}/${l.stageCount}`}</span></div>
    <span className="jb-bar" role="img" aria-label={`Stage ${l.stageNo} of ${l.stageCount}`}><i style={{ width: `${Math.max(l.progress, 4)}%` }} /></span>
  </div>
);

function DealCard({ l, today, props, dragging }: { l: DealLine; today: string; props: Record<string, unknown>; dragging: boolean }) {
  return (
    <a href={href("sales", "opp", l.key)} className={`jb-card dl-card${dragging ? " dragging" : ""}${l.outcome !== "open" ? ` ${l.outcome}` : ""}`} data-card={l.key} draggable={false} {...props}>
      <div className="jb-c1">
        <div className="jb-who">
          <span className="jb-cn">{l.name}</span>
          <div className="jb-jl">{l.title}{l.services ? ` · ${l.services}` : ""}</div>
        </div>
        <Owner l={l} />
      </div>
      <div className="jb-c2"><FollowChip l={l} today={today} /></div>
      <StageBar l={l} />
      <div className="jb-c3">
        <span className="dl-next muted" title={l.nextAction || undefined}>{l.nextAction ? <><Icon name="right" size={11} />{l.nextAction}</> : l.daysInStage !== null ? `${l.daysInStage} day${l.daysInStage === 1 ? "" : "s"} in this stage` : ""}</span>
        {l.value > 0 && <span className="jb-fee">{pounds(l.value)}</span>}
      </div>
    </a>
  );
}

function DealBoard({ groups, today, work, onMove, empty }: { groups: DealGroup[]; today: string; work: boolean; onMove: (key: string, target: string, at?: number) => void; empty: boolean }) {
  const { dragKey, target, insertAt, cardProps } = useBoardDrag((k, tg, at) => onMove(k, tg, at));
  return (
    <>
      {empty && <p className="muted dl-hint">No deals yet. Press New lead and say what they're asking for: the deal starts in {groups[0]?.label || "the first stage"}.</p>}
      <div className="jb-board dl-board" role="list" aria-label="Pipeline" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(232px, 1fr))`, ["--cols" as string]: groups.length }}>
        {groups.map((g) => {
          const drop = g.drop ? `stage:${g.key}` : undefined;
          const out: ReactNode[] = [];
          let n = 0;
          for (const l of g.lines) {
            if (l.key !== dragKey) {
              if (drop && target === drop && insertAt === n) out.push(<div key="line" className="drop-line" aria-hidden="true" />);
              n++;
            }
            out.push(<DealCard key={l.key} l={l} today={today} dragging={dragKey === l.key} props={work && l.outcome === "open" ? cardProps(l.key) : {}} />);
          }
          if (drop && target === drop && dragKey && insertAt === n) out.push(<div key="line" className="drop-line" aria-hidden="true" />);
          return (
            <section key={g.key} role="listitem" aria-label={g.label} data-drop={drop} data-order={drop ? "" : undefined} className={`jb-col dl-col${g.tone ? " " + g.tone : ""}${drop && target === drop ? " drop" : ""}`}>
              <div className="jb-col-h"><h3>{g.label}</h3><span className="jb-cnt">{g.lines.length}</span>{g.value > 0 && <span className="jb-colv">{pounds(g.value)}</span>}</div>
              {out.length ? out : <span className="dl-empty muted">{dragKey && drop ? "Drop here" : "No deals"}</span>}
            </section>
          );
        })}
      </div>
    </>
  );
}

function DealList({ groups, today }: { groups: DealGroup[]; today: string }) {
  const shown = groups.filter((g) => g.lines.length);
  if (!shown.length) return <div className="card empty jb-empty"><p><strong>No deals yet.</strong> Press New lead and say what they're asking for to start one.</p></div>;
  return (
    <div className="jb-list">
      {shown.map((g) => (
        <section key={g.key} className="jb-lgroup" aria-label={g.label}>
          <div className={`jb-gh${g.tone ? " " + g.tone : ""}`}><h3>{g.label}</h3><span className="muted">{g.lines.length} {g.lines.length === 1 ? "deal" : "deals"}{g.value > 0 ? ` · ${pounds(g.value)}` : ""}</span></div>
          <div className="jb-tw">
            <table className="jb-t">
              <thead><tr>
                <th scope="col">Client or lead, and deal</th><th scope="col">Follow-up</th><th scope="col">Stage</th><th scope="col">Next action</th><th scope="col">Owner</th><th scope="col" className="num">Value</th>
              </tr></thead>
              <tbody>
                {g.lines.map((l) => (
                  <tr key={l.key}>
                    <th scope="row"><a className="jb-cn" href={href("sales", "opp", l.key)}>{l.name}</a><span className="jb-jl">{l.title}{l.services ? ` · ${l.services}` : ""}</span></th>
                    <td><FollowChip l={l} today={today} /></td>
                    <td className="jb-stage-cell"><StageBar l={l} /></td>
                    <td className="dl-next-cell">{l.nextAction || <span className="muted">{l.lastContact ? `Last contact ${fmtDate(l.lastContact, { year: false })}` : "—"}</span>}</td>
                    <td><Owner l={l} /></td>
                    <td className="num">{l.value ? pounds(l.value) : ""}</td>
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
