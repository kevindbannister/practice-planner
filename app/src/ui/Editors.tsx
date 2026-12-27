// Side panels for editing a job (dates, stage, completion) and adding or editing tasks
// and jobs. Open them from anywhere with useEditor().open(...). Every field saves as
// soon as it's changed.
import { TaskDetails } from "./TaskDetails";
import { TaskSheet } from "./TaskSheet";
import { DependencyPanel } from "./DependencyPanel";
import { useTemplatesForNewJob } from "./templateKit";
import { JobTime, TrackedHint } from "./JobTime";
import { ProgressSection } from "./ProgressSection";
import { CustomValuesEditor, useCustomDefs } from "./CustomFields";
import { StageMailOffer, StageMailSettings, useStageRules } from "./StageMail";
import { StageRule, ruleOnMove } from "../lib/stageMail";
import { createContext, ReactNode, useContext, useEffect, useId, useRef, useState } from "react";
import {
  HOLD_WARN_DAYS, Job, Task, WAIT_KINDS, fmtDate, fmtHours, holdAlert, holdLabel, holdPatch, isOnHold, isOpen, jobState, resumePatch, todayIso,
} from "../lib/domain";
import { changePeriod, deadlineFor, describeRule, jobHours, newKey, nextPeriod, planDateFor, rollForward, ruleFor } from "../lib/planning";
import { ListKey, Row } from "../lib/schema";
import { chaseSummary } from "../lib/chase";
import { Subtask, progress, readSubtasks, writeSubtasks } from "../lib/subtasks";
import { finaliseDefault, firstWaitStage, inFinalise, isWaitStage, stageAt, unwaitPatch, waitPatch, waitingForClient } from "../lib/waiting";
import { svcClass } from "../lib/serviceColour";
import { CATEGORIES, PROJECT_STATUSES, categoryOf, nextAction, progressOf, projectAttention, sortProjects, statusOf, tasksOf } from "../lib/projects";
import { TimePicker } from "./TimePicker";
import { parseDuration, timePatch } from "../lib/timeSpent";
import { DeadlineChip, ElementsLink, Icon, PapersLink, href } from "./bits";
import { COMPLETE_ANYWAY_REASONS, can as canDo, openNoteCount, progress as checklistProgress } from "../lib/checklist";
import { useChecklists } from "./checklistKit";
import { JobChecklistLine, JobChecklistPage, useJobBlockers } from "./JobChecklist";
import { readSetting, useData, useIndex } from "./data";
import { PAYROLL_SERVICE, calKey, nextFromCalendar, readCalendars } from "../lib/payrollCalendar";
import { useStaff } from "./staffKit";
import { assigneeOf, ownerOf } from "../lib/jobBands";
import { useJobCard } from "./appearanceKit";
import { RemindMe } from "./nudgeKit";
import { CommentThread, TaskPeople } from "./Comments";
import { TaskTools } from "./TaskTools";
import { TaskFiles } from "./TaskFiles";
import { eventsForChange, taskEventRow } from "../lib/work/clientActions";
import { isEarlierPart } from "../lib/ctSplit";
import { INVOICE_SERVICE, billedJobKey, invoiceJobFor, invoiceServiceRow, isInvoiceJob, readAmount } from "../lib/invoicing";

type Open =
  | { kind: "job"; key: string; /** answering a notification: open the finish step, or tick the current stage */ start?: "finish" | "stage" }
  | { kind: "task"; key?: string; clientKey?: string; plannedDate?: string; startTime?: string; projectKey?: string }
  | { kind: "project"; key?: string }
  | { kind: "newJob"; clientKey: string };

const EditorContext = createContext<{ open: (o: Open) => void; close: () => void } | null>(null);

export function useEditor() {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error("useEditor must be inside EditorProvider");
  return ctx;
}

export function EditorProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Open | null>(null);
  const close = () => setCurrent(null);
  return (
    <EditorContext.Provider value={{ open: setCurrent, close }}>
      {children}
      {current?.kind === "job" && <JobPanel key={`${current.key}:${current.start || ""}`} jobKey={current.key} start={current.start} onClose={close} />}
      {current?.kind === "task" && (
        <TaskPanel taskKey={current.key} clientKey={current.clientKey} plannedDate={current.plannedDate} startTime={current.startTime} projectKey={current.projectKey} onClose={close} />
      )}
      {current?.kind === "project" && <ProjectPanel projectKey={current.key} onClose={close} />}
      {current?.kind === "newJob" && <NewJobPanel clientKey={current.clientKey} onClose={close} />}
    </EditorContext.Provider>
  );
}

/** `wide`: the job card, which has the most on it. */
/** `half`: half the screen, running off the right-hand edge (job card version 3). */
function Drawer({ title, eyebrow, onClose, children, accent, wide = false, half = false, head, foot, className = "", rename }: { title: string; eyebrow: ReactNode; onClose: () => void; children: ReactNode; accent?: string; wide?: boolean; half?: boolean; head?: ReactNode; foot?: ReactNode; className?: string; rename?: (v: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("h2")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, []);
  return (
    <div className={`drawer-wrap${half ? " half" : ""}`}>
      <button type="button" className="drawer-scrim" aria-label="Close" onClick={onClose} tabIndex={-1} />
      <div className={`drawer${accent ? ` accent ${accent}` : ""}${wide ? " wide" : ""}${half ? " half" : ""}${className ? ` ${className}` : ""}`} role="dialog" aria-modal="true" aria-labelledby="drawer-title" ref={ref}>
        <div className="drawer-head">
          <div className="stack" style={{ gap: 4 }}>
            <span className="eyebrow">{accent && <span className="svc-dot" aria-hidden="true" style={{ marginRight: 6, verticalAlign: "-1px" }} />}{eyebrow}</span>
            <h2 id="drawer-title" tabIndex={-1}>{rename ? <RenameTitle key={title} title={title} rename={rename} /> : title}</h2>
          </div>
          <button type="button" className="iconbtn drawer-x" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button>
          {head && <div className="drawer-head-more">{head}</div>}
        </div>
        <div className="drawer-body">{children}</div>
        {foot && <div className="drawer-foot">{foot}</div>}
      </div>
    </div>
  );
}

/** A title that is edited where it stands: click, type, then Enter or click away. */
function RenameTitle({ title, rename }: { title: string; rename: (v: string) => void }) {
  const [v, setV] = useState(title);
  const done = () => { const n = v.replace(/\s+/g, " ").trim(); if (n && n !== title) rename(n); else setV(title); };
  return <input className="drawer-rename" aria-label="Task name" value={v} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { e.stopPropagation(); setV(title); } }} />;
}

/** A labelled drop-down (a label wrapping a select would read its options aloud as the name). */
export function SelectField({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </div>
  );
}

/** "To complete anyway, say why": pick the usual reason, or choose Other and type one. The wording is kept on the record. */
function WhyField({ value, onChange }: { value: string; onChange: (reason: string) => void }) {
  const known = COMPLETE_ANYWAY_REASONS.find((r) => r === value);
  const [choice, setChoice] = useState(value ? (known ? known : "Other") : "");
  const [other, setOther] = useState(value && !known ? value : "");
  const pick = (c: string) => { setChoice(c); onChange(c === "Other" ? other : c); };
  return (
    <div className="stack" style={{ marginTop: 8, gap: 6 }}>
      <label className="doc-field">
        <span>To complete anyway, say why (kept on the record)</span>
        <select className="input" value={choice} onChange={(e) => pick(e.target.value)}>
          <option value="">Choose a reason…</option>
          {COMPLETE_ANYWAY_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          <option value="Other">Other (type a reason)</option>
        </select>
      </label>
      {choice === "Other" && <input className="input" aria-label="Reason" placeholder="Type the reason" value={other} onChange={(e) => { setOther(e.target.value); onChange(e.target.value); }} />}
    </div>
  );
}

/** An input that saves when you leave it (or press Enter), if the value changed. */
function Field({
  label, value, type = "text", onSave, step, placeholder, multiline,
}: {
  label: string; value?: string | number; type?: string; onSave: (v: string) => Promise<void> | void;
  step?: string; placeholder?: string; multiline?: boolean;
}) {
  const [v, setV] = useState(value === undefined || value === null ? "" : String(value));
  const [err, setErr] = useState<string>();
  useEffect(() => setV(value === undefined || value === null ? "" : String(value)), [value]);
  const commit = async (next = v) => {
    if (next === (value === undefined || value === null ? "" : String(value))) return;
    try {
      setErr(undefined);
      await onSave(next.trim());
    } catch {
      setErr("Couldn't save. Try again.");
    }
  };
  const common = {
    className: "input",
    value: v,
    placeholder,
    onChange: (e: any) => {
      setV(e.target.value);
      if (type === "date") commit(e.target.value); // date pickers save straight away
    },
    onBlur: () => type !== "date" && commit(),
  };
  return (
    <label>
      {label}
      {multiline ? (
        <textarea {...common} rows={3} />
      ) : (
        <input
          {...common}
          type={type}
          step={step}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      )}
      {err && <span className="error-text">{err}</span>}
    </label>
  );
}

// ---------------------------------------------------------------- jobs

function JobPanel({ jobKey, onClose, start }: { jobKey: string; onClose: () => void; start?: "finish" | "stage" }) {
  const { data, update, create } = useData();
  const idx = useIndex();
  const job = data.jobs.find((j) => j.Key === jobKey);
  const [completing, setCompleting] = useState(false);
  const [actual, setActual] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<Row | null | undefined>(undefined);
  // billing: asked when the job is completed (not for the invoice jobs themselves)
  const [invoice, setInvoice] = useState<"yes" | "no" | "">("");
  const [amount, setAmount] = useState("");
  const [invNote, setInvNote] = useState("");
  const [invoiceMade, setInvoiceMade] = useState<Row | null>(null);
  const { open: openItem } = useEditor();
  const cardVersion = useJobCard();
  const [panel, setPanel] = useState<"job" | "checklist" | "time" | "more">("job");
  // version 4: as the job moves on, the stage column scrolls so the stage you're on is near the top (one done stage above it)
  // and the ones still to come show below without scrolling
  const stepsRef = useRef<HTMLOListElement>(null);
  const firstStepScroll = useRef(true);
  useEffect(() => {
    const ol = stepsRef.current;
    if (!ol) return;
    const at = Math.max(0, Number(job?.StageNo || 1) - 2);
    const li = ol.children[at] as HTMLElement | undefined;
    ol.scrollTo({ top: li ? li.offsetTop : 0, behavior: firstStepScroll.current ? "auto" : "smooth" });
    firstStepScroll.current = false;
  }, [job?.StageNo, panel]);
  const completeRef = useRef<HTMLElement>(null);
  const [ask, setAsk] = useState<Row | null>(null); // moving onto a "with the client" stage: the stage patch, waiting for answers
  const [speak, setSpeak] = useState("");
  const [fin, setFin] = useState("");
  const askRef = useRef<HTMLDivElement>(null);
  const gate = useJobBlockers(jobKey);
  const staff = useStaff();
  const afterJob = useTemplatesForNewJob();
  const checks = useChecklists();
  const [why, setWhy] = useState("");
  const stageRules = useStageRules();
  const [mailOffer, setMailOffer] = useState<{ rule: StageRule; stageName: string } | null>(null);
  useEffect(() => {
    if (ask) window.requestAnimationFrame(() => askRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }, [!!ask]);
  // opened from a notification's "Already done" or "<stage> done": once, when the card first shows
  const started = useRef(false);
  useEffect(() => {
    if (!job || !start || started.current || !isOpen(job)) return;
    started.current = true;
    if (start === "finish") openFinish(); else stageDone();
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!job) return null;

  const client = idx.clientByKey.get(job.ClientKey);
  const stages = idx.stagesByService.get(job.ServiceKey || "") || [];
  const current = Math.min(job.StageNo || 1, Math.max(stages.length, 1));
  const today = todayIso();
  const save = (patch: Row) => update("Jobs", job, patch);
  const num = (v: string) => (v === "" ? "" : Number(v));
  const setStage = (n: number) => {
    const offer = ruleOnMove(stageRules, job.ServiceKey || "", current, n);
    const nameOf = (stageAt(stages, current) || stages[current - 1])?.Title as string || "";
    if (offer && !(isWaitStage(stageAt(stages, n) || stages[n - 1]) && !inFinalise(job) && isOpen(job))) setMailOffer({ rule: offer, stageName: nameOf });
    else setMailOffer(null);
    const target = stageAt(stages, n) || stages[n - 1];
    const name = (target?.Title as string) || "";
    // reaching a "records received" stage means the records are in
    const records = /received/i.test(name) && !job.RecordsReceived ? { RecordsReceived: today } : {};
    const patch: Row = { StageNo: n, StageName: name, ...records };
    // reaching the stage where the client has it: ask when you're speaking to them first
    if (isWaitStage(target) && !inFinalise(job) && isOpen(job)) {
      setAsk(patch);
      setSpeak("");
      setFin(String(finaliseDefault(job.ServiceKey, data.services)));
      return;
    }
    // back before the client had it: it's a whole job again
    const first = firstWaitStage(stages);
    if (inFinalise(job) && first !== undefined && n < first) return save({ ...patch, ...unwaitPatch() });
    return save(patch);
  };
  const confirmWait = async () => {
    if (!ask) return;
    const hours = Number(fin) > 0 ? Number(fin) : finaliseDefault(job.ServiceKey, data.services);
    await save(waitPatch(job, ask, speak, hours, today, data.services));
    setAsk(null);
  };
  const waiting = waitingForClient(job, stages);
  /** The stage you're on is done: move on to the next one, or finish the job after the last. */
  function stageDone() {
    if (current < stages.length) return setStage(current + 1);
    openFinish();
  }
  function openFinish() {
    setCompleting(true);
    window.requestAnimationFrame(() => completeRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }
  const rule = ruleFor(job.ServiceKey, data.services);
  const serviceOff = idx.servicesOff.has(`${job.ClientKey}|${job.ServiceKey}`);
  // the first of a split first-year Corporation Tax pair: the next return is already on the planner (see ctSplit)
  const earlierPart = isEarlierPart(job);
  // a payroll job's next period and pay date come from the client's payroll calendar, when there is one
  const payCal = job.ServiceKey === PAYROLL_SERVICE ? nextFromCalendar(readCalendars(readSetting(data.settings, calKey(String(job.ClientKey || "")))), String(job.PeriodEnd || "")) : undefined;
  const preview = serviceOff || earlierPart ? null : payCal ? { ...payCal, rule: "from the payroll calendar" } : nextPeriod(rule, job.PeriodEnd, job.Deadline);

  const complete = async (choice?: "yes" | "no") => {
    const answer = choice ?? invoice;
    if (choice) setInvoice(choice);
    setBusy(true);
    setError(undefined);
    try {
      const hours = actual.trim() ? parseDuration(actual) : undefined;
      if (actual.trim() && hours === undefined) {
        setError("I couldn't read that time. Try 1.5, 1h30 or 90m, or leave it blank.");
        setBusy(false);
        return;
      }
      // a job with mandatory checklist items still open can only be completed by someone authorised, with a reason that is kept
      if (gate.blockers.length) {
        if (!canDo(checks.config, checks.me, "override")) {
          setError("This job still has unresolved checklist items. Finish them, or ask a manager or partner to complete it.");
          setBusy(false);
          return;
        }
        if (!why.trim()) {
          setError("Give a reason for completing the job with checklist items still open.");
          setBusy(false);
          return;
        }
        await checks.overrideCompletion(gate.checklistKey!, why, gate.blockers);
      }
      const billing = !isInvoiceJob(job);
      if (billing && !answer) {
        setError("Say whether an invoice needs raising for this work.");
        setBusy(false);
        return;
      }
      const billAmount = answer === "yes" ? readAmount(amount) : undefined;
      if (answer === "yes" && amount.trim() && billAmount === undefined) {
        setError("I couldn't read that amount. Use a number such as 450 or 450.00, or leave it blank.");
        setBusy(false);
        return;
      }
      const finished = { ...job, ActualHours: hours ?? job.ActualHours } as Job;
      const nextRow = serviceOff ? null : rollForward(finished, rule, today, newKey("J"), payCal);
      // create the next job first, so nothing is lost if the second step fails
      if (nextRow) {
        nextRow.StageName = (stages[0]?.Title as string) || "";
        await create("Jobs", nextRow);
        await afterJob(nextRow);
      }
      // the invoice job next, so the billing is tracked before this job closes
      let made: Row | null = null;
      if (billing && answer === "yes") {
        if (!data.services.some((x) => x.Key === INVOICE_SERVICE)) await create("Services", invoiceServiceRow());
        made = invoiceJobFor(job as Row, { key: newKey("J"), today, amount: billAmount, note: invNote, serviceName: idx.serviceName.get(job.ServiceKey || ""), clientName: client?.Title as string });
        await create("Jobs", made);
      }
      await save({ Status: "Complete", CompletedDate: today, ...(hours !== undefined ? timePatch(hours) : {}), ...(billing ? { InvoiceNeeded: answer } : {}) });
      setInvoiceMade(made);
      setDone(nextRow);
    } catch {
      setError("Couldn't complete the job. Nothing has been lost; try again.");
    } finally {
      setBusy(false);
    }
  };

  if (done !== undefined) {
    return (
      <Drawer title={job.Title} eyebrow="Completed" onClose={onClose} wide>
        <div className="alert" style={{ borderColor: "var(--green)", background: "var(--green-soft)", color: "var(--green)" }}>
          <strong>Marked complete</strong>
          <span>{client?.Title} · period to {fmtDate(job.PeriodEnd)}</span>
        </div>
        {done ? (
          <p style={{ margin: 0 }}>
            Next one created: period to <strong>{fmtDate(done.PeriodEnd as string)}</strong>, due{" "}
            <strong>{fmtDate(done.Deadline as string)}</strong>
            {done.SuggestedSlot ? <>, suggested slot {fmtDate(done.SuggestedSlot as string, { weekday: true })}</> : null}.
          </p>
        ) : (
          <p style={{ margin: 0 }} className="muted">{serviceOff ? "This work is turned off for the client, so there's no next job." : earlierPart ? "The company's other first-year Corporation Tax return is already on the planner, so there's no new job." : "This is one-off work, so there's no next job."}</p>
        )}
        {invoiceMade && (
          <p style={{ margin: 0 }}>
            Invoice to raise added, due <strong>{fmtDate(invoiceMade.Deadline as string)}</strong>
            {invoiceMade.Fee !== undefined ? <> for <strong>£{Number(invoiceMade.Fee).toFixed(2)}</strong></> : null}.{" "}
            <button type="button" className="linkbtn" onClick={() => openItem({ kind: "job", key: String(invoiceMade.Key) })}>Open it</button>
          </p>
        )}
        <div className="form-actions"><button type="button" className="btn primary" onClick={onClose}>Done</button></div>
      </Drawer>
    );
  }

  if (cardVersion === "1") return (
    <Drawer title={job.Title} eyebrow={idx.serviceName.get(job.ServiceKey || "") && idx.serviceName.get(job.ServiceKey || "") !== job.Title ? `Job · ${idx.serviceName.get(job.ServiceKey || "")}` : "Job"} onClose={onClose} accent={svcClass(job.ServiceKey)}>
      {isOpen(job) && <RemindMe job={job as Row} stages={stages} />}
      <div className="row-wrap" style={{ gap: 6 }}>
        {client && <a href={href("clients", client.Key, "work")} onClick={onClose} style={{ fontWeight: 600 }}>{client.Title}</a>}
        {job.PeriodEnd && <span className="muted">· period to {fmtDate(job.PeriodEnd)}</span>}
        <ElementsLink client={client} />
        <PapersLink job={job} onNavigate={onClose} />
      </div>
      {billedJobKey(job as Row) && (() => {
        const billed = data.jobs.find((j) => j.Key === billedJobKey(job as Row)) || data.history.find((j) => j.Key === billedJobKey(job as Row));
        return <p className="invoice-for">Bills: {billed ? <button type="button" className="linkbtn" onClick={() => openItem({ kind: "job", key: String(billed.Key) })}>{String(billed.Title)}{billed.CompletedDate ? `, completed ${fmtDate(String(billed.CompletedDate))}` : ""}</button> : "a job that has since been archived"}</p>;
      })()}
      <div className="row-wrap" style={{ gap: 6 }}>
        {job.Priority === "urgent" && <span className="chip red">Urgent</span>}
        {isOnHold(job) && <span className="chip hold">{holdLabel(job)}</span>}
        {waiting && <span className="chip wait">With the client</span>}
        {serviceOff && isOpen(job) && <span className="chip hold" title="Complete it yourself; no next job will be created">Service turned off</span>}
        {inFinalise(job) && !waiting && isOpen(job) && <span className="chip wait">Ready to finalise</span>}
        <DeadlineChip job={job} today={today} />
        {!isOpen(job) && <span className="chip green">Complete</span>}
      </div>
      {/* the everyday fields first; everything else is under More details */}
      <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        <Field label="Planned for" type="date" value={job.PlannedDate} onSave={(v) => save({ PlannedDate: v, DayOrder: "", StartTime: "" })} />
        <TimeField value={job.StartTime as string} disabled={!job.PlannedDate} onSave={(v) => save({ StartTime: v })} />
        <Field label="Deadline" type="date" value={job.Deadline} onSave={(v) => save({ Deadline: v, DeadlineSource: "Manual" })} />
        <Field
          label={`Your hours (default ${fmtHours(jobHours({ ServiceKey: job.ServiceKey }, data.services))})`}
          type="number" step="0.25" value={job.EstimateHours}
          onSave={(v) => save({ EstimateHours: num(v) as any })}
        />
      </div>
      {job.SuggestedSlot && !job.PlannedDate && (
        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
          <span className="muted" style={{ fontSize: 13 }}>Suggested from last time: {fmtDate(job.SuggestedSlot, { weekday: true })}</span>
          <button type="button" className="btn small" onClick={() => save({ PlannedDate: job.SuggestedSlot, DayOrder: "" })}>Plan for then</button>
        </div>
      )}
      <label className="stack" style={{ gap: 4, fontSize: 13 }}>
        Owner
        <select className="input" value={String(job.Owner || "")} onChange={(e) => save({ Owner: e.target.value })} aria-label="Who owns this job">
          <option value="">{ownerOf({}, data.clients.find((c) => c.Key === job.ClientKey)) ? `${ownerOf({}, data.clients.find((c) => c.Key === job.ClientKey))} (the client's manager)` : "Not set"}</option>
          {staff.names.map((n) => <option key={n} value={n}>{n}</option>)}
          {job.Owner && !staff.names.includes(String(job.Owner)) && <option value={String(job.Owner)}>{String(job.Owner)}</option>}
        </select>
      </label>
      <label className="row-wrap" style={{ gap: 8, fontSize: 15 }}>
        <input type="checkbox" checked={job.Priority === "urgent"} onChange={(e) => save({ Priority: e.target.checked ? "urgent" : "" })} style={{ width: 18, height: 18 }} />
        Urgent
      </label>
      <details className="more-details">
        <summary><span><strong>More details</strong><span className="muted">Period, records, on hold, time spent, links and note</span></span></summary>
        <div className="more-details-body">
          <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <div style={{ gridColumn: "1 / -1" }}>
              <Field label="Note on card" value={job.CardNote as string} placeholder="A short note shown on the planner card" onSave={(v) => save({ CardNote: v })} />
            </div>
            <Field label="Records expected" type="date" value={job.RecordsExpected as string} onSave={(v) => save({ RecordsExpected: v })} />
            <Field label="Records received" type="date" value={job.RecordsReceived} onSave={(v) => save({ RecordsReceived: v })} />
          </div>
          {isOpen(job) && <PeriodSection job={job} rule={rule} save={save} />}
          {isOpen(job) && <HoldSection item={job} deadline={job.Deadline} save={save} what="job" />}
          <ProgressSection item={job} kind="job" estimate={jobHours(job as never, data.services)} save={save} />
          <DependencyPanel kind="job" id={job.Key as string} />
        </div>
      </details>

      {inFinalise(job) && isOpen(job) && (
        <section className="wait-box" aria-labelledby="wait-h">
          <h3 id="wait-h">{waiting ? "With the client" : "Ready to finalise"}</h3>
          <p style={{ margin: 0, fontSize: 13 }}>
            {job.PreparedOn ? <>Prepared {fmtDate(job.PreparedOn as string, { weekday: true, year: false })}{Number(job.PreparedHours) > 0 ? ` (${fmtHours(Number(job.PreparedHours))})` : ""}. </> : "Prepared. "}
            {waiting
              ? "It's off the plan until you speak to them, then it comes back to finalise."
              : "Plan the finalising on a day, or let Suggest a plan find room."}
          </p>
          <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <Field label="Speaking to them on" type="date" value={job.SpeakOn as string} onSave={(v) => save({ SpeakOn: v })} />
            <Field label="Time to finalise" type="number" step="0.25" value={job.FinaliseHours as number} onSave={(v) => save({ FinaliseHours: num(v) as any })} />
          </div>
          {waiting && (
            <div><button type="button" className="btn small primary" onClick={stageDone}><Icon name="check" size={14} />Client approved</button></div>
          )}
        </section>
      )}

      <JobTime job={job} stages={stages} current={current} open={isOpen(job)} />
      <CustomValuesEditor kind="job" entityKey={job.Key} clientKey={job.ClientKey} />
      {mailOffer && <StageMailOffer job={job} rule={mailOffer.rule} stageName={mailOffer.stageName} onClose={() => setMailOffer(null)} />}

      {stages.length > 0 && (
        <section className="stack" aria-labelledby="stages-h" style={{ gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <h3 id="stages-h" style={{ margin: 0, fontSize: 15 }}>Stage {current} of {stages.length}</h3>
            <div className="row-wrap" style={{ gap: 6 }}>
              <button type="button" className="btn small" disabled={current <= 1} onClick={() => setStage(current - 1)}>Back</button>
              {isOpen(job) && (
                <button type="button" className="btn small primary" onClick={stageDone}>
                  <Icon name="check" size={14} />{current >= stages.length ? "Last stage done" : "Stage done"}
                </button>
              )}
            </div>
          </div>
          <ol className="stage-list">
            {stages.map((s) => {
              const n = s.StageNo as number;
              const state = !isOpen(job) || n < current ? "done" : n === current ? "now" : "todo";
              return (
                <li key={s.Key as string}>
                  <button
                    type="button"
                    className={`stage ${state}`}
                    aria-current={state === "now" ? "step" : undefined}
                    onClick={() => (state === "now" && isOpen(job) ? stageDone() : setStage(n))}
                    title={state === "now" ? "Mark this stage done" : state === "done" ? "Go back to this stage" : "Move the job to this stage"}
                  >
                    <span className="stage-dot" aria-hidden="true">{state === "done" ? <Icon name="check" size={12} /> : n}</span>
                    <span>{s.Title as string}</span>
                    {state === "done" && <span className="sr-only">(done)</span>}
                    {state === "now" && <span className="stage-now">In progress{isOpen(job) ? <span className="stage-done-hint"> · click when done</span> : null}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          <StageMailSettings job={job} stages={stages} />
          {ask ? (
            <div className="wait-box" role="group" aria-labelledby="ask-h" ref={askRef}>
              <h3 id="ask-h">{String(ask.StageName || "Next stage")}: the client has it</h3>
              <p style={{ margin: 0, fontSize: 13 }}>
                The preparing is done. The job comes off the plan and comes back to finalise once you've spoken to them.
              </p>
              <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <label>
                  When are you speaking to them? (optional)
                  <input className="input" type="date" value={speak} onChange={(e) => setSpeak(e.target.value)} />
                </label>
                <label>
                  Time to finalise (hours)
                  <input className="input" type="number" step="0.25" min="0" value={fin} onChange={(e) => setFin(e.target.value)} />
                </label>
              </div>
              <div className="form-actions">
                <button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button>
                <button type="button" className="btn primary" onClick={confirmWait}>Waiting for the client</button>
              </div>
            </div>
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Click the stage you're on when it's done, and the next one starts. Click any other stage to move the job straight to it.
            </p>
          )}
        </section>
      )}

      <Field label="Notes" multiline value={job.Notes} onSave={(v) => save({ Notes: v })} />
      {job.ChaseLog ? (
        <details>
          <summary>Chasing: {chaseSummary(job)}</summary>
          <pre className="chase-log">{job.ChaseLog as string}</pre>
        </details>
      ) : null}

      <JobChecklistLine jobKey={job.Key} onNavigate={onClose} />

      {isOpen(job) && (
        <section className="stack complete-box" aria-labelledby="complete-h" ref={completeRef}>
          <h3 id="complete-h" style={{ margin: 0, fontSize: 15 }}>Finish this job</h3>
          {!completing ? (
            <>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {preview
                  ? `Completing it creates the next one: period to ${fmtDate(preview.PeriodEnd)}, due ${fmtDate(preview.Deadline)} (${describeRule(rule).toLowerCase()}).`
                  : serviceOff
                    ? `${idx.serviceName.get(job.ServiceKey || "") || "This work"} is turned off for ${client?.Title || "this client"}, so nothing is created after it. You can turn it back on from the client's page.`
                    : earlierPart ? "The company's other first-year Corporation Tax return is already on the planner, so nothing new is created." : "One-off work: nothing is created after it. You can change this in Settings › Types of work."}
              </p>
              <div><button type="button" className="btn" onClick={() => setCompleting(true)}>Mark complete…</button></div>
            </>
          ) : (
            <>
              {gate.blockers.length > 0 && (
                <div className="import-list warn" role="alert">
                  <strong>The checklist isn't finished:</strong>
                  <ul style={{ margin: "4px 0" }}>{gate.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                  <a href={href("checklists", "job", job.Key)} onClick={onClose}>Open the checklist</a>
                  {canDo(checks.config, checks.me, "override")
                    ? <WhyField value={why} onChange={setWhy} />
                    : <p style={{ margin: "6px 0 0" }}>Only a manager or partner can complete the job with items still open.</p>}
                </div>
              )}
              {!isInvoiceJob(job) && (
                <fieldset className="invoice-ask">
                  <legend>Does an invoice need raising for this work?</legend>
                  <div className="seg" role="radiogroup" aria-label="Invoice needed">
                    <button type="button" role="radio" aria-checked={invoice === "yes"} aria-pressed={invoice === "yes"} onClick={() => { setInvoice("yes"); setError(undefined); if (!amount && job.Fee !== undefined && job.Fee !== null && String(job.Fee) !== "") setAmount(String(job.Fee)); }}>Yes, raise an invoice</button>
                    <button type="button" role="radio" aria-checked={invoice === "no"} aria-pressed={invoice === "no"} onClick={() => { setInvoice("no"); setError(undefined); }}>No invoice needed</button>
                  </div>
                  {invoice === "yes" && (
                    <div className="invoice-fields">
                      <label className="doc-field"><span>Amount to bill (£, optional)</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={job.Fee ? String(job.Fee) : "e.g. 450"} /></label>
                      <label className="doc-field"><span>Note for whoever raises it (optional)</span><input className="input" value={invNote} onChange={(e) => setInvNote(e.target.value)} placeholder="e.g. add the extra bookkeeping hours" /></label>
                      <p className="muted" style={{ margin: 0, fontSize: 13 }}>An "Invoices to raise" job is added for {client?.Title || "the client"}, due in a week, with the details of this work. This job then closes as filed.</p>
                    </div>
                  )}
                </fieldset>
              )}
              <TimePicker value={actual} onChange={setActual} estimate={jobHours(job, data.services)} label="How long did it take? (optional, sets next year's estimate; you can add it later)" />
              <TrackedHint jobKey={job.Key} onUse={(h) => setActual(String(h))} />
              {error && <p className="error-text" role="alert">{error}</p>}
              <div className="form-actions">
                <button type="button" className="btn" onClick={() => setCompleting(false)} disabled={busy}>Cancel</button>
                <button type="button" className="btn primary" onClick={() => void complete()} disabled={busy}>{busy ? "Saving…" : "Complete"}</button>
              </div>
            </>
          )}
        </section>
      )}
      <CommentThread kind="job" entityKey={String(job.Key)} clientKey={String(job.ClientKey || "")} />
    </Drawer>
  );

  const typeName = idx.serviceName.get(job.ServiceKey || "");
  const whoOn = (n: number) => assigneeOf(data.clientStages, stages, String(job.ClientKey || ""), String(job.ServiceKey || ""), n);
  const nowStage = stageAt(stages, current) || stages[current - 1];
  const open = isOpen(job);
  const billedKey = billedJobKey(job as Row);
  const billed = billedKey ? data.jobs.find((j) => j.Key === billedKey) : undefined;
  const chaseHref = `#/comms/new?kind=email&client=${encodeURIComponent(String(job.ClientKey || ""))}&job=${encodeURIComponent(String(job.Key))}&brief=${encodeURIComponent(`Chase the records for ${job.Title}${job.PeriodEnd ? `, period to ${fmtDate(job.PeriodEnd)}` : ""}`)}`;
  const emailHref = `#/comms/new?kind=email&client=${encodeURIComponent(String(job.ClientKey || ""))}&job=${encodeURIComponent(String(job.Key))}`;

  const head = (
    <>
      <div className="jc-sub">
        {client && <a href={href("clients", client.Key, "work")} onClick={onClose}>{client.Title}</a>}
        {job.PeriodEnd && <span>{job.PeriodStart ? `Period ${fmtDate(String(job.PeriodStart))} to ${fmtDate(job.PeriodEnd)}` : `Period to ${fmtDate(job.PeriodEnd)}`}</span>}
        <ElementsLink client={client} />
      </div>
      <div className="jc-chips">
        {open && <DeadlineChip job={job} today={today} />}
        {open && (
          <button type="button" className={`jc-toggle${job.Priority === "urgent" ? " on" : ""}`} aria-pressed={job.Priority === "urgent"}
            onClick={() => save({ Priority: job.Priority === "urgent" ? "" : "urgent" })}>
            <Icon name="flag" size={13} /> Urgent
          </button>
        )}
        {isOnHold(job) && <span className="chip hold">{holdLabel(job)}</span>}
        {waiting && <span className="chip wait">With the client</span>}
        {serviceOff && open && <span className="chip hold" title="Complete it yourself; no next job will be created">Service turned off</span>}
        {inFinalise(job) && !waiting && open && <span className="chip wait">Ready to finalise</span>}
        {!open && <span className="chip green">Complete</span>}
      </div>
      {stages.length > 0 && (
        <ol className="jc-steps" aria-label={`Stage ${current} of ${stages.length}`}>
          {stages.map((st) => {
            const n = Number(st.StageNo);
            const state = !isOpen(job) || n < current ? "done" : n === current ? "now" : "todo";
            const who = whoOn(n);
            return (
              <li key={String(st.Key)} className={state}>
                <button type="button" aria-current={state === "now" ? "step" : undefined}
                  onClick={() => (state === "now" && open ? stageDone() : setStage(n))}
                  title={state === "now" ? "Mark this stage done" : state === "done" ? "Go back to this stage" : "Move the job to this stage"}>
                  <span className="jc-dot" aria-hidden="true">{state === "done" ? <Icon name="check" size={12} /> : n}</span>
                  <span className="jc-step-name">{String(st.Title)}{who ? <small>{who}</small> : null}</span>
                  {state === "done" && <span className="sr-only">(done)</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );

  const foot = (
    <>
      <PapersLink job={job} onNavigate={onClose} />
      {job.ServiceKey === PAYROLL_SERVICE && <a className="jc-foot-link" href={`#/plan/payroll/${encodeURIComponent(String(job.ClientKey || ""))}`} onClick={onClose}><Icon name="calc" size={14} /> Payroll calendar</a>}
      <a className="jc-foot-link" href={emailHref} onClick={onClose}><Icon name="mail" size={14} /> Email client</a>
      {open && !completing && (
        <button type="button" className="jc-foot-main" onClick={stageDone}>
          <Icon name="check" size={15} />
          {stages.length && current < stages.length ? `${String(nowStage?.Title || `Stage ${current}`)} done` : "Complete job…"}
        </button>
      )}
    </>
  );

  if (cardVersion === "2") return (
    <Drawer title={job.Title} eyebrow={typeName && typeName !== job.Title ? `Job · ${typeName}` : "Job"} onClose={onClose} accent={svcClass(job.ServiceKey)} wide head={head} foot={foot}>
      {isOpen(job) && <RemindMe job={job as Row} stages={stages} />}
      {billedKey && (
        <p className="invoice-for">Bills: {billed ? <button type="button" className="linkbtn" onClick={() => openItem({ kind: "job", key: String(billed.Key) })}>{String(billed.Title)}{billed.CompletedDate ? `, completed ${fmtDate(String(billed.CompletedDate))}` : ""}</button> : "a job that has since been archived"}</p>
      )}
      {mailOffer && <StageMailOffer job={job} rule={mailOffer.rule} stageName={mailOffer.stageName} onClose={() => setMailOffer(null)} />}
      {ask && (
        <div className="wait-box" role="group" aria-labelledby="ask-h" ref={askRef}>
          <h3 id="ask-h">{String(ask.StageName || "Next stage")}: the client has it</h3>
          <p style={{ margin: 0, fontSize: 13 }}>The preparing is done. The job comes off the plan and comes back to finalise once you've spoken to them.</p>
          <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <label>When are you speaking to them? (optional)<input className="input" type="date" value={speak} onChange={(e) => setSpeak(e.target.value)} /></label>
            <label>Time to finalise (hours)<input className="input" type="number" step="0.25" min="0" value={fin} onChange={(e) => setFin(e.target.value)} /></label>
          </div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className="btn primary" onClick={confirmWait}>Waiting for the client</button>
          </div>
        </div>
      )}

      {open && completing && (
        <section className="stack complete-box" aria-labelledby="complete-h" ref={completeRef}>
          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <h3 id="complete-h" style={{ margin: 0, fontSize: 16 }}>Finish this job</h3>
            <button type="button" className="btn small" onClick={() => setCompleting(false)} disabled={busy}>Not yet</button>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            {preview
              ? `Completing it creates the next one: period to ${fmtDate(preview.PeriodEnd)}, due ${fmtDate(preview.Deadline)}.`
              : serviceOff
                ? `${typeName || "This work"} is turned off for ${client?.Title || "this client"}, so nothing is created after it.`
                : earlierPart ? "The company's other first-year Corporation Tax return is already on the planner, so nothing new is created." : "One-off work: nothing is created after it."}
          </p>
          {gate.blockers.length > 0 && (
            <div className="import-list warn" role="alert">
              <strong>The checklist isn't finished:</strong>
              <ul style={{ margin: "4px 0" }}>{gate.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
              <a href={href("checklists", "job", job.Key)} onClick={onClose}>Open the checklist</a>
              {canDo(checks.config, checks.me, "override")
                ? <WhyField value={why} onChange={setWhy} />
                : <p style={{ margin: "6px 0 0" }}>Only a manager or partner can complete the job with items still open.</p>}
            </div>
          )}
          <TimePicker value={actual} onChange={setActual} estimate={jobHours(job, data.services)} label="How long did it take? (optional, sets next year's estimate)" />
          <TrackedHint jobKey={job.Key} onUse={(h) => setActual(String(h))} />
          {!isInvoiceJob(job) && (
            <div className="invoice-fields">
              <div className="form" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr)" }}>
                <label className="doc-field"><span>Invoice amount (£, optional)</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={job.Fee ? String(job.Fee) : "e.g. 450"} /></label>
                <label className="doc-field"><span>Note for whoever raises it (optional)</span><input className="input" value={invNote} onChange={(e) => setInvNote(e.target.value)} placeholder="e.g. add the extra bookkeeping hours" /></label>
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>Raising an invoice adds an "Invoices to raise" job for {client?.Title || "the client"}, due in a week, with the details of this work.</p>
            </div>
          )}
          {error && <p className="error-text" role="alert">{error}</p>}
          <div className="form-actions">
            {isInvoiceJob(job)
              ? <button type="button" className="btn primary" onClick={() => void complete()} disabled={busy}>{busy ? "Saving…" : "Invoice raised: complete"}</button>
              : <>
                  <button type="button" className="btn" onClick={() => void complete("no")} disabled={busy}>Complete, no invoice</button>
                  <button type="button" className="btn primary" onClick={() => { if (!amount && job.Fee !== undefined && job.Fee !== null && String(job.Fee) !== "") setAmount(String(job.Fee)); void complete("yes"); }} disabled={busy}>{busy ? "Saving…" : "Complete & raise invoice"}</button>
                </>}
          </div>
        </section>
      )}

      {inFinalise(job) && open && (
        <section className="wait-box" aria-labelledby="wait-h">
          <h3 id="wait-h">{waiting ? "With the client" : "Ready to finalise"}</h3>
          <p style={{ margin: 0, fontSize: 13 }}>
            {job.PreparedOn ? <>Prepared {fmtDate(job.PreparedOn as string, { weekday: true, year: false })}{Number(job.PreparedHours) > 0 ? ` (${fmtHours(Number(job.PreparedHours))})` : ""}. </> : "Prepared. "}
            {waiting ? "It's off the plan until you speak to them, then it comes back to finalise." : "Plan the finalising on a day, or let Suggest a plan find room."}
          </p>
          <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <Field label="Speaking to them on" type="date" value={job.SpeakOn as string} onSave={(v) => save({ SpeakOn: v })} />
            <Field label="Time to finalise" type="number" step="0.25" value={job.FinaliseHours as number} onSave={(v) => save({ FinaliseHours: num(v) as any })} />
          </div>
          {waiting && <div><button type="button" className="btn small primary" onClick={stageDone}><Icon name="check" size={14} />Client approved</button></div>}
        </section>
      )}

      <div className="jc-cols">
        <div className="jc-main">
          <section className="jc-card" aria-label="Now">
            <h3 className="jc-h">Now</h3>
            {!open ? <p className="jc-now"><strong>Completed{job.CompletedDate ? ` ${fmtDate(String(job.CompletedDate))}` : ""}</strong><span className="muted"> · every stage done</span></p> : nowStage ? (
              <p className="jc-now">
                <strong>{String(nowStage.Title)}</strong>
                <span className="muted"> · stage {current} of {stages.length}{whoOn(current) ? ` · ${whoOn(current)}` : ""}</span>
              </p>
            ) : <p className="jc-now muted">No stages set up for this type of work.</p>}
            <JobTime job={job} stages={stages} current={current} open={open} part="now" />
          </section>
          <Field label="Notes" multiline value={job.Notes} onSave={(v) => save({ Notes: v })} />
          {job.ChaseLog ? (
            <details>
              <summary>Chasing: {chaseSummary(job)}</summary>
              <pre className="chase-log">{job.ChaseLog as string}</pre>
            </details>
          ) : null}
          <JobChecklistLine jobKey={job.Key} onNavigate={onClose} />
        </div>

        <aside className="jc-side" aria-label="Plan">
          <section className="jc-card">
            <h3 className="jc-h">Plan</h3>
            <Field label="Planned for" type="date" value={job.PlannedDate} onSave={(v) => save({ PlannedDate: v, DayOrder: "", StartTime: "" })} />
            {job.PlannedDate && <TimeField value={job.StartTime as string} onSave={(v) => save({ StartTime: v })} />}
            {job.SuggestedSlot && !job.PlannedDate && (
              <button type="button" className="btn small" onClick={() => save({ PlannedDate: job.SuggestedSlot, DayOrder: "" })}>Plan for {fmtDate(job.SuggestedSlot, { weekday: true, year: false })} (as last time)</button>
            )}
            <Field label="Deadline" type="date" value={job.Deadline} onSave={(v) => save({ Deadline: v, DeadlineSource: "Manual" })} />
            <Field label={`Hours (usually ${fmtHours(jobHours({ ServiceKey: job.ServiceKey }, data.services))})`} type="number" step="0.25" value={job.EstimateHours} onSave={(v) => save({ EstimateHours: num(v) as any })} />
            <label className="stack" style={{ gap: 4, fontSize: 13 }}>
              Owner
              <select className="input" value={String(job.Owner || "")} onChange={(e) => save({ Owner: e.target.value })} aria-label="Who owns this job">
                <option value="">{ownerOf({}, client) ? `${ownerOf({}, client)} (the client's manager)` : "Not set"}</option>
                {staff.names.map((n) => <option key={n} value={n}>{n}</option>)}
                {job.Owner && !staff.names.includes(String(job.Owner)) && <option value={String(job.Owner)}>{String(job.Owner)}</option>}
              </select>
            </label>
          </section>

          {!isInvoiceJob(job) && open && (
            <section className="jc-card">
              <h3 className="jc-h">Records</h3>
              {job.RecordsReceived ? (
                <Field label="Received" type="date" value={job.RecordsReceived} onSave={(v) => save({ RecordsReceived: v })} />
              ) : (
                <>
                  <p className="jc-line"><span className="chip amber">Not in yet</span>{job.RecordsExpected ? <span className="muted"> expected {fmtDate(String(job.RecordsExpected), { year: false })}</span> : null}</p>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <button type="button" className="btn small primary" onClick={() => save({ RecordsReceived: today })}><Icon name="check" size={13} />Received today</button>
                    <a className="btn small" href={chaseHref} onClick={onClose}><Icon name="mail" size={13} />Chase</a>
                  </div>
                  <Field label="Expected" type="date" value={job.RecordsExpected as string} onSave={(v) => save({ RecordsExpected: v })} />
                </>
              )}
            </section>
          )}

          <section className="jc-card">
            <h3 className="jc-h">Billing</h3>
            <Field label={`Fee (£)${job.FeePeriod ? `, ${String(job.FeePeriod)}` : ""}`} type="number" step="0.01" value={job.Fee as number} onSave={(v) => save({ Fee: num(v) as any })} />
            {!open && !isInvoiceJob(job) && (
              <p className="jc-line muted">{job.InvoiceNeeded === "yes" ? "An invoice was raised when it was completed." : job.InvoiceNeeded === "no" ? "No invoice was needed." : "Completed before invoices were asked about."}</p>
            )}
          </section>

          {open && (
            <section className="jc-card">
              <h3 className="jc-h">On hold</h3>
              <HoldSection item={job} deadline={job.Deadline} save={save} what="job" />
            </section>
          )}
        </aside>
      </div>

      <details className="more-details">
        <summary><span><strong>More</strong><span className="muted">Time stage by stage, period and repeat, card note, links, emails to the client, your own fields</span></span></summary>
        <div className="more-details-body">
          <JobTime job={job} stages={stages} current={current} open={open} part="table" />
          {open && <PeriodSection job={job} rule={rule} save={save} />}
          <Field label="Note on the planner card" value={job.CardNote as string} placeholder="A short note shown on the planner card" onSave={(v) => save({ CardNote: v })} />
          <ProgressSection item={job} kind="job" estimate={jobHours(job as never, data.services)} save={save} />
          <DependencyPanel kind="job" id={job.Key as string} />
          {stages.length > 0 && <StageMailSettings job={job} stages={stages} />}
          <CustomValuesEditor kind="job" entityKey={job.Key} clientKey={job.ClientKey} />
        </div>
      </details>
      <CommentThread kind="job" entityKey={String(job.Key)} clientKey={String(job.ClientKey || "")} />
    </Drawer>
  );

  /* ---------- versions 3 and 4: half the screen, everything in view, the checklist inside the card; 4 has the stages down the left ---------- */
  const vertical = cardVersion === "4";
  const cl = checks.byJob.get(job.Key);
  const clPct = cl ? checklistProgress(checks.itemsOf(cl.key), checks.today, openNoteCount(checks.notesOf(cl.key))).pct : undefined;
  const PANELS: ["job" | "checklist" | "time" | "more", string][] = [["job", "Job"], ["checklist", clPct === undefined ? "Checklist" : `Checklist ${clPct}%`], ["time", "Time"], ["more", "More"]];
  const head3 = (
    <>
      <div className="jc-sub jc3-line">
        {client && <a href={href("clients", client.Key, "work")} onClick={onClose}>{client.Title}</a>}
        {job.PeriodEnd && <span>{job.PeriodStart ? `Period ${fmtDate(String(job.PeriodStart))} to ${fmtDate(job.PeriodEnd)}` : `Period to ${fmtDate(job.PeriodEnd)}`}</span>}
        {open && <DeadlineChip job={job} today={today} />}
        {open && (
          <button type="button" className={`jc-toggle${job.Priority === "urgent" ? " on" : ""}`} aria-pressed={job.Priority === "urgent"}
            onClick={() => save({ Priority: job.Priority === "urgent" ? "" : "urgent" })}><Icon name="flag" size={13} /> Urgent</button>
        )}
        {isOnHold(job) && <span className="chip hold">{holdLabel(job)}</span>}
        {waiting && <span className="chip wait">With the client</span>}
        {serviceOff && open && <span className="chip hold" title="Complete it yourself; no next job will be created">Service off</span>}
        {inFinalise(job) && !waiting && open && <span className="chip wait">Ready to finalise</span>}
        {!open && <span className="chip green">Complete</span>}
        <ElementsLink client={client} />
      </div>
      {stages.length > 0 && !vertical && (
        <ol className="jc-steps jc3-steps" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }} aria-label={`Stage ${current} of ${stages.length}`}>
          {stages.map((st) => {
            const n = Number(st.StageNo);
            const state = !isOpen(job) || n < current ? "done" : n === current ? "now" : "todo";
            const who = whoOn(n);
            return (
              <li key={String(st.Key)} className={state}>
                <button type="button" aria-current={state === "now" ? "step" : undefined} title={`${String(st.Title)}${who ? ` · ${who}` : ""}: ${state === "now" ? "mark this stage done" : state === "done" ? "go back to this stage" : "move the job to this stage"}`}
                  onClick={() => (state === "now" && open ? stageDone() : setStage(n))}>
                  <span className="jc-dot" aria-hidden="true">{state === "done" ? <Icon name="check" size={12} /> : n}</span>
                  <span className="jc-step-name"><span>{String(st.Title)}</span>{who ? <small>{who}</small> : null}</span>
                  {state === "done" && <span className="sr-only">(done)</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <div className="jc3-tabs" role="tablist" aria-label="Job card">
        {PANELS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={panel === k} onClick={() => setPanel(k)}>{label}</button>)}
      </div>
    </>
  );
  const finish = open && completing && (
    <section className="stack complete-box" aria-labelledby="complete3-h" ref={completeRef}>
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <h3 id="complete3-h" style={{ margin: 0, fontSize: 16 }}>Finish this job</h3>
        <button type="button" className="btn small" onClick={() => setCompleting(false)} disabled={busy}>Not yet</button>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        {preview ? `Completing it creates the next one: period to ${fmtDate(preview.PeriodEnd)}, due ${fmtDate(preview.Deadline)}.` : serviceOff ? `${typeName || "This work"} is turned off for ${client?.Title || "this client"}, so nothing is created after it.` : earlierPart ? "The company's other first-year Corporation Tax return is already on the planner, so nothing new is created." : "One-off work: nothing is created after it."}
      </p>
      {gate.blockers.length > 0 && (
        <div className="import-list warn" role="alert">
          <strong>The checklist isn't finished:</strong>
          <ul style={{ margin: "4px 0" }}>{gate.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          <button type="button" className="linkbtn" onClick={() => { setCompleting(false); setPanel("checklist"); }}>Open the checklist</button>
          {canDo(checks.config, checks.me, "override")
            ? <WhyField value={why} onChange={setWhy} />
            : <p style={{ margin: "6px 0 0" }}>Only a manager or partner can complete the job with items still open.</p>}
        </div>
      )}
      <TimePicker value={actual} onChange={setActual} estimate={jobHours(job, data.services)} label="How long did it take? (optional, sets next year's estimate)" />
      <TrackedHint jobKey={job.Key} onUse={(h) => setActual(String(h))} />
      {!isInvoiceJob(job) && (
        <div className="form" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr)" }}>
          <label className="doc-field"><span>Invoice amount (£, optional)</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={job.Fee ? String(job.Fee) : "e.g. 450"} /></label>
          <label className="doc-field"><span>Note for whoever raises it (optional)</span><input className="input" value={invNote} onChange={(e) => setInvNote(e.target.value)} placeholder="Added to the invoice job, due in a week" /></label>
        </div>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="form-actions">
        {isInvoiceJob(job)
          ? <button type="button" className="btn primary" onClick={() => void complete()} disabled={busy}>{busy ? "Saving…" : "Invoice raised: complete"}</button>
          : <>
              <button type="button" className="btn" onClick={() => void complete("no")} disabled={busy}>Complete, no invoice</button>
              <button type="button" className="btn primary" onClick={() => { if (!amount && job.Fee !== undefined && job.Fee !== null && String(job.Fee) !== "") setAmount(String(job.Fee)); void complete("yes"); }} disabled={busy}>{busy ? "Saving…" : "Complete & raise invoice"}</button>
            </>}
      </div>
    </section>
  );
  return (
    <Drawer title={job.Title} eyebrow={typeName && typeName !== job.Title ? `Job · ${typeName}` : "Job"} onClose={onClose} accent={svcClass(job.ServiceKey)} half head={head3} foot={foot}>
      {isOpen(job) && <RemindMe job={job as Row} stages={stages} />}
      <div className={vertical && stages.length ? "jc4" : undefined}>
      {vertical && stages.length > 0 && (
        <ol className="jc4-steps" ref={stepsRef} aria-label={`Stage ${current} of ${stages.length}`}>
          {stages.map((st) => {
            const n = Number(st.StageNo);
            const state = !isOpen(job) || n < current ? "done" : n === current ? "now" : "todo";
            const who = whoOn(n);
            return (
              <li key={String(st.Key)} className={state}>
                <button type="button" aria-current={state === "now" ? "step" : undefined} title={`${String(st.Title)}${who ? ` · ${who}` : ""}: ${state === "now" ? "mark this stage done" : state === "done" ? "go back to this stage" : "move the job to this stage"}`}
                  onClick={() => (state === "now" && open ? stageDone() : setStage(n))}>
                  <span className="jc-dot" aria-hidden="true">{state === "done" ? <Icon name="check" size={12} /> : n}</span>
                  <span className="jc-step-name"><span>{String(st.Title)}</span>{who ? <small>{who}</small> : null}{state === "now" && open ? <em>Click when done</em> : null}</span>
                  {state === "done" && <span className="sr-only">(done)</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <div className="jc3">
        {billedKey && <p className="invoice-for">Bills: {billed ? <button type="button" className="linkbtn" onClick={() => openItem({ kind: "job", key: String(billed.Key) })}>{String(billed.Title)}{billed.CompletedDate ? `, completed ${fmtDate(String(billed.CompletedDate))}` : ""}</button> : "a job that has since been archived"}</p>}
        {mailOffer && <StageMailOffer job={job} rule={mailOffer.rule} stageName={mailOffer.stageName} onClose={() => setMailOffer(null)} />}
        {ask && (
          <div className="wait-box" role="group" aria-labelledby="ask3-h" ref={askRef}>
            <h3 id="ask3-h">{String(ask.StageName || "Next stage")}: the client has it</h3>
            <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
              <label>When are you speaking to them? (optional)<input className="input" type="date" value={speak} onChange={(e) => setSpeak(e.target.value)} /></label>
              <label>Time to finalise (hours)<input className="input" type="number" step="0.25" min="0" value={fin} onChange={(e) => setFin(e.target.value)} /></label>
            </div>
            <div className="form-actions"><button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button><button type="button" className="btn primary" onClick={confirmWait}>Waiting for the client</button></div>
          </div>
        )}
        {finish}
        {!completing && panel === "job" && (
          <>
            {inFinalise(job) && open && (
              <div className="wait-box jc3-wait">
                <strong>{waiting ? "With the client" : "Ready to finalise"}</strong>
                <div className="jc3-row">
                  <Field label="Speaking to them on" type="date" value={job.SpeakOn as string} onSave={(v) => save({ SpeakOn: v })} />
                  <Field label="Time to finalise" type="number" step="0.25" value={job.FinaliseHours as number} onSave={(v) => save({ FinaliseHours: num(v) as any })} />
                  {waiting && <button type="button" className="btn small primary" onClick={stageDone}><Icon name="check" size={14} />Client approved</button>}
                </div>
              </div>
            )}
            <div className="jc-cols">
              <div className="jc-main">
                <section className="jc-card">
                  <h3 className="jc-h">Now{!open ? <span className="jc3-now"> · Completed{job.CompletedDate ? ` ${fmtDate(String(job.CompletedDate))}` : ""}, every stage done</span> : nowStage ? <span className="jc3-now"> · {String(nowStage.Title)}, stage {current} of {stages.length}{whoOn(current) ? ` · ${whoOn(current)}` : ""}</span> : null}</h3>
                  <JobTime job={job} stages={stages} current={current} open={open} part="now" />
                </section>
                <Field label="Notes" multiline value={job.Notes} onSave={(v) => save({ Notes: v })} />
                <JobChecklistLine jobKey={job.Key} onOpen={() => setPanel("checklist")} />
              </div>
              <aside className="jc-side">
                <section className="jc-card">
                  <h3 className="jc-h">Plan</h3>
                  <div className="jc3-row">
                    <Field label="Planned for" type="date" value={job.PlannedDate} onSave={(v) => save({ PlannedDate: v, DayOrder: "", StartTime: "" })} />
                    <Field label="Deadline" type="date" value={job.Deadline} onSave={(v) => save({ Deadline: v, DeadlineSource: "Manual" })} />
                  </div>
                  {job.PlannedDate && <TimeField value={job.StartTime as string} onSave={(v) => save({ StartTime: v })} />}
                  {job.SuggestedSlot && !job.PlannedDate && <button type="button" className="btn small" onClick={() => save({ PlannedDate: job.SuggestedSlot, DayOrder: "" })}>Plan for {fmtDate(job.SuggestedSlot, { weekday: true, year: false })} (as last time)</button>}
                  <div className="jc3-row">
                    <Field label="Hours" placeholder={`usually ${fmtHours(jobHours({ ServiceKey: job.ServiceKey }, data.services))}`} type="number" step="0.25" value={job.EstimateHours} onSave={(v) => save({ EstimateHours: num(v) as any })} />
                    <label>
                      Owner
                      <select className="input" value={String(job.Owner || "")} onChange={(e) => save({ Owner: e.target.value })} aria-label="Who owns this job">
                        <option value="">{ownerOf({}, client) ? `${ownerOf({}, client)} (manager)` : "Not set"}</option>
                        {staff.names.map((n) => <option key={n} value={n}>{n}</option>)}
                        {job.Owner && !staff.names.includes(String(job.Owner)) && <option value={String(job.Owner)}>{String(job.Owner)}</option>}
                      </select>
                    </label>
                  </div>
                </section>
                <section className="jc-card jc3-mini">
                  {!isInvoiceJob(job) && open && (job.RecordsReceived
                    ? <p className="jc-line"><span className="jc-h">Records</span><span className="chip green">In {fmtDate(String(job.RecordsReceived), { year: false })}</span><button type="button" className="linkbtn" onClick={() => save({ RecordsReceived: "" })}>Not in after all</button></p>
                    : <p className="jc-line"><span className="jc-h">Records</span><span className="chip amber">Not in{job.RecordsExpected ? `, expected ${fmtDate(String(job.RecordsExpected), { year: false })}` : ""}</span>
                        <button type="button" className="btn small primary" onClick={() => save({ RecordsReceived: today })}><Icon name="check" size={13} />Received today</button>
                        <a className="btn small" href={chaseHref} onClick={onClose}><Icon name="mail" size={13} />Chase</a></p>)}
                  <p className="jc-line"><span className="jc-h">Billing</span>
                    <label className="jc3-fee">£<input className="input" type="number" step="0.01" aria-label="Fee" defaultValue={job.Fee === undefined || job.Fee === null ? "" : String(job.Fee)} key={String(job.Fee ?? "")} placeholder="Fee"
                      onBlur={(e) => { const v = e.target.value.trim(); if (v !== String(job.Fee ?? "")) void save({ Fee: num(v) as any }); }} /></label>
                    {job.FeePeriod ? <span className="muted">{String(job.FeePeriod)}</span> : null}
                    {!open && !isInvoiceJob(job) && <span className="muted">{job.InvoiceNeeded === "yes" ? "Invoice raised" : job.InvoiceNeeded === "no" ? "No invoice needed" : ""}</span>}
                  </p>
                  {open && <HoldSection item={job} deadline={job.Deadline} save={save} what="job" />}
                </section>
              </aside>
            </div>
          </>
        )}
        {!completing && panel === "checklist" && <JobChecklistPage jobKey={job.Key} embedded />}
        {!completing && panel === "time" && (
          <>
            <JobTime job={job} stages={stages} current={current} open={open} />
            <ProgressSection item={job} kind="job" estimate={jobHours(job as never, data.services)} save={save} />
          </>
        )}
        {!completing && panel === "more" && (
          <>
            {open && <PeriodSection job={job} rule={rule} save={save} />}
            <Field label="Note on the planner card" value={job.CardNote as string} placeholder="A short note shown on the planner card" onSave={(v) => save({ CardNote: v })} />
            {job.ChaseLog ? <details><summary>Chasing: {chaseSummary(job)}</summary><pre className="chase-log">{job.ChaseLog as string}</pre></details> : null}
            <DependencyPanel kind="job" id={job.Key as string} />
            {stages.length > 0 && <StageMailSettings job={job} stages={stages} />}
            <CustomValuesEditor kind="job" entityKey={job.Key} clientKey={job.ClientKey} />
          </>
        )}
      </div>
      </div>
      <CommentThread kind="job" entityKey={String(job.Key)} clientKey={String(job.ClientKey || "")} />
    </Drawer>
  );
}

function NewJobPanel({ clientKey, onClose }: { clientKey: string; onClose: () => void }) {
  const { data, create } = useData();
  const afterJob = useTemplatesForNewJob();
  const idx = useIndex();
  const client = idx.clientByKey.get(clientKey);
  const services = data.services.filter((s) => s.Key !== "TASK").sort((a, b) => String(a.Title).localeCompare(String(b.Title)));
  const [service, setService] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [deadline, setDeadline] = useState("");
  const [deadlineTouched, setDeadlineTouched] = useState(false);
  const [planned, setPlanned] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!deadlineTouched && service && periodEnd) setDeadline(deadlineFor(ruleFor(service, data.services), periodEnd));
  }, [service, periodEnd]);

  const submit = async () => {
    if (!service || !periodEnd || !deadline) return setError("Choose the type of work, period end and deadline.");
    setBusy(true);
    try {
      const stages = idx.stagesByService.get(service) || [];
      const newRow: Row = {
        Key: newKey("J"),
        Title: (data.services.find((s) => s.Key === service)?.Title as string) || service,
        ClientKey: clientKey,
        ClientName: client?.Title,
        ServiceKey: service,
        PeriodEnd: periodEnd,
        Deadline: deadline,
        DeadlineSource: deadlineTouched ? "Manual" : "Calculated",
        PlannedDate: planned || planDateFor(ruleFor(service, data.services), deadline, todayIso()) || undefined,
        StageNo: 1,
        StageName: (stages[0]?.Title as string) || "",
        Status: "Open",
        Source: "Added",
      };
      await create("Jobs", newRow);
      await afterJob(newRow);
      onClose();
    } catch {
      setError("Couldn't add the job. Try again.");
      setBusy(false);
    }
  };

  return (
    <Drawer title="Add a job" eyebrow={client?.Title || "Job"} onClose={onClose}>
      <div className="form" style={{ gridTemplateColumns: "1fr" }}>
        <SelectField label="Type of work" value={service} onChange={setService}>
          <option value="">Choose…</option>
          {services.map((s) => <option key={s.Key as string} value={s.Key as string}>{s.Title as string}{idx.servicesOff.has(`${clientKey}|${s.Key}`) ? " (turned off for this client)" : ""}</option>)}
        </SelectField>
        <label>
          Period end
          <input className="input" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
        </label>
        <label>
          Deadline {service && periodEnd && !deadlineTouched ? "(worked out for you; change if needed)" : ""}
          <input className="input" type="date" value={deadline} onChange={(e) => { setDeadline(e.target.value); setDeadlineTouched(true); }} />
        </label>
        <label>
          Planned for (optional)
          <input className="input" type="date" value={planned} onChange={(e) => setPlanned(e.target.value)} />
        </label>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" onClick={submit} disabled={busy}>{busy ? "Adding…" : "Add job"}</button>
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------- on hold

/** Put a job or task on hold (with a reason and a date to look again), or take it off hold. */
function HoldSection({ item, deadline, save, what }: { item: Job | Task; deadline?: string; save: (p: Row) => Promise<void>; what: "job" | "task" }) {
  const today = todayIso();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const [kind, setKind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (patch: Row) => {
    setBusy(true);
    setError(undefined);
    try {
      await save(patch);
      setAsking(false);
      setReason("");
      setUntil("");
      setKind("");
    } catch {
      setError("Couldn't save that. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (isOnHold(item)) {
    const alert = holdAlert(item, deadline, today);
    return (
      <section className={`hold-box${alert ? ` ${alert.level}` : ""}`} aria-label={holdLabel(item)}>
        <div className="stack" style={{ gap: 2 }}>
          <strong>{holdLabel(item)}{item.HeldOn ? ` since ${fmtDate(item.HeldOn as string)}` : ""}</strong>
          {item.HoldReason ? <span>{item.HoldReason as string}</span> : <span className="muted">No reason given</span>}
          <span className="muted" style={{ fontSize: 13 }}>
            {item.HoldKind
              ? (item.HoldUntil ? `Chase on ${fmtDate(item.HoldUntil as string, { weekday: true })}` : "No date to chase")
              : (item.HoldUntil ? `Look again on ${fmtDate(item.HoldUntil as string, { weekday: true })}` : "No date to look again")}
            {alert ? ` · ${alert.text}` : ""}
          </span>
        </div>
        {error && <span className="error-text" role="alert">{error}</span>}
        <div className="row-wrap">
          <button type="button" className="btn small primary" disabled={busy} onClick={() => run(resumePatch(item, today))}>{item.HoldKind ? "Got it, take off" : "Take off hold"}</button>
          <button type="button" className="btn small" disabled={busy} onClick={() => { setReason(String(item.HoldReason || "")); setUntil(String(item.HoldUntil || "")); setKind(String(item.HoldKind || "")); setAsking(true); }}>Change</button>
        </div>
        {asking && (
          <HoldForm reason={reason} until={until} setReason={setReason} setUntil={setUntil} kind={kind} setKind={setKind} busy={busy}
            onCancel={() => setAsking(false)} onSave={() => run({ HoldReason: reason.trim(), HoldUntil: until, HoldKind: kind })} label="Save" />
        )}
      </section>
    );
  }

  if (!asking) {
    return (
      <div className="row-wrap">
        <button type="button" className="btn small" onClick={() => { setKind(WAIT_KINDS[0]); setAsking(true); }}>Waiting on someone…</button>
        <button type="button" className="btn small" onClick={() => { setKind(""); setAsking(true); }}>Put on hold…</button>
      </div>
    );
  }
  return (
    <section className="hold-box" aria-label={kind ? "Waiting on someone" : "Put on hold"}>
      <strong>{kind ? `This ${what} is waiting on someone` : `Put this ${what} on hold`}</strong>
      <span className="muted" style={{ fontSize: 13 }}>
        It stays on the client's record but comes off the plan and out of the alerts. You'll be reminded on the date you pick,
        or if the deadline gets within {HOLD_WARN_DAYS} days.
      </span>
      <HoldForm reason={reason} until={until} setReason={setReason} setUntil={setUntil} kind={kind} setKind={setKind} busy={busy}
        onCancel={() => setAsking(false)} onSave={() => run(holdPatch(reason, until, today, kind))} label={kind ? "Mark as waiting" : "Put on hold"} />
      {error && <span className="error-text" role="alert">{error}</span>}
    </section>
  );
}

function HoldForm(p: {
  reason: string; until: string; setReason: (v: string) => void; setUntil: (v: string) => void;
  kind: string; setKind: (v: string) => void;
  busy: boolean; onCancel: () => void; onSave: () => void; label: string;
}) {
  return (
    <>
      <div className="form" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
        <label>
          Why this is held
          <select className="input" value={p.kind} onChange={(e) => p.setKind(e.target.value)}>
            <option value="">Parked (nothing to wait for)</option>
            {WAIT_KINDS.map((k) => <option key={k} value={k}>Waiting on {k}</option>)}
          </select>
        </label>
        <label>
          {p.kind ? "What for (optional)" : "Why (optional)"}
          <input className="input" value={p.reason} placeholder={p.kind ? "e.g. the year's bank statements" : "e.g. client away until the new year"} onChange={(e) => p.setReason(e.target.value)} />
        </label>
        <label>
          {p.kind ? "Chase on (optional)" : "Look again on (optional)"}
          <input className="input" type="date" value={p.until} onChange={(e) => p.setUntil(e.target.value)} />
        </label>
      </div>
      <div className="form-actions">
        <button type="button" className="btn small" onClick={p.onCancel} disabled={p.busy}>Cancel</button>
        <button type="button" className="btn small primary" onClick={p.onSave} disabled={p.busy}>{p.busy ? "Saving…" : p.label}</button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- business projects

/** A business project: what it's for, when it should be done, and its tasks. */
function ProjectPanel({ projectKey, onClose }: { projectKey?: string; onClose: () => void }) {
  const { data, update, create } = useData();
  const { open } = useEditor();
  const today = todayIso();
  const existing = projectKey ? data.projects.find((p) => p.Key === projectKey) : undefined;
  const [draft, setDraft] = useState<Row>({ Category: "marketing", Status: "Active" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  if (existing) {
    const save = (patch: Row) => update("Projects", existing, { ...patch, Touched: today });
    const mine = tasksOf(existing, data.tasks).filter((t) => t.Status !== "Cancelled");
    const prog = progressOf(existing, data.tasks);
    const attention = projectAttention(existing, data.tasks, today);
    const next = nextAction(existing, data.tasks);
    return (
      <Drawer title={existing.Title as string} eyebrow={`${categoryOf(existing).name} project`} onClose={onClose}>
        {attention && <div className={`hold-box ${attention.level}`}><strong>{attention.text}</strong></div>}
        <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
          <div style={{ gridColumn: "1 / -1" }}><Field label="Project" value={existing.Title as string} onSave={(v) => (v ? save({ Title: v }) : undefined)} /></div>
          <SelectField label="Category" value={(existing.Category as string) || "other"} onChange={(v) => save({ Category: v })}>
            {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </SelectField>
          <SelectField label="Status" value={statusOf(existing)} onChange={(v) => save({ Status: v })}>
            {PROJECT_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </SelectField>
          <div style={{ gridColumn: "1 / -1" }}><Field label="What does done look like?" multiline value={existing.Outcome as string} placeholder="e.g. the new website is live and enquiries are coming in" onSave={(v) => save({ Outcome: v })} /></div>
          <Field label="Target date" type="date" value={existing.TargetDate as string} onSave={(v) => save({ TargetDate: v })} />
          <div />
          <div style={{ gridColumn: "1 / -1" }}><Field label="Notes" multiline value={existing.Notes as string} onSave={(v) => save({ Notes: v })} /></div>
        </div>
        <section className="stack" aria-labelledby="proj-tasks-h">
          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <h3 id="proj-tasks-h" style={{ margin: 0, fontSize: 15 }}>Tasks · {prog.done} of {prog.total} done</h3>
            <button type="button" className="btn small primary" onClick={() => open({ kind: "task", projectKey: existing.Key as string })}>Add a task</button>
          </div>
          {next && <span className="muted" style={{ fontSize: 13 }}>Next: {next.Title as string}{next.PlannedDate ? ` · planned ${fmtDate(next.PlannedDate as string, { weekday: true, year: false })}` : " · not planned yet"}</span>}
          {mine.length ? (
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
              {mine.map((t) => (
                <li key={t.Key as string}>
                  <button type="button" className="task-row" onClick={() => open({ kind: "task", key: t.Key as string })}>
                    <span style={{ fontWeight: 600, textDecoration: isOpen(t) ? "none" : "line-through" }}>{t.Title as string}</span>
                    <span className="muted" style={{ fontSize: 13 }}>
                      {isOpen(t) ? (t.PlannedDate ? `planned ${fmtDate(t.PlannedDate as string, { weekday: true, year: false })}` : "not planned") : `done ${fmtDate(t.CompletedDate as string, { year: false })}`}
                      {t.EstimateHours ? ` · ${fmtHours(Number(t.EstimateHours))}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted" style={{ margin: 0, fontSize: 13 }}>No tasks yet. Add the first step so the project has a next action.</p>}
        </section>
      </Drawer>
    );
  }

  const submit = async () => {
    if (!String(draft.Title || "").trim()) return setError("Give the project a name.");
    setBusy(true);
    try {
      const row = await create("Projects", { ...draft, Title: String(draft.Title).trim(), Key: newKey("B"), Status: "Active", Touched: today });
      open({ kind: "project", key: row.Key as string });
    } catch {
      setError("Couldn't add the project. Try again.");
      setBusy(false);
    }
  };
  return (
    <Drawer title="New business project" eyebrow="Project" onClose={onClose}>
      <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        <label style={{ gridColumn: "1 / -1" }}>Project<input className="input" value={(draft.Title as string) || ""} onChange={(e) => setDraft({ ...draft, Title: e.target.value })} autoFocus placeholder="e.g. Refresh the website" /></label>
        <SelectField label="Category" value={(draft.Category as string) || "other"} onChange={(v) => setDraft({ ...draft, Category: v })}>
          {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </SelectField>
        <label>Target date<input className="input" type="date" value={(draft.TargetDate as string) || ""} onChange={(e) => setDraft({ ...draft, TargetDate: e.target.value })} /></label>
        <label style={{ gridColumn: "1 / -1" }}>What does done look like?<textarea className="input" rows={3} value={(draft.Outcome as string) || ""} onChange={(e) => setDraft({ ...draft, Outcome: e.target.value })} /></label>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" onClick={submit} disabled={busy}>{busy ? "Adding…" : "Add project"}</button>
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------- tasks

export const TASK_TYPES = ["Advisory", "Client work", "Practice", "Admin", "Other"];

function TaskPanel({ taskKey, clientKey, plannedDate, startTime, projectKey, onClose }: { taskKey?: string; clientKey?: string; plannedDate?: string; startTime?: string; projectKey?: string; onClose: () => void }) {
  const { data, update, create, user } = useData();
  const existing = taskKey ? data.tasks.find((t) => t.Key === taskKey) : undefined;
  const editor = useEditor();
  const [draft, setDraft] = useState<Row>({ Type: clientKey ? "Client work" : "Practice", ClientKey: clientKey, PlannedDate: plannedDate, StartTime: startTime, ProjectKey: projectKey });
  const [finishing, setFinishing] = useState(false);
  const [took, setTook] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const clients = data.clients;
  const taskFields = useCustomDefs().some((d) => d.appliesTo === "task");

  if (existing) {
    // a change made here is written to the task's permanent history too (status, owner, follow-up), so watchers hear of it
    const save = async (patch: Row) => {
      await update("Tasks", existing, patch);
      try { for (const e of eventsForChange(existing, patch, { user: user || "", now: new Date().toISOString(), key: () => newKey("E") })) await create("TaskEvents", taskEventRow(e)); } catch { /* the history is best effort */ }
    };
    const where = existing.ClientKey ? String(clients.find((c) => c.Key === existing.ClientKey)?.Title || "Client") : String(existing.Category || existing.Type || "");
    const crumb = <span className="tp-crumb">{where && <><span>{where}</span><Icon name="right" size={11} /></>}<span>Task</span></span>;
    return (
      <Drawer title={String(existing.Title || "")} eyebrow={crumb} onClose={onClose} half className="tp-drawer"
        rename={(v) => void save({ Title: v, Version: (Number(existing.Version) || 0) + 1, Updated: new Date().toISOString() })}>
        <TaskSheet task={existing} onFinish={() => setFinishing(true)}
          hasChecklist={readSubtasks(existing.Subtasks as string).length > 0}
          checklist={<SubtaskList value={existing.Subtasks as string} onChange={(v) => save({ Subtasks: v })} onAllDone={isOpen(existing) ? () => setFinishing(true) : undefined} />}
          fields={taskFields ? <CustomValuesEditor kind="task" entityKey={String(existing.Key)} clientKey={String(existing.ClientKey || "")} /> : undefined}
          more={<>
            {isOpen(existing) && <HoldSection item={existing} deadline={existing.DueDate} save={save} what="task" />}
            <ProgressSection item={existing} kind="task" estimate={Number(existing.EstimateHours) || 1} save={save} />
            <TaskFields value={existing} clients={clients} projects={data.projects} onChange={(patch) => save(patch)} live slim />
            <TaskDetails task={existing} slim />
          </>} />
        {isOpen(existing) && finishing ? (
          <section className="stack complete-box" aria-label="Finish this task">
            <h3 style={{ margin: 0, fontSize: 15 }}>Finish this task</h3>
            <TimePicker value={took} onChange={setTook} estimate={Number(existing.EstimateHours) || undefined} label="How long did it take? (optional; you can add it later)" />
            {error && <p className="error-text" role="alert">{error}</p>}
            <div className="form-actions">
              <button type="button" className="btn" disabled={busy} onClick={() => { setFinishing(false); setError(undefined); }}>Cancel</button>
              <button type="button" className="btn primary" disabled={busy} onClick={async () => {
                const hours = took.trim() ? parseDuration(took) : undefined;
                if (took.trim() && hours === undefined) return setError("I couldn't read that time. Try 1.5, 1h30 or 90m, or leave it blank.");
                setBusy(true);
                try {
                  await save({ Status: "Done", CompletedDate: todayIso(), ...(hours !== undefined ? timePatch(hours) : {}) });
                  onClose();
                } catch {
                  setError("Couldn't save that. Try again.");
                  setBusy(false);
                }
              }}>{busy ? "Saving…" : "Finish"}</button>
            </div>
          </section>
        ) : isOpen(existing) ? (
          <div className="form-actions" style={{ justifyContent: "space-between" }}>
            <button type="button" className="btn" onClick={() => save({ Status: "Cancelled" }).then(onClose)}>Cancel task</button>
            <button type="button" className="btn primary" onClick={() => setFinishing(true)}>Mark done…</button>
          </div>
        ) : (
          <div className="form-actions">
            <span className="chip green">{existing.Status}</span>
            <button type="button" className="btn" onClick={() => save({ Status: "Open", CompletedDate: "" })}>Reopen</button>
          </div>
        )}
        <TaskPeople task={existing} save={save} />
        <TaskFiles task={existing} save={save} />
        <TaskTools task={existing} save={save} onClose={onClose} onOpen={(key) => window.setTimeout(() => editor.open({ kind: "task", key }), 0)} />
        <CommentThread kind="task" entityKey={String(existing.Key)} clientKey={String(existing.ClientKey || "")} />
      </Drawer>
    );
  }

  const submit = async () => {
    if (!String(draft.Title || "").trim()) return setError("Give the task a name.");
    setBusy(true);
    try {
      await create("Tasks", { ...draft, Title: String(draft.Title).trim(), Key: newKey("T"), Status: "Open" });
      onClose();
    } catch {
      setError("Couldn't add the task. Try again.");
      setBusy(false);
    }
  };
  return (
    <Drawer title="New task" eyebrow="Task" onClose={onClose}>
      <TaskFields value={draft} clients={clients} projects={data.projects} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} />
      <SubtaskList value={draft.Subtasks as string} onChange={(v) => setDraft((d) => ({ ...d, Subtasks: v }))} />
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" onClick={submit} disabled={busy}>{busy ? "Adding…" : "Add task"}</button>
      </div>
    </Drawer>
  );
}

function TaskFields({ value, clients, projects, onChange, live, slim }: { value: Row; clients: Row[]; projects: Row[]; onChange: (p: Row) => void; live?: boolean; slim?: boolean }) {
  const num = (v: string) => (v === "" ? "" : Number(v)) as any;
  // a task can belong to a business project (work on the practice, not for a client); finished projects drop off the list unless it's this task's
  const choices = sortProjects(projects).filter((p) => statusOf(p) !== "Done" || p.Key === value.ProjectKey);
  const projectField = (
    <SelectField label="Business project" value={(value.ProjectKey as string) || ""} onChange={(v) => onChange({ ProjectKey: v })}>
      <option value="">None (not a business project)</option>
      {choices.map((p) => <option key={p.Key as string} value={p.Key as string}>{p.Title as string}</option>)}
    </SelectField>
  );
  if (live) {
    return (
      <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        {!slim && <div style={{ gridColumn: "1 / -1" }}><Field label="Task" value={value.Title as string} onSave={(v) => { if (v) onChange({ Title: v }); }} /></div>}
        <SelectField label="Type" value={(value.Type as string) || ""} onChange={(v) => onChange({ Type: v })}>
          {TASK_TYPES.map((t) => <option key={t}>{t}</option>)}
        </SelectField>
        {!slim && <SelectField label="Client" value={(value.ClientKey as string) || ""} onChange={(v) => onChange({ ClientKey: v })}>
          <option value="">None</option>
          {clients.map((c) => <option key={c.Key as string} value={c.Key as string}>{c.Title as string}</option>)}
        </SelectField>}
        {projects.length > 0 && <div style={{ gridColumn: "1 / -1" }}>{projectField}</div>}
        {!slim && <Field label="Planned for" type="date" value={value.PlannedDate as string} onSave={(v) => onChange({ PlannedDate: v, DayOrder: "", StartTime: "" })} />}
        <TimeField value={value.StartTime as string} disabled={!value.PlannedDate} onSave={(v) => onChange({ StartTime: v })} />
        {!slim && <Field label="Due" type="date" value={value.DueDate as string} onSave={(v) => onChange({ DueDate: v })} />}
        <Field label="Hours" type="number" step="0.25" value={value.EstimateHours as number} onSave={(v) => onChange({ EstimateHours: num(v) })} />
        <div style={{ gridColumn: "1 / -1" }}>
          <Field label="Note on card" value={value.CardNote as string} placeholder="A short note shown on the planner card" onSave={(v) => onChange({ CardNote: v })} />
        </div>
        {!slim && <div style={{ gridColumn: "1 / -1" }}><Field label="Notes" multiline value={value.Notes as string} onSave={(v) => onChange({ Notes: v })} /></div>}
      </div>
    );
  }
  const set = (k: string) => (e: any) => onChange({ [k]: e.target.value });
  return (
    <div className="form" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
      <label style={{ gridColumn: "1 / -1" }}>Task<input className="input" value={(value.Title as string) || ""} onChange={set("Title")} autoFocus /></label>
      <SelectField label="Type" value={(value.Type as string) || ""} onChange={(v) => onChange({ Type: v })}>
        {TASK_TYPES.map((t) => <option key={t}>{t}</option>)}
      </SelectField>
      <SelectField label="Client" value={(value.ClientKey as string) || ""} onChange={(v) => onChange({ ClientKey: v })}>
        <option value="">None</option>
        {clients.map((c) => <option key={c.Key as string} value={c.Key as string}>{c.Title as string}</option>)}
      </SelectField>
      {projects.length > 0 && <div style={{ gridColumn: "1 / -1" }}>{projectField}</div>}
      <label>Planned for<input className="input" type="date" value={(value.PlannedDate as string) || ""} onChange={set("PlannedDate")} /></label>
      <label>Start time (optional)<input className="input" type="time" step="900" value={(value.StartTime as string) || ""} onChange={set("StartTime")} /></label>
      <label>Due<input className="input" type="date" value={(value.DueDate as string) || ""} onChange={set("DueDate")} /></label>
      <label>Hours<input className="input" type="number" step="0.25" value={(value.EstimateHours as any) ?? ""} onChange={(e) => onChange({ EstimateHours: e.target.value === "" ? undefined : Number(e.target.value) })} /></label>
      <label style={{ gridColumn: "1 / -1" }}>Note on card<input className="input" placeholder="A short note shown on the planner card" value={(value.CardNote as string) || ""} onChange={set("CardNote")} /></label>
      <label style={{ gridColumn: "1 / -1" }}>Notes<textarea className="input" rows={3} value={(value.Notes as string) || ""} onChange={set("Notes")} /></label>
    </div>
  );
}

/** An optional start time on the planned day; blank means "wherever it fits". */
function TimeField({ value, onSave, disabled }: { value?: string; onSave: (v: string) => Promise<void> | void; disabled?: boolean }) {
  return (
    <label>
      Start time (optional)
      <span className="row-wrap" style={{ gap: 6, flexWrap: "nowrap" }}>
        <input className="input" type="time" step="900" value={value || ""} disabled={disabled} onChange={(e) => onSave(e.target.value)} />
        {value && <button type="button" className="btn small" onClick={() => onSave("")} title="Back to wherever it fits in the day">Clear</button>}
      </span>
    </label>
  );
}

/** A checklist of subtasks: tick them off, rename, re-order, remove, add. */
function SubtaskList({ value, onChange, onAllDone }: { value?: string; onChange: (json: string) => Promise<void> | void; onAllDone?: () => void }) {
  const [list, setList] = useState<Subtask[]>(() => readSubtasks(value));
  const [adding, setAdding] = useState("");
  const [err, setErr] = useState<string>();
  const addRef = useRef<HTMLInputElement>(null);
  const editing = useRef(false);
  // follow saved changes (e.g. from another device), unless a name is being typed
  useEffect(() => {
    if (!editing.current) setList(readSubtasks(value));
  }, [value]);
  const commit = async (next: Subtask[]) => {
    setList(next);
    const json = writeSubtasks(next);
    if (json === writeSubtasks(readSubtasks(value))) return;
    try {
      setErr(undefined);
      await onChange(json);
    } catch {
      setErr("Couldn't save. Try again.");
    }
  };
  const add = () => {
    const text = adding.trim();
    if (!text) return;
    setAdding("");
    void commit([...list, { id: newKey("S"), text, done: false }]);
    requestAnimationFrame(() => addRef.current?.focus());
  };
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    void commit(next);
  };
  const p = progress(list);
  return (
    <section className="stack subtasks" aria-labelledby="sub-h" style={{ gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <h3 id="sub-h" style={{ margin: 0, fontSize: 15 }}>Subtasks</h3>
        {p.total > 0 && <span className="muted" style={{ fontSize: 13 }}>{p.done} of {p.total} done</span>}
      </div>
      {p.total > 0 && <div className="subbar" aria-hidden="true"><span style={{ width: `${(p.done / p.total) * 100}%` }} /></div>}
      {list.length > 0 && (
        <ul className="subtask-list">
          {list.map((st, i) => (
            <li key={st.id} className={st.done ? "done" : undefined}>
              <input type="checkbox" checked={st.done} aria-label={`Done: ${st.text}`} onChange={(e) => void commit(list.map((x) => (x.id === st.id ? { ...x, done: e.target.checked } : x)))} />
              <input
                className="subtask-text"
                value={st.text}
                aria-label={`Subtask ${i + 1}`}
                onFocus={() => (editing.current = true)}
                onChange={(e) => setList(list.map((x) => (x.id === st.id ? { ...x, text: e.target.value } : x)))}
                onBlur={() => { editing.current = false; void commit(list); }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
              <span className="subtask-tools">
                <button type="button" className="iconbtn small" aria-label={`Move ${st.text} up`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={13} /></button>
                <button type="button" className="iconbtn small" aria-label={`Move ${st.text} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={13} /></button>
                <button type="button" className="iconbtn small" aria-label={`Remove ${st.text}`} onClick={() => void commit(list.filter((x) => x.id !== st.id))}><Icon name="close" size={13} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="row-wrap" style={{ gap: 6, flexWrap: "nowrap" }}>
        <input ref={addRef} className="input" placeholder="Add a subtask and press Enter" value={adding} aria-label="New subtask"
          onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button type="button" className="btn" onClick={add} disabled={!adding.trim()}>Add</button>
      </div>
      {err && <span className="error-text">{err}</span>}
      {onAllDone && p.total > 0 && p.done === p.total && (
        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
          <span style={{ fontSize: 13, color: "var(--green)", fontWeight: 600 }}>All subtasks done.</span>
          <button type="button" className="btn small primary" onClick={onAllDone}>Mark the task done</button>
        </div>
      )}
    </section>
  );
}

export function taskAsJob(t: Task): Job {
  return { ...t, ClientKey: t.ClientKey || "", Deadline: t.DueDate, ServiceKey: "TASK" } as Job;
}

export const listFor = (kind: "job" | "task"): ListKey => (kind === "job" ? "Jobs" : "Tasks");
export { jobState };


/** Change the period a job is for (for example a management accounts month). The deadline is left alone unless asked. */
function PeriodSection({ job, rule, save }: { job: Job; rule: ReturnType<typeof ruleFor>; save: (patch: Row) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [end, setEnd] = useState(job.PeriodEnd || "");
  const [recalc, setRecalc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const change = changePeriod(rule, job, end, recalc);
  if (!open) return <div><button type="button" className="linkbtn" onClick={() => { setEnd(job.PeriodEnd || ""); setOpen(true); }}>{job.PeriodEnd ? "Change the period" : "Set the period"}</button></div>;
  return (
    <section className="stack" aria-label="Period" style={{ gap: 8 }}>
      <label>
        Period ends
        <input className="input" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
      </label>
      <label className="row-wrap" style={{ gap: 6 }}>
        <input type="checkbox" checked={recalc} onChange={(e) => setRecalc(e.target.checked)} />
        Also work out the deadline again ({describeRule(rule).toLowerCase()}){change?.Deadline ? `: ${fmtDate(change.Deadline)}` : ""}
      </label>
      {!recalc && job.Deadline && <p className="muted" style={{ margin: 0, fontSize: 13 }}>The deadline stays {fmtDate(job.Deadline)}.</p>}
      {job.DeadlineSource === "Companies House" && <p className="muted" style={{ margin: 0, fontSize: 13 }}>This job's dates come from Companies House, so the next refresh may suggest putting them back.</p>}
      {err && <p role="alert" style={{ margin: 0, color: "var(--red-ink)" }}>{err}</p>}
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
        <button type="button" className="btn primary" disabled={!change || busy} onClick={async () => { if (!change) return; setBusy(true); setErr(undefined); try { await save(change); setOpen(false); } catch { setErr("That didn't save. Try again."); } finally { setBusy(false); } }}>Save period</button>
      </div>
    </section>
  );
}
