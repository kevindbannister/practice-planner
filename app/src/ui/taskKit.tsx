// Shared pieces for task lists: the quick add box, bulk paste with review, the compact row, and the undo bar. Used by the Inbox and a client's Tasks tab.
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtDate, todayIso } from "../lib/domain";
import { newKey } from "../lib/planning";
import { Row } from "../lib/schema";
import { Capture, WorkTask, bulkCaptureKeys, isFinished, newTaskRow, notYetCreated, splitBulk, statusLabel } from "../lib/work/model";
import type { GroupPrefill } from "../lib/work/taskPage";
import { Change, Spec, bulkChange, changeTask, complete, reopen, undoChange } from "../lib/work/tasks";
import { spawnNext } from "../lib/work/recurrence";
import { eventsForChange, taskEventRow } from "../lib/work/clientActions";
import { cleanTranscript } from "../lib/work/capture";
import { useData } from "./data";
import { Icon } from "./bits";
import { changeFocus } from "./focusStore";
import { WhoSearch } from "./WhoSearch";
import { whoOfValue } from "../lib/work/categories";
import { ReadinessChip } from "./DependencyPanel";
import { useEditor } from "./Editors";
import { useCustomStatuses } from "./TaskFiles";

const say = (e: unknown) => (e instanceof Error && e.message ? e.message : "That didn't save. Try again.");
type Applied = { changes: { key: string; patch: Row; before: Row }[]; label: string };

/** Saving task changes with an undo. Every change goes through lib/work/tasks, so a task that changed since the screen loaded is refused, not overwritten. */
export function useTaskChanges() {
  const { data, updateMany, user, create } = useData();
  const rows = data.tasks as Row[];
  const [undo, setUndo] = useState<Applied>();
  const [error, setError] = useState<string>();
  const timer = useRef(0);
  const ctx = () => ({ user: user || "", now: new Date().toISOString() });
  const save = async (changes: Extract<Change, { patch: Row }>[], label: string, skipped: { key: string; error: string }[] = []) => {
    setError(skipped.length ? `${skipped.length} not changed: ${skipped[0].error}` : undefined);
    if (!changes.length) return;
    try {
      await updateMany("Tasks", changes.map((c) => ({ row: rows.find((r) => r.Key === c.key)!, patch: c.patch })));
      // the permanent history (status, owner, follow-up), so watchers hear of it; a history that fails to save doesn't undo the change
      try { for (const c of changes) { const row = rows.find((r) => r.Key === c.key)!; for (const e of eventsForChange(row, c.patch, { user: user || "", now: new Date().toISOString(), key: () => newKey("E") })) await create("TaskEvents", taskEventRow(e)); } } catch { /* history is best effort here */ }
      // finishing one occurrence of a repeating task makes the next (only that one; the capture key stops a repeat)
      const made: Row[] = [];
      for (const c of changes) {
        const row = rows.find((r) => r.Key === c.key)!; if (c.patch.Status !== "Done" || !row.RecurrenceRule) continue;
        const n = spawnNext({ ...row, ...c.patch }, [...rows, ...made], { now: new Date().toISOString(), today: todayIso(), key: () => newKey("T") });
        if (n.row) { made.push(n.row); try { await create("Tasks", n.row); } catch { /* the next occurrence can be made again by completing it again; the capture key prevents duplicates */ } }
      }
      setUndo({ changes: changes.map(({ key, patch, before }) => ({ key, patch, before })), label });
      window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setUndo(undefined), 12000);
    } catch (e) { setError(say(e)); }
  };
  return {
    rows, undo, error, setError, ctx,
    apply: (keys: string[], spec: Spec, label: string, force = false) => { const b = bulkChange(rows, keys, spec, ctx(), { force }); return save(b.changes, label, b.skipped); },
    one: (key: string, spec: Spec, label: string, force = false) => { const c = changeTask(rows, key, spec, ctx(), { force }); return "error" in c && c.error ? setError(c.error) : save([c as Extract<Change, { patch: Row }>], label); },
    /** finish a task by its key (a notification's "Done"), with the usual undo */
    done: (key: string) => { const c = complete(rows, key, ctx()); return "error" in c && c.error ? setError(c.error) : save([c as Extract<Change, { patch: Row }>], "Completed"); },
    toggle: (t: WorkTask) => { const c = t.status === "Done" || t.status === "Complete" ? reopen(rows, t.key, ctx()) : complete(rows, t.key, ctx()); return "error" in c && c.error ? setError(c.error) : save([c as Extract<Change, { patch: Row }>], t.status === "Done" ? "Reopened" : "Completed"); },
    undoNow: async () => {
      if (!undo) return;
      const back = undo.changes.map((c) => undoChange(rows, c, ctx()));
      const ok = back.filter((b) => b.patch).map((b) => ({ row: rows.find((r) => r.Key === b.key)!, patch: b.patch! }));
      const bad = back.find((b) => b.error);
      try { if (ok.length) await updateMany("Tasks", ok); setUndo(undefined); setError(bad ? `${back.filter((b) => b.error).length} not put back: ${bad.error}` : undefined); } catch (e) { setError(say(e)); }
    },
    dismissUndo: () => setUndo(undefined),
  };
}

export function UndoBar({ undo, error, onUndo, onClose }: { undo?: Applied; error?: string; onUndo: () => void; onClose: () => void }) {
  if (!undo && !error) return null;
  return (
    <div role="status" className="row-wrap" style={{ gap: 10, alignItems: "center" }}>
      {error && <span role="alert" style={{ color: "var(--red-ink)" }}>{error}</span>}
      {undo && <><span>{undo.label} ({undo.changes.length}).</span><button type="button" className="btn small" onClick={onUndo}>Undo</button><button type="button" className="linkbtn" onClick={onClose}>Dismiss</button></>}
    </div>
  );
}

type Speech = { start(): void; stop(): void; abort?(): void; lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: ((e?: { error?: string }) => void) | null };
const speechCtor = (): (new () => Speech) | undefined => { if (typeof window === "undefined") return undefined; const w = window as unknown as { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech }; return w.SpeechRecognition || w.webkitSpeechRecognition; };

/**
 * One line to add a task. Only the title is needed. Enter saves; the box stays focused for the next one. With `voice`, a Speak
 * button uses the browser's own speech recognition (Chrome, Edge, Safari): what you say lands in the box for you to check, and
 * nothing is saved until you press Enter. Nothing is sent to the planner's server.
 */
export function QuickAdd({ context, placeholder = "Add a task and press Enter", voice = false }: { context: Omit<Capture, "title">; placeholder?: string; voice?: boolean }) {
  const { create, data, user } = useData();
  const [title, setTitle] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState<string>();
  const [listening, setListening] = useState(false);
  const ref = useRef<HTMLInputElement>(null); const attempt = useRef(newKey("Q")); // same key until it saves, so a retry after a failure can't make two
  const rec = useRef<Speech | undefined>(undefined);
  const Voice = voice ? speechCtor() : undefined;
  useEffect(() => () => { try { rec.current?.abort?.(); } catch { /* already stopped */ } }, []); // let go of the microphone on leaving
  const speak = () => {
    if (!Voice) return;
    if (listening) { try { rec.current?.stop(); } catch { /* already stopped */ } return; }
    const r = new Voice(); rec.current = r; r.lang = "en-GB"; r.interimResults = false;
    r.onresult = (e) => { const t = cleanTranscript(Array.from(e.results).map((x) => x[0].transcript).join(" ")); if (t) setTitle((cur) => (cur.trim() ? `${cur.trim()} ${t.toLowerCase()}` : t)); ref.current?.focus(); };
    r.onend = () => setListening(false);
    r.onerror = (e) => { setListening(false); if (e?.error === "not-allowed" || e?.error === "service-not-allowed") setError("The microphone isn't allowed for this site. Allow it in your browser's site settings to speak."); };
    setError(undefined); setListening(true);
    try { r.start(); } catch { setListening(false); }
  };
  const submit = async () => {
    if (busy || !title.trim()) return;
    const key = newKey("T");
    const { row, error: err } = newTaskRow({ ...context, title, captureKey: attempt.current }, { user: user || "", now: new Date().toISOString(), key });
    if (err || !row) return setError(err);
    if ((data.tasks as Row[]).some((t) => t.CaptureKey === attempt.current)) { setTitle(""); attempt.current = newKey("Q"); return; }
    setBusy(true); setError(undefined);
    try { await create("Tasks", row); setTitle(""); attempt.current = newKey("Q"); ref.current?.focus(); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  };
  const box = <input ref={ref} className="input" aria-label="New task title" placeholder={placeholder} value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } }} style={{ minHeight: 44, flex: "1 1 auto", minWidth: 0 }} />;
  return (
    <div className="stack" style={{ gap: 4 }}>
      {Voice ? (
        <div className="qa-voice">
          {box}
          <button type="button" className={`btn qa-mic${listening ? " on" : ""}`} aria-pressed={listening} aria-label={listening ? "Listening. Press to stop" : "Speak instead of typing"} title={listening ? "Listening… press to stop" : "Speak instead of typing"} onClick={speak}>
            <span aria-hidden="true">🎤</span> {listening ? "Listening…" : "Speak"}
          </button>
        </div>
      ) : box}
      {listening && <span role="status" className="muted" style={{ fontSize: 13 }}>Listening… say your thought, then check it and press Enter.</span>}
      {error && <span role="alert" style={{ color: "var(--red-ink)", fontSize: 13 }}>{error}</span>}
    </div>
  );
}

/** "+ Add task" at the foot of a list group or board column. The task starts in that group (its client, job, status, priority or due
 *  date). If the group doesn't say which client, the client is asked for. The box stays open after Enter, to add several in a row. */
export function AddToGroup({ prefill, where, opener = 0 }: { prefill: GroupPrefill; where: string; opener?: number }) {
  const { create, data, user } = useData();
  const [open, setOpen] = useState(false), [title, setTitle] = useState(""), [who, setWho] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  useEffect(() => { if (opener) { setOpen(true); setError(undefined); } }, [opener]); // the + by the group's name
  const ref = useRef<HTMLInputElement>(null); const attempt = useRef(newKey("Q"));
  const fixed = !!(prefill.clientKey || prefill.category);
  const w = fixed ? { clientKey: prefill.clientKey, category: prefill.category } : whoOfValue(who);
  if (!open) return <button type="button" className="tk-addrow" aria-label={`Add a task to ${where}`} onClick={() => { setOpen(true); setError(undefined); }}><Icon name="plus" size={14} /> Add task</button>;
  const submit = async () => {
    if (busy || !title.trim()) return;
    if (!w.clientKey && !w.category) { setError("Choose the client or category first."); return; }
    const { row, error: err } = newTaskRow({ title, clientKey: w.clientKey, category: w.category, jobKey: prefill.jobKey, due: prefill.due, captureKey: attempt.current }, { user: user || "", now: new Date().toISOString(), key: newKey("T") });
    if (err || !row) return setError(err);
    if (prefill.status && !isFinished(prefill.status)) row.Status = prefill.status;
    if (prefill.priority) row.Priority = prefill.priority;
    if ((data.tasks as Row[]).some((t) => t.CaptureKey === attempt.current)) { setTitle(""); attempt.current = newKey("Q"); return; }
    setBusy(true); setError(undefined);
    try { await create("Tasks", row); if (prefill.focus) { const e = prefill.focus.energy; changeFocus((p) => ({ ...p, updated: new Date().toISOString(), energyByItem: { ...p.energyByItem, [String(row.Key)]: e } })); } setTitle(""); attempt.current = newKey("Q"); ref.current?.focus(); } catch (e) { setError(say(e)); } finally { setBusy(false); }
  };
  const close = () => { setOpen(false); setTitle(""); setError(undefined); };
  return (
    <form className="tk-addform" onSubmit={(e) => { e.preventDefault(); void submit(); }} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
      {!fixed && <WhoSearch label={`Client for the new task in ${where}`} value={who} onChange={(v) => { setWho(v); if (v) ref.current?.focus(); }} autoFocus />}
      <input ref={ref} className="input" aria-label={`New task in ${where}`} placeholder="Task name, then Enter" value={title} disabled={busy} autoFocus={fixed} onChange={(e) => setTitle(e.target.value)} />
      <div className="tk-addbtns">
        <button type="submit" className="btn small primary" disabled={busy || !title.trim()}>Add</button>
        <button type="button" className="btn small" onClick={close}>Done</button>
      </div>
      {error && <span role="alert" className="tk-adderr">{error}</span>}
    </form>
  );
}

/** Paste several lines, check them, then create them. A retry after a failure only creates the ones that are missing. */
export function BulkAdd({ context }: { context: Omit<Capture, "title"> }) {
  const { createMany, data, user } = useData();
  const [text, setText] = useState(""); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string>(); const [drop, setDrop] = useState<Set<number>>(new Set());
  const batch = useRef(newKey("B"));
  const titles = useMemo(() => splitBulk(text), [text]);
  const keep = titles.map((t, i) => ({ t, i })).filter((x) => !drop.has(x.i));
  const create = async () => {
    if (busy || !keep.length) return;
    const keys = bulkCaptureKeys(batch.current, keep.map((x) => x.t));
    const todo = notYetCreated(keys, (data.tasks as Row[]).map((r) => String(r.CaptureKey || "")));
    const now = new Date().toISOString();
    const rows = todo.flatMap((i) => { const r = newTaskRow({ ...context, title: keep[i].t, captureKey: keys[i] }, { user: user || "", now, key: newKey("T") }).row; return r ? [r] : []; });
    setBusy(true); setMsg(undefined);
    try { if (rows.length) await createMany("Tasks", rows); setMsg(`${rows.length} task${rows.length === 1 ? "" : "s"} added${keep.length - rows.length ? `, ${keep.length - rows.length} already there` : ""}.`); setText(""); setDrop(new Set()); batch.current = newKey("B"); }
    catch (e) { setMsg(`${say(e)} Press Add again: tasks already saved won't be repeated.`); } finally { setBusy(false); }
  };
  return (
    <details className="card pad">
      <summary>Add several tasks at once</summary>
      <div className="stack" style={{ marginTop: 8 }}>
        <textarea className="input" rows={5} aria-label="One task per line" placeholder={"One task per line.\nCall director about stock\nRequest bank statements"} value={text} onChange={(e) => { setText(e.target.value); setDrop(new Set()); }} />
        {keep.length > 0 && <ul className="plain" aria-label="Tasks to be added">{titles.map((t, i) => <li key={i} className="row-wrap" style={{ gap: 8, opacity: drop.has(i) ? 0.4 : 1 }}><input type="checkbox" aria-label={`Include ${t}`} checked={!drop.has(i)} onChange={() => setDrop((d) => { const n = new Set(d); if (n.has(i)) n.delete(i); else n.add(i); return n; })} /> {t}</li>)}</ul>}
        <div className="row-wrap"><button type="button" className="btn primary" disabled={busy || !keep.length} onClick={() => void create()}>Add {keep.length || ""} task{keep.length === 1 ? "" : "s"}</button>{msg && <span role="status">{msg}</span>}</div>
      </div>
    </details>
  );
}

/** One compact line: tick, title, then status, due date and priority. Small enough to scan ten at a time. */
/** How a task's status looks: an empty dashed ring to do, half full in progress, amber waiting, a green tick done. */
export type StatusTone = "todo" | "doing" | "wait" | "hold" | "done" | "off";
export function statusTone(t: Pick<WorkTask, "status" | "ownerType" | "blockedReason">): StatusTone {
  if (t.status === "Done" || t.status === "Complete") return "done";
  if (t.status === "Cancelled") return "off";
  if (t.status === "On hold" || t.blockedReason) return "hold";
  if (t.status === "In progress") return "doing";
  if (t.ownerType !== "user" || ["Requested", "Submitted", "Under review", "Needs more"].includes(t.status)) return "wait";
  return "todo";
}
export function StatusRing({ tone, size = 18 }: { tone: StatusTone; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" className={`st-ring st-${tone}`}>
      {tone === "done" ? <><circle cx="9" cy="9" r="8" fill="currentColor" /><path d="M5.3 9.2l2.4 2.3 5-5" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" /></>
        : tone === "off" ? <><circle cx="9" cy="9" r="7.2" stroke="currentColor" strokeWidth="1.6" fill="none" /><path d="M6.3 6.3l5.4 5.4M11.7 6.3l-5.4 5.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></>
        : <><circle cx="9" cy="9" r="7.2" stroke="currentColor" strokeWidth="1.6" fill="none" strokeDasharray={tone === "todo" ? "2.6 2.2" : undefined} />
          {tone === "doing" && <path d="M9 3.6a5.4 5.4 0 0 1 0 10.8z" fill="currentColor" />}
          {(tone === "wait" || tone === "hold") && <circle cx="9" cy="9" r="3" fill="currentColor" />}</>}
    </svg>
  );
}
const PRI_LABEL: Record<string, string> = { high: "High", medium: "Medium", low: "Low", "": "" };

/** One task in a list, laid out in columns: status, name (with its description and subtask counts), due date, priority.
 *  The status ring completes or reopens it; the date and priority are changed in place; the name opens the task. */
export function TaskLine({ t, selected, onSelect, onToggle, onPriority, onDue, subline, childCount }: { t: WorkTask; selected?: boolean; onSelect?: (on: boolean) => void; onToggle: () => void; onPriority: (p: WorkTask["priority"]) => void; onDue: (d: string) => void; subline?: string; childCount?: { done: number; total: number } }) {
  const { open } = useEditor(); const today = todayIso();
  const tone = statusTone(t), done = tone === "done", off = tone === "off";
  const customs = useCustomStatuses();
  const own = t.customStatus && customs.some((c) => c.name === t.customStatus && c.means === t.status) ? t.customStatus : "";
  const overdue = !done && !off && !!t.dueDate && t.dueDate < today;
  const soon = !done && !off && !!t.dueDate && !overdue && t.dueDate <= today;
  return (
    <li className={`tl-row${done || off ? " is-done" : ""}${t.parentKey ? " is-sub" : ""}${selected ? " is-sel" : ""}`}>
      <span className="tl-selslot">{onSelect && <input type="checkbox" className="tl-sel" aria-label={`Select ${t.title}`} checked={!!selected} onChange={(e) => onSelect(e.target.checked)} />}</span>
      <button type="button" role="checkbox" aria-checked={done} className={`tl-status st-${tone}`} aria-label={`${done ? "Reopen" : "Complete"} ${t.title}`} title={`${statusLabel(t.status)}: click to ${done ? "reopen" : "complete"}`} onClick={onToggle}><StatusRing tone={tone} /></button>
      <div className="tl-name">
        <div className="tl-line">
          <button type="button" className="tl-title" onClick={() => open({ kind: "task", key: t.key })}>{t.title}</button>
          {t.description && <span className="tl-ico" title="Has a description" aria-label="Has a description" role="img"><Icon name="menu" size={14} /></span>}
          {childCount && childCount.total > 0 && <span className="tl-subs" title={`${childCount.done} of ${childCount.total} smaller tasks done`}><Icon name="branch" size={13} /> {childCount.done}/{childCount.total}</span>}
          {own && !done && !off ? <span className="chip blue tl-chip">{own}</span> : t.status !== "Open" && !done && !off && <span className="chip tl-chip">{statusLabel(t.status)}</span>}
          {t.ownerType !== "user" && <span className="chip tl-chip">{t.responsible || "Client"}</span>}
          {t.blockedReason && <span className="chip red tl-chip" title={t.blockedReason}>Blocked</span>}
          {!t.blockedReason && <ReadinessChip kind="task" id={t.key} />}
        </div>
        {subline && <span className="tl-subline">{subline}{t.dueDate && overdue ? ` · was due ${fmtDate(t.dueDate, { year: false })}` : ""}</span>}
      </div>
      <label className={`tl-due${t.dueDate ? " set" : ""}${overdue ? " late" : soon ? " today" : ""}`} title={t.dueDate ? `Due ${fmtDate(t.dueDate)}` : "Set a due date"}>
        <span className="tl-show" aria-hidden="true">{t.dueDate ? (t.dueDate === today ? "Today" : fmtDate(t.dueDate, { year: false })) : <Icon name="cal31" size={16} />}</span>
        <input type="date" aria-label={`Due date of ${t.title}`} value={t.dueDate} onChange={(e) => onDue(e.target.value)} onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* the field still takes typing */ } }} />
      </label>
      <label className={`tl-pri p-${t.priority || "none"}`} title={t.priority ? `${PRI_LABEL[t.priority]} priority` : "Set a priority"}>
        <span className="tl-show" aria-hidden="true"><Icon name="flag" size={15} />{t.priority && <span>{PRI_LABEL[t.priority]}</span>}</span>
        <select aria-label={`Priority of ${t.title}`} value={t.priority} onChange={(e) => onPriority(e.target.value as WorkTask["priority"])}><option value="">No priority</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
      </label>
    </li>
  );
}

/** The column names above a list of task lines. */
export function TaskLineHead() {
  return <div className="tl-head" aria-hidden="true"><span /><span /><span>Name</span><span>Due date</span><span>Priority</span></div>;
}

