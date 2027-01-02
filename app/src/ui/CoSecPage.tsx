// Co Sec: company secretarial. Overview of what needs attention, every filing, and each company's statutory records.
// Everything that changes a record goes through lib/cosec.ts, which also writes the audit line and the timeline entry.
import { useEffect, useMemo, useState } from "react";
import { fmtDate , todayIso } from "../lib/domain";
import { GROUP_LABEL, NOT_FILED, OPEN_STATUSES, SOURCE_LABEL, STATUS_LABEL, TxStatus, act, canSubmitVia, coSecItems, historyOf, isOpenTx, txIssues, txStatus, verifiedFrom, verifiedOf, officersFromCh, pscsFromCh, TxAction, TxInput, Verified } from "../lib/cosec";
import { filingRows, filingsFrom } from "../lib/cosecHistory";
import { regenerate, resetPlan } from "../lib/cosecReset";
import { chNumber } from "../lib/companiesHouse";
import { Addr, BLANK_ADDR, addrIssues, addrText, formTitle, formDef } from "../lib/cosecForms";
import { ArdInput, EXTENSION_REASONS, WHICH_LABEL, ardAdvice, ardFromPayload, dayMonth, isArdForm, isoOk } from "../lib/cosecArd";
import { GatewayError } from "../lib/cosecGateway";
import { Row } from "../lib/schema";
import { href, useRoute } from "./bits";
import { ShowingOnly, WorkPanel, type PanelLink, type PanelSpec } from "./WorkPanel";
import { listHref } from "../lib/workPanels";
import { useCoSec, useCosecInClient, nameOfClient, isCoSecDemo } from "./cosecKit";
import { cosecRedirect } from "../lib/cosecInClient";
import { useCosecSeals } from "./sealKit";
import { SEAL_LABEL } from "../lib/amlSeal";
import { approveCosecOnServer } from "../lib/serverCalls";
import { getAccessToken } from "../lib/auth";
import { useData } from "./data";
import { CoSecCompany } from "./CoSecCompany";
import { useCompaniesHouse } from "./CompaniesHouse";
import { Cell, PortfolioRow, isDissolved, portfolioRows } from "../lib/portfolio";
import { AddCompany, LevelChip, PortfolioSummary } from "./CoSecFoundation";
import { Tag, tagsFor } from "../lib/cosecProfile";
import { ApprovalPanel } from "./CoSecApproval";
import { Cs01InFiling } from "./CoSecCs01";
import { LEVELS, Level, profileFor } from "../lib/cosecProfile";

const TABS: [string, string, string][] = [["", "Overview", "#/cosec"], ["filings", "Filings", "#/cosec/filings"], ["companies", "Companies", "#/cosec/companies"]];
const dmy = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const chipFor = (s: TxStatus) => (s === "accepted" || s === "external" || s === "completed" ? "green" : s === "rejected" ? "red" : s === "draft" || s === "info" ? "amber" : s === "declined" || s === "cancelled" ? "" : "blue");

export function CoSecPage() {
  const { parts, query } = useRoute();
  const k = useCoSec();
  const sub = parts[1] || "";
  // test: with Co Sec on the client page, a company's address here moves to the client page (so every existing link lands there)
  const [inClient] = useCosecInClient();
  const moveTo = cosecRedirect(parts, inClient);
  useEffect(() => { if (moveTo) location.replace(moveTo); }, [moveTo]);
  if (moveTo) return null;
  if (!k.can("view")) return <div className="page"><div className="card empty"><p>Co Sec isn't open to your role. Ask a manager or partner if you need it.</p></div></div>;
  const current = sub === "filing" ? "filings" : sub === "company" ? "companies" : sub;
  const show = (Object.keys(GROUP_LABEL) as string[]).includes(query.get("show") || "") ? (query.get("show") as keyof typeof GROUP_LABEL) : "";
  const title = sub === "filing" ? "Filing" : TABS.find(([key]) => key === current)?.[1] || "Overview";
  return (
    <div className="page cosec-page">
      <CoSecPanel current={current} show={show} />
      {/* a company's pages have a head of their own (in CoSecCompany); the rest share this one */}
      {sub !== "company" && (
        <header className="cs-hero">
          <span className="cs-eyebrow">Co Sec</span>
          <h1>{title}</h1>
        </header>
      )}
      {!sub && <Overview show={show} />}
      {sub === "filings" && <FilingsList />}
      {sub === "filing" && parts[2] && <FilingDetail txKey={parts[2]} />}
      {sub === "companies" && <Companies />}
      {sub === "company" && parts[2] && <CoSecCompany clientKey={parts[2]} tab={parts[3] || "details"} />}
    </div>
  );
}

/** The short names in the panel for what needs someone (the Overview's headings are the long ones). */
const NEEDS_SHORT: Record<keyof typeof GROUP_LABEL, string> = { review: "Changes to review", approval: "Drafts to approve", submit: "Approved, to file", rejected: "Rejected by Companies House", info: "Needs more information", waiting: "Waiting for Companies House", discrepancy: "Differences at Companies House" };
const NEEDS_TONE: Partial<Record<keyof typeof GROUP_LABEL, "red" | "amber">> = { rejected: "red", discrepancy: "red", approval: "amber", submit: "amber", review: "amber", info: "amber" };

/** Co Sec's panel: its three views, then what needs someone, counted live (each opens the Overview showing only that). */
function CoSecPanel({ current, show }: { current: string; show: string }) {
  const k = useCoSec();
  const today = todayIso();
  const items = useMemo(() => coSecItems(k.data.cosecTx, k.data.clients, k.data.chFlags, today), [k.data.cosecTx, k.data.clients, k.data.chFlags, today]);
  const spec: PanelSpec = {
    title: "Co Sec", icon: "building",
    views: [
      { label: "Overview", to: "#/cosec", icon: "home", on: current === "" && !show },
      { label: "Filings", to: "#/cosec/filings", icon: "letter", on: current === "filings" },
      { label: "Companies", to: "#/cosec/companies", icon: "building", on: current === "companies" },
    ],
    groups: [{ title: "Needs you", items: (Object.keys(GROUP_LABEL) as (keyof typeof GROUP_LABEL)[]).map((g) => {
      const n = items.filter((i) => i.group === g).length;
      return { label: NEEDS_SHORT[g], to: listHref("cosec", { show: g }), count: n, tone: (n ? NEEDS_TONE[g] || "" : "") as PanelLink["tone"], on: show === g };
    }).filter((l) => l.count || l.on) }],
  };
  return <WorkPanel spec={spec} />;
}

function Overview({ show = "" }: { show?: string }) {
  const k = useCoSec();
  const today = todayIso();
  const items = useMemo(() => coSecItems(k.data.cosecTx, k.data.clients, k.data.chFlags, today), [k.data.cosecTx, k.data.clients, k.data.chFlags, today]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const groups = (Object.keys(GROUP_LABEL) as (keyof typeof GROUP_LABEL)[]).filter((g) => !show || g === show).map((g) => ({ g, items: items.filter((i) => i.group === g) })).filter((x) => x.items.length);
  return (
    <div className="stack" style={{ gap: 14 }}>
      {show && <ShowingOnly label={NEEDS_SHORT[show as keyof typeof GROUP_LABEL]} clear="#/cosec" />}
      {!show && <Portfolio />}
      <section className="card pad stack" aria-label="What needs attention">
        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
          <h2 className="sec-h">What needs attention</h2>
          <button type="button" className="btn" disabled={busy || !k.can("edit")} onClick={async () => { setBusy(true); setMsg(""); try { const n = await k.scan(); setMsg(n ? `${n} difference${n === 1 ? "" : "s"} found; draft${n === 1 ? "" : "s"} prepared.` : "No new differences from Companies House."); } catch { setMsg("Couldn't check. Try again."); } finally { setBusy(false); } }}>{busy ? "Checking…" : "Look for changes"}</button>
        </div>
        <p className="muted" style={{ margin: 0 }}>Change a company's details anywhere in the planner and anything that affects the statutory record is prepared here as a draft. Nothing is sent to Companies House until a manager or partner approves it.</p>
        {msg && <p role="status" style={{ margin: 0 }}>{msg}</p>}
        {!groups.length ? <p className="muted" style={{ margin: 0 }}>Nothing waiting. All statutory changes are dealt with.</p> : groups.map(({ g, items: list }) => (
          <div key={g}>
            <h3 style={{ margin: "8px 0 4px" }}>{GROUP_LABEL[g]} <span className="chip">{list.length}</span></h3>
            <ul className="plain">{list.map((i) => (
              <li key={i.key}><a href={i.txKey ? href("cosec", "filing", i.txKey) : href("cosec", "company", i.clientKey)}><strong>{i.clientName}</strong>: {i.title}</a><div className="cell-sub">{i.detail}</div></li>
            ))}</ul>
          </div>
        ))}
      </section>
    </div>
  );
}

type SortKey = "name" | "number" | "ard" | "accounts" | "ct" | "ctPay" | "csDate" | "cs" | "vat" | "vatNumber" | "payroll" | "cis";
const sortValue = (r: PortfolioRow, k: SortKey): string => {
  switch (k) {
    case "name": return r.name.toLowerCase();
    case "number": return r.number;
    case "ard": return r.ard ? `${String(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(r.ard.split(" ")[1]) + 1).padStart(2, "0")}${r.ard.split(" ")[0].padStart(2, "0")}` : "~";
    case "accounts": return r.accounts.date || "~";
    case "ct": return r.ct.date || "~";
    case "ctPay": return r.ctPay.date || "~";
    case "payroll": return r.payroll.date || "~";
    case "cis": return r.cis.date || "~";
    case "csDate": return r.csDate || "~";
    case "cs": return r.cs.date || "~";
    case "vat": return r.vat.date || "~";
    case "vatNumber": return r.vatNumber || "~";
  }
};

/** Every company with its statutory dates at a glance, as Inform Direct's portfolio does. */
function Portfolio() {
  const k = useCoSec();
  const ch = useCompaniesHouse();
  const today = todayIso();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [level, setLevelFilter] = useState<Level | "">("");
  const [adding, setAdding] = useState(false);
  const [tag, setTag] = useState<Tag | "">("");
  const all = useMemo(() => portfolioRows(k.data.clients, k.data.jobs, k.data.clientServices, k.data.cosecTx, today, k.data.services), [k.data.clients, k.data.jobs, k.data.clientServices, k.data.cosecTx, today, k.data.services]);
  const byKey = new Map(k.data.clients.map((c) => [String(c.Key), c]));
  const tagged = (r: PortfolioRow) => !tag || tagsFor(byKey.get(r.key)!, k.data.cosecProfiles, r, today).includes(tag);
  const match = (r: PortfolioRow) => tagged(r) && (!level || profileFor(byKey.get(r.key)!, k.data.cosecProfiles).level === level) && (!q.trim() || `${r.name} ${r.number} ${r.vatNumber}`.toLowerCase().includes(q.trim().toLowerCase()));
  const order = (a: PortfolioRow, b: PortfolioRow) => sort.dir * sortValue(a, sort.key).localeCompare(sortValue(b, sort.key)) || a.name.localeCompare(b.name);
  const current = all.filter((r) => !isDissolved(byKey.get(r.key)!) && match(r)).sort(order);
  const gone = all.filter((r) => isDissolved(byKey.get(r.key)!) && match(r)).sort(order);
  const checked = all.map((r) => r.checkedAt).filter(Boolean).sort().pop();
  const running = ch.progress.running;
  const head = (key: SortKey, label: string) => (
    <th scope="col" style={{ maxWidth: 130, verticalAlign: "bottom" }} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="linkbtn" style={{ minHeight: 0, padding: 0, font: "inherit", color: "inherit", fontWeight: 600, whiteSpace: "normal", textAlign: "left" }} onClick={() => setSort({ key, dir: sort.key === key ? (sort.dir === 1 ? -1 : 1) : 1 })}>{label}{sort.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button>
    </th>
  );
  const pill = (c: Cell, withDate = false) => !c.date ? <span className="muted">—</span> : (
    <span style={{ display: "inline-flex", flexDirection: withDate ? "column" : "row", alignItems: "flex-start", gap: withDate ? 3 : 6 }} title={c.from === "app" ? "From the planner's open job. Not yet checked at Companies House." : c.from === "ch" ? "From Companies House" : undefined}>
      {withDate && <span className="mono" style={{ whiteSpace: "nowrap" }}>{dmy(c.date)}{c.from === "app" && <span className="muted" aria-hidden="true"> *</span>}</span>}
      {c.pill && <span className={`chip ${c.pill.tone}`} style={{ whiteSpace: "nowrap" }}>{c.pill.text}</span>}
      {c.from === "app" && !withDate && <span className="muted" aria-hidden="true">*</span>}
    </span>
  );
  return (
    <section className="card pad stack" aria-label="Portfolio">
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <h2 className="sec-h">Portfolio <span className="muted" style={{ fontSize: 15, fontWeight: 400 }}>{current.length} {current.length === 1 ? "company" : "companies"}</span></h2>
        <span className="row-wrap">
          <select className="input" aria-label="Filter by the practice's role" value={level} onChange={(e) => setLevelFilter(e.target.value as Level | "")} style={{ width: "auto" }}><option value="">All roles</option>{LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select>
          <input className="input" placeholder="Find by name, number or VAT" aria-label="Find a company" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} />
          {k.can("edit") && <button type="button" className="btn" onClick={() => setAdding(!adding)}>{adding ? "Close" : "Add company"}</button>}
          <button type="button" className="btn" disabled={running} onClick={() => void ch.run()}>{running ? "Checking…" : "Refresh from Companies House"}</button>
        </span>
      </div>
      <PortfolioSummary rows={all} active={tag} onPick={setTag} />
      {tag && <p role="status" style={{ margin: 0 }}>Showing the {current.length} {current.length === 1 ? "company" : "companies"} in the highlighted box. <button type="button" className="linkbtn" onClick={() => setTag("")}>Show all companies</button></p>}
      {adding && <AddCompany onClose={() => setAdding(false)} />}
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Accounts and confirmation statement dates come from Companies House (hover a confirmation statement date to see the date it is made up to){checked ? `, last checked ${fmtDate(checked.slice(0, 10))}` : ""}. The tax return date is the planner's open Corporation Tax job (12 months after that period ends), so it can be for an earlier period than the accounts date beside it. VAT comes from the planner's VAT job. * marks a date taken from the planner because that company hasn't been checked at Companies House yet.</p>
      <div className="table-wrap"><table className="grid pf" style={{ minWidth: 1000 }}>
        <thead><tr>{head("name", "Company")}{head("accounts", "Latest date to submit accounts")}{head("ct", "Next tax return due")}{head("ctPay", "Corporation tax payment due")}{head("cs", "Latest date to submit confirmation statement")}{head("vat", "Next VAT due")}{head("payroll", "Payroll due")}{head("cis", "CIS return due")}<th scope="col" style={{ verticalAlign: "bottom" }}>Other statutory</th></tr></thead>
        <tbody>{current.length ? current.map((r) => (
          <tr key={r.key}>
            <td style={{ minWidth: 150 }}><a href={href("cosec", "company", r.key)}>{r.name}</a> <LevelChip client={byKey.get(r.key)!} />{r.openFilings > 0 && <> <a className="chip amber" href={href("cosec", "filings")} title="A filing is waiting">{r.openFilings}</a></>}
              <div className="muted mono" style={{ fontSize: 11 }}>{r.number}{r.ard ? ` · year end ${r.ard}` : ""}{r.vatNumber ? ` · VAT ${r.vatNumber}` : ""}</div></td>
            <td>{pill(r.accounts, true)}</td>
            <td>{pill(r.ct, true)}</td>
            <td>{pill(r.ctPay, true)}</td>
            
            <td title={r.csDate ? `Made up to ${dmy(r.csDate)}` : undefined}>{pill(r.cs, true)}{r.csByClient && <span className="chip" style={{ marginTop: 3, display: "inline-block" }}>Client files</span>}</td>
            <td>{pill(r.vat, true)}</td>
            
            <td>{pill(r.payroll, true)}</td>
            <td>{pill(r.cis, true)}</td>
            <td>{r.other.length ? r.other.map((o) => <div key={o.label + o.cell.date} style={{ fontSize: 11.5 }}><span className="muted">{o.label}</span> {pill(o.cell, true)}</div>) : <span className="muted">—</span>}</td>
          </tr>)) : <tr><td colSpan={9} className="muted">No companies match.</td></tr>}</tbody>
      </table></div>
      {gone.length > 0 && (
        <>
          <h3 style={{ margin: "8px 0 0" }}>Dissolved or being struck off</h3>
          <div className="table-wrap"><table className="grid" style={{ minWidth: 520 }}>
            <thead><tr><th scope="col">Company name</th><th scope="col">Number</th><th scope="col">Status</th></tr></thead>
            <tbody>{gone.map((r) => <tr key={r.key}><td><a href={href("cosec", "company", r.key)}>{r.name}</a></td><td className="mono">{r.number}</td><td><span className="chip amber">{r.status}</span></td></tr>)}</tbody>
          </table></div>
        </>
      )}
    </section>
  );
}

function FilingsList() {
  const k = useCoSec();
  const [show, setShow] = useState<"all" | "system" | "ch">("system");
  const [closed, setClosed] = useState(false);
  const all = useMemo(() => filingRows(k.data.cosecTx, k.companies, verifiedOf, { showClosed: closed }), [k.data.cosecTx, k.companies, closed]);
  const rows = all.filter((r) => show === "all" || r.source === show);
  return (
    <section className="card pad stack" aria-label="Filings">
      <ResetFilings />
      <p className="muted" style={{ margin: 0 }}>Filings are what Companies House shows for each company, and have no status. Only filings being prepared here show a status: draft, or approved and waiting to be filed.</p>
      <div className="row-wrap">
        <select className="input" aria-label="Which filings" value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
          <option value="all">Everything</option><option value="system">Being prepared here</option><option value="ch">Filed at Companies House</option>
        </select>
        <label className="row-wrap"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> Include closed filings prepared here</label>
        <span className="muted">{rows.length} filing{rows.length === 1 ? "" : "s"}</span>
      </div>
      {!rows.length ? <p className="muted">No filings to show. Companies House's filing history comes in when a company is checked.</p> : (
        <div className="table-wrap"><table className="grid" style={{ minWidth: 720 }}>
          <thead><tr><th scope="col">Date</th><th scope="col">Company</th><th scope="col">Form</th><th scope="col">What</th><th scope="col">Status</th></tr></thead>
          <tbody>{rows.slice(0, 400).map((r) => (
            <tr key={r.key}>
              <td>{fmtDate(r.date)}</td>
              <td><a href={href("cosec", "company", r.clientKey)}>{r.clientName}</a></td>
              <td>{r.form}</td>
              <td>{r.source === "system" ? <a href={href("cosec", "filing", String(r.txKey))}>{r.ref} · {r.what}</a> : r.what}</td>
              <td>{r.source === "system" ? <span className={`chip ${chipFor(r.status as any)}`}>{STATUS_LABEL[r.status as TxStatus]}</span> : ""}</td>
            </tr>))}</tbody>
        </table></div>
      )}
    </section>
  );
}

/**
 * TEMPORARY. Clears the unfiled drafts that change detection prepared (and the records that stop them being picked up again), reads every
 * company from Companies House again, and prepares the filings that adding each company fresh would give. Filed filings and ones started by
 * hand are kept. The logic is in lib/cosecReset. Remove this once Co Sec's filings are settled.
 */
function ResetFilings() {
  const k = useCoSec();
  const ch = useCompaniesHouse();
  const { removeMany } = useData();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const plan = useMemo(() => resetPlan({ txs: k.data.cosecTx, events: k.data.cosecEvents }), [k.data.cosecTx, k.data.cosecEvents]);
  const companies = useMemo(() => k.companies.filter((c) => !isDissolved(c)), [k.companies]);
  if (!k.can("approve")) return null;
  const run = async () => {
    const ok = window.confirm(`Reset filings (temporary)\n\nThis permanently removes ${plan.txs.length} unfiled draft${plan.txs.length === 1 ? "" : "s"} that the planner prepared itself, and ${plan.events.length} related record${plan.events.length === 1 ? "" : "s"}. It then reads ${companies.length} compan${companies.length === 1 ? "y" : "ies"} from Companies House and prepares the filings that adding each one fresh would give.\n\nNothing already filed or sent is touched, and neither is anything you started by hand. Nothing is sent to Companies House.\n\nContinue?`);
    if (!ok) return;
    setBusy(true); setMsg(undefined);
    try {
      const snap = k.snap(); const now = new Date().toISOString();
      const verified: Record<string, Verified> = {}; const failed: string[] = [];
      let i = 0;
      for (const c of companies) {
        setProgress(`Reading Companies House: ${++i} of ${companies.length}`);
        try {
          const num = chNumber(c as any);
          const profile = await ch.get(`company/${num}`);
          const history = await ch.get(`company/${num}/filing-history?items_per_page=100`).catch(() => null);
          verified[String(c.Key)] = verifiedFrom(profile, now, history ? filingsFrom(history) : verifiedOf(c).history);
        } catch { failed.push(String(c.Title)); }
      }
      setProgress("Removing the old drafts");
      const { plan: done, write } = regenerate(snap, verified, k.ctx());
      await removeMany("CoSecTransactions", done.txs);
      await removeMany("CoSecEvents", done.events);
      setProgress("Preparing the filings again");
      for (const c of companies) if (verified[String(c.Key)]) await k.update("Clients", c, { CHVerified: JSON.stringify(verified[String(c.Key)]) }, { source: "ch-sync" });
      await k.apply(write);
      const n = write.found;
      setMsg({ ok: !failed.length, text: `Removed ${done.txs.length} draft${done.txs.length === 1 ? "" : "s"}. ${n ? `Prepared ${n} filing${n === 1 ? "" : "s"} from what Companies House shows now.` : "Companies House agrees with the planner, so nothing needs filing."}${failed.length ? ` Couldn't read ${failed.length} from Companies House, so their old record was used: ${failed.slice(0, 5).join(", ")}${failed.length > 5 ? "…" : ""}.` : ""}` });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error && e.message ? `Stopped part way: ${e.message}. Run it again to finish.` : "Stopped part way. Run it again to finish." }); } finally { setBusy(false); setProgress(""); }
  };
  return (
    <div className="card pad stack" role="group" aria-label="Reset filings (temporary)" style={{ borderStyle: "dashed" }}>
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <strong>Reset filings <span className="chip amber">temporary</span></strong>
        <button type="button" className="btn" disabled={busy} onClick={() => void run()}>{busy ? progress || "Working…" : "Reset and prepare filings again"}</button>
      </div>
      <p className="muted" style={{ margin: 0 }}>Removes the {plan.txs.length} unfiled draft{plan.txs.length === 1 ? "" : "s"} the planner prepared itself, then works out the filings from Companies House as if each company had just been added. Anything already filed, and anything started by hand, is kept.</p>
      {msg && <p role={msg.ok ? "status" : "alert"} style={{ margin: 0, color: msg.ok ? "var(--green)" : "var(--red-ink)" }}>{msg.text}</p>}
    </div>
  );
}

function Companies() {
  const k = useCoSec();
  const ch = useCompaniesHouse();
  const [q, setQ] = useState("");
  const rows = k.companies.filter((c) => !q.trim() || `${c.Title} ${c.CompanyNumber}`.toLowerCase().includes(q.trim().toLowerCase()));
  const importable = (c: Row) => !isDissolved(c) && !!String(c.CompanyNumber || "").trim();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const chosen = k.companies.filter((c) => picked.has(String(c.Key)) && importable(c));
  const toggle = (key: string) => setPicked((p) => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const shown = rows.filter(importable).map((c) => String(c.Key));
  const allShown = shown.length > 0 && shown.every((x) => picked.has(x));
  /** Reads officers and people with significant control from Companies House for each chosen company and adds the ones not already on the registers. */
  const bulk = async () => {
    setBusy(true); setMsg(undefined);
    let o = 0, p = 0; const failed: string[] = [];
    try {
      let i = 0;
      for (const c of chosen) {
        setProgress(`Importing ${++i} of ${chosen.length}: ${String(c.Title)}`);
        try {
          const num = chNumber(c as any);
          const [offList, pscList] = await Promise.all([ch.get(`company/${num}/officers?items_per_page=100`), ch.get(`company/${num}/persons-with-significant-control?items_per_page=100`)]);
          const cx = k.ctx();
          const off = officersFromCh(c, offList, k.data.cosecOfficers, cx), pscs = pscsFromCh(c, pscList, k.data.cosecPscs, cx);
          await k.apply({ patches: [], log: [], activities: [], creates: [...off.map((row) => ({ list: "CoSecOfficers" as const, row })), ...pscs.map((row) => ({ list: "CoSecPscs" as const, row }))] });
          o += off.length; p += pscs.length;
        } catch (e) { failed.push(String(c.Title)); if ((e as any)?.code === "rate-limited" || (e as any)?.code === "unauthorised" || (e as any)?.code === "not-configured") throw e; }
        await new Promise((r) => setTimeout(r, 300)); // well inside Companies House's limit of 600 calls per 5 minutes
      }
      setMsg({ ok: !failed.length, text: `Brought in ${o} officer${o === 1 ? "" : "s"} and ${p} person${p === 1 ? "" : "s"} with significant control across ${chosen.length - failed.length} compan${chosen.length - failed.length === 1 ? "y" : "ies"}. Residential addresses are not public: add them by hand.${failed.length ? ` Couldn't read ${failed.length}: ${failed.slice(0, 5).join(", ")}${failed.length > 5 ? "…" : ""}.` : ""}` });
    } catch (e) { setMsg({ ok: false, text: `Stopped after ${o} officers and ${p} people with significant control: ${e instanceof Error && e.message ? e.message : "Companies House could not be reached"}. Run it again to carry on; ones already brought in are skipped.` }); } finally { setBusy(false); setProgress(""); }
  };
  return (
    <section className="card pad stack" aria-label="Companies">
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <input className="input" placeholder="Search by name or number" aria-label="Search companies" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
        {k.can("edit") && <button type="button" className="btn" disabled={busy || !chosen.length} onClick={() => void bulk()}>{busy ? progress || "Working…" : `Import officers and PSCs for ${chosen.length} selected`}</button>}
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} style={{ margin: 0, color: msg.ok ? "var(--green)" : "var(--red-ink)" }}>{msg.text}</p>}
      <div className="table-wrap"><table className="grid" style={{ minWidth: 700 }}>
        <thead><tr>
          <th scope="col" style={{ width: 32 }}><input type="checkbox" aria-label="Select every company shown" checked={allShown} onChange={() => setPicked((p) => { const n = new Set(p); for (const x of shown) { if (allShown) n.delete(x); else n.add(x); } return n; })} /></th>
          <th scope="col">Company</th><th scope="col">Number</th><th scope="col">Officers</th><th scope="col">PSCs</th><th scope="col">Filings open</th><th scope="col">Checked at Companies House</th></tr></thead>
        <tbody>{rows.map((c) => {
          const open = k.data.cosecTx.filter((t) => t.ClientKey === c.Key && isOpenTx(t)).length;
          let at = ""; try { at = JSON.parse(String(c.CHVerified || "{}")).at || ""; } catch { /* none */ }
          return (
            <tr key={String(c.Key)}>
              <td>{importable(c) ? <input type="checkbox" aria-label={`Select ${String(c.Title)}`} checked={picked.has(String(c.Key))} onChange={() => toggle(String(c.Key))} /> : null}</td>
              <td><a href={href("cosec", "company", String(c.Key))}>{String(c.Title)}</a></td><td>{String(c.CompanyNumber)}</td>
              <td>{k.data.cosecOfficers.filter((o) => o.ClientKey === c.Key && o.Status === "current").length}</td>
              <td>{k.data.cosecPscs.filter((o) => o.ClientKey === c.Key && o.Status === "current").length}</td>
              <td>{open ? <span className="chip amber">{open}</span> : "None"}</td>
              <td>{at ? fmtDate(at.slice(0, 10)) : <span className="muted">Not yet</span>}</td>
            </tr>);
        })}</tbody>
      </table></div>
    </section>
  );
}

// ------------------------------------------------------------------ the review screen

const Field = ({ label, value, onChange, disabled, type = "text", wide }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; type?: string; wide?: boolean }) => (
  <label className="doc-field" style={wide ? { gridColumn: "1 / -1" } : undefined}><span>{label}</span><input className="input" type={type} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} /></label>
);

/** The details of a change of accounting reference date. A draft made by editing the client's year end has only the new date; one started from the company also has the period's dates, which the extension and shortening rules are checked against. */
function ArdDraftFields({ p, disabled, setP }: { p: Record<string, any>; disabled: boolean; setP: (patch: Record<string, unknown>) => void }) {
  const { structured, input } = ardFromPayload(p);
  if (!structured) return (
    <>
      <Field label="New accounting reference date (for example 30 June)" value={String(p.newDate || "")} disabled={disabled} onChange={(v) => setP({ newDate: v })} />
      <p className="muted" style={{ margin: 0 }}>This draft has only the new date. To have the extension and shortening rules checked, prepare it from the company's Filings tab with Change accounting reference date, which keeps the period's dates.</p>
    </>
  );
  const extending = isoOk(String(input.periodEnd)) && isoOk(String(input.newEnd)) && String(input.newEnd) > String(input.periodEnd);
  const advice = ardAdvice({ which: input.which || "current", periodStart: String(input.periodStart), periodEnd: String(input.periodEnd), newEnd: String(input.newEnd), extendedWithinFiveYears: input.extendedWithinFiveYears, extensionReason: input.extensionReason } as ArdInput, todayIso());
  const five = input.extendedWithinFiveYears === true ? "yes" : input.extendedWithinFiveYears === false ? "no" : "";
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
        <div className="doc-field"><span>Period being changed</span><strong>{WHICH_LABEL[input.which || "current"]}</strong></div>
        <Field label="Period started" type="date" value={String(input.periodStart)} disabled={disabled} onChange={(v) => setP({ periodStart: v })} />
        <Field label="Period currently ends" type="date" value={String(input.periodEnd)} disabled={disabled} onChange={(v) => setP({ periodEnd: v })} />
        <Field label="Period will now end" type="date" value={String(input.newEnd)} disabled={disabled} onChange={(v) => setP({ newPeriodEnd: v, newDate: dayMonth(v) })} />
      </div>
      {extending && (
        <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
          <label className="doc-field"><span>Extended an accounting period in the last five years?</span>
            <select className="input" disabled={disabled} value={five} onChange={(e) => setP({ extendedWithinFiveYears: e.target.value === "" ? null : e.target.value === "yes" })}><option value="">Not answered</option><option value="no">No</option><option value="yes">Yes</option></select></label>
          <label className="doc-field"><span>Exception that applies, if any</span>
            <select className="input" disabled={disabled} value={String(input.extensionReason || "")} onChange={(e) => setP({ extensionReason: e.target.value })}><option value="">None</option>{EXTENSION_REASONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        </div>)}
      {advice.length > 0 && <ul className="plain muted" aria-label="Before you file" style={{ margin: 0 }}>{advice.map((x) => <li key={x}>{x}</li>)}</ul>}
    </div>
  );
}

export function AddressEditor({ value, onChange, disabled }: { value: Partial<Addr>; onChange: (a: Addr) => void; disabled?: boolean }) {
  const a = { ...BLANK_ADDR, ...value };
  const set = (f: keyof Addr, v: string) => onChange({ ...a, [f]: v });
  return (
    <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
      <Field label="Building name or number" value={a.premises} disabled={disabled} onChange={(v) => set("premises", v)} />
      <Field label="Street (first line)" value={a.line1} disabled={disabled} onChange={(v) => set("line1", v)} />
      <Field label="Second line" value={a.line2} disabled={disabled} onChange={(v) => set("line2", v)} />
      <Field label="Town" value={a.town} disabled={disabled} onChange={(v) => set("town", v)} />
      <Field label="County" value={a.county} disabled={disabled} onChange={(v) => set("county", v)} />
      <Field label="Postcode" value={a.postcode} disabled={disabled} onChange={(v) => set("postcode", v)} />
      <Field label="Country" value={a.country} disabled={disabled} onChange={(v) => set("country", v)} />
    </div>
  );
}

const DETAIL_FIELDS: [string, string][] = [["Title", "Title"], ["First", "First names"], ["Last", "Last name"], ["CorporateName", "Corporate name"], ["DOB", "Date of birth (YYYY-MM-DD)"], ["Nationality", "Nationality"], ["Occupation", "Occupation"], ["CountryOfResidence", "Country of residence"], ["ServiceAddress", "Service address"], ["ResidentialAddress", "Residential address"]];

function FilingDetail({ txKey }: { txKey: string }) {
  const k = useCoSec();
  const seals = useCosecSeals();
  const { refreshList } = useData();
  const tx = k.data.cosecTx.find((t) => t.Key === txKey);
  const [payload, setPayload] = useState<Record<string, any> | null>(null);
  const [note, setNote] = useState("");
  const [ref, setRef] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  if (!tx) return <div className="card empty"><p>That filing isn't here. <a href={href("cosec", "filings")}>Back to filings</a></p></div>;
  const st = txStatus(tx);
  const client = k.data.clients.find((c) => c.Key === tx.ClientKey);
  const stored = (() => { try { return JSON.parse(String(tx.Payload || "{}")); } catch { return {}; } })();
  const p = payload ?? stored;
  const editable = ["draft", "info", "approved", "rejected"].includes(st) && k.can("edit");
  const dirty = payload !== null && JSON.stringify(payload) !== JSON.stringify(stored);
  const form = String(tx.Form);
  const run = async (what: () => Promise<void>) => { setBusy(true); setMsg(undefined); try { await what(); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "That didn't save." }); } finally { setBusy(false); } };
  const doAct = (action: TxAction, input: TxInput = {}, ok = "Done.") => run(async () => {
    // An approval goes through the server, which re-checks it and seals it (unless there are unsaved edits, or the server part isn't set up).
    if (action === "approve" && !dirty && !isCoSecDemo()) {
      const local = act(tx, action, input, k.cfg, k.ctx(), k.snap());
      if ("error" in local) return setMsg({ ok: false, text: local.error });
      const r = await approveCosecOnServer(String(tx.Key), String(input.note || ""), getAccessToken);
      if (r.ok) { await Promise.all((["CoSecTransactions", "Activities"] as const).map((l) => refreshList(l).catch(() => undefined))); setNote(""); return setMsg({ ok: true, text: `${ok} Approved and sealed by the server (approver: ${r.data.by}).` }); }
      if (!r.unavailable) return setMsg({ ok: false, text: r.message });
    }
    const live = { ...tx, Payload: JSON.stringify(p) };
    const w = act(dirty && action === "approve" ? live : tx, action, input, k.cfg, k.ctx(), k.snap());
    if ("error" in w) return setMsg({ ok: false, text: w.error });
    await k.apply(w); setPayload(null); setNote(""); setMsg({ ok: true, text: ok });
  });
  const save = () => run(async () => {
    const w = act(tx, "edit", { payload: p, ...(isArdForm(form) && String(p.newDate || "").trim() ? { after: String(p.newDate) } : {}) }, k.cfg, k.ctx(), k.snap());
    if ("error" in w) return setMsg({ ok: false, text: w.error });
    await k.apply(w); setPayload(null); setMsg({ ok: true, text: "Saved. It needs approving again." });
  });
  const issues = txIssues({ ...tx, Payload: JSON.stringify(p) });
  const submit = () => run(async () => {
    if (!client) return setMsg({ ok: false, text: "The company isn't in the planner." });
    const auth = String(client.CHAuthCode || "").trim();
    if (!auth) return setMsg({ ok: false, text: "Add the company's Companies House authentication code first (on its client record)." });
    const sent = await k.gateway.submit(tx, { number: String(client.CompanyNumber), name: String(client.Title), authCode: auth });
    const w = act(tx, "submitted", { gatewayRef: sent.gatewayRef }, k.cfg, k.ctx(), k.snap());
    if ("error" in w) return setMsg({ ok: false, text: w.error });
    await k.apply(w); setMsg({ ok: true, text: sent.test ? `Sent to the Companies House TEST service (${sent.gatewayRef}). Nothing is filed for real until the practice is approved to go live.` : `Submitted to Companies House (${sent.gatewayRef}).` });
  });
  const check = () => run(async () => {
    const r = await k.gateway.status(String(tx.GatewayRef));
    const w = act(tx, "result", { result: { status: r.status, chRef: r.chRef, reason: r.reason } }, k.cfg, k.ctx(), k.snap());
    if ("error" in w) return setMsg({ ok: false, text: w.error });
    await k.apply(w);
    setMsg({ ok: true, text: r.status === "pending" ? "Companies House hasn't answered yet." : r.status === "accepted" ? "Accepted. The statutory record is updated." : "Rejected. The draft is kept so you can fix it." });
  });
  const setP = (patch: Record<string, unknown>) => setPayload({ ...p, ...patch });
  const details = (p.details || {}) as Row;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <section className="card pad stack" aria-label="Filing">
        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
          <h2 className="sec-h">{form}: {formTitle(form)}</h2>
          <span className={`chip ${chipFor(st)}`}>{STATUS_LABEL[st]}</span>
          {tx.ApprovedBy && seals[String(tx.Key)] && <span className={`chip ${seals[String(tx.Key)] === "changed" ? "red" : seals[String(tx.Key)] === "sealed" ? "green" : ""}`} title={`Approved by ${String(tx.ApprovedBy)}`}>{SEAL_LABEL[seals[String(tx.Key)]]}</span>}
        </div>
        {(st !== "accepted" && st !== "external" && st !== "completed" && !formDef(form)?.noFiling) && <p role="note" className="chip amber" style={{ alignSelf: "flex-start" }}>{NOT_FILED}</p>}
        <dl className="kv" style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "6px 16px", margin: 0 }}>
          <dt>Company</dt><dd><a href={href("cosec", "company", String(tx.ClientKey))}>{nameOfClient(k.data, tx.ClientKey)}</a></dd>
          <dt>Reference</dt><dd>{String(tx.Ref)}</dd>
          <dt>Transaction</dt><dd>{form} · {String(tx.Title)}</dd>
          {tx.Before ? <><dt>Previous</dt><dd>{String(tx.Before)}</dd></> : null}
          <dt>Proposed</dt><dd>{String(tx.After)}</dd>
          <dt>Source</dt><dd>{SOURCE_LABEL[String(tx.Source)] || String(tx.Source)}</dd>
          <dt>Changed by</dt><dd>{String(tx.CreatedBy) || "System"}</dd>
          <dt>Change date</dt><dd>{String(tx.Created).slice(0, 16).replace("T", " ")}</dd>
          <dt>Assigned to</dt><dd>{String(tx.Assignee) || "Nobody yet"}</dd>
          {tx.Clarification ? <><dt>Question</dt><dd>{String(tx.Clarification)}</dd></> : null}
          {tx.RejectReason ? <><dt>Rejected because</dt><dd>{String(tx.RejectReason)}</dd></> : null}
          {tx.GatewayRef ? <><dt>Gateway reference</dt><dd>{String(tx.GatewayRef)}</dd></> : null}
          {tx.ChRef ? <><dt>Companies House reference</dt><dd>{String(tx.ChRef)}</dd></> : null}
        </dl>
      </section>

      <section className="card pad stack" aria-label="Draft details">
        <h3 style={{ margin: 0 }}>Draft details</h3>
        {form === "AD01" && <AddressEditor value={p.address || {}} disabled={!editable} onChange={(a) => setP({ address: a })} />}
        {form === "NM01" && <Field label="New company name" value={String(p.newName || "")} disabled={!editable} onChange={(v) => setP({ newName: v })} />}
        {isArdForm(form) && <ArdDraftFields p={p} disabled={!editable} setP={setP} />}
        {(form.startsWith("AP") || form.startsWith("LLAP") || form === "SH01" || form.startsWith("PSC0") && p.op === "appoint") && (
          <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            <Field label="Date" type="date" value={String(p.date || "")} disabled={!editable} onChange={(v) => setP({ date: v })} />
            {form !== "SH01" && DETAIL_FIELDS.map(([f, l]) => <Field key={f} label={l} value={String(details[f] ?? "")} disabled={!editable} onChange={(v) => setP({ details: { ...details, [f]: v } })} />)}
            {form === "SH01" && [["Holder", "Holder"], ["Class", "Class"], ["Number", "Number of shares"], ["NominalValue", "Nominal value"], ["PaidPerShare", "Paid per share"], ["Currency", "Currency"]].map(([f, l]) => <Field key={f} label={l} value={String(details[f] ?? "")} disabled={!editable} onChange={(v) => setP({ details: { ...details, [f]: v } })} />)}
          </div>
        )}
        {form === "CS01" && <Cs01InFiling tx={tx} client={client} />}
        {form === "STT" && (
          <div className="form-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            <Field label="Transferor" value={String(p.from || "")} disabled={!editable} onChange={(v) => setP({ from: v })} />
            <Field label="Transferee" value={String(p.to || "")} disabled={!editable} onChange={(v) => setP({ to: v })} />
            <Field label="Class" value={String(p.class || "")} disabled={!editable} onChange={(v) => setP({ class: v })} />
            <Field label="Number of shares" value={String(p.number || "")} disabled={!editable} onChange={(v) => setP({ number: Number(v) || v })} />
            <Field label="Date of transfer" type="date" value={String(p.date || "")} disabled={!editable} onChange={(v) => setP({ date: v })} />
            <Field label="Consideration" value={String(p.consideration || "")} disabled={!editable} onChange={(v) => setP({ consideration: v })} />
          </div>
        )}
        {(/^(TM|LLTM)/.test(form) || form === "PSC07") && <Field label="Date it ended" type="date" value={String(p.date || "")} disabled={!editable} onChange={(v) => setP({ date: v })} />}
        {p.changes && Object.keys(p.changes).length > 0 && (
          <div className="table-wrap"><table className="grid"><thead><tr><th scope="col">Detail</th><th scope="col">Was</th><th scope="col">Now</th></tr></thead>
            <tbody>{Object.entries(p.changes as Record<string, string>).map(([f, v]) => <tr key={f}><td>{f}</td><td>{String(p.before?.[f] || "")}</td><td>{v}</td></tr>)}</tbody></table></div>
        )}
        {issues.length > 0 && <p role="alert" style={{ margin: 0, color: "var(--amber-ink)" }}>Still needed before approval: {issues.join(", ")}.</p>}
        {!formTitle(form) && null}
        {formDef(form)?.noFiling && <p className="muted" style={{ margin: 0 }}>Nothing is filed with Companies House for a share transfer. Once approved, completing it records it in the share ledger and register, and the next confirmation statement reports it.</p>}
        {!canSubmitVia(tx) && !formDef(form)?.noFiling && <p className="muted" style={{ margin: 0 }}>{form} can't be sent from the planner yet. Approve it, file it at Companies House, then record it as filed externally.</p>}
      </section>

      <ApprovalPanel tx={tx} client={client} />

      <section className="card pad stack" aria-label="Actions">
        <h3 style={{ margin: 0 }}>Actions</h3>
        <div className="row-wrap">
          {dirty && <button type="button" className="btn" disabled={busy || !editable} onClick={save}>Save changes to the draft</button>}
          {(st === "draft" || st === "rejected") && <button type="button" className="btn primary" disabled={busy || !k.can("approve")} onClick={() => doAct("approve", {}, "Approved. It has not been submitted yet.")}>Approve</button>}
          {st === "approved" && formDef(form)?.noFiling && <button type="button" className="btn primary" disabled={busy || !k.can("approve")} onClick={() => doAct("complete", {}, "Completed. The ledger and register are updated. Nothing is filed for this.")}>Complete (nothing to file)</button>}
          {st === "approved" && canSubmitVia(tx) && <button type="button" className="btn primary" disabled={busy || !k.can("submit")} onClick={submit}>{busy ? "Sending…" : "Submit to Companies House"}</button>}
          {st === "submitted" && <button type="button" className="btn" disabled={busy} onClick={check}>Check the answer from Companies House</button>}
          {st === "info" && <button type="button" className="btn" disabled={busy} onClick={() => doAct("answer", { note }, "Marked as answered.")}>Mark as answered</button>}
          {(st === "declined" || st === "cancelled" || st === "rejected") && <button type="button" className="btn" disabled={busy} onClick={() => doAct("reopen", {}, "Reopened as a draft.")}>Reopen as a draft</button>}
        </div>
        {["draft", "info", "approved", "rejected", "submitted"].includes(st) && (
          <div className="row-wrap" style={{ alignItems: "end" }}>
            <label className="doc-field" style={{ flex: "1 1 260px" }}><span>Note, question or reason</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            {["draft", "info", "approved", "rejected"].includes(st) && <>
              <button type="button" className="btn" disabled={busy || !note.trim()} onClick={() => doAct("clarify", { note }, "Question recorded. It stays open until it is answered.")}>Request clarification</button>
              <button type="button" className="btn" disabled={busy || !note.trim() || !k.can("approve")} onClick={() => doAct("decline", { note }, "Declined.")}>Reject</button>
              <button type="button" className="btn" disabled={busy} onClick={() => doAct("cancel", { note }, "Cancelled.")}>Cancel the draft</button>
            </>}
          </div>
        )}
        {["draft", "info", "approved", "rejected", "submitted"].includes(st) && (
          <div className="row-wrap" style={{ alignItems: "end" }}>
            <label className="doc-field" style={{ flex: "1 1 260px" }}><span>Already filed another way: your reference</span><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} /></label>
            <button type="button" className="btn" disabled={busy || !k.can("approve")} onClick={() => doAct("external", { ref, note: "Filed outside the planner" }, "Recorded as filed externally. The register is updated.")}>Mark as already filed externally</button>
          </div>
        )}
        {msg && <p role={msg.ok ? "status" : "alert"} style={{ margin: 0, color: msg.ok ? "var(--green)" : "var(--red-ink)" }}>{msg.text}</p>}
        {!k.can("approve") && <p className="muted" style={{ margin: 0 }}>Only a manager or partner can approve, reject or submit.</p>}
      </section>

      <section className="card pad stack" aria-label="History">
        <h3 style={{ margin: 0 }}>History</h3>
        <ul className="plain">{historyOf(tx).slice().reverse().map((h, i) => <li key={i}><strong>{h.what}</strong> · {h.by} · {h.at.slice(0, 16).replace("T", " ")}{h.note ? <div className="cell-sub">{h.note}</div> : null}</li>)}</ul>
      </section>
    </div>
  );
}
export { chipFor };
