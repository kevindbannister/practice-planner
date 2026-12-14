// One deal, with its lead on the same page: the stage stepper (click a stage to move it), the next step and its date, a
// timeline to log calls, emails, meetings and notes, the details (saved as you leave each box), the steps from deal to
// client, and the lead's contact details and notes. The menu lists the lead's other deals. Every change still goes through
// lib/sales.ts, which writes the audit line and the timeline entry; nothing is emailed from here.
import { ReactNode, useEffect, useMemo, useState } from "react";
import { fmtDate } from "../lib/domain";
import { ActivityInput, Opp, createOpp, linkToClient, logActivity, moveStage, outcomeOf, reopen, setOutcome } from "../lib/sales";
import { effectiveStatus, STATUS_LABEL } from "../lib/proposals";
import { daysBetween } from "../lib/salesFlow";
import { Row } from "../lib/schema";
import { TYPE_INFO, ActivityType } from "../lib/timeline";
import { Icon, href } from "./bits";
import { useData } from "./data";
import { money, useSales } from "./salesKit";
import { ProposalLinks } from "./ProposalsPage";
import { DueChip, JbMenu } from "./JbMenu";

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const day = (v: unknown) => str(v).slice(0, 10);
const KINDS: { key: ActivityInput["kind"]; label: string }[] = [{ key: "call", label: "Call" }, { key: "email", label: "Email" }, { key: "meeting", label: "Meeting" }, { key: "note", label: "Note" }];

function dueWords(due: string, today: string): { text: string; tone: "late" | "soon" | "none" } {
  if (!due) return { text: "No date", tone: "none" };
  const n = daysBetween(today, due);
  return n < 0 ? { text: `${-n} day${n === -1 ? "" : "s"} late`, tone: "late" } : n === 0 ? { text: "Today", tone: "soon" } : n === 1 ? { text: "Tomorrow", tone: "soon" } : { text: `In ${n} days`, tone: n <= 7 ? "soon" : "none" };
}

export function DealPage({ oppKey }: { oppKey: string }) {
  const s = useSales();
  const { data } = useData();
  const o = s.opps.find((x) => x.Key === oppKey);
  const [err, setErr] = useState<string>();
  const [closing, setClosing] = useState<"lost" | "deferred" | null>(null);
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const [act, setAct] = useState<ActivityInput>({ kind: "call", text: "", followUp: "", nextAction: "" });
  const [f, setF] = useState({ Value: "", Owner: "", Services: "", NextAction: "", FollowUp: "" });
  const sig = o ? [o.Value, o.Owner, o.Services, o.NextAction, o.FollowUp].join("|") : "";
  useEffect(() => { if (o) setF({ Value: str(o.Value || ""), Owner: str(o.Owner), Services: str(o.Services), NextAction: str(o.NextAction), FollowUp: day(o.FollowUp) }); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const lead = o?.LeadKey ? s.leads.find((l) => l.Key === o.LeadKey) : undefined;
  const history = useMemo(() => (data.activities as Row[])
    .filter((a) => a.OppKey === oppKey || (lead && a.LeadKey === lead.Key && !a.OppKey))
    .sort((a, b) => str(b.At).localeCompare(str(a.At))), [data.activities, oppKey, lead]);
  if (!o) return <div className="card empty"><p>That deal isn't here. <a href="#/sales/pipeline">Back to the pipeline</a></p></div>;

  const work = s.can("work");
  const out = outcomeOf(o);
  const client = o.ClientKey ? data.clients.find((c) => c.Key === o.ClientKey) : undefined;
  const stageIx = Math.max(0, s.stages.findIndex((x) => x.key === o.Stage));
  const stage = s.stages[stageIx];
  const inStage = o.StageSince ? Math.max(0, daysBetween(day(o.StageSince), s.today)) : null;
  const run = async (fn: () => Promise<boolean | void>): Promise<boolean> => { setErr(undefined); try { return (await fn()) !== false; } catch { setErr("That didn't save. Try again."); return false; } };
  const doApply = (r: ReturnType<typeof moveStage>) => run(async () => { if ("error" in r) { setErr(r.error); return false; } await s.apply(r); });
  const save = (patch: Row) => run(async () => {
    if (patch.FollowUp && !/^\d{4}-\d{2}-\d{2}$/.test(str(patch.FollowUp))) { setErr("Use a date for the follow-up."); return false; }
    await s.edit("Opportunities", o, patch);
  });
  const field = (k: keyof typeof f, conv: (v: string) => unknown = (v) => v) => ({
    value: f[k], disabled: !work, onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }),
    onBlur: () => { if (work && str(conv(f[k])) !== str(k === "FollowUp" ? day(o[k]) : o[k] ?? "")) void save({ [k]: conv(f[k]) } as Row); },
  });
  const due = dueWords(day(o.FollowUp), s.today);
  const party = client ? { name: str(client.Title), href: href("clients", client.Key), kind: "client" } : lead ? { name: str(lead.Title), href: href("sales", "lead", lead.Key), kind: "lead" } : null;

  return (
    <div className="dp-wrap">
      <DealMenu o={o} />
      <a className="dp-back" href="#/sales/pipeline">‹ Pipeline</a>
      <div className="dp-head">
        <div className="dp-ht">
          <h1>{o.Title}</h1>
          <p className="muted dp-line">
            {party ? <><a href={party.href}>{party.name}</a> · {party.kind}</> : "No client or lead"}
            {lead?.Source ? ` · ${str(lead.Source).toLowerCase()}` : ""}{o.Owner ? ` · owner ${o.Owner}` : ""}{money(o.Value) ? ` · ${money(o.Value)} a year` : ""}
          </p>
        </div>
        <div className="dp-acts">
          {out !== "open" && <span className={`jb-dl ${out === "won" ? "done" : out === "lost" ? "overdue" : "hold"}`}>{out === "won" ? "Won" : out === "lost" ? `Lost${o.LostReason ? ` · ${o.LostReason}` : ""}` : `Deferred${o.DeferUntil ? ` until ${fmtDate(day(o.DeferUntil))}` : ""}`}</span>}
          {work && out === "open" && <>
            <button type="button" className="btn" aria-pressed={closing === "deferred"} onClick={() => setClosing(closing === "deferred" ? null : "deferred")}>Defer</button>
            <button type="button" className="btn" aria-pressed={closing === "lost"} onClick={() => setClosing(closing === "lost" ? null : "lost")}>Mark lost</button>
            <button type="button" className="btn primary" onClick={() => void doApply(setOutcome(o, "won", s.stages, s.ctx(), {}))}><Icon name="check" size={14} /> Mark won</button>
          </>}
          {work && out !== "open" && <button type="button" className="btn" onClick={() => void doApply(reopen(o, s.stages, s.ctx()))}>Reopen</button>}
        </div>
      </div>
      {work && closing && (
        <div className="card dp-close" role="group" aria-label={closing === "lost" ? "Mark lost" : "Defer"}>
          {closing === "lost"
            ? <label className="jb-field"><span>Why was it lost?</span><select className="input" aria-label="Reason lost" value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Choose a reason</option>{s.lostReasons.map((r) => <option key={r}>{r}</option>)}</select></label>
            : <label className="jb-field"><span>Come back to it on</span><input className="input" type="date" aria-label="Defer until" value={until} onChange={(e) => setUntil(e.target.value)} /></label>}
          <button type="button" className="btn primary" onClick={() => void doApply(setOutcome(o, closing, s.stages, s.ctx(), { reason, until })).then((ok) => ok && setClosing(null))}>Confirm</button>
          <button type="button" className="btn" onClick={() => setClosing(null)}>Cancel</button>
        </div>
      )}
      {err && <p role="alert" className="error-text">{err}</p>}

      <section className="card dp-stages" aria-label="Stage">
        <ol className="dp-step">
          {s.stages.map((st, i) => {
            const state = out === "won" || i < stageIx ? "done" : i === stageIx ? "now" : "todo";
            return (
              <li key={st.key}>
                <button type="button" className={`dp-stp ${state}`} aria-current={i === stageIx ? "step" : undefined} disabled={!work || out === "lost" || out === "deferred" || i === stageIx}
                  title={work ? `Move to ${st.label}` : st.label} onClick={() => void doApply(moveStage(o, st.key, undefined, s.opps, s.stages, s.ctx()))}>
                  <i aria-hidden="true">{state === "done" ? <Icon name="check" size={10} /> : null}</i><span>{st.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <p className="muted dp-sh">{out === "open" ? <>{work ? "Click a stage to move the deal. " : ""}{inStage !== null ? `${inStage} day${inStage === 1 ? "" : "s"} in ${stage?.label}.` : `In ${stage?.label}.`}</> : out === "won" ? "Won." : "Reopen it to move it again."}</p>
      </section>

      <div className="dp-grid">
        <div className="dp-main">
          <section className="card dp-card" aria-label="Next step">
            <div className="dp-ch"><h2>Next step</h2>{out === "open" && <DueChip tone={due.tone}>{due.text}</DueChip>}</div>
            <div className="dp-row">
              <label className="jb-field dp-grow"><span>What</span><input className="input" aria-label="Next step" placeholder="e.g. Call about bank access" {...field("NextAction")} /></label>
              <label className="jb-field"><span>By</span><input className="input" type="date" aria-label="Next step by" {...field("FollowUp")} /></label>
            </div>
          </section>

          <section className="card dp-card" aria-label="Timeline">
            <div className="dp-ch"><h2>Timeline</h2></div>
            {work && out === "open" && (
              <form className="dp-log" aria-label="Log activity" onSubmit={(e) => {
                e.preventDefault();
                void run(async () => { const r = logActivity(o, act, s.ctx()); if ("error" in r) { setErr(r.error); return false; } await s.apply(r); setAct({ ...act, text: "", followUp: "", nextAction: "" }); });
              }}>
                <div className="jb-seg dp-kinds" role="group" aria-label="What kind">
                  {KINDS.map((k) => <button key={k.key} type="button" aria-pressed={act.kind === k.key} onClick={() => setAct({ ...act, kind: k.key })}>{k.label}</button>)}
                </div>
                <label className="jb-field"><span>What happened</span><textarea className="input" rows={2} value={act.text} onChange={(e) => setAct({ ...act, text: e.target.value })} placeholder="e.g. Spoke to Jo; she's sending bank access tomorrow" /></label>
                <div className="dp-row">
                  <label className="jb-field dp-grow"><span>Next step</span><input className="input" aria-label="New next step" value={act.nextAction || ""} onChange={(e) => setAct({ ...act, nextAction: e.target.value })} placeholder="Optional" /></label>
                  <label className="jb-field"><span>By</span><input className="input" type="date" aria-label="New next step by" value={act.followUp || ""} onChange={(e) => setAct({ ...act, followUp: e.target.value })} /></label>
                  <button type="submit" className="btn primary" disabled={!act.text.trim()}>Log</button>
                </div>
              </form>
            )}
            {history.length ? (
              <ul className="dp-evs">
                {history.map((a) => {
                  const info = TYPE_INFO[a.Type as ActivityType];
                  return (
                    <li key={str(a.Key)} className="dp-ev">
                      <span className="dp-ic" aria-hidden="true"><Icon name={(info?.icon as never) || "clock"} size={13} /></span>
                      <div><b>{info?.label || str(a.Type)}</b><span className="muted"> · {[a.Actor, fmtDate(day(a.At), { year: false })].filter(Boolean).join(" · ")}{a.FollowUp ? ` · next by ${fmtDate(day(a.FollowUp), { year: false })}` : ""}</span>
                        <div className="dp-evt">{str(a.Summary) || str(a.Title)}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="muted dp-none">Nothing logged yet.</p>}
          </section>
        </div>

        <div className="dp-side">
          <section className="card dp-card" aria-label="Details">
            <div className="dp-ch"><h2>Details</h2></div>
            <label className="jb-field"><span>Annual fee (£)</span><input className="input" inputMode="decimal" aria-label="Annual fee" {...field("Value", (v) => Number(v.replace(/[£,\s]/g, "")) || 0)} /></label>
            <label className="jb-field"><span>Services</span><input className="input" aria-label="Services" {...field("Services")} /></label>
            <label className="jb-field"><span>Owner</span><input className="input" aria-label="Owner" list="dp-owners" {...field("Owner")} /></label>
            <datalist id="dp-owners">{[...new Set(s.opps.map((x) => str(x.Owner)).filter(Boolean))].map((n) => <option key={n} value={n} />)}</datalist>
            {work && <p className="muted dp-help">Saves as you leave each box, with an audit line.</p>}
          </section>
          <ToClient o={o} />
          <PartyCard o={o} />
        </div>
      </div>
    </div>
  );
}

/* ---------------- the menu: this lead's (or client's) deals ---------------- */

function DealMenu({ o }: { o: Opp }) {
  const s = useSales();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  const lead = o.LeadKey ? s.leads.find((l) => l.Key === o.LeadKey) : undefined;
  const mine = s.opps.filter((x) => (o.LeadKey ? x.LeadKey === o.LeadKey : x.ClientKey && x.ClientKey === o.ClientKey));
  const who = lead ? str(lead.Title) : s.nameOf(o) || "This deal";
  const add = async () => {
    setErr("");
    const r = createOpp({ title, leadKey: o.LeadKey || undefined, clientKey: o.ClientKey || undefined, stage: s.stages[0].key, owner: str(o.Owner) || s.me }, s.opps, s.ctx());
    if ("error" in r) { setErr(r.error); return; }
    try { await s.apply({ creates: [{ list: "Opportunities", row: r.opp }], patches: [], log: [r.log], activities: [r.activity] }); window.location.hash = href("sales", "opp", String(r.opp.Key)); setTitle(""); setAdding(false); } catch { setErr("That didn't save. Try again."); }
  };
  return (
    <JbMenu label={`${who}'s deals`}>
      <div className="jb-ctl dp-menu">
        <section className="jb-sec" aria-label={`${who}'s deals`}>
          <h2 className="jb-sec-t">{who}</h2>
          <ul className="dp-deals">
            {mine.map((x) => {
              const oc = outcomeOf(x);
              return (
                <li key={x.Key}><a href={href("sales", "opp", x.Key)} aria-current={x.Key === o.Key ? "page" : undefined}>
                  <span>{x.Title}</span><small>{oc === "open" ? money(x.Value) : oc === "won" ? "Won" : oc === "lost" ? "Lost" : "Deferred"}</small>
                </a></li>
              );
            })}
          </ul>
          {s.can("work") && (adding ? (
            <form className="dp-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
              <input className="input" aria-label="Another deal" placeholder="What's it for?" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
              <div className="dp-row"><button type="submit" className="btn small primary" disabled={!title.trim()}>Add</button><button type="button" className="btn small" onClick={() => setAdding(false)}>Cancel</button></div>
              {err && <p role="alert" className="error-text">{err}</p>}
            </form>
          ) : <button type="button" className="linkbtn dp-another" onClick={() => setAdding(true)}><Icon name="plus" size={12} /> Another deal</button>)}
        </section>
        {lead && <p className="muted dp-help">The lead's details and notes are on this page too: one place for the whole conversation.</p>}
      </div>
    </JbMenu>
  );
}

/* ---------------- from deal to client ---------------- */

function ToClient({ o }: { o: Opp }) {
  const s = useSales();
  const { data } = useData();
  const props = data.proposals.filter((p) => p.OppKey === o.Key);
  const latest = (pk: string) => data.proposalVersions.filter((v) => v.ProposalKey === pk).sort((a, b) => Number(b.Version) - Number(a.Version))[0];
  const states = props.map((p) => { const v = latest(str(p.Key)); return { p, st: v ? effectiveStatus(v, s.today) : "draft" as const }; });
  const accepted = states.find((x) => x.st === "accepted");
  const best = accepted || states.find((x) => x.st === "sent") || states[0];
  const pks = props.map((p) => str(p.Key));
  const letters = data.engagements.filter((e) => (e.OppKey === o.Key || pks.includes(str(e.ProposalKey))) && !["superseded", "ended"].includes(str(e.Status)));
  const signed = letters.find((e) => e.Status === "signed");
  const out = letters.find((e) => e.Status === "out");
  const onb = data.onboardings.filter((x) => (x.OppKey === o.Key || pks.includes(str(x.ProposalKey))) && x.Status !== "cancelled")[0];
  const steps: { label: string; done: boolean; now: boolean; note: ReactNode }[] = [
    { label: "Proposal", done: !!accepted, now: !!best && !accepted, note: best ? <a href={href("sales", "proposal", str(best.p.Key))}>{str(best.p.Ref)} · {STATUS_LABEL[best.st]}</a> : "none yet" },
    { label: "Engagement letter signed", done: !!signed, now: !!out, note: signed ? <a href={href("sales", "engagement", str(signed.Key))}>Signed</a> : out ? <a href={href("sales", "engagement", str(out.Key))}>Out for signature</a> : letters[0] ? <a href={href("sales", "engagement", str(letters[0].Key))}>Not sent</a> : "after acceptance" },
    { label: "Link to a client", done: !!o.ClientKey, now: false, note: o.ClientKey ? <a href={href("clients", str(o.ClientKey))}>{s.nameOf(o)}</a> : "when won" },
    { label: "Onboarding: ID, AML, authorisations", done: onb?.Status === "activated", now: onb?.Status === "active", note: onb ? <a href={href("sales", "onboard", str(onb.Key))}>{onb.Status === "activated" ? "Done" : "In progress"}</a> : "when won" },
  ];
  return (
    <section className="card dp-card" aria-label="From deal to client">
      <div className="dp-ch"><h2>From deal to client</h2></div>
      <ol className="dp-ck">
        {steps.map((x) => (
          <li key={x.label} className={x.done ? "done" : x.now ? "now" : ""}>
            <i aria-hidden="true">{x.done ? <Icon name="check" size={10} /> : null}</i><span>{x.label}</span><small className="muted">{x.note}</small>
          </li>
        ))}
      </ol>
      <ProposalLinks oppKey={o.Key} leadKey={o.LeadKey ? str(o.LeadKey) : undefined} clientKey={o.ClientKey ? str(o.ClientKey) : undefined} only />
    </section>
  );
}

/* ---------------- the lead (or client) ---------------- */

function PartyCard({ o }: { o: Opp }) {
  const s = useSales();
  const { data } = useData();
  const lead = o.LeadKey ? s.leads.find((l) => l.Key === o.LeadKey) : undefined;
  const [notes, setNotes] = useState(str(lead?.Notes));
  const [pick, setPick] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => setNotes(str(lead?.Notes)), [lead?.Notes]);
  const work = s.can("work");
  if (!lead) {
    const c = o.ClientKey ? data.clients.find((x) => x.Key === o.ClientKey) : undefined;
    return c ? <section className="card dp-card" aria-label={str(c.Title)}><div className="dp-ch"><h2>{str(c.Title)}</h2></div><p className="muted dp-none">An existing client.</p><a className="btn small" href={href("clients", c.Key)}>Open client</a></section> : null;
  }
  const run = async (fn: () => Promise<void>) => { setErr(""); try { await fn(); } catch { setErr("That didn't save. Try again."); } };
  return (
    <section className="card dp-card" aria-label={str(lead.Title)}>
      <div className="dp-ch"><h2>{str(lead.Title)}</h2><span className="muted">{lead.Kind === "individual" ? "Individual" : "Business"}</span></div>
      <p className="muted dp-none">{[lead.ContactName, lead.Email, lead.Phone].filter(Boolean).map(str).join(" · ") || "No contact details yet."}</p>
      <label className="jb-field"><span>Notes</span>
        <textarea className="input" rows={3} aria-label="Lead notes" value={notes} disabled={!work} onChange={(e) => setNotes(e.target.value)} onBlur={() => work && notes !== str(lead.Notes) && void run(() => s.edit("Leads", lead, { Notes: notes }))} />
      </label>
      <div className="dp-row">
        <a className="btn small" href={href("sales", "lead", lead.Key)}><Icon name="edit" size={12} /> Edit lead</a>
        {lead.Email ? <a className="btn small" href={`mailto:${str(lead.Email)}`}>Email</a> : null}
      </div>
      {work && lead.Status !== "converted" && (
        <div className="dp-row dp-link">
          <select className="input" aria-label="Link to a client" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Link to a client…</option>{data.clients.map((c) => <option key={c.Key} value={c.Key}>{c.Title}</option>)}
          </select>
          <button type="button" className="btn small" disabled={!pick} onClick={() => void run(() => s.apply(linkToClient(lead, pick, s.opps, data.activities as Row[], s.ctx())))}>Link</button>
        </div>
      )}
      {lead.Status === "converted" && lead.ClientKey && <p className="muted dp-none">Linked to <a href={href("clients", str(lead.ClientKey))}>{str(data.clients.find((c) => c.Key === lead.ClientKey)?.Title || "a client")}</a>.</p>}
      {err && <p role="alert" className="error-text">{err}</p>}
    </section>
  );
}

