// From proposal to client, laid out like Jobs: a column for each step (draft, sent, accepted, letter out, onboarding, a new
// client) saying who it is waiting on, or the same as a list. Each card names the client or lead, the work and its value,
// how long it has sat there and the one thing to do next, which opens the proposal, letter or onboarding where the work is
// done. Proposals still need approval before they go, and nothing is emailed from here. Proposals don't record whether
// the client opened them, so a sent one with no answer says "no reply".
import { useMemo, useState } from "react";
import { initials } from "../lib/domain";
import { DEFAULT_FLOW_PREFS, FLOW_QUICK, FlowItem, FlowPrefs, filterFlow, flowColumns, flowCsv, flowItems, flowQuickCounts, flowTotals, readFlowPrefs } from "../lib/salesFlow";
import { toCsv } from "../lib/timeReports";
import { Icon } from "./bits";
import { useData } from "./data";
import { downloadFile } from "./commsKit";
import { money, useSales } from "./salesKit";
import { DueChip, JbMenu } from "./JbMenu";

const PREFS_KEY = "pp.proposals.prefs";
const load = (): unknown => { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); } catch { return null; } };
const pounds = (n: number) => money(n) || "£0";

export function ProposalsBoard() {
  const s = useSales();
  const { data, reload } = useData();
  const [p, setP] = useState<FlowPrefs>(() => readFlowPrefs(load()));
  const setPrefs = (patch: Partial<FlowPrefs>) => setP((old) => { const next = { ...old, ...patch }; try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* this visit only */ } return next; });
  const clientName = (k: string) => String(data.clients.find((c) => c.Key === k)?.Title || "");
  const leadName = (k: string) => String(s.leads.find((l) => l.Key === k)?.Title || "");
  const all = useMemo(() => flowItems({ proposals: data.proposals, versions: data.proposalVersions, engagements: data.engagements, onboardings: data.onboardings, clientName, leadName, today: s.today }),
    [data.proposals, data.proposalVersions, data.engagements, data.onboardings, data.clients, s.leads, s.today]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => filterFlow(all, p, s.me), [all, p, s.me]);
  const cols = flowColumns(items);
  const t = flowTotals(all);
  const counts = flowQuickCounts(all, p, s.me);
  const owners = useMemo(() => [...new Set([s.me, ...all.map((x) => x.owner)].filter(Boolean))].sort((a, b) => a.localeCompare(b)), [all, s.me]);
  const chips = [
    ...(p.search.trim() ? [{ key: "search", label: "Search", value: p.search.trim(), clear: { search: "" } }] : []),
    ...(p.quick ? [{ key: "quick", label: "Showing", value: FLOW_QUICK.find(([k]) => k === p.quick)![1], clear: { quick: "" as const } }] : []),
    ...(p.owner ? [{ key: "owner", label: "Owner", value: p.owner, clear: { owner: "" } }] : []),
  ];
  const clear = { search: "", quick: "" as const, owner: "" };
  const exportCsv = () => downloadFile(new TextEncoder().encode("﻿" + toCsv(flowCsv(items))), `Proposals ${s.today}.csv`, "text/csv;charset=utf-8");

  return (
    <div className="pb-wrap">
      <JbMenu on={chips.length}><FlowControls p={p} setPrefs={setPrefs} counts={counts} owners={owners} me={s.me} on={chips.length} clear={clear} /></JbMenu>
      <div className="jb-head">
        <div>
          <h1>Proposals</h1>
          <p className="muted jb-sub">From proposal to client · start a proposal from a deal</p>
        </div>
        <div className="jb-stats" aria-label="Totals">
          <div className="jb-stat"><b>{pounds(t.proposed)}</b><span>proposed, not decided</span></div>
          <div className="jb-stat"><b className={t.me ? "red" : ""}>{t.me}</b><span>waiting on you</span></div>
          <div className="jb-stat"><b>{t.client}</b><span>waiting on client</span></div>
          <div className="jb-stat"><b className={t.clients ? "green" : ""}>{t.clients}</b><span>became clients, 30 days</span></div>
        </div>
        <div className="jb-actions">
          <button type="button" className="btn icon-btn" aria-label="Refresh" title="Refresh" onClick={() => void reload()}><Icon name="refresh" size={16} /></button>
          <button type="button" className="btn" onClick={exportCsv} disabled={!items.length}><Icon name="download" size={16} /> Export</button>
          <a className="btn" href="#/sales/proposals/all"><Icon name="list" size={16} /> Every proposal</a>
        </div>
      </div>
      <div className="jb-active">
        {chips.map((c) => (
          <span key={c.key} className="jb-ac">{c.label}: <b>{c.value}</b>
            <button type="button" aria-label={`Remove the ${c.label.toLowerCase()} filter`} onClick={() => setPrefs(c.clear)}><Icon name="close" size={11} /></button>
          </span>
        ))}
        {chips.length > 1 && <button type="button" className="linkbtn" onClick={() => setPrefs(clear)}>Clear all</button>}
        <span className="jb-arr">{p.view === "board" ? "Board" : "List"} · longest waiting first</span>
      </div>

      {!items.length && (chips.length > 0 || all.length > 0) ? (
        <div className="card empty jb-empty">
          <p><strong>Nothing matches these filters.</strong></p>
          <button type="button" className="btn" onClick={() => setPrefs(clear)}>Clear the filters</button>
        </div>
      ) : p.view === "list" ? <FlowList cols={cols} /> : (
        <>
          {!all.length && <p className="muted dl-hint">No proposals on the go. Open a deal and press New proposal: it shows here as a draft, then follows the client through the letter and onboarding.</p>}
          <div className="jb-board pb-board" role="list" aria-label="From proposal to client" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(176px, 1fr))` }}>
            {cols.map((c) => (
              <section key={c.key} role="listitem" aria-label={c.label} className={`jb-col pb-col pb-${c.key}`}>
                <div className="jb-col-h"><h3>{c.label}</h3><span className="jb-cnt">{c.items.length}</span>{c.value > 0 && <span className="jb-colv">{pounds(c.value)}</span>}</div>
                <p className="pb-wait muted">{c.waiting}</p>
                {c.items.length ? c.items.map((x) => <FlowCard key={x.key} x={x} />) : <span className="dl-empty muted">Nothing here</span>}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function FlowControls({ p, setPrefs, counts, owners, me, on, clear }: { p: FlowPrefs; setPrefs: (x: Partial<FlowPrefs>) => void; counts: Record<string, number>; owners: string[]; me: string; on: number; clear: Partial<FlowPrefs> }) {
  const s = useSales();
  return (
    <div className="jb-ctl">
      <div className="jb-top">
        <div className="jb-seg jb-seg2" role="group" aria-label="View">
          <button type="button" aria-pressed={p.view === "board"} onClick={() => setPrefs({ view: "board" })}><Icon name="layout" size={14} /> Board</button>
          <button type="button" aria-pressed={p.view === "list"} onClick={() => setPrefs({ view: "list" })}><Icon name="list" size={14} /> List</button>
        </div>
        <label className="jb-search"><Icon name="search" size={14} />
          <input className="input" aria-label="Search proposals" type="search" value={p.search} onChange={(e) => setPrefs({ search: e.target.value })} placeholder="Search" title="Search clients, leads and proposals" />
        </label>
        <div className="jb-quick ld-qf1" role="group" aria-label="Quick filters">
          {FLOW_QUICK.map(([k, label, help]) => {
            const active = p.quick === k;
            return <button key={k} type="button" className="jb-qf" aria-pressed={active} aria-label={`${label}, ${counts[k]}`} title={help} onClick={() => setPrefs({ quick: active ? "" : k })}><span>{label}</span><b>{counts[k]}</b></button>;
          })}
        </div>
      </div>
      <section className="jb-sec jb-fsec open">
        <h2 className="jb-sec-t jb-sec-row"><span className="dl-sec-t">Filters{on ? <small>{on} on</small> : null}</span>
          {on ? <button type="button" className="jb-clear" onClick={() => setPrefs(clear)}>Clear</button> : null}
        </h2>
        <div className="jb-fbody">
          <label className="jb-field"><span>Owner</span>
            <select className="input" aria-label="Owner" value={p.owner} onChange={(e) => setPrefs({ owner: e.target.value })}>
              <option value="">Anyone</option>{owners.map((n) => <option key={n} value={n}>{n}{me && n.toLowerCase() === me.toLowerCase() ? " (me)" : ""}</option>)}
            </select>
          </label>
        </div>
      </section>
      <section className="jb-sec" aria-label="Also here">
        <h2 className="jb-sec-t">Also here</h2>
        <ul className="pb-also">
          <li><a href="#/sales/engagements/existing">Existing clients without a letter</a></li>
          {s.pcan("edit") && <li><a href="#/sales/engagements">File a letter made elsewhere</a></li>}
          <li><a href="#/sales/engagements">Every letter and onboarding</a></li>
          {s.pcan("configure") && <li><a href="#/settings/services">Services and pricing</a></li>}
          {s.pcan("configure") && <li><a href="#/settings/engagement">Letter and proposal settings</a></li>}
        </ul>
      </section>
      <button type="button" className="linkbtn jb-reset" onClick={() => setPrefs({ ...DEFAULT_FLOW_PREFS, view: p.view })}>Reset everything</button>
    </div>
  );
}

const Owner = ({ x }: { x: FlowItem }) => (x.owner ? <span className="jb-av" title={`Owner: ${x.owner}`} aria-label={`Owner ${x.owner}`}>{initials(x.owner)}</span> : null);

function FlowCard({ x }: { x: FlowItem }) {
  return (
    <article className={`jb-card pb-card${x.stuck ? " stuck" : ""}`} aria-label={`${x.party}: ${x.title}`}>
      <div className="jb-c1">
        <div className="jb-who">
          {x.partyHref ? <a className="jb-cn" href={x.partyHref}>{x.party}</a> : <span className="jb-cn">{x.party}</span>}
          <div className="jb-jl">{x.title}</div>
        </div>
        <Owner x={x} />
      </div>
      <div className="jb-c2"><DueChip tone={x.stuck ? "late" : x.tone === "done" ? "done" : x.tone === "ok" ? "ok" : x.tone === "soon" ? "soon" : "none"}>{x.chip}</DueChip></div>
      <div className="jb-c3 pb-c3">
        {x.value > 0 ? <span className="jb-fee">{pounds(x.value)}</span> : <span />}
        <a className={`btn small${x.waiting === "me" ? " primary" : ""}`} href={x.href}>{x.action}</a>
      </div>
    </article>
  );
}

function FlowList({ cols }: { cols: ReturnType<typeof flowColumns> }) {
  const shown = cols.filter((c) => c.items.length);
  if (!shown.length) return <div className="card empty jb-empty"><p><strong>No proposals on the go.</strong> Open a deal and press New proposal to start one.</p></div>;
  return (
    <div className="jb-list">
      {shown.map((c) => (
        <section key={c.key} className="jb-lgroup" aria-label={c.label}>
          <div className="jb-gh"><h3>{c.label}</h3><span className="muted">{c.items.length} · {c.waiting.toLowerCase()}{c.value ? ` · ${pounds(c.value)}` : ""}</span></div>
          <div className="jb-tw">
            <table className="jb-t">
              <thead><tr><th scope="col">Client or lead, and proposal</th><th scope="col">Where it stands</th><th scope="col">Owner</th><th scope="col" className="num">Value</th><th scope="col"><span className="sr-only">Next</span></th></tr></thead>
              <tbody>
                {c.items.map((x) => (
                  <tr key={x.key}>
                    <th scope="row">{x.partyHref ? <a className="jb-cn" href={x.partyHref}>{x.party}</a> : <span className="jb-cn">{x.party}</span>}<span className="jb-jl">{x.title}</span></th>
                    <td><DueChip tone={x.stuck ? "late" : x.tone === "done" ? "done" : x.tone === "soon" ? "soon" : "none"}>{x.chip}</DueChip></td>
                    <td><Owner x={x} /></td>
                    <td className="num">{x.value ? pounds(x.value) : ""}</td>
                    <td><a className="btn small" href={x.href}>{x.action}</a></td>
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

