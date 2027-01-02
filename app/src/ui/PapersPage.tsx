// Working papers. The list is your companies, with the clients they're linked to and their year
// end. Open one and the sections of its working papers (as in the Excel working paper) are listed
// down the side; sections not used for a company can be turned off. Each section has a status,
// a Prepared / Reviewed sign-off, notes, and its schedules (see PaperSchedules).
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useXeroLinks } from "./XeroSettings";
import { sectionIcon } from "./paperIcons";
import { AccountsProductionPage, AccountsStatusSelect } from "./AccountsProduction";
import { QuickJournalButton } from "./QuickJournal";
import { ClientDeck } from "./ClientDeck";
import { AccountsFigures, AccountsScreen } from "./AccountsScreen";
import { WorkbookImport } from "./PaperImport";
import { XeroImport } from "./XeroImport";
import { AddSchedule, AssetsView, AutoDepreciationJournal, LeadTable, PaperWriter, Schedule, SectionRecon, useSectionsInUse, useWriterState } from "./PaperSchedules";
import { Client, Job, fmtDate, todayIso } from "../lib/domain";
import { GROUPS, LEAD_KINDS, PaperStatus, SECTIONS, STATUS_LABEL, Section, progress, sectionsOff, startingOff, stateOf, subsFor, yearEnds } from "../lib/papers";
import { newKey } from "../lib/planning";
import { Row } from "../lib/schema";
import { Icon, href, useRoute } from "./bits";
import { useEditor } from "./Editors";
import { useData, useIndex } from "./data";
import { ShowingOnly, WorkPanel, type PanelSpec } from "./WorkPanel";
import { PAPERS_SHOW, countShows, listHref, papersShows, type PapersShow } from "../lib/workPanels";

const isCompany = (c: Client) => c.Kind === "Ltd" || c.Kind === "LLP" || !!c.CompanyNumber;
const ACCOUNTS = new Set(["ACCS_LTD", "ACCS_LLP"]);
const PAPER_JOBS = new Set(["ACCS_LTD", "ACCS_LLP", "CT600"]);

/** The periods to choose from for a company: its accounts jobs, and its year ends. */
export function periodsFor(c: Client, jobs: Job[], today: string): { all: string[]; current: string } {
  const fromJobs = jobs.filter((j) => ACCOUNTS.has(j.ServiceKey || "") && j.PeriodEnd).map((j) => j.PeriodEnd as string);
  const ends = yearEnds(c.YearEnd as string | undefined, today, 3);
  const all = [...new Set([...fromJobs, ...ends])].sort((a, b) => b.localeCompare(a));
  // the accounts being worked on now, else the latest year end that has passed
  const current = [...fromJobs].sort()[0] || ends.find((d) => d <= today) || all[0] || "";
  return { all, current };
}

export function PapersPage() {
  const { parts } = useRoute();
  if (parts[1] === "production") return <ProductionView />;
  if (parts[1] === "others") return <PapersList others />;
  return parts[1] ? <PaperView clientKey={parts[1]} period={parts[2]} /> : <PapersList />;
}

const PAPERS_LABEL: Record<Exclude<PapersShow, "">, string> = { "not-started": "Not started", "in-progress": "In progress", finished: "Finished", "no-year-end": "No year end set" };

/**
 * Working papers' panel: the two lists (companies; sole traders and partnerships) and the Board of where each company's
 * accounts have got to, then "Needs you" with live counts for the list being shown.
 */
function PapersTabs({ current, counts, show }: { current: "companies" | "others" | "production"; counts?: Record<Exclude<PapersShow, "">, number>; show?: PapersShow }) {
  const base = current === "others" ? "papers/others" : "papers";
  const link = (s: Exclude<PapersShow, "">, tone: "" | "red" | "amber" = "") => ({ label: PAPERS_LABEL[s], to: listHref(base, { show: s }), count: counts?.[s], tone: (counts?.[s] ? tone : "") as "" | "red" | "amber", on: show === s });
  const spec: PanelSpec = {
    title: "Working papers", icon: "book",
    views: [
      { label: "List", to: current === "production" ? "#/papers" : `#/${base}`, icon: "list", on: current !== "production" },
      { label: "Board", to: "#/papers/production", icon: "layout", on: current === "production" },
    ],
    groups: [
      ...(counts ? [{ title: "Needs you", items: [link("not-started", "amber"), link("in-progress"), link("no-year-end", "red"), link("finished")] }] : []),
      { title: "Clients", items: [
        { label: "Companies", to: "#/papers", on: current === "companies" && !show },
        { label: "Sole traders and partnerships", to: "#/papers/others", on: current === "others" && !show },
      ] },
    ],
  };
  return <WorkPanel spec={spec} />;
}

function ProductionView() {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Working papers</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>Where each company's accounts have got to.</p>
        </div>
      </div>
      <PapersTabs current="production" />
      <AccountsProductionPage />
    </div>
  );
}

function PapersList({ others = false }: { others?: boolean }) {
  const { data, create, update } = useData();
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState("");
  const [ye, setYe] = useState("04-05");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // sole traders and partnerships appear once their papers have been started
  const started = useMemo(() => new Set(data.papers.map((r) => String(r.ClientKey))), [data.papers]);
  const candidates = others ? data.clients.filter((c) => !isCompany(c) && (c.Status === "active" || !c.Status) && !started.has(c.Key)).sort((a, b) => a.Title.localeCompare(b.Title)) : [];
  const picked = candidates.find((c) => c.Key === pick);
  const start = async () => {
    if (!picked) return;
    const yearEnd = String(picked.YearEnd || "") || ye;
    if (!/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(yearEnd)) return setErr("Give the year end as month and day, like 04-05 for 5 April.");
    setBusy(true); setErr("");
    try {
      if (!picked.YearEnd) await update("Clients", picked as unknown as Row, { YearEnd: yearEnd });
      const period = yearEnds(yearEnd, todayIso(), 3).find((d) => d <= todayIso()) || yearEnds(yearEnd, todayIso(), 3)[0];
      await create("WorkingPapers", { Key: newKey("WP"), ClientKey: picked.Key, PeriodEnd: period, ItemKey: "_sections", Status: "todo", Setup: JSON.stringify({ off: startingOff(true) }), Updated: new Date().toISOString() });
      window.location.hash = href("papers", picked.Key, period);
    } catch { setErr("Couldn't start the papers. Try again."); setBusy(false); }
  };
  const idx = useIndex();
  const today = todayIso();
  const { query } = useRoute();
  const show = (PAPERS_SHOW as string[]).includes(query.get("show") || "") ? (query.get("show") as PapersShow) : "";
  const [search, setSearch] = useState("");
  const all = useMemo(
    () =>
      data.clients
        .filter((c) => (others ? !isCompany(c) && started.has(c.Key) : isCompany(c)) && (c.Status === "active" || !c.Status))
        .map((c) => {
          const related = new Set<string>();
          for (const g of idx.groupsByMember.get(c.Key) || []) {
            for (const m of idx.membersByGroup.get(g.Key as string) || []) {
              const other = idx.clientByKey.get(m.MemberKey as string);
              if (other && other.Key !== c.Key && !isCompany(other)) related.add(other.Title); // the people linked to the company
            }
          }
          const contact = [c.ContactFirst, c.ContactLast].filter(Boolean).join(" ");
          const { current } = periodsFor(c, idx.jobsByClient.get(c.Key) || [], today);
          const p = current ? progress(c.Key, current, data.papers) : undefined;
          return { c, related: [...related].sort(), contact, current, done: p?.done, total: p?.total, yearEnd: c.YearEnd ? String(c.YearEnd) : undefined };
        })
        .filter((r) => !search || `${r.c.Title} ${r.c.CompanyNumber || ""} ${r.related.join(" ")} ${r.contact}`.toLowerCase().includes(search.toLowerCase()))
        .sort((a, b) => a.c.Title.localeCompare(b.c.Title)),
    [data.clients, data.papers, idx, search, today, others, started],
  );
  const counts = countShows(all, PAPERS_SHOW, papersShows);
  const rows = all.filter((r) => papersShows(r, show));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Working papers</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>{others ? `${rows.length} sole trader${rows.length === 1 ? "" : "s"} and partnership${rows.length === 1 ? "" : "s"} with papers. The company-only sections (statutory accounts, corporation tax, Companies House) start turned off.` : `${rows.length} compan${rows.length === 1 ? "y" : "ies"}. Open one to work through its papers.`}</p>
        </div>
        {others && <button type="button" className="btn primary" onClick={() => setAdding(!adding)}><Icon name="plus" size={15} /> Start papers for a client</button>}
      </div>
      <PapersTabs current={others ? "others" : "companies"} counts={counts} show={show} />
      {show && <ShowingOnly label={PAPERS_LABEL[show]} clear={others ? "#/papers/others" : "#/papers"} />}
      {others && adding && (
        <section className="card pad stack" aria-label="Start papers">
          <div className="row-wrap" style={{ gap: 10, alignItems: "end" }}>
            <label className="field" style={{ minWidth: 260 }}><span>Client</span>
              <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose a sole trader or partnership…</option>{candidates.map((c) => <option key={c.Key} value={c.Key}>{c.Title}</option>)}</select>
            </label>
            {picked && !picked.YearEnd && <label className="field"><span>Accounting year end (month-day)</span><input className="input" value={ye} onChange={(e) => setYe(e.target.value)} placeholder="04-05" style={{ width: 110 }} /></label>}
            <button type="button" className="btn primary" disabled={!picked || busy} onClick={() => void start()}>{busy ? "Starting…" : "Start papers"}</button>
          </div>
          {picked && !picked.YearEnd && <span className="muted" style={{ fontSize: 13 }}>This client has no year end yet. It is saved on the client: 04-05 is 5 April, 03-31 is 31 March.</span>}
          {!candidates.length && <span className="muted" style={{ fontSize: 13 }}>Every individual and partnership client already has papers, or there are none.</span>}
          {err && <div role="alert" className="warn">{err}</div>}
        </section>
      )}
      <div className="row-wrap">
        <label className="search" style={{ flex: "1 1 280px", maxWidth: 420 }}>
          <Icon name="search" />
          <span className="sr-only">Search companies</span>
          <input type="search" placeholder="Company, client or number" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>
      <section className="card">
        <div className="table-wrap">
          <table className="grid papers-list">
            <thead>
              <tr>
                <th scope="col">{others ? "Business" : "Company"}</th><th scope="col">Client</th><th scope="col">Year end</th><th scope="col">Papers for</th><th scope="col">Progress</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, related, contact, current }) => {
                const p = current ? progress(c.Key, current, data.papers) : undefined;
                return (
                  <tr key={c.Key} className="clickable" onClick={() => (window.location.hash = href("papers", c.Key))}>
                    <td className="cell-title">
                      <a href={href("papers", c.Key)} onClick={(e) => e.stopPropagation()}>{c.Title}</a>
                      {c.CompanyNumber && <div className="cell-sub mono">{c.CompanyNumber}</div>}
                    </td>
                    <td>
                      {related.length || contact ? (
                        <>
                          {related.slice(0, 3).join(", ")}{related.length > 3 ? ` +${related.length - 3}` : ""}
                          {contact && !related.some((n) => n.toLowerCase().includes(contact.toLowerCase().split(" ").pop() || "")) && <div className="cell-sub">{related.length ? "Contact: " : ""}{contact}</div>}
                        </>
                      ) : "—"}
                    </td>
                    <td className="mono" style={{ whiteSpace: "nowrap" }}>{c.YearEnd ? fmtDate(`2000-${c.YearEnd}`, { year: false }) : <span className="muted">Not set</span>}</td>
                    <td className="mono" style={{ whiteSpace: "nowrap" }}>{current ? fmtDate(current) : "—"}</td>
                    <td>
                      {p ? (
                        <span className="paper-prog" title={`${p.done} of ${p.total} sections finished`}>
                          <span className="paper-bar" aria-hidden="true"><span style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} /></span>
                          <span className="mono">{p.done}/{p.total}</span>
                        </span>
                      ) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!rows.length && <div className="empty">{others ? "No sole trader or partnership has papers yet. Use Start papers for a client." : "No companies match."}</div>}
      </section>
    </div>
  );
}

function PaperView({ clientKey, period: periodParam }: { clientKey: string; period?: string }) {
  const idx = useIndex();
  const today = todayIso();
  const c = idx.clientByKey.get(clientKey);
  const editor = useEditor();

  if (!c) {
    return (
      <div className="page">
        <a className="crumb" href="#/papers">Working papers</a>
        <div className="card empty">That company couldn't be found.</div>
      </div>
    );
  }
  const { all, current } = periodsFor(c, idx.jobsByClient.get(c.Key) || [], today);
  const period = periodParam || current;
  const linked = period ? (idx.jobsByClient.get(c.Key) || []).filter((j) => PAPER_JOBS.has(j.ServiceKey || "") && j.PeriodEnd === period) : [];

  const top = (tools: ReactNode) => (
    <header className="paper-top">
      <a className="paper-top-icon" href="#/papers" title="Back to all working papers" aria-label="Back to all working papers"><Icon name="book" size={20} /></a>
      <h1>{c.Title}</h1>
      {c.CompanyNumber && <span className="chip mono">{c.CompanyNumber}</span>}
      <a className="chip blue chip-fixed" href={href("clients", c.Key)}>Client page</a>
      {linked.map((j) => (
        <button key={j.Key} type="button" className="chip blue" style={{ cursor: "pointer" }} title="Open this job" onClick={() => editor.open({ kind: "job", key: j.Key as string })}>
          {j.Title}{j.Status === "done" || j.CompletedDate ? " · complete" : j.Deadline ? ` · due ${fmtDate(j.Deadline as string, { year: false })}` : ""}
        </button>
      ))}
      <div className="paper-tools">
        <label className="row-wrap paper-year" style={{ gap: 6, fontSize: 13 }}>
          <span>Year to</span>
          <select className="input" value={period} style={{ width: "auto", minHeight: 32, padding: "2px 8px" }} disabled={!all.length}
            onChange={(e) => (window.location.hash = href("papers", c.Key, e.target.value))}>
            {!all.length && <option value="">Set the year end first</option>}
            {all.map((d) => <option key={d} value={d}>{fmtDate(d)}</option>)}
          </select>
        </label>
        {tools}
      </div>
    </header>
  );

  return (
    <div className="page paper-page">
      {!period ? (
        <>
          {top(null)}
          <div className="alert amber"><strong>No year end on this client</strong><span>Add it on the <a href={href("clients", c.Key)}>client page</a> (or Companies House will fill it in) and the papers will appear.</span></div>
        </>
      ) : (
        <PaperWriter key={period} client={c} period={period}>
          <PaperScreen client={c} period={period} today={today} top={top} />
        </PaperWriter>
      )}
    </div>
  );
}

/** The Xero logo mark with refresh arrows around it. */
function XeroRefreshIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M20.5 12a8.5 8.5 0 0 1-14.6 5.9M3.5 12a8.5 8.5 0 0 1 14.6-5.9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M18.6 3.2v3.3h-3.3M5.4 20.8v-3.3h3.3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="4.6" fill="#13b5ea" />
      <path d="M9.9 9.9l4.2 4.2M14.1 9.9l-4.2 4.2" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** The working papers screen for one company and year: the top bar with the import buttons, then the papers. */
function PaperScreen({ client: c, period, today, top }: { client: Client; period: string; today: string; top: (tools: ReactNode) => ReactNode }) {
  const w = useWriterState();
  const { tenantFor, connected } = useXeroLinks();
  const tenant = tenantFor(c.Key);
  const saved = w.setup("xero/main") as { at?: string };
  const [wb, setWb] = useState(false);
  const [xr, setXr] = useState(false);
  const { query } = useRoute();
  const VIEWS = ["papers", "accounts", "review"] as const;
  type View = (typeof VIEWS)[number];
  const [view, setView] = useState<View>(VIEWS.includes(query.get("view") as View) ? (query.get("view") as View) : "papers");
  // each side remembers how far down the page it was
  const spots = useRef<Record<string, number>>({});
  const flip = (to: View) => { spots.current[view] = window.scrollY; setView(to); };
  useEffect(() => { const y = spots.current[view] ?? 0; requestAnimationFrame(() => window.scrollTo(0, y)); }, [view]);
  // the accounts figures can sit beside either side: the balance sheet and profit and loss on the right
  const [figs, setFigs] = useState<boolean>(() => { try { return localStorage.getItem("papers.figs") === "1"; } catch { return false; } });
  const toggleFigs = () => setFigs((v) => { try { localStorage.setItem("papers.figs", v ? "0" : "1"); } catch { /* still works this visit */ } return !v; });
  const wantedView = query.get("view");
  useEffect(() => { const to = VIEWS.includes(wantedView as View) ? (wantedView as View) : query.get("section") ? "papers" : undefined; if (to && to !== view) { spots.current[view] = window.scrollY; setView(to); } }, [wantedView, query.get("section")]); // eslint-disable-line react-hooks/exhaustive-deps
  const xeroTip = !tenant
    ? `${connected ? "Not linked to a Xero organisation" : "Xero isn't connected"}. Open Xero settings`
    : `Refresh from Xero (${tenant.tenantName})${saved.at ? `. Last ledger read ${new Date(saved.at).toLocaleDateString("en-GB")}` : ""}`;
  return (
    <>
      {top(
        <>
          <span className="row-wrap paper-views" role="group" aria-label="Working papers, accounts figures or the final accounts" style={{ gap: 4 }}>
            <button type="button" className={`btn small paper-tool paper-view-icon${view === "papers" ? " primary" : ""}`} aria-pressed={view === "papers"} aria-label="Working papers" title="Working papers" onClick={() => flip("papers")}><Icon name="list" size={16} /></button>
            <button type="button" className={`btn small paper-tool paper-view-icon${figs ? " primary" : ""}`} aria-pressed={figs} aria-label="Accounts figures" title={figs ? "Hide the accounts figures" : "Show the balance sheet and profit and loss beside the papers"} onClick={toggleFigs}><Icon name="chart" size={16} /></button>
            <button type="button" className={`btn small paper-tool${view === "accounts" ? " primary" : ""}`} aria-pressed={view === "accounts"} onClick={() => flip("accounts")}>Accounts</button>
            <button type="button" className={`btn small paper-tool${view === "review" ? " primary" : ""}`} aria-pressed={view === "review"} title="Talk the client through their draft accounts" onClick={() => flip("review")}>Client review</button>
          </span>
          <AccountsStatusSelect clientKey={String(c.Key)} period={period} />
          <button type="button" className="btn small paper-tool" aria-expanded={wb} title="Import a working paper workbook (Excel)" onClick={() => { setWb(!wb); setXr(false); }}>
            <Icon name="download" size={15} /> Workbook
          </button>
          {tenant ? (
            <button type="button" className="btn small paper-tool paper-xero" aria-expanded={xr} aria-label="Refresh from Xero" title={xeroTip} onClick={() => { setXr(!xr); setWb(false); }}>
              <XeroRefreshIcon />
            </button>
          ) : (
            <a className="btn small paper-tool paper-xero" href={href("settings", "xero")} aria-label="Xero isn't linked: open Xero settings" title={xeroTip}><XeroRefreshIcon /></a>
          )}
        </>,
      )}
      <WorkbookImport client={c} period={period} open={wb} onClose={() => setWb(false)} />
      <XeroImport client={c} period={period} open={xr} onClose={() => setXr(false)} />
      {/* both stay open so each keeps its place (the section, the tab) when the person flips between them */}
      <div hidden={view !== "review"}><ClientDeck client={c} period={period} /></div>
      <div hidden={view !== "accounts"}><AccountsScreen client={c} period={period} onPapers={() => flip("papers")} /></div>
      <div className={figs ? "paper-split" : undefined}>
      <div className="paper-split-main">
      <div hidden={view !== "papers"}><PaperBody client={c} period={period} today={today} /></div>
      </div>
      {figs && <aside className="paper-split-figs" aria-label="Accounts figures"><AccountsFigures client={c} period={period} /></aside>}
      </div>
    </>
  );
}

function PaperBody({ client: c, period, today }: { client: Client; period: string; today: string }) {
  const { data, user } = useData();
  const w = useWriterState();
  const { query } = useRoute();
  const [pick, setPick] = useState<string | undefined>(query.get("section") || undefined);
  const [choosing, setChoosing] = useState(false);
  // a link to a section (from the accounts PDF, say) while these papers are already open: follow it
  const wanted = query.get("section");
  useEffect(() => { if (wanted) setPick(wanted); }, [wanted]);
  const [shut, setShut] = useState<string[]>(() => {
    try { const v = localStorage.getItem("papers.shut"); if (v) return JSON.parse(v) as string[]; } catch { /* no storage */ }
    return ["Job", "Accounts and tax"];
  });
  const flip = (g: string) => setShut((a) => {
    const n = a.includes(g) ? a.filter((x) => x !== g) : [...a, g];
    try { localStorage.setItem("papers.shut", JSON.stringify(n)); } catch { /* no storage */ }
    return n;
  });
  const inUse = useSectionsInUse();
  // a section turned off still shows when the trial balance puts balances into it
  const off = new Set([...sectionsOff(data.papers, c.Key, period)].filter((k) => !inUse.has(k)));
  const used = SECTIONS.filter((x) => !off.has(x.key));
  const sec = used.find((x) => x.key === pick) || used.find((x) => !shut.includes(x.group)) || used[0] || SECTIONS[0];
  const prog = progress(c.Key, period, data.papers);
  const i = used.findIndex((x) => x.key === sec.key);
  const next = () => i >= 0 && i < used.length - 1 && setPick(used[i + 1].key);
  const prev = () => i > 0 && setPick(used[i - 1].key);
  const pct = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;

  return (
    <div className="paper">
      <nav className="paper-side" aria-label="Sections of the working papers">
        <div className="paper-side-head">
          <QuickJournalButton />
          <strong>{prog.done} of {prog.total} done</strong>
          <button type="button" className="linkbtn" style={{ fontSize: 13, marginLeft: "auto" }} aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
            {choosing ? "Done choosing" : "Choose sections"}
          </button>
          <span className="paper-bar" aria-hidden="true"><span style={{ width: `${prog.total ? (prog.done / prog.total) * 100 : 0}%` }} /></span>
        </div>
        {choosing ? (
          <SectionPicker off={off} onSave={(nextOff) => w.writeSetup("_sections", { off: [...nextOff] })} />
        ) : GROUPS.map((g) => {
          const list = used.filter((x) => x.group === g);
          if (!list.length) return null;
          const closed = shut.includes(g) && !list.some((x) => x.key === sec.key);
          return (
            <div key={g} className="paper-group">
              <button type="button" className="paper-group-name" aria-expanded={!closed} onClick={() => flip(g)}>
                <span aria-hidden="true">{closed ? "▸" : "▾"}</span> {g}
                {closed && <span className="muted paper-group-n">{list.filter((x) => stateOf(data.papers, c.Key, period, x.key).status === "done").length}/{list.length}</span>}
              </button>
              {!closed && <ul>
                {list.map((it) => {
                  const st = stateOf(data.papers, c.Key, period, it.key);
                  return (
                    <li key={it.key}>
                      <button type="button" className={`paper-item ${st.status}${it.key === sec.key ? " on" : ""}`} aria-current={it.key === sec.key ? "true" : undefined} onClick={() => setPick(it.key)}>
                        <span className="paper-dot" aria-hidden="true">{st.status === "done" ? <Icon name="check" size={11} /> : st.status === "na" ? "–" : ""}</span>
                        <span className="paper-ico" aria-hidden="true"><Icon name={sectionIcon(it.key)} size={15} /></span>
                        <span className="paper-name">{it.title}</span>
                        {st.reviewedBy && <span className="paper-rev" title={`Reviewed by ${st.reviewedBy}`} aria-label="Reviewed">R</span>}
                        {st.note && <span className="paper-note-flag" title="Has a note" aria-label="Has a note" />}
                        <span className={`paper-state ${st.status}`} aria-hidden="true">{st.status === "done" ? <Icon name="check" size={11} /> : null}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>}
            </div>
          );
        })}
        <div className="paper-complete" aria-label={`Completion: ${prog.done} of ${prog.total}`}>
          <span className="row-wrap" style={{ justifyContent: "space-between" }}><strong>Completion</strong><span>{prog.done} of {prog.total} ({pct}%)</span></span>
          <span className="paper-complete-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
        </div>
      </nav>
      <section className="paper-main stack" aria-labelledby="paper-h">
        {query.get("from") === "accounts" && (
          <a className="btn small" style={{ alignSelf: "flex-start" }} href={`${href("papers", String(c.Key), period)}?view=accounts&tab=review`}><Icon name="left" size={14} /> Back to the accounts</a>
        )}
        <SectionPage key={`${period}-${sec.key}`} client={c} period={period} sec={sec} user={user || ""} today={today}
          onWrite={(patch) => w.writeSetup(sec.key, {}, patch)} onNext={next} hasNext={i < used.length - 1}
          onPrev={prev} prevTitle={i > 0 ? used[i - 1].title : ""} nextTitle={i >= 0 && i < used.length - 1 ? used[i + 1].title : ""} />
        {w.error && <p className="error-text" role="alert">{w.error}</p>}
      </section>
    </div>
  );
}

/** Tick the sections this company's papers use. The choice carries to next year. */
function SectionPicker({ off, onSave }: { off: Set<string>; onSave: (off: Set<string>) => void }) {
  const toggle = (key: string, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(key);
    else next.add(key);
    onSave(next);
  };
  return (
    <div className="stack" style={{ gap: 4, padding: "4px 6px" }}>
      <p className="muted" style={{ margin: "0 0 4px", fontSize: 13 }}>Untick sections this company doesn't need. Next year starts with the same choice.</p>
      {GROUPS.map((g) => (
        <fieldset key={g} className="paper-pick">
          <legend>{g}</legend>
          {SECTIONS.filter((x) => x.group === g).map((x) => (
            <label key={x.key} className="paper-pick-row">
              <input type="checkbox" checked={!off.has(x.key)} onChange={(e) => toggle(x.key, e.target.checked)} />
              <span>{x.title}</span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

const who = (name: string) => name || "Me";

function SectionPage({ client, period, sec, user, today, onWrite, onNext, hasNext, onPrev, prevTitle, nextTitle }: {
  client: Client; period: string; sec: Section; user: string; today: string; hasNext: boolean;
  onWrite: (patch: Row) => Promise<void>; onNext: () => void; onPrev: () => void; prevTitle: string; nextTitle: string;
}) {
  const { data } = useData();
  const w = useWriterState();
  const st = stateOf(data.papers, client.Key, period, sec.key);
  const [note, setNote] = useState(st.note);
  const saved = useRef(st.note);
  useEffect(() => {
    saved.current = st.note;
    setNote(st.note);
  }, [st.note]);
  const commit = () => {
    if (note !== saved.current) {
      saved.current = note;
      void onWrite({ Note: note });
    }
  };
  const sign = (kind: "Prepared" | "Reviewed") => {
    const on = kind === "Prepared" ? st.preparedOn : st.reviewedOn;
    return onWrite(on ? { [`${kind}By`]: "", [`${kind}On`]: "" } : { [`${kind}By`]: who(user), [`${kind}On`]: today });
  };
  const subs = subsFor(sec, data.papers, client.Key, period);
  // a lead schedule is a page of its own: a line opens that schedule on its own page, with a link back
  const isLead = sec.summary === "lead";
  const { query } = useRoute();
  const secUrl = `${href("papers", String(client.Key), period)}?section=${encodeURIComponent(sec.key)}`;
  const subUrl = (k: string) => `${secUrl}&sub=${encodeURIComponent(k)}`;
  const openSub = isLead ? subs.find((sb) => sb.key === query.get("sub")) : undefined;
  const leadSubs = isLead ? subs.filter((sb) => LEAD_KINDS.includes(sb.kind)) : [];
  const otherSubs = subs.filter((sb) => !isLead || !LEAD_KINDS.includes(sb.kind));
  const isDoc = !sec.subs.length && !sec.canAdd;
  const [link, setLink] = useState(st.link);
  useEffect(() => setLink(st.link), [st.link]);

  return (
    <>
      <nav className="wp-crumbs" aria-label="Where you are">
        <a href={href("papers")} aria-label="All working papers"><Icon name="left" size={14} /></a>
        <a href={href("papers")}>Working papers</a><span aria-hidden="true">›</span>
        <span>{sec.group}</span><span aria-hidden="true">›</span>
        {openSub ? <><a href={secUrl}>{sec.title}</a><span aria-hidden="true">›</span><strong>{openSub.title}</strong></> : <strong>{sec.title}</strong>}
      </nav>
      <header className="wp-head">
        <span className="wp-head-icon" aria-hidden="true"><Icon name={sectionIcon(sec.key)} size={24} /></span>
        <div className="wp-head-text">
          <h2 id="paper-h">{sec.title}</h2>
          <span className="muted">{sec.group}, year ended {fmtDate(period)}</span>
        </div>
        <div className="seg wp-status" role="group" aria-label="Status of this section">
          {(Object.keys(STATUS_LABEL) as PaperStatus[]).map((s) => (
            <button key={s} type="button" aria-pressed={st.status === s} onClick={() => void onWrite({ Status: s })}>{STATUS_LABEL[s]}</button>
          ))}
        </div>
        <div className="wp-arrows">
          <button type="button" className="btn small" disabled={!prevTitle} aria-label={prevTitle ? `Previous: ${prevTitle}` : "No previous section"} title={prevTitle ? `Previous: ${prevTitle}` : undefined} onClick={onPrev}><Icon name="left" size={15} /></button>
          <button type="button" className="btn small" disabled={!hasNext} aria-label={nextTitle ? `Next: ${nextTitle}` : "No next section"} title={nextTitle ? `Next: ${nextTitle}` : undefined} onClick={onNext}><Icon name="right" size={15} /></button>
        </div>
      </header>
      <div className="wp-layout">
      <div className="wp-body stack">
      <div className="card pad stack">
        <SectionRecon section={sec} />
        {["fixed", "journals", "final-tb", "summary"].includes(sec.key) && <AutoDepreciationJournal />}
        {isDoc && (
          <label>
            Link to the file (OneDrive, SharePoint or the accounts software)
            <div className="row-wrap" style={{ gap: 8 }}>
              <input className="input" style={{ flex: "1 1 260px" }} value={link} placeholder="https://…" onChange={(e) => setLink(e.target.value)}
                onBlur={() => link !== st.link && void w.writeSetup(sec.key, { link: link.trim() || undefined })} />
              {/^https:\/\//i.test(st.link) && <a className="btn small" href={st.link} target="_blank" rel="noreferrer">Open</a>}
            </div>
          </label>
        )}
      </div>

      {openSub ? (
        <>
          <div className="row-wrap wp-subnav">
            <a className="btn small" href={secUrl}><Icon name="left" size={14} /> Back to the lead schedule</a>
            {(() => {
              const all = [...leadSubs, ...otherSubs], j = all.findIndex((x) => x.key === openSub.key);
              return <>
                {j > 0 && <a className="btn small" href={subUrl(all[j - 1].key)}><Icon name="left" size={14} /> {all[j - 1].title}</a>}
                {j >= 0 && j < all.length - 1 && <a className="btn small" href={subUrl(all[j + 1].key)}>{all[j + 1].title} <Icon name="right" size={14} /></a>}
              </>;
            })()}
          </div>
          <Schedule key={openSub.key} section={sec} sb={openSub} />
        </>
      ) : (
        <>
          {isLead && <LeadTable section={sec} onOpen={(k) => { window.location.hash = subUrl(k); }} />}
          {isLead && otherSubs.length > 0 && (
            <section className="card pad stack" aria-label="Other working">
              <h3 className="card-title"><span className="card-title-ico" aria-hidden="true"><Icon name="form" size={16} /></span>Other working</h3>
              <ul className="wp-sublinks">
                {otherSubs.map((sb) => <li key={sb.key}><a href={subUrl(sb.key)}><Icon name="form" size={15} /><span>{sb.title}</span><Icon name="right" size={14} /></a></li>)}
              </ul>
            </section>
          )}
          {sec.summary === "assets" && <AssetsView section={sec} />}
          {!isLead && sec.summary !== "assets" && otherSubs.map((sb) => <Schedule key={sb.key} section={sec} sb={sb} />)}
          {sec.canAdd && <AddSchedule section={sec} />}
        </>
      )}

      </div>
      <aside className="wp-aside stack" aria-label="About this working paper">
        <div className="card pad wp-details">
          <h3><Icon name="form" size={16} /> Details</h3>
          <dl>
            <dt>Section</dt><dd>{sec.title}</dd>
            <dt>Period</dt><dd>Year ended {fmtDate(period)}</dd>
            <dt>Prepared by</dt><dd>{st.preparedBy ? `${st.preparedBy}, ${fmtDate(st.preparedOn)}` : "–"}</dd>
            <dt>Reviewed by</dt><dd>{st.reviewedBy ? `${st.reviewedBy}, ${fmtDate(st.reviewedOn)}` : "–"}</dd>
          </dl>
          <div className="signoffs">
            {(["Prepared", "Reviewed"] as const).map((k) => {
              const on = k === "Prepared" ? st.preparedOn : st.reviewedOn;
              return (
                <button key={k} type="button" className={`btn small${on ? " primary" : ""}`} aria-pressed={!!on} onClick={() => void sign(k)}>
                  {on ? <><Icon name="check" size={13} /> {k}</> : `Sign off as ${k.toLowerCase()}`}
                </button>
              );
            })}
          </div>
        </div>
        <div className="card pad wp-notes">
          <label>
            <h3><Icon name="letter" size={16} /> {isDoc ? "Notes" : "Notes on this section"}</h3>
            <textarea className="input" rows={isDoc ? 8 : 5} value={note} placeholder="What you did, what you found, what to ask the client"
              onChange={(e) => setNote(e.target.value)} onBlur={commit} />
          </label>
        </div>
      </aside>
      </div>
      <footer className="wp-foot">
        <button type="button" className="btn" onClick={() => { commit(); void onWrite({ Status: "done" }); onNext(); }}>
          <Icon name="check" size={14} /> Mark as done{hasNext ? ", next" : ""}
        </button>
        <span style={{ flex: 1 }} />
        {prevTitle && <button type="button" className="btn" onClick={onPrev}><Icon name="left" size={14} /> Previous: {prevTitle}</button>}
        {nextTitle && <button type="button" className="btn" onClick={onNext}>Next: {nextTitle} <Icon name="right" size={14} /></button>}
      </footer>
    </>
  );
}
