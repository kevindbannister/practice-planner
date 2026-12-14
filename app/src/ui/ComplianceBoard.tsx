// Compliance laid out like Jobs: a board (Act now, This month, Later, Done) or a list (grouped by area or by when) of every
// item with a compliance deadline, with search, quick filters, filters, arrangement and the practice's health checks in the
// secondary menu (or a fold-out panel when that menu is folded away or on a phone). The one change made from here is
// "Done today" on one of the practice's own dates; every other decision opens the page where it is made and recorded.
// Nothing is deleted and nobody is contacted.
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as c from "../lib/compliance";
import {
  AREAS, C_QUICK, CItem, CLEAR_C_FILTERS, CPrefs, CView, DEFAULT_C_PREFS, arrangeCText, boardColumns, cChips, cTotals, complianceCsv, complianceItems,
  filterItems, listGroups, quickCounts, readCPrefs,
} from "../lib/complianceView";
import { initials, todayIso } from "../lib/domain";
import { toCsv } from "../lib/timeReports";
import { Icon } from "./bits";
import { readSetting, useData } from "./data";
import { useMenuExtraSlot } from "./StripSlot";
import { useSideFolded } from "./RailExtras";
import { useMedia } from "./PageMenu";
import { Switch, useDismiss } from "./JobsPage";
import { downloadFile } from "./commsKit";
import { useSales } from "./salesKit";

const PREFS_KEY = "pp.compliance.prefs";
const load = (): unknown => { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); } catch { return null; } };

export function ComplianceBoard({ view }: { view: CView }) {
  const sales = useSales();
  const { data, reload, logsLoaded } = useData();
  const today = todayIso();
  const can = sales.pcan("send");
  const me = sales.me;
  const [p, setP] = useState<CPrefs>(() => readCPrefs(load()));
  const setPrefs = (patch: Partial<CPrefs>) => setP((old) => { const next = { ...old, ...patch }; try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* this visit only */ } return next; });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const years = c.readRetentionYears(readSetting<number>(data.settings, c.RETENTION_KEY));
  const all = useMemo(() => complianceItems({ obligations: data.obligations, log: data.complianceLog, clients: data.clients, assessments: data.amlAssessments, onboardings: data.onboardings, practiceYears: years, today }), [data, years, today]);
  const shown = useMemo(() => filterItems(all, p, me, today), [all, p, me, today]);
  const totals = cTotals(all);
  const counts = quickCounts(all, p, me, today);
  const owners = useMemo(() => [...new Set([me, ...all.map((x) => x.owner)].filter(Boolean))].sort((a, b) => a.localeCompare(b)), [all, me]);
  const chips = cChips(p);
  const reg = useMemo(() => c.riskRegister({
    clients: data.clients, log: data.complianceLog, obligations: data.obligations, assessments: data.amlAssessments, onboardings: data.onboardings,
    backupLast: readSetting<{ at: string }>(data.settings, "backup.last"), backupFailed: readSetting<{ at: string }>(data.settings, "backup.failed"), practiceYears: years, today,
  }), [data, years, today]);
  const health = reg.lines.filter((l) => ["backup", "restore", "letters"].includes(l.key));
  const name = (k: string) => String(data.clients.find((x) => x.Key === k)?.Title || k);

  const doneToday = async (it: CItem) => {
    setError("");
    const row = data.obligations.find((r) => String(r.Key) === it.rowKey);
    if (!row) return;
    const w = c.completeObligation(row, today, sales.pcan);
    if ("error" in w) { setError(w.error); return; }
    setBusy(it.key);
    try { await sales.apply(w); } catch { setError("That didn't save. Try again."); } finally { setBusy(""); }
  };

  const menuSlot = useMenuExtraSlot();
  const folded = useSideFolded();
  const wide = useMedia("(min-width: 901px)");
  const inMenu = !!menuSlot && wide && !folded;
  const controls = <ComplianceControls view={view} p={p} setPrefs={setPrefs} counts={counts} owners={owners} me={me} health={health} />;
  const exportCsv = () => downloadFile(new TextEncoder().encode("﻿" + toCsv(complianceCsv(shown, name))), `Compliance ${today}.csv`, "text/csv;charset=utf-8");

  return (
    <div className="cp-wrap">
      {inMenu && menuSlot ? createPortal(<div className="jb-menu">{controls}</div>, menuSlot) : (
        <details className="jb-fold">
          <summary><Icon name="sliders" size={16} /> Filters, layout and checks{chips.length ? <span className="jb-fold-n">{chips.length} on</span> : null}</summary>
          <div className="jb-fold-body">{controls}</div>
        </details>
      )}
      <div className="jb-head">
        <div>
          <h1>Compliance</h1>
          <p className="muted jb-sub">The practice's own dates, requests, AML reviews and records. The planner records dates and decisions; it never deletes anything or contacts anyone.</p>
        </div>
        <div className="jb-stats" aria-label="Totals">
          <div className="jb-stat"><b className={totals.now ? "red" : ""}>{totals.now}</b><span>act now</span></div>
          <div className="jb-stat"><b>{totals.month}</b><span>this month</span></div>
          <div className="jb-stat"><b className={totals.ico ? "red" : ""}>{totals.ico}</b><span>{totals.ico === 1 ? "ICO decision" : "ICO decisions"}</span></div>
          <div className="jb-stat"><b>{totals.amlGaps}</b><span>AML gaps</span></div>
          <div className="jb-stat"><b>{totals.records}</b><span>records to review</span></div>
        </div>
        <div className="jb-actions">
          <button type="button" className="btn icon-btn" aria-label="Refresh" title="Refresh" onClick={() => void reload()}><Icon name="refresh" size={16} /></button>
          <button type="button" className="btn" onClick={exportCsv} disabled={!shown.length}><Icon name="download" size={16} /> Export</button>
          {can && <a className="btn" href="#/compliance/obligations"><Icon name="plus" size={16} /> Add date</a>}
          {can && <a className="btn primary" href="#/compliance/requests"><Icon name="plus" size={16} /> Log request or incident</a>}
        </div>
      </div>
      {!logsLoaded && <div className="note" role="status">Still loading the compliance log. Requests, breaches and retention decisions will fill in shortly.</div>}
      <div className="jb-active">
        {chips.map((x) => (
          <span key={x.key} className="jb-ac">{x.label}: <b>{x.value}</b>
            <button type="button" aria-label={`Remove the ${x.label.toLowerCase()} filter`} onClick={() => setPrefs(x.clear)}><Icon name="close" size={11} /></button>
          </span>
        ))}
        {chips.length > 1 && <button type="button" className="linkbtn" onClick={() => setPrefs(CLEAR_C_FILTERS)}>Clear all</button>}
        <span className="jb-arr">{arrangeCText(view, p)}</span>
      </div>
      {error && <p role="alert" className="error-text" style={{ margin: "0 0 10px" }}>{error}</p>}
      {!shown.length ? (
        <div className="card empty jb-empty">
          <p><strong>{all.length ? (chips.length ? "Nothing matches these filters." : "Nothing needs attention.") : "Nothing to track yet."}</strong>
            {!all.length && <> Start with <a href="#/compliance/obligations">the practice's own dates</a>: insurance, the ICO fee, AML supervision, training and policy reviews.</>}</p>
          {chips.length > 0 && <button type="button" className="btn" onClick={() => setPrefs(CLEAR_C_FILTERS)}>Clear the filters</button>}
        </div>
      ) : view === "list" ? <CList items={shown} p={p} can={can} busy={busy} onDone={doneToday} />
        : <CBoard items={shown} showDone={p.showDone} can={can} busy={busy} onDone={doneToday} />}
      <p className="muted cp-note">Dates are reminders to check, not legal advice. Your supervisor and the ICO set the rules that apply to you.</p>
    </div>
  );
}

/* ---------------- the controls ---------------- */

function ComplianceControls({ view, p, setPrefs, counts, owners, me, health }: {
  view: CView; p: CPrefs; setPrefs: (x: Partial<CPrefs>) => void; counts: Record<string, number>; owners: string[]; me: string; health: c.RiskLine[];
}) {
  const [arranging, setArranging] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  useDismiss(topRef, arranging, () => setArranging(false));
  const changed = p.group !== DEFAULT_C_PREFS.group || p.showDone;
  const filtersOn = (p.area ? 1 : 0) + (p.owner ? 1 : 0);
  return (
    <div className="jb-ctl">
      <div className="jb-top" ref={topRef}>
        <div className="jb-toprow">
          <label className="jb-search"><Icon name="search" size={14} />
            <input className="input" aria-label="Search compliance" type="search" value={p.search} onChange={(e) => setPrefs({ search: e.target.value })} placeholder="Search" title="Search dates, requests, clients and people" />
          </label>
          <button type="button" className={`jb-arrbtn${changed ? " changed" : ""}`} aria-label="Arrange" aria-expanded={arranging} aria-controls="cp-arrp" title={`Arrange: ${arrangeCText(view, p)}`} onClick={() => setArranging(!arranging)}><Icon name="sliders" size={16} /></button>
        </div>
        {arranging && (
          <div className="jb-arrp" id="cp-arrp" role="group" aria-label="Arrange">
            <div className="jb-arrh"><b>Arrange</b><button type="button" className="jb-x" aria-label="Close arrange" onClick={() => setArranging(false)}><Icon name="close" size={11} /></button></div>
            <label className="jb-field"><span>Group the list by</span>
              <select className="input" aria-label="Group the list by" value={p.group} onChange={(e) => setPrefs({ group: e.target.value as CPrefs["group"] })}>
                <option value="area">Area</option><option value="when">When it's due</option>
              </select>
              {view === "board" && <small className="muted jb-help">The board always has a column for each time: Act now, This month, Later.</small>}
            </label>
            <Switch label="Show done (last 90 days)" on={p.showDone} set={(v) => setPrefs({ showDone: v })} />
          </div>
        )}
        <div className="jb-quick" role="group" aria-label="Quick filters">
          {C_QUICK.map(([k, label, help]) => {
            const on = p.quick === k;
            return <button key={k} type="button" className="jb-qf" aria-pressed={on} aria-label={`${label}, ${counts[k]} ${counts[k] === 1 ? "item" : "items"}`} title={help} onClick={() => setPrefs({ quick: on ? "" : k })}><span>{label}</span><b>{counts[k]}</b></button>;
          })}
        </div>
      </div>
      <section className="jb-sec jb-fsec open">
        <h2 className="jb-sec-t jb-sec-row"><span className="dl-sec-t">Filters{filtersOn ? <small>{filtersOn} on</small> : null}</span>
          {filtersOn ? <button type="button" className="jb-clear" onClick={() => setPrefs({ area: "", owner: "" })}>Clear</button> : null}
        </h2>
        <div className="jb-fbody">
          <label className="jb-field"><span>Area</span>
            <select className="input" aria-label="Area" value={p.area} onChange={(e) => setPrefs({ area: e.target.value as CPrefs["area"] })}>
              <option value="">Every area</option>{AREAS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label className="jb-field"><span>Looked after by</span>
            <select className="input" aria-label="Looked after by" value={p.owner} onChange={(e) => setPrefs({ owner: e.target.value })}>
              <option value="">Anyone</option>{owners.map((n) => <option key={n} value={n}>{n}{me && n.toLowerCase() === me.toLowerCase() ? " (me)" : ""}</option>)}
            </select>
          </label>
        </div>
      </section>
      <section className="jb-sec cp-health" aria-label="Health checks">
        <h2 className="jb-sec-t">Health checks</h2>
        {health.map((l) => (
          <a key={l.key} href={l.to} className="cp-hl" title={l.detail}>
            <span>{l.key === "backup" ? "Backups" : l.key === "restore" ? "Restore test" : "Engagement letters"}</span>
            <span className={`jb-dl ${l.level === "red" ? "overdue" : l.level === "amber" ? "soon" : "done"}`}>{healthText(l)}</span>
          </a>
        ))}
      </section>
      <button type="button" className="linkbtn jb-reset" onClick={() => setPrefs(DEFAULT_C_PREFS)}>Reset everything</button>
    </div>
  );
}

/** The short word beside each health check: "Today", "3 days ago", "Never", "4 unsigned", "All signed". */
function healthText(l: c.RiskLine): string {
  if (l.key === "letters") return l.count ? `${l.count} unsigned` : "All signed";
  if (/^No /.test(l.detail)) return "Never";
  const m = /^Last (?:backup|tested) (.+)$/.exec(l.detail);
  return m ? m[1].replace(/^today$/, "Today") : l.level === "green" ? "OK" : "Check";
}

/* ---------------- an item, the same in both views ---------------- */

const Chip = ({ it }: { it: CItem }) => (
  <span className={`jb-dl ${it.tone === "later" ? "later" : it.tone}`}><Icon name={it.tone === "overdue" ? "alert" : it.tone === "done" ? "check" : "clock"} size={12} /><span>{it.chip}</span></span>
);
const Who = ({ it }: { it: CItem }) => (it.owner ? <span className="jb-av" title={`Looked after by ${it.owner}`} aria-label={`Looked after by ${it.owner}`}>{initials(it.owner)}</span> : <span className="muted jb-none">Nobody yet</span>);

function Action({ it, can, busy, onDone }: { it: CItem; can: boolean; busy: string; onDone: (it: CItem) => void }) {
  if (!it.action || it.col === "done") return null;
  if (it.action.kind === "done") return can ? <button type="button" className="btn small cp-act" disabled={busy === it.key} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onDone(it); }}>{busy === it.key ? "Saving…" : it.action.label}</button> : null;
  return <a className="btn small cp-act" href={it.action.to} onClick={(e) => e.stopPropagation()}>{it.action.label}</a>;
}

function CCard({ it, can, busy, onDone }: { it: CItem; can: boolean; busy: string; onDone: (it: CItem) => void }) {
  return (
    <div className={`jb-card cp-card${it.col === "done" ? " done" : ""}`} data-item={it.key}>
      <div className="cp-k">{it.kind}</div>
      <a className="cp-t" href={it.to}>{it.title}</a>
      {it.detail && <div className="jb-jl">{it.detail}</div>}
      <div className="jb-c2"><Chip it={it} /></div>
      <div className="jb-c3"><Who it={it} /><Action it={it} can={can} busy={busy} onDone={onDone} /></div>
    </div>
  );
}

function CBoard({ items, showDone, can, busy, onDone }: { items: CItem[]; showDone: boolean; can: boolean; busy: string; onDone: (it: CItem) => void }) {
  const cols = boardColumns(items, showDone);
  return (
    <div className="jb-board cp-board" role="list" aria-label="Compliance" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(232px, 1fr))`, ["--cols" as string]: cols.length }}>
      {cols.map((g) => (
        <section key={g.key} role="listitem" aria-label={g.label} className={`jb-col cp-col ${g.key}`}>
          <div className="jb-col-h"><h3>{g.label}</h3><span className="jb-cnt">{g.items.length}</span></div>
          {g.items.length ? g.items.map((it) => <CCard key={it.key} it={it} can={can} busy={busy} onDone={onDone} />) : <span className="dl-empty muted">{g.key === "now" ? "Nothing overdue" : "Nothing here"}</span>}
        </section>
      ))}
    </div>
  );
}

function CList({ items, p, can, busy, onDone }: { items: CItem[]; p: CPrefs; can: boolean; busy: string; onDone: (it: CItem) => void }) {
  const groups = listGroups(items, p.group);
  return (
    <div className="jb-list">
      {groups.map((g) => (
        <section key={g.key} className="jb-lgroup" aria-label={g.label}>
          <div className="jb-gh"><h3>{g.label}</h3><span className="muted">{g.items.length} {g.items.length === 1 ? "item" : "items"}</span></div>
          <div className="jb-tw">
            <table className="jb-t">
              <thead><tr><th scope="col">Item</th><th scope="col">Detail</th><th scope="col">Due</th><th scope="col">Who</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
              <tbody>
                {g.items.map((it) => (
                  <tr key={it.key} data-item={it.key}>
                    <th scope="row"><a className="jb-cn" href={it.to}>{it.title}</a><span className="jb-jl">{it.kind}</span></th>
                    <td className="cp-detail">{it.detail}</td>
                    <td><Chip it={it} /></td>
                    <td><Who it={it} /></td>
                    <td className="num"><Action it={it} can={can} busy={busy} onDone={onDone} /></td>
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
