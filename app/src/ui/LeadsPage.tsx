// Leads laid out like Jobs: cards or a list, with search, quick filters, filters and arrangement in the secondary menu
// (or a fold-out panel when that menu is folded away or on a phone). A card says who they are, where they came from,
// whether anyone has spoken to them, their deals, and the next thing to do. Adding a lead still runs the duplicate check,
// and a new deal still goes through lib/sales.ts, which writes the audit line and the timeline entry.
import { ReactNode, useMemo, useRef, useState } from "react";
import { fmtDate, initials } from "../lib/domain";
import { Match, createOpp } from "../lib/sales";
import {
  CLEAR_LEAD_FILTERS, DEFAULT_LEAD_PREFS, LEAD_ORDER, LEAD_QUICK, LEAD_STATUS, LeadLine, LeadPrefs, arrangeLeadsText, filterLeads, leadChips, leadLine,
  leadQuickCounts, leadTotals, leadsCsv, readLeadPrefs, sortLeads,
} from "../lib/leadsView";
import { toCsv } from "../lib/timeReports";
import { Icon, href } from "./bits";
import { useData } from "./data";
import { useDismiss } from "./JobsPage";
import { downloadFile } from "./commsKit";
import { money, useSales } from "./salesKit";
import { DueChip, JbMenu } from "./JbMenu";
import { saveLead } from "./leadSave";

const PREFS_KEY = "pp.leads.prefs";
const load = (): unknown => { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); } catch { return null; } };
const pounds = (n: number) => money(n) || "£0";

export function LeadsPage({ newLead }: { newLead: (close: () => void) => ReactNode }) {
  const s = useSales();
  const { data, reload } = useData();
  const [p, setP] = useState<LeadPrefs>(() => readLeadPrefs(load()));
  const setPrefs = (patch: Partial<LeadPrefs>) => setP((old) => { const next = { ...old, ...patch }; try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* this visit only */ } return next; });
  const [adding, setAdding] = useState(false);
  const work = s.can("work");

  const all = useMemo(() => s.leads.map((l) => leadLine(l, s.opps, data.activities, s.today)), [s.leads, s.opps, data.activities, s.today]);
  const lines = useMemo(() => sortLeads(filterLeads(all, p, s.me), p.order), [all, p, s.me]);
  const t = leadTotals(all, s.today);
  const counts = leadQuickCounts(all, p, s.me);
  const chips = leadChips(p);
  const owners = useMemo(() => [...new Set([s.me, ...all.map((l) => l.owner)].filter(Boolean))].sort((a, b) => a.localeCompare(b)), [all, s.me]);
  const sources = useMemo(() => [...new Set([...s.sources, ...all.map((l) => l.source)].filter(Boolean))], [all, s.sources]);
  const exportCsv = () => downloadFile(new TextEncoder().encode("﻿" + toCsv(leadsCsv(lines))), `Leads ${s.today}.csv`, "text/csv;charset=utf-8");

  return (
    <div className="ld-wrap">
      <JbMenu on={chips.length}><LeadsControls p={p} setPrefs={setPrefs} counts={counts} owners={owners} sources={sources} me={s.me} filtersOn={chips.length} /></JbMenu>
      <div className="jb-head">
        <div>
          <h1>Leads</h1>
          <p className="muted jb-sub">People and businesses who asked about working with you</p>
        </div>
        <div className="jb-stats" aria-label="Totals">
          <div className="jb-stat"><b>{t.open}</b><span>{t.open === 1 ? "open lead" : "open leads"}</span></div>
          <div className="jb-stat"><b className={t.fresh ? "red" : ""}>{t.fresh}</b><span>not contacted</span></div>
          <div className="jb-stat"><b>{pounds(t.value)}</b><span>in their deals</span></div>
          <div className="jb-stat"><b className={t.converted ? "green" : ""}>{t.converted}</b><span>became clients, 90 days</span></div>
        </div>
        <div className="jb-actions">
          <button type="button" className="btn icon-btn" aria-label="Refresh" title="Refresh" onClick={() => void reload()}><Icon name="refresh" size={16} /></button>
          <button type="button" className="btn" onClick={exportCsv} disabled={!lines.length}><Icon name="download" size={16} /> Export</button>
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
        {chips.length > 1 && <button type="button" className="linkbtn" onClick={() => setPrefs(CLEAR_LEAD_FILTERS)}>Clear all</button>}
        <span className="jb-arr">{arrangeLeadsText(p)}</span>
      </div>

      {!lines.length ? (
        <div className="card empty jb-empty">
          <p><strong>{all.length ? "No leads match these filters." : "No leads yet."}</strong>{all.length ? "" : " Add one below when someone asks about working with you."}</p>
          {chips.length > 0 && <button type="button" className="btn" onClick={() => setPrefs(CLEAR_LEAD_FILTERS)}>Clear the filters</button>}
        </div>
      ) : p.view === "list" ? <LeadList lines={lines} /> : (
        <div className="ld-grid" role="list" aria-label="Leads">{lines.map((l) => <LeadCard key={l.key} l={l} work={work} />)}</div>
      )}
      {work && <QuickAdd />}
    </div>
  );
}

/* ---------------- the controls ---------------- */

function LeadsControls({ p, setPrefs, counts, owners, sources, me, filtersOn }: {
  p: LeadPrefs; setPrefs: (x: Partial<LeadPrefs>) => void; counts: Record<string, number>; owners: string[]; sources: string[]; me: string; filtersOn: number;
}) {
  const [arranging, setArranging] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  useDismiss(topRef, arranging, () => setArranging(false));
  return (
    <div className="jb-ctl">
      <div className="jb-top" ref={topRef}>
        <div className="jb-seg jb-seg2" role="group" aria-label="View">
          <button type="button" aria-pressed={p.view === "cards"} onClick={() => setPrefs({ view: "cards" })}><Icon name="layout" size={14} /> Cards</button>
          <button type="button" aria-pressed={p.view === "list"} onClick={() => setPrefs({ view: "list" })}><Icon name="list" size={14} /> List</button>
        </div>
        <div className="jb-toprow">
          <label className="jb-search"><Icon name="search" size={14} />
            <input className="input" aria-label="Search leads" type="search" value={p.search} onChange={(e) => setPrefs({ search: e.target.value })} placeholder="Search" title="Search names, contacts, emails and what they asked for" />
          </label>
          <button type="button" className={`jb-arrbtn${p.order !== DEFAULT_LEAD_PREFS.order ? " changed" : ""}`} aria-label="Arrange" aria-expanded={arranging} aria-controls="ld-arrp" title={`Arrange: ${arrangeLeadsText(p)}`} onClick={() => setArranging(!arranging)}><Icon name="sliders" size={16} /></button>
        </div>
        {arranging && (
          <div className="jb-arrp" id="ld-arrp" role="group" aria-label="Arrange">
            <div className="jb-arrh"><b>Arrange</b><button type="button" className="jb-x" aria-label="Close arrange" onClick={() => setArranging(false)}><Icon name="close" size={11} /></button></div>
            <label className="jb-field"><span>Order leads by</span>
              <select className="input" aria-label="Order by" value={p.order} onChange={(e) => setPrefs({ order: e.target.value as LeadPrefs["order"] })}>{LEAD_ORDER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
          </div>
        )}
        <div className="jb-quick ld-qf1" role="group" aria-label="Quick filters">
          {LEAD_QUICK.map(([k, label, help]) => {
            const on = p.quick === k;
            return <button key={k} type="button" className="jb-qf" aria-pressed={on} aria-label={`${label}, ${counts[k]} ${counts[k] === 1 ? "lead" : "leads"}`} title={help} onClick={() => setPrefs({ quick: on ? "" : k })}><span>{label}</span><b>{counts[k]}</b></button>;
          })}
        </div>
      </div>
      <section className="jb-sec jb-fsec open">
        <h2 className="jb-sec-t jb-sec-row"><span className="dl-sec-t">Filters{filtersOn ? <small>{filtersOn} on</small> : null}</span>
          {filtersOn ? <button type="button" className="jb-clear" onClick={() => setPrefs(CLEAR_LEAD_FILTERS)}>Clear</button> : null}
        </h2>
        <div className="jb-fbody">
          <label className="jb-field"><span>Source</span>
            <select className="input" aria-label="Source" value={p.source} onChange={(e) => setPrefs({ source: e.target.value })}>
              <option value="">Any source</option>{sources.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
          <label className="jb-field"><span>Owner</span>
            <select className="input" aria-label="Owner" value={p.owner} onChange={(e) => setPrefs({ owner: e.target.value })}>
              <option value="">Anyone</option>{owners.map((n) => <option key={n} value={n}>{n}{me && n.toLowerCase() === me.toLowerCase() ? " (me)" : ""}</option>)}
            </select>
          </label>
          <label className="jb-field"><span>Status</span>
            <select className="input" aria-label="Status" value={p.status} onChange={(e) => setPrefs({ status: e.target.value as LeadPrefs["status"] })}>
              {LEAD_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        </div>
      </section>
      <button type="button" className="linkbtn jb-reset" onClick={() => setPrefs({ ...DEFAULT_LEAD_PREFS, view: p.view })}>Reset everything</button>
    </div>
  );
}

/* ---------------- a lead ---------------- */

const Owner = ({ l }: { l: LeadLine }) => (l.owner ? <span className="jb-av" title={`Owner: ${l.owner}`} aria-label={`Owner ${l.owner}`}>{initials(l.owner)}</span> : <span className="muted jb-none">No owner</span>);

function LeadChips({ l }: { l: LeadLine }) {
  return (
    <>
      {l.status === "converted" && <DueChip tone="done">Won · now a client</DueChip>}
      {l.status === "closed" && <DueChip tone="none">Closed</DueChip>}
      {l.notContacted !== null && <DueChip tone={l.notContacted >= 2 ? "late" : "soon"}>{l.notContacted === 0 ? "Not contacted yet" : `Not contacted ${l.notContacted} day${l.notContacted === 1 ? "" : "s"}`}</DueChip>}
      {l.followLate && <DueChip tone="late">Follow-up late</DueChip>}
      {l.noDeal && <DueChip tone="none">No deal yet</DueChip>}
      {l.deals > 0 && <span className="jb-dl none">{l.deals} deal{l.deals === 1 ? "" : "s"}{l.value ? ` · ${pounds(l.value)}` : ""}</span>}
    </>
  );
}

function LeadCard({ l, work }: { l: LeadLine; work: boolean }) {
  const s = useSales();
  const [deal, setDeal] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const open = l.firstDeal ? href("sales", "opp", l.firstDeal) : href("sales", "lead", l.key);
  const addDeal = async () => {
    setErr("");
    const r = createOpp({ title: deal || "", leadKey: l.key, clientKey: l.clientKey || undefined, stage: s.stages[0].key, owner: l.owner || s.me }, s.opps, s.ctx());
    if ("error" in r) { setErr(r.error); return; }
    try { await s.apply({ creates: [{ list: "Opportunities", row: r.opp }], patches: [], log: [r.log], activities: [r.activity] }); setDeal(null); } catch { setErr("That didn't save. Try again."); }
  };
  return (
    <article className={`jb-card ld-card${l.status !== "open" ? ` ${l.status}` : ""}`} role="listitem" aria-label={l.name}>
      <div className="jb-c1">
        <div className="jb-who">
          <a className="jb-cn" href={href("sales", "lead", l.key)}>{l.name}</a>
          <div className="jb-jl">{[l.kind, l.source || "Source not known", l.contact].filter(Boolean).join(" · ")}</div>
        </div>
        <Owner l={l} />
      </div>
      <div className="jb-c2 ld-chips"><LeadChips l={l} /></div>
      {(l.next || l.ask) && <p className="ld-ask">{l.next ? <><Icon name="right" size={11} /> {l.next}{l.nextDue ? <span className="muted"> · {fmtDate(l.nextDue, { year: false })}</span> : null}</> : <>“{l.ask}”</>}</p>}
      <div className="jb-c3">
        <span className="muted ld-last">{l.lastContact ? `Last contact ${fmtDate(l.lastContact, { year: false })}` : `Received ${l.received ? fmtDate(l.received, { year: false }) : "—"}`}</span>
      </div>
      {work && l.status === "open" && (deal === null ? (
        <div className="ld-acts">
          <a className="btn small" href={open} title={l.firstDeal ? "Open the deal to log the call" : "Open the lead"}>Log call</a>
          {l.email ? <a className="btn small" href={`mailto:${l.email}`} title={`Write to ${l.email} in your email app`}>Email</a> : <button type="button" className="btn small" disabled title="No email address">Email</button>}
          <button type="button" className="btn small" onClick={() => setDeal("")}><Icon name="plus" size={12} /> Deal</button>
        </div>
      ) : (
        <form className="ld-deal" onSubmit={(e) => { e.preventDefault(); void addDeal(); }}>
          <input className="input" aria-label={`New deal for ${l.name}`} placeholder="What's it for?" value={deal} autoFocus onChange={(e) => setDeal(e.target.value)} />
          <button type="submit" className="btn small primary" disabled={!deal.trim()}>Add</button>
          <button type="button" className="btn small" onClick={() => { setDeal(null); setErr(""); }}>Cancel</button>
          {err && <p role="alert" className="error-text">{err}</p>}
        </form>
      ))}
      {l.status === "converted" && l.clientKey && <div className="ld-acts"><a className="btn small" href={href("clients", l.clientKey)}>Open client</a></div>}
    </article>
  );
}

function LeadList({ lines }: { lines: LeadLine[] }) {
  return (
    <div className="jb-list">
      <div className="jb-tw">
        <table className="jb-t">
          <thead><tr>
            <th scope="col">Lead</th><th scope="col">Source</th><th scope="col">Where it stands</th><th scope="col">Next step</th><th scope="col">Last contact</th><th scope="col">Owner</th><th scope="col" className="num">Deals</th>
          </tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key}>
                <th scope="row"><a className="jb-cn" href={href("sales", "lead", l.key)}>{l.name}</a><span className="jb-jl">{[l.kind, l.contact, l.email].filter(Boolean).join(" · ")}</span></th>
                <td>{l.source || <span className="muted">Not known</span>}</td>
                <td className="ld-chips"><LeadChips l={l} /></td>
                <td>{l.next || <span className="muted">{l.ask ? `“${l.ask}”` : "—"}</span>}</td>
                <td>{l.lastContact ? fmtDate(l.lastContact, { year: false }) : <span className="muted">Never</span>}</td>
                <td><Owner l={l} /></td>
                <td className="num">{l.deals ? `${l.deals}${l.value ? ` · ${pounds(l.value)}` : ""}` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- quick add ---------------- */

function QuickAdd() {
  const s = useSales();
  const { data, create } = useData();
  const blank = { name: "", source: "", work: "" };
  const [f, setF] = useState(blank);
  const [dups, setDups] = useState<Match[] | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setDups(null); };
  const save = async (override: boolean) => {
    setMsg({}); setBusy(true);
    try {
      const r = await saveLead({ name: f.name, kind: "business", source: f.source, owner: s.me, work: f.work }, override, { s, data, create });
      if ("matches" in r) { setDups(r.matches); return; }
      if ("error" in r) { setMsg({ error: r.error }); return; }
      setMsg({ ok: `${f.name.trim()} added${f.work.trim() ? " with a deal" : ""}.` }); setF(blank); setDups(null);
    } catch { setMsg({ error: "That didn't save. Try again." }); } finally { setBusy(false); }
  };
  return (
    <form className="card ld-quick" aria-label="Add a lead" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
      <h2>Add a lead</h2>
      <div className="ld-qrow">
        <label className="jb-field"><span>Name</span><input className="input" value={f.name} onChange={set("name")} placeholder="Person or business" /></label>
        <label className="jb-field"><span>Source</span><select className="input" value={f.source} onChange={set("source")}><option value="">Not known</option>{s.sources.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="jb-field ld-qwide"><span>What they're asking for</span><input className="input" value={f.work} onChange={set("work")} placeholder="e.g. Annual accounts and tax (starts a deal)" /></label>
        <button type="submit" className="btn primary" disabled={busy || !f.name.trim()}><Icon name="plus" size={14} /> Add</button>
      </div>
      {dups && (
        <div className="ld-dups" role="alert">
          <strong>This may already be in Xproflow</strong>
          <ul className="plain">
            {dups.map((m) => (
              <li key={m.kind + m.key}><strong>{m.title}</strong> <span className="chip">{m.kind === "client" ? "Client" : m.kind === "contact" ? "Contact" : "Lead"}</span> <span className="muted">{m.why.join(", ")}</span>{" "}
                {m.kind === "lead" && <a href={href("sales", "lead", m.key)}>Open this lead</a>}
                {m.kind === "client" && <a href={href("clients", m.key)}>Open this client</a>}
                {m.kind === "contact" && m.clientKey && <a href={href("clients", m.clientKey)}>Open their client</a>}
              </li>
            ))}
          </ul>
          <button type="button" className="btn small" disabled={busy} onClick={() => void save(true)}>It's someone else: create anyway</button>
        </div>
      )}
      {msg.error && <p role="alert" className="error-text">{msg.error}</p>}
      {msg.ok && <p role="status" className="muted ld-ok">{msg.ok} Use New lead for the full details.</p>}
    </form>
  );
}
