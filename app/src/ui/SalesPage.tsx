// Sales: leads, the pipeline board and opportunities. Everything that changes a record goes through lib/sales.ts,
// which also writes the audit line and the timeline entry.
import { useEffect, useState } from "react";
import { fmtDate } from "../lib/domain";
import {
  Match, Opp, createOpp, linkToClient,
} from "../lib/sales";
import { Row } from "../lib/schema";
import { SectionTabs, PlanSection, TabGroup, href, useRoute } from "./bits";
import { useData } from "./data";
import { money, outcomeChip, useSales } from "./salesKit";
import { DealsPage } from "./DealsPage";
import { ProposalDetail, ProposalLinks, ProposalsList } from "./ProposalsPage";
import { EngagementDetail, EngagementsList } from "./EngagementsPage";
import { OnboardingDetail, OnboardingList } from "./OnboardingPage";
import { RevenuePage } from "./FeesPanel";
import { BillingPage } from "./Collections";
import { ReportsPage } from "./ReportsPage";
import { saveLead } from "./leadSave";
import { SalesHome } from "./SalesHome";
import { LeadsPage } from "./LeadsPage";
import { DealPage } from "./DealPage";
import { ProposalsBoard } from "./ProposalsBoard";

const SALES_GROUPS: TabGroup[] = [
  { label: "Overview", items: [{ key: "", label: "Overview", to: "#/sales" }] },
  { label: "Pipeline", items: [{ key: "pipeline", label: "Pipeline", to: "#/sales/pipeline" }, { key: "leads", label: "Leads", to: "#/sales/leads" }] },
  { label: "Proposals", items: [{ key: "proposals", label: "Proposals", to: "#/sales/proposals" }, { key: "engagements", label: "Engagements and onboarding", to: "#/sales/engagements" }] },
  { label: "Money", items: [{ key: "fees", label: "Fees & revenue", to: "#/sales/fees" }, { key: "billing", label: "Billing", to: "#/sales/billing" }] },
];

export function SalesPage() {
  const { parts } = useRoute();
  const s = useSales();
  const sub = parts[1] || "";
  if (!s.can("view")) return <div className="page"><div className="card empty"><p>Sales isn't open to your role. Ask a manager or partner if you need it.</p></div></div>;
  const current = sub === "reports" ? "" : sub === "onboarding" || sub === "onboard" ? "engagements" : sub === "lead" ? "leads" : sub === "opp" ? "pipeline" : sub === "proposal" ? "proposals" : sub === "engagement" ? "engagements" : sub === "onboard" ? "onboarding" : sub;
  const jb = !sub || sub === "pipeline" || sub === "leads" || sub === "opp" || sub === "billing" || (sub === "proposals" && parts[2] !== "all");
  const nl = (close: () => void) => <NewLead onClose={close} />;
  return (
    <div className={`page${jb ? ` jb-page ${!sub ? "sh-page" : sub === "leads" ? "ld-page" : sub === "opp" ? "dp-page" : sub === "proposals" ? "pb-page" : sub === "billing" ? "bl-page" : "dl-page"}` : ""}`}>
      <SectionTabs groups={SALES_GROUPS} current={current} label="Sales" heading="Sales" />
      {!sub && <SalesHome newLead={nl} />}
      {sub === "pipeline" && <DealsPage newLead={nl} />}
      {sub === "leads" && <LeadsPage newLead={nl} />}
      {sub === "lead" && parts[2] && <LeadDetail leadKey={parts[2]} />}
      {sub === "opp" && parts[2] && <DealPage oppKey={parts[2]} />}
      {sub === "proposals" && (parts[2] === "all" ? <><a className="dp-back" href="#/sales/proposals">‹ Proposals</a><h1 className="sh-rh">Every proposal</h1><ProposalsList /></> : <ProposalsBoard />)}
      {sub === "proposal" && parts[2] && <ProposalDetail propKey={parts[2]} />}
      {(sub === "engagements" || sub === "onboarding") && <EngagementsList existing={parts[2] === "existing"} />}
      {sub === "engagement" && parts[2] && <EngagementDetail engKey={parts[2]} />}

      {sub === "fees" && <RevenuePage />}
      {sub === "billing" && <BillingPage />}

      {sub === "onboard" && parts[2] && <OnboardingDetail onbKey={parts[2]} />}
      {sub === "reports" && <><h1 className="sh-rh">Sales reports</h1><ReportsPage /></>}
      {(sub === "engagements" || sub === "onboarding") && <PlanSection id="onboarding" title="Onboarding" open={sub === "onboarding"} key={`o${sub}`}><OnboardingList /></PlanSection>}
    </div>
  );
}

// ------------------------------------------------------------------ a new lead

export function NewLead({ onClose }: { onClose: () => void }) {
  const s = useSales();
  const { data, create } = useData();
  const [f, setF] = useState({ name: "", kind: "business" as "business" | "individual", contactName: "", email: "", phone: "", companyNumber: "", source: "", owner: s.me, work: "", notes: "" });
  const [dups, setDups] = useState<Match[] | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setDups(null); };

  const save = async (override: boolean) => {
    setError(undefined);
    setBusy(true);
    try {
      const r = await saveLead(f, override, { s, data, create });
      if ("matches" in r) { setDups(r.matches); return; }
      if ("error" in r) { setError(r.error); return; }
      window.location.hash = href("sales", "lead", r.leadKey);
    } catch {
      setError("That didn't save. Try again.");
    } finally { setBusy(false); }
  };

  return (
    <form className="card" style={{ padding: 16, marginBottom: 16 }} onSubmit={(e) => { e.preventDefault(); void save(false); }} aria-label="New lead">
      <h2 style={{ marginTop: 0 }}>New lead</h2>
      <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12 }}>
        <label className="doc-field"><span>Name (person or business)</span><input className="input" value={f.name} onChange={set("name")} autoFocus /></label>
        <label className="doc-field"><span>Type</span><select className="input" value={f.kind} onChange={set("kind")}><option value="business">Business</option><option value="individual">Individual</option></select></label>
        <label className="doc-field"><span>Contact name</span><input className="input" value={f.contactName} onChange={set("contactName")} /></label>
        <label className="doc-field"><span>Email</span><input className="input" type="email" value={f.email} onChange={set("email")} /></label>
        <label className="doc-field"><span>Phone</span><input className="input" value={f.phone} onChange={set("phone")} /></label>
        <label className="doc-field"><span>Company number (if known)</span><input className="input" value={f.companyNumber} onChange={set("companyNumber")} /></label>
        <label className="doc-field"><span>Source</span><select className="input" value={f.source} onChange={set("source")}><option value="">Not known</option>{s.sources.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="doc-field"><span>Owner</span><input className="input" value={f.owner} onChange={set("owner")} /></label>
      </div>
      <label className="doc-field" style={{ marginTop: 12 }}><span>What they're asking for (starts an opportunity)</span><input className="input" value={f.work} onChange={set("work")} placeholder="e.g. Annual accounts and tax" /></label>
      <label className="doc-field" style={{ marginTop: 12 }}><span>Notes</span><textarea className="input" rows={3} value={f.notes} onChange={set("notes")} /></label>
      {dups && (
        <div className="card" role="alert" style={{ padding: 12, marginTop: 12, borderColor: "var(--amber-ink)" }}>
          <strong>This may already be in Xproflow</strong>
          <ul className="plain" style={{ margin: "8px 0" }}>
            {dups.map((m) => (
              <li key={m.kind + m.key} style={{ marginBottom: 6 }}>
                <strong>{m.title}</strong> <span className="chip">{m.kind === "client" ? "Client" : m.kind === "contact" ? "Contact" : "Lead"}</span> <span className="muted">{m.why.join(", ")}</span>{" "}
                {m.kind === "lead" && <a href={href("sales", "lead", m.key)}>Open this lead</a>}
                {m.kind === "client" && <a href={href("clients", m.key)}>Open this client</a>}
                {m.kind === "contact" && m.clientKey && <a href={href("clients", m.clientKey)}>Open their client</a>}
              </li>
            ))}
          </ul>
          <p className="muted" style={{ margin: "0 0 8px" }}>If it's the same person, open the record above rather than adding them twice. If a client wants more work, start an opportunity from their client page.</p>
          <button type="button" className="btn" disabled={busy} onClick={() => void save(true)}>It's someone else: create anyway</button>
        </div>
      )}
      {error && <p role="alert" style={{ color: "var(--red-ink)" }}>{error}</p>}
      <div className="row-wrap" style={{ gap: 8, marginTop: 12 }}>
        <button type="submit" className="btn primary" disabled={busy || !f.name.trim()}>Save lead</button>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function LeadDetail({ leadKey }: { leadKey: string }) {
  const s = useSales();
  const { data, create, update } = useData();
  const lead = s.leads.find((l) => l.Key === leadKey);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [pick, setPick] = useState("");
  const [err, setErr] = useState<string>();
  const [notes, setNotes] = useState(String(lead?.Notes || ""));
  useEffect(() => setNotes(String(lead?.Notes || "")), [lead?.Notes]);
  if (!lead) return <div className="card empty"><p>That lead isn't here. <a href="#/sales/leads">Back to leads</a></p></div>;
  const mine = s.opps.filter((o) => o.LeadKey === lead.Key);
  const client = lead.ClientKey ? data.clients.find((c) => c.Key === lead.ClientKey) : undefined;
  const work = s.can("work");
  const run = async (fn: () => Promise<void>) => { setErr(undefined); try { await fn(); } catch { setErr("That didn't save. Try again."); } };
  const addOpp = () => run(async () => {
    const r = createOpp({ title, leadKey: lead.Key, clientKey: client?.Key, stage: s.stages[0].key, owner: s.me }, s.opps, s.ctx());
    if ("error" in r) { setErr(r.error); return; }
    await create("Opportunities", r.opp); await create("SalesLog", r.log); await create("Activities", r.activity);
    setTitle(""); setAdding(false);
  });
  const link = () => run(async () => {
    if (!pick) return;
    await s.apply(linkToClient(lead, pick, s.opps, data.activities as Row[], s.ctx()));
  });
  return (
    <>
      <p><a href="#/sales/leads">← Leads</a></p>
      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <div className="row-wrap" style={{ justifyContent: "space-between", gap: 8 }}>
          <h2 className="sec-h">{lead.Title}</h2>
          {lead.Status === "converted" ? <span className="chip green">Linked to a client</span> : lead.Status === "closed" ? <span className="chip">Closed</span> : <span className="chip blue">Open</span>}
        </div>
        <dl className="kv" style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 14px", marginTop: 12 }}>
          {([["Type", lead.Kind === "individual" ? "Individual" : "Business"], ["Contact", lead.ContactName], ["Email", lead.Email], ["Phone", lead.Phone], ["Source", lead.Source], ["Owner", lead.Owner], ["Received", lead.Received ? fmtDate(String(lead.Received)) : ""]] as [string, unknown][])
            .filter(([, v]) => v).map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt className="muted">{k}</dt><dd style={{ margin: 0 }}>{String(v)}</dd></div>)}
        </dl>
        {client && <p style={{ marginBottom: 0 }}>Client record: <a href={href("clients", client.Key)}>{client.Title}</a></p>}
        <label className="doc-field" style={{ marginTop: 12 }}><span>Notes</span>
          <textarea className="input" rows={3} value={notes} disabled={!work} onChange={(e) => setNotes(e.target.value)} onBlur={() => work && void run(() => s.edit("Leads", lead, { Notes: notes }))} />
        </label>
        {work && lead.Status !== "converted" && (
          <div style={{ marginTop: 12 }}>
            <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
              <select className="input" style={{ maxWidth: 320 }} aria-label="Existing client" value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Link to an existing client…</option>
                {data.clients.map((c) => <option key={c.Key} value={c.Key}>{c.Title}</option>)}
              </select>
              <button type="button" className="btn" disabled={!pick} onClick={link}>Link</button>
              <button type="button" className="btn" onClick={() => run(() => s.edit("Leads", lead, { Status: lead.Status === "closed" ? "open" : "closed" }))}>{lead.Status === "closed" ? "Reopen lead" : "Close lead"}</button>
            </div>
            <p className="muted" style={{ fontSize: 13, margin: "6px 0 0" }}>Linking moves this lead's opportunities and history onto the client. Clients themselves are added by import, so nothing is copied.</p>
          </div>
        )}
      </div>
      <div className="card" style={{ padding: 16 }}>
        <div className="row-wrap" style={{ justifyContent: "space-between" }}><h2 className="sec-h">Opportunities</h2>
          {work && !adding && <button type="button" className="btn small" onClick={() => setAdding(true)}>+ New opportunity</button>}</div>
        {adding && <div className="row-wrap" style={{ gap: 8, marginTop: 10 }}>
          <input className="input" style={{ maxWidth: 360 }} aria-label="Opportunity name" placeholder="What are they asking for?" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          <button type="button" className="btn primary" onClick={addOpp}>Add</button><button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button></div>}
        {err && <p role="alert" style={{ color: "var(--red-ink)" }}>{err}</p>}
        <OppList opps={mine} />
        <ProposalLinks leadKey={lead.Key} opps={mine} />
      </div>
    </>
  );
}

export function OppList({ opps }: { opps: Opp[] }) {
  const s = useSales();
  if (!opps.length) return <p className="muted">None yet.</p>;
  return (
    <ul className="plain" style={{ marginTop: 10 }}>
      {opps.map((o) => {
        const oc = outcomeChip(o);
        return (
          <li key={o.Key} style={{ marginBottom: 6 }}>
            <a href={href("sales", "opp", o.Key)}>{o.Title}</a>{" "}
            {oc ? <span className={`chip ${oc.cls}`}>{oc.label}</span> : <span className="chip blue">{s.stages.find((x) => x.key === o.Stage)?.label || o.Stage}</span>}{" "}
            {money(o.Value) && <span className="muted">{money(o.Value)}</span>}
          </li>
        );
      })}
    </ul>
  );
}

// ------------------------------------------------------------------ on the client page

/** The "Opportunities" card on a client: work being sold to them, and a way to start more. */
export function ClientOpportunities({ clientKey }: { clientKey: string }) {
  const s = useSales();
  const { create } = useData();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState<string>();
  const mine = s.opps.filter((o) => o.ClientKey === clientKey);
  const leads = s.leads.filter((l) => l.ClientKey === clientKey);
  if (!s.can("view") || (!mine.length && !s.can("work"))) return null;
  const add = async () => {
    setErr(undefined);
    const r = createOpp({ title, clientKey, stage: s.stages[0].key, owner: s.me }, s.opps, s.ctx());
    if ("error" in r) { setErr(r.error); return; }
    try { await create("Opportunities", r.opp); await create("SalesLog", r.log); await create("Activities", r.activity); setTitle(""); setAdding(false); } catch { setErr("That didn't save. Try again."); }
  };
  return (
    <section className="card" style={{ padding: 16 }} aria-label="Opportunities">
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <h2 className="sec-h">Opportunities</h2>
        {s.can("work") && !adding && <button type="button" className="btn small" onClick={() => setAdding(true)}>+ New opportunity</button>}
      </div>
      {adding && <div className="row-wrap" style={{ gap: 8, marginTop: 10 }}>
        <input className="input" style={{ maxWidth: 360 }} aria-label="Opportunity name" placeholder="e.g. Payroll services" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <button type="button" className="btn primary" onClick={add}>Add</button><button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button></div>}
      {err && <p role="alert" style={{ color: "var(--red-ink)" }}>{err}</p>}
      <OppList opps={mine} />
      <ProposalLinks clientKey={clientKey} opps={mine} />
      {leads.length > 0 && <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>Came in as a lead: {leads.map((l) => <a key={l.Key} href={href("sales", "lead", l.Key)}>{l.Title}</a>)}</p>}
    </section>
  );
}
