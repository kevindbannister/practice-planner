// A client's overview: one screen of what matters most. A bar across the top while they are a prospect (the sales pipeline) or
// being onboarded (the onboarding stages); a square per service showing where the live period stands; then key details with the
// tax references, what needs doing, and services and fees; and a row of at-a-glance facts and the people and businesses linked.
import { officerName, pscName } from "../lib/cosecForms";
import { nameKey, personClient } from "../lib/personLinks";
import { useEffect, useMemo, useState } from "react";
import { Client, Job, fmtDate, fmtMoney, isOpen, jobState, loeLabel, todayIso } from "../lib/domain";
import { ClientStage, currentOnboarding, currentOpportunity } from "../lib/clientStage";
import { ChFacts, ComingUp, Square, squaresFromJobs, squaresFromWhatWeKnow, shortDate } from "../lib/serviceSquares";
import { authRow, authState, groupsFor } from "../lib/taxRefs";
import { useRefUses } from "./TaxRefs";
import { readFeeLine } from "../lib/fees";
import { moveStage } from "../lib/sales";
import { stageLines } from "../lib/onboarding";
import { position as amlPosition } from "../lib/amlAssessment";
import { Row } from "../lib/schema";
import { CopyButton, Icon, IconName, href } from "./bits";
import { useData, useIndex } from "./data";
import { useEditor } from "./Editors";
import { useCompaniesHouse } from "./CompaniesHouse";
import { useOnboarding } from "./onboardingKit";
import { usePortal } from "./portalKit";
import { useWorkItems } from "./overviewKit";

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const company = (c: Client) => c.Kind === "Ltd" || c.Kind === "LLP";

// Companies House answers, kept for the visit so going back to a client doesn't ask again
const chCache = new Map<string, ChFacts | null>();
function useChFacts(c: Client, wanted: boolean): ChFacts | undefined {
  const ch = useCompaniesHouse();
  const num = str(c.CompanyNumber).trim().toUpperCase();
  const [facts, setFacts] = useState<ChFacts | undefined>(() => chCache.get(num) || undefined);
  useEffect(() => {
    if (!wanted || !num) return;
    if (chCache.has(num)) { setFacts(chCache.get(num) || undefined); return; }
    let live = true;
    ch.get(`company/${num}`).then((p) => {
      const f: ChFacts | null = p ? {
        accountsMadeUpTo: p.accounts?.last_accounts?.made_up_to, accountsNextPeriodEnd: p.accounts?.next_accounts?.period_end_on || p.accounts?.next_made_up_to, accountsNextDue: p.accounts?.next_accounts?.due_on || p.accounts?.next_due,
        csMadeUpTo: p.confirmation_statement?.last_made_up_to, csNextMadeUpTo: p.confirmation_statement?.next_made_up_to, csNextDue: p.confirmation_statement?.next_due,
      } : null;
      chCache.set(num, f);
      if (live) setFacts(f || undefined);
    }).catch(() => { /* no Companies House today: the squares assume the worst */ });
    return () => { live = false; };
  }, [num, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  return facts;
}

export function ClientOverview({ client: c, jobs, stage }: { client: Client; jobs: Job[]; stage: ClientStage }) {
  const { data } = useData();
  const idx = useIndex();
  const today = todayIso();
  const known = stage === "prospect" || stage === "onboarding";
  const ch = useChFacts(c, known && company(c));
  const services = useMemo(() => [...(idx.servicesByClient.get(c.Key) || [])].filter((k) => !idx.servicesOff.has(`${c.Key}|${k}`)), [idx, c.Key]);
  const allJobs = useMemo(() => data.jobs.filter((j) => j.ClientKey === c.Key), [data.jobs, c.Key]);
  const name = (k: string) => idx.serviceName.get(k);
  const sq = useMemo(() => known
    ? squaresFromWhatWeKnow({ services, jobs: allJobs, today, yearEnd: c.YearEnd, company: company(c), ch, name })
    : squaresFromJobs(services, allJobs, today, name), [known, services, allJobs, today, c.YearEnd, ch]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="co">
      {stage === "onboarding" && <OnboardingBar client={c} />}
      {stage === "prospect" && <PipelineBar client={c} />}
      <Squares now={sq.now} coming={sq.coming} clientKey={c.Key} known={known} />
      <div className="co-cols">
        <KeyDetails client={c} />
        <NeedsDoing client={c} jobs={jobs} />
        <Fees client={c} />
      </div>
      <AtAGlance client={c} />
      <Linked client={c} />
    </div>
  );
}

// ------------------------------------------------------------------ the bars

function Steps({ steps, onPick, label }: { steps: { key: string; label: string; state: "done" | "now" | "todo" | "na" | "blocked" }[]; onPick?: (k: string) => void; label: string }) {
  return (
    <ol className="co-steps" aria-label={label}>
      {steps.map((s, i) => (
        <li key={s.key} className={`co-step is-${s.state}`}>
          {onPick ? (
            <button type="button" onClick={() => onPick(s.key)} aria-current={s.state === "now" ? "step" : undefined} title={s.label}>
              <i>{s.state === "done" ? <Icon name="check" size={12} /> : i + 1}</i><span>{s.label}</span>
            </button>
          ) : (
            <span aria-current={s.state === "now" ? "step" : undefined} title={s.label}><i>{s.state === "done" ? <Icon name="check" size={12} /> : i + 1}</i><span>{s.label}</span></span>
          )}
        </li>
      ))}
    </ol>
  );
}

function OnboardingBar({ client: c }: { client: Client }) {
  const o = useOnboarding();
  const onb = currentOnboarding(c.Key, o.data.onboardings);
  const v = onb ? o.viewFor(onb) : undefined;
  if (!onb || !v) return null;
  const lines = stageLines(v).filter((l) => l.applies);
  const firstOpen = lines.findIndex((l) => l.status !== "done");
  const steps = lines.map((l, i) => ({ key: l.def.key, label: l.def.label, state: (l.status === "done" ? "done" : l.status === "blocked" ? "blocked" : i === firstOpen ? "now" : "todo") as "done" | "now" | "todo" | "blocked" }));
  const go = () => { location.hash = href("sales", "onboard", str(onb.Key)); };
  return (
    <section className="co-bar" aria-label="Onboarding">
      <div className="co-bar-head"><strong>Onboarding</strong><span className="muted">{lines.filter((l) => l.status === "done").length} of {lines.length} done</span><a className="co-bar-link" href={href("sales", "onboard", str(onb.Key))}>Open onboarding</a></div>
      <Steps steps={steps} onPick={go} label="Onboarding stages" />
    </section>
  );
}

function PipelineBar({ client: c }: { client: Client }) {
  const o = useOnboarding();
  const s = o.s;
  const opp = currentOpportunity(c.Key, s.opps as unknown as Row[]);
  const [err, setErr] = useState("");
  if (!opp) return null;
  const at = s.stages.findIndex((x) => x.key === opp.Stage);
  const steps = s.stages.map((x, i) => ({ key: x.key, label: x.label, state: (i < at ? "done" : i === at ? "now" : "todo") as "done" | "now" | "todo" }));
  const move = async (to: string) => {
    if (to === opp.Stage || !s.can("work")) return;
    setErr("");
    const w = moveStage(opp as never, to, undefined, s.opps, s.stages, s.ctx());
    if ("error" in w) { setErr(w.error); return; }
    try { await s.apply(w); } catch { setErr("Couldn't move it. Try again."); }
  };
  return (
    <section className="co-bar" aria-label="Sales pipeline">
      <div className="co-bar-head"><strong>Prospect</strong><span className="muted">{str(opp.Title) || "Opportunity"}{opp.Value ? ` · ${fmtMoney(Number(opp.Value))} a year` : ""}</span><a className="co-bar-link" href={href("sales", "opp", str(opp.Key))}>Open opportunity</a></div>
      <Steps steps={steps} onPick={s.can("work") ? (k) => void move(k) : undefined} label="Pipeline stages" />
      {err && <p className="error-text" role="alert">{err}</p>}
    </section>
  );
}

// ------------------------------------------------------------------ the service squares

const MARK: Record<Square["state"], string> = { done: "✓", late: "!", soon: "", todo: "" };
function Squares({ now, coming, clientKey, known }: { now: Square[]; coming: ComingUp[]; clientKey: string; known: boolean }) {
  const { open } = useEditor();
  const [history, setHistory] = useState<string>("");
  useEffect(() => {
    if (!history) return;
    const f = (e: MouseEvent) => { if (!(e.target as Element).closest?.(".co-hist, .co-fold")) setHistory(""); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setHistory(""); };
    document.addEventListener("mousedown", f); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", f); window.removeEventListener("keydown", k); };
  }, [history]);
  if (!now.length && !coming.length) {
    return <div className="co-squares-empty muted">No services set up yet. <a href={href("clients", clientKey, "fees")}>Add services</a></div>;
  }
  const assumed = known && now.some((s) => s.source === "assumed");
  return (
    <section className="co-squares-wrap" aria-label="Where each service stands">
      <div className="co-squares">
        {now.map((s) => {
          const shown = history === s.service;
          return (
            <div key={s.service} className={`co-sq is-${s.state}`}>
              <button type="button" className="co-sq-main" disabled={!s.jobKey} onClick={() => s.jobKey && open({ kind: "job", key: s.jobKey })} title={s.jobKey ? "Open the job" : undefined}>
                <span className="co-sq-top"><Icon name={s.icon as IconName} size={16} />{MARK[s.state] ? <i aria-hidden="true">{MARK[s.state]}</i> : <i aria-hidden="true" />}</span>
                <b>{s.label}</b><span>{s.period}</span><small>{s.note}</small>
              </button>
              {s.past.length > 0 && <button type="button" className="co-fold" aria-expanded={shown} aria-label={`${s.label}: past years`} title="Past years" onClick={() => setHistory(shown ? "" : s.service)} />}
              {shown && (
                <div className="co-hist" role="dialog" aria-label={`${s.label}: past years`}>
                  <h4>{s.label} · past years</h4>
                  {s.past.slice(0, 6).map((p) => (
                    <button key={p.jobKey} type="button" className="co-hist-row" onClick={() => open({ kind: "job", key: p.jobKey })}>
                      <span>{shortDate(p.periodEnd)}</span>
                      <span className={`chip ${p.done ? (p.late ? "red" : "green") : p.late ? "red" : "amber"}`}>{p.done ? `${p.late ? "Done late" : "Done"}${p.doneOn ? ` · ${shortDate(p.doneOn)}` : ""}` : p.late ? "Late, not done" : "Not done"}</span>
                    </button>
                  ))}
                  <a href={href("clients", clientKey, "work")}>All jobs →</a>
                </div>
              )}
            </div>
          );
        })}
        {coming.length > 0 && (
          <div className="co-coming" aria-label="Coming up">
            <span className="co-coming-l">Coming up</span>
            {coming.map((s) => (
              <button key={s.service} type="button" className="co-sq is-future co-sq-main" disabled={!s.jobKey} onClick={() => s.jobKey && open({ kind: "job", key: s.jobKey })}>
                <span className="co-sq-top"><Icon name={s.icon as IconName} size={16} /></span>
                <b>{s.label}</b><span>{s.period}</span>{s.deadline && <small>Due {shortDate(s.deadline)}</small>}
              </button>
            ))}
          </div>
        )}
        <a className="co-sq-add" href={href("clients", clientKey, "fees")} title="Add a service" aria-label="Add a service"><Icon name="plus" size={16} /></a>
      </div>
      {assumed && <p className="co-squares-note muted">From what we know: accounts and confirmation statements are checked with Companies House where possible. Anything we can't check is treated as not done.</p>}
    </section>
  );
}

// ------------------------------------------------------------------ the three columns

function KeyDetails({ client: c }: { client: Client }) {
  const { data } = useData();
  const uses = useRefUses(c);
  const today = todayIso();
  const auth = (svc?: string) => {
    if (!svc) return null;
    const st = authState(authRow(data.authorisations, c.Key, svc), today);
    const ok = st === "authorised" || st === "expiring";
    return <span className={`co-auth${ok ? " on" : ""}`} title={ok ? "Agent authority in place" : "No agent authority yet"} aria-label={ok ? "Agent authority in place" : "No agent authority yet"}>A</span>;
  };
  const refs = groupsFor(c, uses).flatMap((g) => g.fields.filter((f) => !/AuthCode|Registered|MTD|AccountsOffice/.test(f.key)).map((f) => ({ ...f, auth: g.auth })));
  const shown = refs.filter((f) => str(c[f.key]).trim());
  const missing = refs.filter((f) => !str(c[f.key]).trim());
  const row = (label: string, v: React.ReactNode) => <div className="kv"><span>{label}</span><span>{v}</span></div>;
  return (
    <section className="card pad co-card" aria-labelledby="co-key-h">
      <div className="co-card-h"><h2 id="co-key-h">Key details</h2><a href={href("clients", c.Key, "details")}>All details</a></div>
      {shown.map((f) => (
        <div className="kv" key={f.key}><span>{f.label}</span><span className="copy-val"><span className="mono">{str(c[f.key])}</span>{auth(f.auth)}<CopyButton value={str(c[f.key])} label={f.label.toLowerCase()} /></span></div>
      ))}
      {c.YearEnd && row("Year end", fmtDate(`2000-${c.YearEnd}`, { year: false }))}
      {(c.ContactFirst || c.ContactLast) && row("Main contact", `${str(c.ContactFirst)} ${str(c.ContactLast)}`.trim())}
      {c.Email && row("Email", <a href={`mailto:${c.Email}`}>{c.Email}</a>)}
      {(c.Mobile || c.Phone) && row("Phone", <span className="mono">{str(c.Mobile || c.Phone)}</span>)}
      {missing.length > 0 && <p className="muted co-missing">Not recorded: {missing.map((f) => f.label).join(", ")}. <a href={href("clients", c.Key, "details")}>Add</a></p>}
    </section>
  );
}

function NeedsDoing({ client: c, jobs }: { client: Client; jobs: Job[] }) {
  const { data } = useData();
  const { open } = useEditor();
  const w = useWorkItems();
  const today = todayIso();
  const next = [...jobs].sort((a, b) => (a.Deadline || "9").localeCompare(b.Deadline || "9")).slice(0, 4);
  const waiting = w.items.filter((i) => i.clientKey === c.Key && i.waitingClient && i.state !== "done").length;
  const tasks = data.tasks.filter((t) => t.ClientKey === c.Key && isOpen(t)).length;
  const meeting = data.meetings.filter((m) => m.ClientKey === c.Key && m.Status === "planned" && str(m.When) >= today).sort((a, b) => str(a.When).localeCompare(str(b.When)))[0];
  const chip = (j: Job) => { const st = jobState(j, today); const d = st.days ?? 999; return st.state === "overdue" ? <span className="chip red">{-d} days late</span> : d <= 14 ? <span className="chip red">{d} days left</span> : d <= 42 ? <span className="chip amber">due {fmtDate(j.Deadline, { year: false })}</span> : <span className="chip">due {fmtDate(j.Deadline, { year: false })}</span>; };
  return (
    <section className="card pad co-card" aria-labelledby="co-do-h">
      <div className="co-card-h"><h2 id="co-do-h">What needs doing</h2><a href={href("clients", c.Key, "work")}>All {jobs.length} jobs</a></div>
      {next.map((j) => <button key={j.Key} type="button" className="kv co-row" onClick={() => open({ kind: "job", key: j.Key })}><span>{j.Title}</span><span>{j.Deadline ? chip(j) : null}</span></button>)}
      {!next.length && <p className="muted" style={{ margin: 0 }}>No open jobs.</p>}
      {waiting > 0 && <div className="kv"><span>Waiting on the client</span><span><span className="chip amber">{waiting}</span></span></div>}
      <a className="kv co-row" href={href("clients", c.Key, "work")}><span>Open tasks</span><span><span className="chip">{tasks}</span></span></a>
      {meeting && <a className="kv co-row" href={href("clients", c.Key, "activity")}><span>Next meeting</span><span><span className="chip">{fmtDate(str(meeting.When).slice(0, 10), { weekday: true, year: false })}</span></span></a>}
    </section>
  );
}

function Fees({ client: c }: { client: Client }) {
  const { data } = useData();
  const idx = useIndex();
  const lines = data.clientServices.filter((r) => r.ClientKey === c.Key).map(readFeeLine).filter((l) => (l.status === "active" || l.status === "included") && !l.oneOff);
  const total = lines.reduce((n, l) => n + l.annual, 0) || Number(c.AnnualFees) || 0;
  return (
    <a className="card pad co-card co-fees" href={href("clients", c.Key, "fees")} aria-labelledby="co-fee-h">
      <div className="co-card-h"><h2 id="co-fee-h">Services &amp; fees</h2><span className="co-open">Open</span></div>
      {lines.slice(0, 6).map((l) => <div className="kv" key={l.key}><span>{idx.serviceName.get(l.serviceKey) || l.serviceKey}</span><span className="mono">{l.annual ? fmtMoney(l.annual) : "Included"}</span></div>)}
      {lines.length > 6 && <div className="muted" style={{ fontSize: 13 }}>and {lines.length - 6} more</div>}
      {!lines.length && !total && <p className="muted" style={{ margin: 0 }}>No fees agreed yet.</p>}
      {total > 0 && <div className="co-total"><span>A year</span><strong>{fmtMoney(total)}</strong></div>}
    </a>
  );
}

// ------------------------------------------------------------------ the rows underneath

function AtAGlance({ client: c }: { client: Client }) {
  const { data } = useData();
  const portal = usePortal();
  const today = todayIso();
  const aml = amlPosition(c as never, data.amlAssessments, data.onboardings, today);
  const loe = loeLabel(c.LoEStatus);
  const people = portal.forClient(c.Key).length;
  const owed = data.taxPayments.filter((p) => p.ClientKey === c.Key && !p.PaidOn && Number(p.Amount) > 0);
  const owedSum = owed.reduce((n, p) => n + Number(p.Amount), 0);
  const nextOwed = owed.map((p) => str(p.DueDate || p.Due)).filter(Boolean).sort()[0];
  const amlText = aml.state === "current" ? `AML ${aml.risk || ""} · review ${aml.reviewDate ? fmtDate(aml.reviewDate, { year: true }) : "set"}` : aml.state === "soon" ? "AML review due soon" : aml.state === "overdue" ? "AML review overdue" : aml.state === "stopped" ? "AML: don't act" : aml.state === "inprogress" ? "AML in progress" : aml.state === "declined" ? "AML not approved" : "No AML assessment";
  const amlChip = aml.state === "current" ? "green" : aml.state === "soon" || aml.state === "inprogress" ? "amber" : "red";
  return (
    <div className="card co-strip" aria-label="At a glance">
      <strong>At a glance</strong>
      <a className={`chip ${amlChip}`} href={href("clients", c.Key, "aml")}>{amlText.replace(/\s+/g, " ")}</a>
      <span className={`chip ${loe.warn ? "amber" : "green"}`}>Letter: {loe.text.toLowerCase()}</span>
      <a className={`chip ${people ? "green" : ""}`} href={href("clients", c.Key, "portal")}>{people ? `Portal: ${people} ${people === 1 ? "person" : "people"}` : "Portal: nobody invited"}</a>
      {owedSum > 0 && <a className="chip" href={href("clients", c.Key, "tax")}>Owes HMRC {fmtMoney(owedSum)}{nextOwed ? ` · ${fmtDate(nextOwed, { year: false })}` : ""}</a>}
      {c.Engaged ? <span className="chip">Client since {fmtDate(str(c.Engaged))}</span> : null}
    </div>
  );
}

function Linked({ client: c }: { client: Client }) {
  const { data } = useData();
  const idx = useIndex();
  // each person once, with every role they hold, linked to their own client page when they have one
  // the same person can appear as "Mx Jane SMITH" (director) and "Jane Smith" (PSC): one chip, named as first seen
  const people = new Map<string, { name: string; roles: string[]; key: string }>();
  const add = (n: string, role: string, key: string) => {
    if (!n) return;
    const id = key || nameKey(n) || n;
    const p = people.get(id) || { name: n, roles: [], key };
    people.set(id, { ...p, roles: [...p.roles, role] });
  };
  for (const o of data.cosecOfficers) if (o.ClientKey === c.Key && o.Status === "current") { const n = officerName(o); add(n, str(o.Role || "Officer").replace(/^\w/, (x) => x.toUpperCase()), personClient(o, n, data.clients)); }
  for (const p of data.cosecPscs) if (p.ClientKey === c.Key && p.Status === "current") { const n = pscName(p); add(n, "PSC", personClient(p, n, data.clients)); }
  const groups = idx.groupsByMember.get(c.Key) || [];
  if (!people.size && !groups.length) return null;
  return (
    <div className="card co-strip" aria-label="Linked people and businesses">
      <strong>Linked</strong>
      {[...people.values()].slice(0, 8).map(({ name: n, ...p }) => (
        <a key={n} className="chip co-link" href={p.key ? href("clients", p.key) : href("clients", c.Key, "details")} title={p.key ? `Open ${n}'s client page` : `${n} has no client page of their own. See this client's people`}>
          <span className="co-av"><Icon name="user" size={11} /></span>{n} · {[...new Set(p.roles)].join(", ")}
        </a>
      ))}
      {groups.map((g) => <a key={str(g.Key)} className="chip co-link" href={href("groups", str(g.Key))}><span className="co-av"><Icon name="groups" size={11} /></span>{str(g.Title)} · group</a>)}
    </div>
  );
}
