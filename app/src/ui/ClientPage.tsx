// The full client page: overview and work tabs, with editable contact and references.
import { ClientCompleteness } from "./ClientDetails";
import { PageHead, SayBar } from "./clientPageKit";
import { useWorkItems } from "./overviewKit";
import { TAX_NAME, amlSay, engagementSay, feesSay, scopeCheck, taxMonths, taxSay, workSay } from "../lib/clientPageSay";
import { TaxPayment } from "../lib/taxPayments";
import { position } from "../lib/amlAssessment";
import { ClientFiles } from "./FilesPage";
import { startJobRow } from "../lib/onboarding";
import { ClientTasks } from "./ClientTasks";
import { CustomDetailsCard } from "./CustomFields";
import { XamaClientPanel } from "./XamaClientPanel";
import { CisCard } from "./CisCard";
import { cisStatus } from "../lib/cis";
import { ReactNode, useEffect, useRef, useState } from "react";
import {
  Client, IMPORTANCE, Importance, Job, KIND_LABEL, holdLabel, importanceLabel, importanceOf, isOnHold, contactName, fmtDate, fmtHours, fmtMoney, jobState, loeLabel, todayIso,
} from "../lib/domain";
import { Row } from "../lib/schema";
import { newKey } from "../lib/planning";
import { ClientPapers } from "./ClientPapers";
import { ClientLogoMark } from "./LogoMenu";
import { ClientWorkOverview } from "./ClientWorkOverview";
import { ClientOverview } from "./ClientOverview";
import { ClientPhoneMenu, ClientSideMenu, ClientTab, MenuEntry, clientMenu, useClientMenuPlace } from "./ClientMenu";
import { STAGE_CHIP, STAGE_LABEL, clientStage, currentOnboarding, currentOpportunity } from "../lib/clientStage";
import { ClientNumbers } from "./ClientNumbers";
import { ClientBadge, ClientsTabs, CopyButton, DeadlineChip, ElementsLink, Icon, PapersLink, companiesHouseUrl, href } from "./bits";
import { elementsUrl } from "../lib/elements";
import { nextStagePatch, stageLabel } from "../lib/stages";
import { inFinalise, isWaitStage, stageAt, waitingForClient } from "../lib/waiting";
import { useData, useIndex } from "./data";
import { LogoError, logoSrc, prepareLogo } from "../lib/logo";
import { svcClass } from "../lib/serviceColour";
import { useEditor } from "./Editors";
import { CommsList, NewButtons } from "./Comms";
import { DocumentHistory } from "./DocsCreate";
import { ClientTimeline } from "./Timeline";
import { JobChecklistChip } from "./JobChecklist";
import { NewMeetingButtons } from "./Meetings";
import { TaxPaymentsTab } from "./TaxPayments";
import { ClientPortalUsers } from "./PortalAdmin";
import { usePortal } from "./portalKit";
import { ClientDocuments } from "./PortalDocuments";
import { ClientRequests } from "./PortalRequests";
import { ClientMessages } from "./PortalMessages";
import { ClientOpportunities } from "./SalesPage";
import { useSales } from "./salesKit";
import { useXeroLinks } from "./XeroSettings";
import { ClientEngagements } from "./EngagementsPage";
import { ClientOnboardingCard } from "./OnboardingPage";
import { ClientFees } from "./FeesPanel";
import { SigningRequests } from "./SigningRequests";
import { XeroInvoices } from "./XeroInvoices";
import { ClearanceCard, ClearanceTab } from "./Clearance";
import { AddEmpty } from "./AddEmpty";
import { AddressField } from "./AddressField";
import { useStaff } from "./staffKit";
import { DisengageTab } from "./Disengage";
import { AmlCard, AmlTab } from "./AmlTab";
import { HmrcAuthCard, RefRow, TaxRefsCard } from "./TaxRefs";
import { ClientForms } from "./Forms";
import { MemosCard } from "./ClientExtras";
import { ConnectedClientsCard, PersonalTaxCard } from "./ClientPersonal";
import { useTimeFinance } from "./useTimeFinance";
import { clientTime, recovery } from "../lib/timeReports";
import { penceToPounds } from "../lib/rates";
import { revenue } from "../lib/fees";
import { addDays as addDaysIso } from "../lib/planning";
import { ServicesEditor } from "./ServicesEditor";
import { officerName, pscName } from "../lib/cosecForms";
import type { OverviewCard } from "./OverviewGrid";
import { sectionJobs, waitingOnClient } from "../lib/workGroups";

export function ClientPage({ clientKey, tab }: { clientKey: string; tab: ClientTab }) {
  const idx = useIndex();
  const { data: allData } = useData();
  const commsCount = allData.comms.filter((m) => m.ClientKey === clientKey).length;
  const meetingsCount = allData.meetings.filter((m) => m.ClientKey === clientKey).length;
  const openTaskCount = allData.tasks.filter((x) => x.ClientKey === clientKey && x.Status !== "Done" && x.Status !== "Complete" && x.Status !== "Cancelled").length;
  const owingCount = allData.taxPayments.filter((p) => p.ClientKey === clientKey && !p.PaidOn && Number(p.Amount) > 0).length;
  const [settingsOpen, setSettingsOpen] = useState(false);
  // on a phone the tags beside the name, and the buttons beside them, show one and open to show the rest. "Needs attention" can be hidden, and comes back when the page is reloaded or another client is opened.
  const [chipsOpen, setChipsOpen] = useState(false), [actionsOpen, setActionsOpen] = useState(false);
  useEffect(() => { setChipsOpen(false); setActionsOpen(false); }, [clientKey]);
  const place = useClientMenuPlace();
  const xero = useXeroLinks();
  const sales = useSales();
  const c = idx.clientByKey.get(clientKey);
  if (!c) {
    return (
      <div className="page">
        <div className="card empty">That client couldn't be found.</div>
      </div>
    );
  }
  const jobs = idx.jobsByClient.get(c.Key) || [];
  const today = todayIso();
  const stage = clientStage(c, allData);
  const onb = stage === "onboarding" ? currentOnboarding(c.Key, allData.onboardings) : undefined;
  const opp = stage === "prospect" ? currentOpportunity(c.Key, allData.opportunities) : undefined;
  const extra: MenuEntry | undefined = onb ? { key: "stage", label: "Onboarding", icon: "flag", to: href("sales", "onboard", String(onb.Key)), tone: "amber" }
    : opp ? { key: "stage", label: "Proposal", icon: "chart", to: href("sales", "opp", String(opp.Key)), tone: "blue" } : undefined;
  const hasCis = cisStatus(c) !== "" || allData.jobs.some((j) => j.ClientKey === c.Key && j.ServiceKey === "CIS");
  const company = c.Kind === "Ltd" || c.Kind === "LLP";
  const accountsWork = jobs.some((j) => String(j.ServiceKey || "").startsWith("ACCS_"))
    || allData.clientServices.some((s) => s.ClientKey === c.Key && String(s.ServiceKey || "").startsWith("ACCS_") && s.Off !== true && s.Off !== "true")
    || allData.papers.some((r) => r.ClientKey === c.Key);
  const show = { papers: company || !!c.CompanyNumber || accountsWork, numbers: !!xero.tenantFor(c.Key), cis: hasCis, sales: sales.can("view") };
  const sections = clientMenu(c, { jobs: jobs.length, tasks: openTaskCount, letters: commsCount, meetings: meetingsCount, owing: owingCount }, extra, show);
  const ch = company ? companiesHouseUrl(c.CompanyNumber) : undefined;

  return (
    <div className={`page client-page cp-${place}`}>
      {place === "side" ? <ClientSideMenu client={c} sections={sections} tab={tab} /> : <ClientsTabs current="all" />}
      <div className="page-head client-head">
        <div className="client-head-id">
          {place === "side" ? <h1 className="sr-only">{c.Title}</h1> : <h1>{c.Title}</h1>}
          {place !== "side" && <ClientLogoMark client={c} />}
          <div className={`row-wrap client-head-chips fold${chipsOpen ? " open" : ""}`} style={{ gap: 6 }} onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) setChipsOpen((v) => !v); }}>
            <span className={`chip ${STAGE_CHIP[stage]}`}>{STAGE_LABEL[stage]}</span>
            <span className="chip">{KIND_LABEL[c.Kind || ""] || c.Kind}</span>
            {importanceOf(c) !== "normal" && <span className={`chip ${importanceOf(c) === "key" ? "amber" : ""}`}>{importanceLabel(c)}</span>}
            {c.CompanyNumber && <span className="chip mono">{c.CompanyNumber}<CopyButton value={c.CompanyNumber} label="company number" /></span>}
            {c.YearEnd && <span className="chip">Year end {fmtDate(`2000-${c.YearEnd}`, { year: false })}</span>}
            {c.Incorporated && <span className="chip">Incorporated {fmtDate(c.Incorporated as string)}</span>}
            {(idx.groupsByMember.get(c.Key) || []).map((g) => (
              <span key={g.Key} className="chip blue">{g.Title}</span>
            ))}
            <button type="button" className="chip fold-more" aria-expanded={chipsOpen} onClick={() => setChipsOpen((v) => !v)}>{chipsOpen ? "Less" : "More"}</button>
          </div>
        </div>
        <div className={`row-wrap client-head-actions fold${actionsOpen ? " open" : ""}`}>
          <a className="btn" href={href("advisory", c.Key)} title="Open this client's Freedom Plan to go through with them"><Icon name="flag" size={16} /> Advisory</a>
          {!(c.Kind === "Ltd" || c.Kind === "LLP" || c.CompanyNumber) && <a className="btn" href={href("tax", c.Key)} title="Self Assessment return and tax computation"><Icon name="calc" size={16} /> Tax return</a>}
          {(c.Kind === "Ltd" || (!!c.CompanyNumber && c.Kind !== "LLP")) && <a className="btn" href={href("taxplan", c.Key)} title="Salary and dividend planning for the directors and shareholders"><Icon name="calc" size={16} /> Tax planning</a>}
          {(c.Kind === "Ltd" || c.Kind === "LLP" || !!c.CompanyNumber) && <a className="btn" href="#/payroll" title="PAYE payroll run as agent"><Icon name="coins" size={16} /> Payroll</a>}
          {ch && <a className="btn" href={ch} target="_blank" rel="noreferrer"><Icon name="building" size={16} /> Companies House</a>}
          {elementsUrl(c) && <a className="btn" href={elementsUrl(c)} target="_blank" rel="noreferrer noopener" title="Open this client in Iris Elements"><Icon name="book" size={16} /> Iris Elements<span aria-hidden="true"> ↗</span><span className="sr-only"> (opens in a new tab)</span></a>}
          {c.Email && <a className="btn" href={`mailto:${c.Email}`}><Icon name="mail" size={16} /> Email</a>}
          <button type="button" className="btn iconbtn" aria-label="Client settings" title="Client settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((v) => !v)}><Icon name="cog" size={16} /></button>
          <button type="button" className="btn fold-more" aria-expanded={actionsOpen} onClick={() => setActionsOpen((v) => !v)}>{actionsOpen ? "Fewer" : "More"}</button>
        </div>
      </div>

      {String(c.Status) === "Archived" && (
        <section className="alerts" aria-label="Ceased client"><div className="alert amber"><strong>Ceased{c.CeasedOn ? ` on ${fmtDate(String(c.CeasedOn))}` : ""}{c.CeasedReason ? `: ${String(c.CeasedReason)}` : ""}</strong><a href={href("clients", c.Key, "engagement")}>Ceasing to act</a> <a href={href("compliance", "retention")}>Retention</a></div></section>
      )}

      {place === "phone" && <ClientPhoneMenu sections={sections} tab={tab} />}
      {place === "tabs" && (() => {
        const active = sections.find((g) => g.items.some((t) => t.key === tab)) || sections.find((g) => g.label === "Info")!;
        const chip = (n?: number) => (n ? <span className="chip" style={{ marginLeft: 4 }}>{n}</span> : null);
        return (
          <>
            <nav className="tabs" aria-label="Client sections">
              {sections.map((g) => {
                const count = g.items.reduce((n, t) => n + (t.count || 0), 0);
                return <a key={g.label || "stage"} href={g.items[0].to} aria-current={g === active ? "page" : undefined}>{g.label || g.items[0].label}{g.items.length > 1 ? chip(count) : null}</a>;
              })}
            </nav>
            {active.items.length > 1 && (
              <nav className="tabs sub-tabs" aria-label={`${active.label} sections`} style={{ fontSize: 13, marginTop: -8 }}>
                {active.items.map((t) => <a key={t.key} href={t.to} aria-current={tab === t.key ? "page" : undefined}>{t.label}{chip(t.count)}</a>)}
              </nav>
            )}
          </>
        );
      })()}
      {settingsOpen && <ClientSettings client={c} onClose={() => setSettingsOpen(false)} />}
      {tab === "overview" && <ClientOverview client={c} jobs={jobs} stage={stage} />}
      {tab === "details" && <ClientDetailsTab client={c} jobs={jobs} />}
      {tab === "work" && <WorkPage client={c} jobs={jobs} />}
      {tab === "papers" && <ClientPapers client={c} jobs={jobs} />}
      {tab === "activity" && (
        <div className="stack">
          <PageHead title="Activity" sub="What has happened with this client, and when we last spoke." actions={<NewMeetingButtons clientKey={c.Key} />} />
          <div className="pg-2col">
            <div className="pg-main"><ClientTimeline client={c} /></div>
            <div className="pg-side"><MemosCard client={c} /></div>
          </div>
        </div>
      )}
      {tab === "comms" && (
        <div className="stack">
          <PageHead title="Letters & documents" sub="What we've sent, what's waiting to go, and what needs signing. Emails from Outlook are under Activity." actions={<NewButtons clientKey={c.Key} />} />
          <div className="pg-2col even">
            <section className="stack pg-main" aria-labelledby="ld-letters-h">
              <h3 id="ld-letters-h" className="dt-col-h">Letters and emails</h3>
              <CommsList clientKey={c.Key} />
            </section>
            <section className="stack pg-side" aria-labelledby="ld-docs-h">
              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <h3 id="ld-docs-h" className="dt-col-h">Documents</h3>
                <a className="btn small" href={`#/comms/documents?client=${encodeURIComponent(c.Key)}`}>New document</a>
              </div>
              <DocumentHistory clientKey={c.Key} />
            </section>
          </div>
        </div>
      )}
      {tab === "files" && <ClientFiles client={c} />}
      {tab === "portal" && <PortalTab client={c} />}
      {tab === "fees" && (
        <div className="stack">
          <PageHead title="Fees & invoices" sub="Are we charging the right amount, and are we being paid?" />
          <FeesSay client={c} />
          <FeeTimeCard client={c} />
          <ClientCards client={c} jobs={jobs} ids={["services", "fees"]} />
          <XeroInvoices client={c} />
        </div>
      )}
      {tab === "tax" && (
        <div className="stack">
          <PageHead title="Tax payments" sub={`What ${c.Title} has to pay HMRC, and when.`} />
          <TaxSummary client={c} />
          <TaxPaymentsTab client={c} summary={false} />
        </div>
      )}
      {tab === "numbers" && (
        <div className="stack">
          <PageHead title="Numbers" sub="How the business is doing, from their Xero figures." />
          <ClientNumbers client={c} />
        </div>
      )}
      {tab === "cis" && <ClientCards client={c} jobs={jobs} ids={["cis"]} />}
      {tab === "sales" && <ClientCards client={c} jobs={jobs} ids={["sales"]} />}
      {tab === "aml" && (
        <div className="stack">
          <PageHead title="AML" sub="Do we know who we're dealing with, and is it still up to date?" />
          <AmlSummary client={c} />
          <AmlTab client={c} />
        </div>
      )}
      {tab === "engagement" && <EngagementTab client={c} jobs={jobs} />}
    </div>
  );
}

/** Jobs & tasks: the title, a line on what's late or waiting, then the work views. */
function WorkPage({ client: c, jobs }: { client: Client; jobs: Job[] }) {
  const w = useWorkItems();
  const mine = w.items.filter((i) => i.clientKey === c.Key);
  return (
    <div className="stack">
      <PageHead title="Jobs & tasks" sub="What work is moving, and what is stuck?" />
      <SayBar say={workSay(mine, w.today)} />
      <WorkAndTasks client={c} jobs={jobs} />
    </div>
  );
}

function FeesSay({ client: c }: { client: Client }) {
  const { agreedPence, t, r } = useFeeTime(c);
  return <SayBar say={feesSay(agreedPence, r.pct, t.minutes)} />;
}

const TAX_HUE: Record<string, string> = { SA: "tx-sa", CT: "tx-ct", VAT: "tx-vat", PAYE: "tx-paye", OTHER: "tx-other" };

/** Tax payments: the line on what's due, and the next three months as bars split by tax. */
function TaxSummary({ client: c }: { client: Client }) {
  const { data } = useData();
  const today = todayIso();
  const mine = (data.taxPayments as TaxPayment[]).filter((p) => p.ClientKey === c.Key);
  const months = taxMonths(mine, today);
  const max = Math.max(...months.map((m) => m.total), 1);
  const taxes = [...new Set(months.flatMap((m) => m.parts.map((p) => p.tax)))];
  const gbp = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
  return (
    <>
      <SayBar say={taxSay(mine, today)} />
      {taxes.length > 0 && (
        <section className="card pad stack" aria-labelledby="tx3-h" style={{ gap: 6 }}>
          <div className="card-title-row">
            <h2 id="tx3-h" className="sec-h">Next three months</h2>
            <span className="tx-legend">{taxes.map((t) => <span key={t}><i className={TAX_HUE[t]} aria-hidden="true" />{TAX_NAME[t]}</span>)}</span>
          </div>
          {months.map((m) => (
            <div key={m.month} className="tx-row">
              <strong>{m.label}</strong>
              <div className="tx-bar" role="img" aria-label={m.parts.length ? `${m.label}: ${m.parts.map((p) => `${TAX_NAME[p.tax]} ${gbp(p.amount)}`).join(", ")}` : `${m.label}: nothing due`}>
                {m.parts.map((p) => <i key={p.tax} className={TAX_HUE[p.tax]} style={{ width: `${(p.amount / max) * 100}%` }} title={`${TAX_NAME[p.tax]} ${gbp(p.amount)}`} />)}
              </div>
              <span className="mono" style={{ textAlign: "right" }}>{m.total ? gbp(m.total) : "—"}</span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

/** AML: the line on where things stand, and the review cycle from the last check to the next. */
function AmlSummary({ client: c }: { client: Client }) {
  const { data } = useData();
  const today = todayIso();
  const pos = position(c as unknown as Row, data.amlAssessments, data.onboardings, today);
  const span = pos.doneOn && pos.reviewDate ? Math.max(1, (Date.parse(pos.reviewDate) - Date.parse(pos.doneOn)) / 864e5) : 0;
  const gone = span ? Math.min(100, Math.max(0, ((Date.parse(today) - Date.parse(pos.doneOn)) / 864e5 / span) * 100)) : 0;
  return (
    <>
      <SayBar say={amlSay(pos)} />
      {span > 0 && (
        <section className="card pad stack" aria-label="Review cycle" style={{ gap: 8 }}>
          <div className={`aml-cyc${pos.state === "overdue" ? " late" : pos.state === "soon" ? " soon" : ""}`} aria-hidden="true"><i style={{ width: `${gone}%` }} /></div>
          <div className="row-wrap" style={{ justifyContent: "space-between", fontSize: 13 }}>
            <span className="muted">Last check {fmtDate(pos.doneOn)}{pos.by ? ` · ${pos.by}` : ""}</span>
            <strong>{pos.daysToReview === null ? "" : pos.daysToReview < 0 ? `${-pos.daysToReview} days overdue` : `${pos.daysToReview} days to go`}</strong>
            <span className="muted">Next review {fmtDate(pos.reviewDate)}</span>
          </div>
        </section>
      )}
    </>
  );
}

/** Engagement: the line on cover, and each service against the letter, the work and the fee. */
function ScopeCheck({ client: c }: { client: Client }) {
  const s = useSales();
  const { data } = useData();
  const idx = useIndex();
  if (!s.can("view")) return null;
  const rows = scopeCheck(String(c.Key), s.engagements, data.clientServices, data.jobs);
  const name = (k: string) => idx.serviceName.get(k) || k;
  const tick = (on: boolean) => on ? <span className="sc-y" aria-label="Yes">✓</span> : <span className="sc-n" aria-label="No">✕</span>;
  return (
    <>
      <SayBar say={engagementSay(rows, name)} />
      {rows.length > 0 && (
        <section className="card" aria-labelledby="scope-h">
          <div className="card-head"><h2 id="scope-h">Scope check</h2><span className="muted" style={{ fontSize: 13 }}>Letters, work and fees compared</span></div>
          <div className="table-wrap">
            <table className="grid">
              <thead><tr><th scope="col">Service</th><th scope="col">In a signed letter</th><th scope="col">We do it</th><th scope="col">Fee set</th><th scope="col"><span className="sr-only">Result</span></th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const bad = r.weDo && r.inLetter === "none";
                  return (
                    <tr key={r.key} className={bad ? "sc-bad" : undefined}>
                      <td><strong>{name(r.key)}</strong></td>
                      <td>{r.inLetter === "unsigned" ? <span className="chip amber">Not signed yet</span> : tick(r.inLetter === "signed")}</td>
                      <td>{tick(r.weDo)}</td>
                      <td>{tick(r.billed)}</td>
                      <td>{bad ? <span className="chip red">Not in a letter</span> : r.inLetter === "unsigned" ? <span className="chip amber">Awaiting signature</span> : !r.weDo ? <span className="chip">In letter, no work</span> : <span className="chip green">Matches</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

/**
 * Details: the client's record. A bar at the top says how complete it is, with boxes to fill in what's
 * missing; then three columns: who they are, how to reach them, and their references with our side.
 */
function ClientDetailsTab({ client: c, jobs }: { client: Client; jobs: Job[] }) {
  return (
    <div className="stack dt-page">
      <div className="dt-head">
        <h2>Details</h2>
        <p className="muted">The client's record. Check it, fix it, copy from it.</p>
      </div>
      <ClientCompleteness client={c} />
      <div className="dt-cols">
        <section className="dt-col" aria-label="Who they are">
          <h3 className="dt-col-h">Who they are</h3>
          <ClientCards client={c} jobs={jobs} ids={["profile", "personal", "people"]} />
        </section>
        <section className="dt-col" aria-label="How to reach them">
          <h3 className="dt-col-h">How to reach them</h3>
          <ClientCards client={c} jobs={jobs} ids={["contact", "addresses"]} />
        </section>
        <section className="dt-col" aria-label="References and our side">
          <h3 className="dt-col-h">References and our side</h3>
          <ClientCards client={c} jobs={jobs} ids={["refs", "team", "connected"]} />
        </section>
      </div>
      <ClientCards client={c} jobs={jobs} ids={["custom"]} />
    </div>
  );
}

/** The client's cards for one page of their menu (Details, Services & fees, People...), in the order asked for. */
function ClientCards({ client: c, jobs, ids }: { client: Client; jobs: Job[]; ids: string[] }) {
  const { data } = useData();
  const idx = useIndex();
  const company = c.Kind === "Ltd" || c.Kind === "LLP";
  const today = todayIso();

  // Each card is its own piece; each page of the client menu shows the ones it lists.
  const cards: OverviewCard[] = [
    { id: "work", label: "Open work", node: (
    <section className="card" aria-labelledby="work-h">
      <div className="card-head">
        <h2 id="work-h">Open work</h2>
        <a href={href("clients", c.Key, "work")} style={{ fontSize: 13 }}>Stages and history</a>
      </div>
      {jobs.length ? (
        <div className="table-wrap">
          <table className="grid" style={{ minWidth: 640 }}>
            <thead>
              <tr><th scope="col">Job</th><th scope="col">Stage</th><th scope="col">Planned</th><th scope="col">Deadline</th></tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.Key}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{j.Title}</div>
                    <div className="cell-sub">{j.PeriodEnd ? `Period to ${fmtDate(j.PeriodEnd)}` : ""}</div>
                  </td>
                  <td>{j.StageName || "—"}</td>
                  <td>{j.PlannedDate ? fmtDate(j.PlannedDate, { weekday: true }) : <span className="chip dashed">Not planned</span>}</td>
                  <td>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <span className="mono">{fmtDate(j.Deadline)}</span>
                      <DeadlineChip job={j} today={today} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">No open work.</div>
      )}
    </section>
    ) },
    { id: "services", label: "Services and fees", node: <ServicesCard client={c} jobs={jobs} /> },
    { id: "fees", label: "Fee schedule", node: <ClientFees client={c} /> },
    { id: "profile", label: "Profile", node: <ProfileCard client={c} /> },
    { id: "custom", label: "Your own details", node: <CustomDetailsCard clientKey={c.Key} /> },
    ...(c.Kind === "Individual" ? [{ id: "personal", label: "Personal tax details", node: <PersonalTaxCard client={c} /> }] : []),
    { id: "connected", label: "Connected clients", node: <ConnectedClientsCard client={c} /> },
    ...(company ? [{ id: "people", label: "Directors and people", node: <PeopleCard client={c} /> }] : []),
    { id: "contact", label: "Contact", node: (
    <EditableCard
      title="Contact"
      client={c}
      fields={[
        ["ContactFirst", "First name"], ["ContactLast", "Last name"], ["ContactPreferred", "Preferred name"],
        ["Email", "Email"], ["Mobile", "Mobile"], ["Phone", "Phone"], ["ContactPreference", "Prefers"],
      ]}
      render={() => (
        <>
          {contactName(c) ? (
            <div>
              <div style={{ fontWeight: 600 }}>{contactName(c)}</div>
              {c.ContactPreference && <div className="muted" style={{ fontSize: 13 }}>Prefers {String(c.ContactPreference).toLowerCase()}</div>}
            </div>
          ) : <div className="kv"><span>Name</span><span><AddEmpty client={c} fields={[["ContactFirst", "First name"], ["ContactLast", "Last name"]]} label="contact name" /></span></div>}
          <div className="kv"><span>Email</span><span>{c.Email ? <a href={`mailto:${c.Email}`}>{c.Email}</a> : <AddEmpty client={c} fields={[["Email", "Email"]]} label="email" kind="email" />}</span></div>
          <div className="kv"><span>Mobile</span><span className="mono">{(c.Mobile as string) || <AddEmpty client={c} fields={[["Mobile", "Mobile"]]} label="mobile" kind="tel" />}</span></div>
          {c.Phone && <div className="kv"><span>Phone</span><span className="mono">{c.Phone as string}</span></div>}
          {company && <RefRow client={c} field="UTR" label="Their UTR" sensitive />}
          {company && <RefRow client={c} field="NINumber" label="Their NI number" sensitive />}
        </>
      )}
    />
    ) },
    { id: "refs", label: "Tax references", node: <TaxRefsCard client={c} /> },
    { id: "addresses", label: "Addresses", node: <AddressesCard client={c} /> },
    { id: "team", label: "Team", node: (
    <section className="card pad stack" aria-labelledby="team-h">
      <h2 id="team-h">Team</h2>
      <div className="kv"><span>Partner</span><span>{(c.Partner as string) || <AddEmpty client={c} fields={[["Partner", "Partner"]]} label="partner" />}</span></div>
      <div className="kv"><span>Manager</span><span>{(c.Manager as string) || <AddEmpty client={c} fields={[["Manager", "Manager"]]} label="manager" />}</span></div>
    </section>
    ) },
    { id: "sales", label: "Opportunities", node: (<><ClientOpportunities clientKey={c.Key} /><ClientOnboardingCard clientKey={c.Key} /></>) },
    { id: "letters", label: "Engagement letters", node: <div data-card="letters"><ClientEngagements clientKey={c.Key} /></div> },
    { id: "aml", label: "AML", node: <AmlCard client={c} /> },
    { id: "memos", label: "Memos", node: <MemosCard client={c} /> },
    { id: "clearance", label: "Professional clearance", node: <ClearanceCard client={c} openHref={href("clients", c.Key, "engagement")} /> },
    { id: "cis", label: "CIS", node: (
    <CisCard client={c} hasCisWork={jobs.some((j) => j.ServiceKey === "CIS")} />
    ) },
  ];
  const byId = new Map(cards.map((x) => [x.id, x]));
  const shown = ids.map((id) => byId.get(id)).filter((x): x is OverviewCard => !!x);
  return <div className="cp-cards">{shown.map((x) => <div key={x.id} data-card={x.id}>{x.node}</div>)}</div>;
}


/** Key, normal or low-touch: how much this client matters when the planner decides what comes first. */
function ImportanceRow({ client: c }: { client: Client }) {
  const { update } = useData();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const now = importanceOf(c);
  const set = async (v: Importance) => {
    if (v === now) return;
    setBusy(true);
    setFailed(false);
    try {
      await update("Clients", c, { Importance: v === "normal" ? "" : v });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="kv" style={{ alignItems: "center" }}>
      <span>Importance</span>
      <span className="row-wrap" style={{ gap: 6 }}>
        <span className="seg" role="group" aria-label="How important this client is" style={{ maxWidth: "100%" }}>
          {IMPORTANCE.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={now === k} disabled={busy} onClick={() => set(k)}>{label}</button>
          ))}
        </span>
        {failed && <span className="error-text" role="alert">Couldn't save</span>}
      </span>
    </div>
  );
}

/** The facts that identify the client: type, status, dates, nature of business, who it is registered as. */
function ProfileCard({ client: c }: { client: Client }) {
  const { data } = useData();
  const company = c.Kind === "Ltd" || c.Kind === "LLP";
  // an individual only has a year end and a business if they trade (sole trader accounts, VAT, or one is already recorded)
  const trading = c.Kind !== "Individual" || !!(c.YearEnd || c.BusinessActivity || c.SIC || c.TradingName || c.TradingAddress)
    || data.jobs.some((j) => j.ClientKey === c.Key && /^(ACCS_|SE_ACCOUNTS|VAT$|BOOKKEEPING$)/.test(String(j.ServiceKey || "")))
    || data.clientServices.some((s) => s.ClientKey === c.Key && s.Off !== true && s.Off !== "true" && /^(ACCS_|SE_ACCOUNTS|VAT$|BOOKKEEPING$)/.test(String(s.ServiceKey || "")));
  const row = (label: string, v: ReactNode) => <div className="kv" key={label}><span>{label}</span><span>{v || "—"}</span></div>;
  const status = String(c.Status || "active");
  return (
    <section className="card pad stack" aria-labelledby="prof-h">
      <h2 id="prof-h">{company ? "Company profile" : c.Kind === "Individual" ? "Personal details" : "Business profile"}</h2>
      {row("Type", KIND_LABEL[c.Kind as string] || (c.Kind as string))}
      {row("Status", <span style={{ textTransform: "capitalize" }}>{status}</span>)}
      {c.TradingName ? row("Trading as", c.TradingName as string) : null}
      {company && row("Incorporated", c.Incorporated ? fmtDate(c.Incorporated as string) : <AddEmpty client={c} fields={[["Incorporated", "Incorporated"]]} label="date incorporated" kind="date" />)}
      {row("Client since", c.Engaged ? fmtDate(c.Engaged as string) : <AddEmpty client={c} fields={[["Engaged", "Client since"]]} label="client since date" kind="date" />)}
      {trading && row("Year end", c.YearEnd ? fmtDate(`2000-${c.YearEnd}`, { year: false }) : "")}
      {company && <RefRow client={c} field="CompanyNumber" label="Company number" />}
      {company && c.CompanyNumber ? row("Companies House", <a href={companiesHouseUrl(String(c.CompanyNumber))} target="_blank" rel="noreferrer">Open the register ↗</a>) : null}
      {company && <RefRow client={c} field="CHAuthCode" label="Authentication code" sensitive />}
      {trading && row("Nature of business", [c.SIC, c.BusinessActivity].filter(Boolean).join(" · ") || <AddEmpty client={c} fields={[["BusinessActivity", "Nature of business"]]} label="nature of business" />)}
      {c.Website ? row("Website", <a href={String(c.Website).startsWith("http") ? String(c.Website) : `https://${c.Website}`} target="_blank" rel="noreferrer">{String(c.Website)}</a>) : null}
    </section>
  );
}

/** Current directors, secretaries and people with significant control, from the Co Sec registers. */
function PeopleCard({ client: c }: { client: Client }) {
  const { data } = useData();
  const idx = useIndex();
  const officers = data.cosecOfficers.filter((o) => o.ClientKey === c.Key && o.Status === "current");
  const pscs = data.cosecPscs.filter((p) => p.ClientKey === c.Key && p.Status === "current");
  return (
    <section className="card pad stack" aria-labelledby="ppl-h">
      <div className="card-head" style={{ padding: 0 }}>
        <h2 id="ppl-h">Directors and people</h2>
        <a href={href("cosec", "company", c.Key as string)} style={{ fontSize: 13 }}>Co Sec</a>
      </div>
      {officers.length === 0 && pscs.length === 0 ? <div className="empty">None recorded. Import them in Co Sec.</div> : (
        <>
          {officers.map((o) => {
            const person = o.PersonClientKey ? idx.clientByKey.get(String(o.PersonClientKey)) : undefined;
            return (
              <div key={String(o.Key)} className="stack" style={{ gap: 2 }}>
                <div className="kv">
                  <span>{person ? <a href={href("clients", person.Key)}>{officerName(o)}</a> : officerName(o)}</span>
                  <span>{String(o.Role || "Director")}{o.AppointedOn ? <span className="muted"> · since {fmtDate(String(o.AppointedOn))}</span> : null}</span>
                </div>
                {person ? (
                  <div style={{ paddingLeft: 12 }}>
                    <RefRow client={person} field="UTR" label="UTR" sensitive />
                    <RefRow client={person} field="NINumber" label="NI number" sensitive />
                  </div>
                ) : <div className="muted" style={{ fontSize: 13, paddingLeft: 12 }}>Not linked to their own client record, so their UTR and NI aren't shown. Link them in Co Sec.</div>}
              </div>
            );
          })}
          {pscs.length > 0 && <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>Significant control</div>}
          {pscs.map((p) => (
            <div className="kv" key={String(p.Key)}>
              <span>{pscName(p)}</span>
              <span className="muted">{String(p.Natures || "").split("\n")[0] || "PSC"}</span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function AddressesCard({ client: c }: { client: Client }) {
  const company = c.Kind === "Ltd" || c.Kind === "LLP";
  const fields: [string, string][] = company ? [["RegisteredOffice", "Registered office"], ["TradingAddress", "Trading address"], ["HomeAddress", "Home address"]]
    : c.Kind === "Individual" ? [["HomeAddress", "Home address"], ["TradingAddress", "Trading address"]] : [["TradingAddress", "Trading address"], ["HomeAddress", "Home address"]];
  return (
    <EditableCard
      title="Addresses"
      client={c}
      fields={fields}
      address
      render={(fs) => {
        // show what is held (including a registered office on a non-company record); empty ones show a dash
        const held = fs.filter(([k]) => c[k]);
        const shown = held.length ? held : fs;
        return <>{shown.map(([k, label]) => c[k] ? (
          <div key={k}><div className="muted" style={{ fontSize: 13 }}>{label}</div><div>{c[k] as string}</div></div>
        ) : (
          <div className="kv" key={k}><span>{label}</span><AddEmpty client={c} fields={[[k, label]]} label={label.toLowerCase()} kind="address" /></div>
        ))}</>;
      }}
    />
  );
}

/** A sidebar card that shows values and switches to a form; Save writes straight to SharePoint. */
function EditableCard({
  title, client, fields, render, address,
}: {
  title: string; client: Client; fields: [string, string][]; render: (fields: [string, string][]) => ReactNode;
  /** the fields are addresses: each gets the postcode finder */
  address?: boolean;
}) {
  const { update } = useData();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const id = `${title.toLowerCase()}-h`;

  const start = () => {
    setDraft(Object.fromEntries(fields.map(([k]) => [k, (client[k] as string) || ""])));
    setError(undefined);
    setEditing(true);
  };
  const saveIt = async () => {
    const patch: Row = {};
    for (const [k] of fields) {
      const v = (draft[k] || "").trim();
      if (v !== ((client[k] as string) || "")) patch[k] = v;
    }
    if (!Object.keys(patch).length) return setEditing(false);
    setBusy(true);
    try {
      await update("Clients", client, patch);
      setEditing(false);
    } catch {
      setError("Couldn't save. Your changes are still here; try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card pad stack" aria-labelledby={id}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h2 id={id}>{title}</h2>
        {!editing && <button type="button" className="linkbtn" onClick={start}>Edit</button>}
      </div>
      {editing ? (
        <>
          <div className="form" style={{ gridTemplateColumns: "1fr" }}>
            {fields.map(([k, label]) => address ? (
              <div key={k} className="stack" style={{ gap: 4 }}>
                <span>{label}</span>
                <AddressField label={label} value={draft[k] || ""} onChange={(v) => setDraft((d) => ({ ...d, [k]: v }))} />
              </div>
            ) : (
              <label key={k}>
                {label}
                <input className="input" value={draft[k] || ""} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
              </label>
            ))}
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setEditing(false)} disabled={busy}>Cancel</button>
            <button type="button" className="btn primary" onClick={saveIt} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </>
      ) : (
        render(fields)
      )}
    </section>
  );
}

const WORK_VIEW_KEY = "pp.clientwork.view";
type WorkView = "overview" | "tasks" | "stages";
const readWorkView = (): WorkView => { try { const v = localStorage.getItem(WORK_VIEW_KEY); return v === "tasks" || v === "stages" ? v : "overview"; } catch { return "overview"; } };

/** Jobs and tasks in one page: an overview of both, the task views (list, board, calendar...) and each job's stages. */
function WorkAndTasks({ client: c, jobs }: { client: Client; jobs: Job[] }) {
  const [view, setViewState] = useState<WorkView>(readWorkView);
  const setView = (v: WorkView) => { setViewState(v); try { localStorage.setItem(WORK_VIEW_KEY, v); } catch { /* this visit only */ } };
  const views: [WorkView, string][] = [["overview", "Overview"], ["tasks", "Tasks"], ["stages", "Job stages"]];
  return (
    <div className="stack">
      <div className="seg" role="group" aria-label="Show" style={{ alignSelf: "flex-start" }}>
        {views.map(([k, label]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>)}
      </div>
      {view === "overview" && <ClientWorkOverview clientKey={String(c.Key)} empty={`No open jobs or tasks for ${c.Title}.`} />}
      {view === "tasks" && <ClientTasks client={c} />}
      {view === "stages" && <WorkTab client={c} jobs={jobs} />}
    </div>
  );
}

/** Everything shared with the client through the portal: day-to-day items first, who has access at the end. When the portal
 *  can't be reached, one notice instead of one per section, and the parts that work without it. */
function PortalTab({ client: c }: { client: Client }) {
  const portal = usePortal();
  const down = !!portal.error && !portal.overview;
  return (
    <div className="stack">
      {down && <p className="import-list warn" role="status" style={{ margin: 0 }}>{portal.error} Messages, information requests, shared documents and portal users appear here once it is.</p>}
      {!down && <ClientMessages client={c} />}
      {!down && <ClientRequests client={c} />}
      {!down && <ClientDocuments client={c} />}
      <section className="stack" aria-labelledby="sign-h"><h2 id="sign-h" className="sec-h" style={{ margin: 0 }}>Signatures and approvals</h2><SigningRequests client={c} /></section>
      <section className="stack" aria-labelledby="forms-h"><h2 id="forms-h" className="sec-h" style={{ margin: 0 }}>Forms and questionnaires</h2><ClientForms client={c} /></section>
      {!down && <ClientPortalUsers client={c} />}
    </div>
  );
}

/** The year's agreed fees against the time spent on the client in the last 12 months: hours, their value at charge rates and their cost,
 *  how much of that value the fees recover, and what an hour earned. Only time the signed-in person may see is counted. */
function useFeeTime(c: Client) {
  const tf = useTimeFinance();
  const today = todayIso();
  const from = addDaysIso(today, -364);
  const schedule = tf.data.clientServices.filter((r) => r.ClientKey === c.Key);
  const charges = tf.data.feeCharges.filter((r) => r.ClientKey === c.Key);
  const rev = revenue(schedule, charges);
  const agreedPence = Math.round((rev.arr || Number(c.AnnualFees) || 0) * 100);
  const t = clientTime(tf.recs, String(c.Key), from, today, tf.ctx);
  return { rev, agreedPence, t, r: recovery(agreedPence, t) };
}

function FeeTimeCard({ client: c }: { client: Client }) {
  const { rev, agreedPence, t, r } = useFeeTime(c);
  const tile = (label: string, value: string, sub?: string, tone?: string) => (
    <div className={`tile${tone ? ` ${tone}` : ""}`}><div className="label">{label}</div><div className="value" style={{ fontSize: 20 }}>{value}</div>{sub && <div className="muted" style={{ fontSize: 13 }}>{sub}</div>}</div>
  );
  return (
    <section className="card pad stack" aria-labelledby="feetime-h" style={{ gap: 10 }}>
      <div className="card-title-row"><h2 id="feetime-h" className="sec-h">Fees and time</h2><span className="muted" style={{ fontSize: 13 }}>Time in the last 12 months</span></div>
      <div className="tiles">
        {tile("Agreed fees a year", agreedPence ? penceToPounds(agreedPence) : "None agreed", rev.oneOff ? `plus ${penceToPounds(Math.round(rev.oneOff * 100))} one-off` : undefined)}
        {tile("Time recorded", t.minutes ? `${(t.minutes / 60).toFixed(1)} hours` : "None", t.entries ? `${t.entries} ${t.entries === 1 ? "entry" : "entries"}` : undefined)}
        {tile("Value at charge rates", t.minutes ? penceToPounds(t.valuePence) : "—", t.missingRate ? `${t.missingRate} without a charge rate` : t.costPence ? `cost ${penceToPounds(t.costPence)}` : undefined)}
        {tile("Recovery", r.pct === null ? "—" : `${r.pct}%`, r.perHourPence ? `${penceToPounds(r.perHourPence)} an hour earned` : undefined, r.pct === null ? undefined : r.pct < 80 ? "red" : r.pct < 100 ? "amber" : undefined)}
      </div>
      {!t.minutes && <p className="muted" style={{ margin: 0, fontSize: 13 }}>No time has been recorded for {c.Title} in the last 12 months, so recovery can't be worked out yet.</p>}
      {t.billedPence > 0 && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{penceToPounds(t.billedPence)} of time charged by the hour has been billed.</p>}
    </section>
  );
}

/** The engagement from start to finish: letters on file, clearance from the previous accountant, and stopping acting. */
function EngagementTab({ client: c, jobs }: { client: Client; jobs: Job[] }) {
  const ceased = String(c.Status) === "Archived";
  return (
    <div className="stack">
      <PageHead title="Engagement" sub="What we've agreed to do, and whether it matches what we actually do." />
      <ScopeCheck client={c} />
      <ClientCards client={c} jobs={jobs} ids={["letters"]} />
      {(c.LoEStatus === "Active" || c.LoEStatus === "Finalised" || !!c.RetentionYears) && (
        <div className="card pad stack" style={{ gap: 6 }}>
          {(c.LoEStatus === "Active" || c.LoEStatus === "Finalised") && <div className="kv"><span>Letter status (imported)</span><span style={loeLabel(c.LoEStatus).warn ? { color: "var(--amber-ink)", fontWeight: 600 } : undefined}>{loeLabel(c.LoEStatus).text}</span></div>}
          {c.RetentionYears ? <div className="kv"><span>Data kept after leaving</span><span>{c.RetentionYears} years</span></div> : null}
        </div>
      )}
      <HmrcAuthCard client={c} />
      <section className="stack" aria-labelledby="clr-h">
        <h2 id="clr-h" className="sec-h" style={{ margin: 0 }}>Professional clearance</h2>
        <ClearanceTab client={c} />
      </section>
      <details className="card pad stack" open={ceased} aria-labelledby="cease-h">
        <summary style={{ cursor: "pointer" }}><h2 id="cease-h" className="sec-h" style={{ display: "inline", margin: 0 }}>Ceasing to act</h2> <span className="muted" style={{ fontSize: 13 }}>Write the letter and mark the client as ceased</span></summary>
        <div style={{ marginTop: 12 }}><DisengageTab client={c} /></div>
      </details>
    </div>
  );
}

function WorkTab({ client: c, jobs }: { client: Client; jobs: Job[] }) {
  const { data } = useData();
  const idx = useIndex();
  const { open } = useEditor();
  const today = todayIso();
  const tasks = idx.tasksByClient.get(c.Key) || [];
  // finished work: imported history plus jobs completed in Xproflow
  const history = [
    ...data.history.filter((h) => h.ClientKey === c.Key).map((h) => ({
      key: h.Key as string, title: (h.ServiceKey !== "TASK" && idx.serviceName.get(h.ServiceKey as string)) || (h.Title as string),
      date: h.Completed as string | undefined,
    })),
    ...data.jobs.filter((j) => j.ClientKey === c.Key && j.Status === "Complete").map((j) => ({
      key: j.Key, title: j.Title, date: j.CompletedDate,
    })),
    ...data.tasks.filter((t) => t.ClientKey === c.Key && t.Status === "Done").map((t) => ({
      key: t.Key, title: t.Title, date: t.CompletedDate,
    })),
  ].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  const [due, setDue] = useState<"all" | "overdue" | "30" | "90">("all");
  const inWindow = (j: Job) => due === "all" || (!!j.Deadline && (due === "overdue" ? String(j.Deadline) < today : String(j.Deadline) <= addDaysIso(today, Number(due))));
  const shownJobs = jobs.filter(inWindow);
  const sections = sectionJobs(shownJobs, data.services, (k) => idx.serviceName.get(k) || k);
  const waiting = waitingOnClient(jobs, (j) => data.stageTemplates.filter((t) => t.ServiceKey === j.ServiceKey));
  const upcoming = jobs.filter((j) => j.Deadline).sort((a, b) => String(a.Deadline).localeCompare(String(b.Deadline))).slice(0, 8);
  const buttons = (
    <span className="row-wrap" style={{ gap: 8 }}>
      <button type="button" className="btn small" onClick={() => open({ kind: "task", clientKey: c.Key })}>+ Task</button>
      <button type="button" className="btn small" onClick={() => open({ kind: "newJob", clientKey: c.Key })}>+ Job</button>
      {(jobs.some((j) => j.ServiceKey === "PAYROLL") || data.clientServices.some((s) => s.ClientKey === c.Key && s.ServiceKey === "PAYROLL" && s.Off !== true && s.Off !== "true")) && (
        <a className="btn small" href={`#/plan/payroll/${encodeURIComponent(String(c.Key))}`} title="Pay periods and pay dates for the tax year">Payroll calendar</a>
      )}
    </span>
  );
  const section = (title: string, list: Job[], first: boolean) => (
    <section className="wk-section" aria-label={title}>
      <div className="wk-head"><h2>{title} <span className="chip">{list.length}</span></h2>{first && buttons}</div>
      <div className="wk-grid">{list.map((j) => <div key={j.Key} className="wk-cell"><JobCard job={j} /></div>)}</div>
    </section>
  );
  const none = !sections.statutory.length && !sections.other.length;

  return (
    <div className="wk-layout">
      <div className="wk-main">
        {jobs.length > 1 && (
          <div className="row-wrap" role="group" aria-label="Show work due" style={{ gap: 6 }}>
            {([["all", "All work"], ["overdue", "Overdue"], ["30", "Due in 30 days"], ["90", "Due in 90 days"]] as const).map(([k, label]) => <button key={k} type="button" className={`chip-btn${due === k ? " on" : ""}`} aria-pressed={due === k} onClick={() => setDue(k)}>{label}</button>)}
          </div>
        )}
        {none && <div className="wk-head"><h2>Work</h2>{buttons}</div>}
        {none && <div className="card empty">{jobs.length && due !== "all" ? "No work matches this filter." : "No open work for this client."}</div>}
        {sections.statutory.length > 0 && section("Statutory work", sections.statutory as Job[], true)}
        {sections.other.length > 0 && section("Other services", sections.other as Job[], !sections.statutory.length)}
      </div>

      <aside className="wk-summary" aria-label="Work summary">
        <h2 className="wk-sum-title">Work summary</h2>
        <section className="card pad stack wk-card" aria-labelledby="up-h">
          <h3 id="up-h">Upcoming work</h3>
          {upcoming.length ? (
            <ol className="wk-list">
              {upcoming.map((j) => (
                <li key={j.Key}>
                  <span className="mono" style={{ color: jobState(j, today).state === "ok" ? "var(--muted)" : "var(--amber-ink)" }}>{fmtDate(j.Deadline)}</span>
                  <span>{j.Title}</span>
                </li>
              ))}
            </ol>
          ) : <p className="muted" style={{ margin: 0 }}>Nothing coming up.</p>}
        </section>
        <section className="card pad stack wk-card" aria-labelledby="done-h">
          <h3 id="done-h">Completed work</h3>
          {history.length ? (
            <>
              <ol className="wk-list">
                {history.slice(0, 5).map((h) => (
                  <li key={h.key}><span className="mono muted">{h.date ? fmtDate(h.date) : "closed"}</span><span>{h.title}</span></li>
                ))}
              </ol>
              {history.length > 5 && (
                <details>
                  <summary>{history.length - 5} earlier</summary>
                  <ol className="wk-list" style={{ marginTop: 6 }}>
                    {history.slice(5, 30).map((h) => (
                      <li key={h.key}><span className="mono muted">{h.date ? fmtDate(h.date) : "closed"}</span><span>{h.title}</span></li>
                    ))}
                  </ol>
                </details>
              )}
            </>
          ) : <p className="muted" style={{ margin: 0 }}>Nothing yet.</p>}
        </section>
        <section className="card pad stack wk-card" aria-labelledby="tasks-h">
          <h3 id="tasks-h">Open tasks</h3>
          {tasks.length ? (
            <ul className="wk-list tasks">
              {tasks.map((t) => (
                <li key={t.Key}>
                  <button type="button" className="task-row" onClick={() => open({ kind: "task", key: t.Key })}>
                    <span style={{ fontWeight: 600 }}>{t.Title}{isOnHold(t) && <span className="chip hold" style={{ marginLeft: 6 }}>{holdLabel(t)}</span>}</span>
                    <span className="muted" style={{ fontSize: 13 }}>
                      {t.Type}{isOnHold(t) ? (t.HoldReason ? ` · ${t.HoldReason}` : "") : t.PlannedDate ? ` · planned ${fmtDate(t.PlannedDate, { weekday: true, year: false })}` : " · not planned"}
                      {t.DueDate ? ` · due ${fmtDate(t.DueDate, { year: false })}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted" style={{ margin: 0 }}>No open tasks.</p>}
        </section>
        <section className="card pad stack wk-card" aria-labelledby="wait-h">
          <h3 id="wait-h">Waiting on client</h3>
          {waiting.length ? (
            <ul className="wk-list tasks">
              {waiting.map((w) => (
                <li key={String(w.job.Key)}>
                  <button type="button" className="task-row" onClick={() => open({ kind: "job", key: String(w.job.Key) })}>
                    <span style={{ fontWeight: 600 }}>{w.job.Title}</span>
                    <span className="muted" style={{ fontSize: 13 }}>
                      {w.reason}{w.since ? ` since ${fmtDate(w.since, { year: false })}` : ""}{w.chaseOn ? ` · ${w.reason.startsWith("Records") ? "expected" : "chase on"} ${fmtDate(w.chaseOn, { year: false })}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted" style={{ margin: 0 }}>Nothing waiting on the client.</p>}
        </section>
      </aside>
    </div>
  );
}

/** Who does one stage of a client's work: a pick from the practice's people, saved for this client. */
function StageWho({ job: j, stageNo, row, fallback }: { job: Job; stageNo: number; row?: Row; fallback?: string }) {
  const { create, update } = useData();
  const staff = useStaff();
  const [busy, setBusy] = useState(false);
  const who = String(row?.Who || "");
  if (!staff.names.length) return <>{who || fallback || "—"}</>;
  const set = async (v: string) => {
    setBusy(true);
    try {
      if (row) await update("ClientServiceStages", row, { Who: v });
      else await create("ClientServiceStages", { Key: newKey("CS"), ClientKey: j.ClientKey, ServiceKey: j.ServiceKey, StageNo: stageNo, Who: v });
    } finally { setBusy(false); }
  };
  return (
    <select className="input" style={{ minHeight: 32, padding: "2px 8px", width: "auto" }} value={who} disabled={busy} aria-label={`Who does stage ${stageNo}`} onChange={(e) => void set(e.target.value)}>
      <option value="">{fallback ? `${fallback} (the usual for this work)` : "Not assigned"}</option>
      {staff.names.map((n) => <option key={n} value={n}>{n}</option>)}
      {who && !staff.names.includes(who) && <option value={who}>{who}</option>}
    </select>
  );
}

function JobCard({ job: j }: { job: Job }) {
  const { data, update } = useData();
  const [saving, setSaving] = useState(false);
  const { open } = useEditor();
  const today = todayIso();
  const st = jobState(j, today);
  const templates = data.stageTemplates
    .filter((s) => s.ServiceKey === j.ServiceKey)
    .sort((a, b) => (a.StageNo as number) - (b.StageNo as number));
  const mine = new Map(
    data.clientStages.filter((s) => s.ClientKey === j.ClientKey && s.ServiceKey === j.ServiceKey).map((s) => [s.StageNo as number, s]),
  );
  const current = Math.min(j.StageNo || 1, Math.max(templates.length, 1));
  const last = current >= templates.length;
  const stageDone = async () => {
    // the last stage, or handing it to the client: that's done in the job's panel, which asks the questions
    if (last || (isWaitStage(stageAt(templates, current + 1)) && !inFinalise(j))) return open({ kind: "job", key: j.Key });
    const patch = nextStagePatch(j, templates, today);
    if (!patch) return;
    setSaving(true);
    try {
      await update("Jobs", j, patch);
    } finally {
      setSaving(false);
    }
  };
  const idx = useIndex();
  const client = idx.clientByKey.get(j.ClientKey);

  return (
    <article className={`job ${svcClass(j.ServiceKey)}${isOnHold(j) ? " held" : st.state === "overdue" ? " late" : st.state === "tight" ? " warn" : ""}`} aria-label={j.Title}>
      <div className="job-head">
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <h2>{j.Title}</h2>
          <div className="row-wrap" style={{ gap: 4 }}>
            {j.Priority === "urgent" && <span className="chip red">Urgent</span>}
            {isOnHold(j) && <span className="chip hold">{holdLabel(j)}</span>}
            {waitingForClient(j, templates) && <span className="chip wait">With the client{j.SpeakOn ? ` · speaking ${fmtDate(j.SpeakOn as string, { year: false })}` : ""}</span>}
            {inFinalise(j) && !waitingForClient(j, templates) && <span className="chip wait">Ready to finalise</span>}
            <ElementsLink client={client} />
            <PapersLink job={j} />
            <JobChecklistChip jobKey={j.Key} />
            {idx.servicesOff.has(`${j.ClientKey}|${j.ServiceKey}`) && <span className="chip hold" title="Complete it yourself; no next job will be created">Service turned off</span>}
          </div>
          {(j.CardNote as string) && <span className="pcard-note" style={{ alignSelf: "flex-start" }}>{j.CardNote as string}</span>}
          {isOnHold(j) && (
            <span style={{ fontSize: 13 }}>
              {(j.HoldReason as string) || holdLabel(j)}
              {j.HoldUntil ? <span className="muted"> · {j.HoldKind ? "chase" : "look again"} {fmtDate(j.HoldUntil as string, { year: false })}</span> : null}
            </span>
          )}
        </div>
        <button type="button" className="btn small" onClick={() => open({ kind: "job", key: j.Key })} title="Open the job: records, hours, notes and everything else">Update job</button>
      </div>
      <div className="job-dates">
        <div><div className="label">Period</div><div className="value mono">{j.PeriodEnd ? fmtDate(j.PeriodEnd) : "—"}</div></div>
        <div><div className="label">Deadline</div><div className="value mono" title={j.DeadlineSource ? `Deadline from ${j.DeadlineSource}` : undefined} style={st.state !== "ok" ? { color: st.state === "overdue" ? "var(--red-ink)" : "var(--amber-ink)" } : undefined}>{fmtDate(j.Deadline) || "—"}</div></div>
        <div><div className="label">Planned</div><div className="value" style={j.PlannedDate ? { color: "var(--blue-ink)" } : undefined}>{j.PlannedDate ? fmtDate(j.PlannedDate, { weekday: true }) : "Not yet"}</div></div>
      </div>
      {templates.length > 0 && (
        <div className="job-stages">
          <div className="track" style={{ gridTemplateColumns: `repeat(${templates.length}, minmax(0, 1fr))` }} aria-hidden="true">
            {templates.map((t) => (
              <span key={t.Key} className={(t.StageNo as number) < current ? "done" : (t.StageNo as number) === current ? "now" : ""} />
            ))}
          </div>
          <div className="row-wrap" style={{ justifyContent: "space-between", fontSize: 13 }}>
            <span><strong>Stage {current} of {templates.length}:</strong> {stageLabel(j, templates)}</span>
            <span className="row-wrap" style={{ gap: 10 }}>
              <button type="button" className="btn small" onClick={stageDone} disabled={saving}>
                <Icon name="check" size={14} />{last ? "Finish job…" : "Stage done"}
              </button>
            </span>
          </div>
          <details>
            <summary>All stages</summary>
            <div className="table-wrap" style={{ marginTop: 8, background: "var(--surface)", border: "1px solid var(--line-2)", borderRadius: 8 }}>
              <table className="grid" style={{ minWidth: 520 }}>
                <thead><tr><th scope="col">#</th><th scope="col">Stage</th><th scope="col">Who</th><th scope="col">Budget</th></tr></thead>
                <tbody>
                  {templates.map((t) => {
                    const s = mine.get(t.StageNo as number);
                    return (
                      <tr key={t.Key}>
                        <td className="mono muted">{t.StageNo}</td>
                        <td>
                          {(t.StageNo as number) === current ? <strong style={{ color: "var(--blue-ink)" }}>{t.Title}</strong> : t.Title}
                          {s?.BillingPoint ? <span className="chip" style={{ marginLeft: 6 }}>Invoice</span> : null}
                        </td>
                        <td><StageWho job={j} stageNo={t.StageNo as number} row={s} fallback={String(t.DefaultWho || "")} /></td>
                        <td className="mono">{fmtHours(s?.BudgetHours as number) || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </article>
  );
}

/** The client's logo, with Add / Change / Remove. Drop an image on it, or pick a file. */
function LogoPicker({ client: c, showOnly = false }: { client: Client; showOnly?: boolean }) {
  const { update } = useData();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [over, setOver] = useState(false);
  const logo = logoSrc(c);

  const use = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError(undefined);
    try {
      const data = await prepareLogo(file);
      await update("Clients", c, { LogoData: data });
    } catch (e) {
      setError(e instanceof LogoError ? e.message : "Couldn't save the logo. Try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  const remove = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await update("Clients", c, { LogoData: "", LogoUrl: "" });
    } catch {
      setError("Couldn't remove the logo. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`logo-picker${over ? " over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void use(e.dataTransfer.files?.[0]); }}
    >
      {logo ? (
        <span className="logo-box"><img src={logo} alt={`${c.Title} logo`} /></span>
      ) : (
        <ClientBadge client={c} size="lg" />
      )}
      {!showOnly && <span className="logo-actions">
        <button type="button" className="linkbtn" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Saving…" : logo ? "Change logo" : "Add logo"}
        </button>
        {logo && !busy && <button type="button" className="linkbtn muted-link" onClick={remove}>Remove</button>}
      </span>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif" hidden
        aria-label={`Choose a logo for ${c.Title}`} onChange={(e) => void use(e.target.files?.[0])} />
      {error && <span className="error-text" role="alert" style={{ flexBasis: "100%" }}>{error}</span>}
    </div>
  );
}

/** The cog beside the tabs: things that set up the client rather than things you work with every day. */
function ClientSettings({ client: c, onClose }: { client: Client; onClose: () => void }) {
  return (
    <section className="card pad stack" aria-label="Client settings">
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <h2 className="sec-h">Client settings</h2>
        <button type="button" className="btn small" onClick={onClose}>Close</button>
      </div>
      <div className="kv" style={{ alignItems: "center" }}><span>Logo</span><LogoPicker client={c} /></div>
      <div className="kv" style={{ alignItems: "center" }}><span>Iris Elements link</span><ElementsEditor client={c} onClose={() => undefined} inline /></div>
      <ImportanceRow client={c} />
    </section>
  );
}

/** Edit box for the client's Elements link (opened from the cog beside the Iris Elements button). It flows through to all their jobs. */
function ElementsEditor({ client: c, onClose, inline = false }: { client: Client; onClose: () => void; inline?: boolean }) {
  const { update } = useData();
  const [draft, setDraft] = useState(String(c.ElementsLink || ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState(false);
  const saveIt = async () => {
    setDone(false);
    const v = draft.trim();
    if (v && !/^https:\/\/\S+$/i.test(v)) return setError("That should be a full web address starting https://");
    setBusy(true);
    try {
      if (v !== String(c.ElementsLink || "")) await update("Clients", c, { ElementsLink: v });
      setError(undefined);
      if (inline) setDone(true); else onClose();
    } catch {
      setError("Couldn't save. Your change is still here; try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="row-wrap" style={{ gap: 10 }}>
      <span className="elements-edit">
        <label className="sr-only" htmlFor="elements-link-input">Elements link for {c.Title}</label>
        <input id="elements-link-input" className="input" value={draft} placeholder="https://elements.iris.co.uk/…" autoFocus={!inline}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void saveIt(); if (e.key === "Escape") onClose(); }} />
        <button type="button" className="btn small primary" onClick={saveIt} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        {!inline && <button type="button" className="btn small" onClick={onClose} disabled={busy}>Cancel</button>}
        {done && <span role="status" className="muted">Saved.</span>}
        {error && <span className="error-text" role="alert">{error}</span>}
      </span>
    </div>
  );
}

/** The work you do for this client, each with an on/off switch. Off keeps the open job but creates no next one. */
function ServicesCard({ client: c, jobs }: { client: Client; jobs: Job[] }) {
  const { data, update, create } = useData();
  const idx = useIndex();
  const { open } = useEditor();
  const [asking, setAsking] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [turnedOn, setTurnedOn] = useState<string>();
  const [started, setStarted] = useState<string>();
  const [editingAll, setEditingAll] = useState(false);
  const [saved, setSaved] = useState<string>();
  const today = todayIso();
  const rows = data.clientServices.filter((s) => s.ClientKey === c.Key);
  // every service this client has: recorded ones, and any that only have an open job
  const keys = [...new Set([...rows.map((r) => String(r.ServiceKey)), ...jobs.map((j) => j.ServiceKey || "").filter(Boolean)])]
    .sort((a, b) => (idx.serviceName.get(a) || a).localeCompare(idx.serviceName.get(b) || b));
  const name = (k: string) => idx.serviceName.get(k) || k;
  // "In package" only means something when there is a package: a fee on another service or an annual fee for the client
  const packaged = !!c.AnnualFees || rows.some((r) => Number(r.Fee) > 0);

  const setOff = async (serviceKey: string, off: boolean) => {
    setBusy(serviceKey);
    setError(undefined);
    try {
      const row = rows.find((r) => r.ServiceKey === serviceKey);
      if (row) await update("ClientServices", row, { Off: off, OffSince: off ? today : "" });
      else await create("ClientServices", { Key: newKey("CS"), ClientKey: c.Key, ServiceKey: serviceKey, Off: off, OffSince: off ? today : undefined });
      // switching a service on for a client with no open job for it starts the first one
      if (!off) {
        const first = startJobRow({ serviceKey, services: data.services, stageTemplates: data.stageTemplates, client: c, jobs: data.jobs, today, newKey });
        if (first) { await create("Jobs", first); setStarted(serviceKey); } else setStarted(undefined);
      }
      setAsking(undefined);
      setTurnedOn(off ? undefined : serviceKey);
    } catch {
      setError("Couldn't save that. Nothing has changed; try again.");
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <section className="card" aria-labelledby="svc-h">
      <div className="card-head"><h2 id="svc-h">Services and fees</h2>
        <span className="row-wrap" style={{ gap: 10 }}>
          {c.AnnualFees ? <span className="mono">{fmtMoney(c.AnnualFees)} a year</span> : null}
          {!editingAll && <button type="button" className="btn small" onClick={() => { setEditingAll(true); setSaved(undefined); }}>Edit services and fees</button>}
        </span>
      </div>
      {saved && <p role="status" className="muted" style={{ margin: 0, padding: "0 16px 8px" }}>{saved}</p>}
      {editingAll && <div style={{ padding: "0 12px 12px" }}><ServicesEditor client={c} onClose={() => setEditingAll(false)} onSaved={setSaved} /></div>}
      {keys.length ? (
        <div className="table-wrap">
          <table className="grid">
            <thead><tr><th scope="col">Service</th><th scope="col">Fee</th><th scope="col">Next deadline</th><th scope="col">Internal</th><th scope="col">Stage</th><th scope="col">Records</th><th scope="col">We do this</th></tr></thead>
            <tbody>
              {keys.map((k) => {
                const s = rows.find((r) => r.ServiceKey === k);
                const off = idx.servicesOff.has(`${c.Key}|${k}`);
                const openJob = jobs.find((j) => j.ServiceKey === k);
                return (
                  <tr key={k} className={off ? "svc-off" : undefined}>
                    <td>
                      {name(k)}
                      {off && <div className="cell-sub">Turned off{s?.OffSince ? ` ${fmtDate(String(s.OffSince))}` : ""}{openJob ? ": complete the open job yourself" : ""}</div>}
                    </td>
                    <td className="mono">
                      {s?.Fee ? `${fmtMoney(s.Fee as number)} ${s.FeePeriod || ""}` : <span className="muted">{packaged ? "In package" : "No fee set"}</span>}
                    </td>
                    <td className="mono">{fmtDate((openJob?.Deadline as string) || (s?.NextDeadline as string)) || "—"}</td>
                    <td className="mono">{openJob?.InternalDeadline ? fmtDate(openJob.InternalDeadline as string) : "—"}</td>
                    <td>
                      {openJob ? (() => {
                        const total = data.stageTemplates.filter((t) => t.ServiceKey === k).length;
                        const left = total ? Math.max(0, total - Number(openJob.StageNo || 1)) : 0;
                        return <>{openJob.StageName || "—"}{total ? <div className="cell-sub">{left} {left === 1 ? "stage" : "stages"} to go</div> : null}</>;
                      })() : <span className="muted">—</span>}
                    </td>
                    <td>{openJob ? (openJob.RecordsReceived ? `Received ${fmtDate(openJob.RecordsReceived as string)}` : openJob.RecordsExpected ? `Expected ${fmtDate(openJob.RecordsExpected as string)}` : "Not set") : <span className="muted">—</span>}</td>
                    <td>
                      {asking === k ? (
                        <div className="stack" style={{ gap: 6, maxWidth: 260 }}>
                          <span style={{ fontSize: 13 }}>
                            Stop {name(k).toLowerCase()} for {c.Title}?{" "}
                            {openJob ? "The open job stays until you complete it; no next one will be created." : "No new jobs will be created."}
                          </span>
                          <span className="row-wrap" style={{ gap: 6 }}>
                            <button type="button" className="btn small primary" disabled={busy === k} onClick={() => void setOff(k, true)}>{busy === k ? "Saving…" : "Turn off"}</button>
                            <button type="button" className="btn small" onClick={() => setAsking(undefined)}>Keep</button>
                          </span>
                        </div>
                      ) : (
                        <button type="button" role="switch" aria-checked={!off} aria-label={`${name(k)}: we ${off ? "don't do" : "do"} this`} className={`switch${off ? "" : " on"}`}
                          disabled={busy === k} onClick={() => (off ? void setOff(k, false) : setAsking(k))}>
                          <span aria-hidden="true" />
                          <span className="switch-text">{off ? "Off" : "On"}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">No services recorded.</div>
      )}
      {turnedOn && (
        <p className="muted" style={{ margin: 0, padding: "0 16px 14px", fontSize: 13 }}>
          {name(turnedOn)} is back on.{" "}
          {started === turnedOn ? "A job has been created for it. After that, the next one is created when each is completed." : jobs.some((j) => j.ServiceKey === turnedOn) ? "Jobs are created when the next one is completed, so the open job will roll on as normal." : (
            <button type="button" className="linkbtn" style={{ minHeight: 0, padding: 0 }} onClick={() => open({ kind: "newJob", clientKey: c.Key })}>add the next job now</button>
          )}.
        </p>
      )}
      {error && <p className="error-text" role="alert" style={{ padding: "0 16px 12px" }}>{error}</p>}
    </section>
  );
}
