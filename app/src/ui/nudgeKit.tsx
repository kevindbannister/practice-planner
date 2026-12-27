// Notifications you can answer (lib/nudges.ts): the "For you" list in the bell with its buttons, the runner that carries out a button
// pressed on a pop-up, "Remind me" on a job, and each person's choice of types.
import { useEffect, useMemo, useState } from "react";
import { Row } from "../lib/schema";
import { todayIso } from "../lib/domain";
import {
  Button, DEFAULT_NUDGE_PREFS, NUDGE_TYPES, Nudge, NudgePrefs, Reminder, answer, buildNudges, forBell, liveKeys, localNow, prefsKeyFor, quickTimes, readNudgePrefs, readNudgeState,
  readReminders, reminderWhen, remindersKeyFor, stateKeyFor,
} from "../lib/nudges";
import { readSetting, useData, useIndex } from "./data";
import { useEditor } from "./Editors";
import { useTaskChanges } from "./taskKit";
import { useRoute } from "./bits";
import { resolvePatch, seenPatch, toComment } from "../lib/comments";

const say = (e: unknown) => (e instanceof Error && e.message ? e.message : "That didn't save. Try again.");

/** This person's nudges, their choices and reminders, and what each button does. */
export function useNudges() {
  const { data, user, saveSetting, update } = useData();
  const idx = useIndex();
  const { open } = useEditor();
  const tasks = useTaskChanges();
  const me = user || "";
  const [now, setNow] = useState(localNow());
  useEffect(() => { const t = window.setInterval(() => setNow(localNow()), 60000); return () => window.clearInterval(t); }, []);
  const today = now.slice(0, 10) || todayIso();
  const prefs = useMemo(() => readNudgePrefs(readSetting(data.settings, prefsKeyFor(me))), [data.settings, me]);
  const state = useMemo(() => readNudgeState(readSetting(data.settings, stateKeyFor(me))), [data.settings, me]);
  const reminders = useMemo(() => readReminders(readSetting(data.settings, remindersKeyFor(me))), [data.settings, me]);
  const src = useMemo(() => ({ me, today, now, jobs: idx.openJobs as Row[], tasks: idx.openTasks as Row[], clients: data.clients as Row[], stageTemplates: data.stageTemplates as Row[], clientStages: data.clientStages as Row[], comments: data.comments as Row[], taskEvents: data.taskEvents as Row[], allTasks: data.tasks as Row[], prefs, state, reminders }),
    [me, today, now, idx.openJobs, idx.openTasks, data.clients, data.stageTemplates, data.clientStages, data.comments, data.taskEvents, data.tasks, prefs, state, reminders]);
  const all = useMemo(() => (me ? buildNudges(src) : []), [me, src]);
  const [error, setError] = useState("");
  const saveReminders = (list: Reminder[]) => saveSetting(remindersKeyFor(me), list);
  const savePrefs = (p: NudgePrefs) => saveSetting(prefsKeyFor(me), p);
  /** Carry out a button. Finishing a job or ticking a stage opens the job card to do it, so its own questions are still asked. */
  const act = async (n: Nudge, b: Button) => {
    setError("");
    try {
      if (b.act === "finish" && n.open) open({ kind: "job", key: n.open.key, start: "finish" });
      else if (b.act === "stage" && n.open) open({ kind: "job", key: n.open.key, start: "stage" });
      else if (b.act === "task" && n.open) await tasks.done(n.open.key);
      else if (b.act === "reminderDone" && n.reminderId) await saveReminders(reminders.map((r) => (r.id === n.reminderId ? { ...r, done: true } : r)));
      else if ((b.act === "seen" || b.act === "resolve") && n.commentKey) {
        const row = (data.comments as Row[]).find((r) => r.Key === n.commentKey); if (!row) return;
        const c = toComment(row);
        const patch = b.act === "seen" ? seenPatch(c, me) : resolvePatch(c, me, new Date().toISOString());
        if (patch && !("error" in patch)) await update("Comments", row, patch);
      }
      else if (b.act === "open") openNudge(n);
      else if (b.act === "snooze" || b.act === "clear") await saveSetting(stateKeyFor(me), answer(state, liveKeys(src), n.key, b.act, today, now));
    } catch (e) { setError(say(e)); }
  };
  const openNudge = (n: Nudge) => { if (n.open) open(n.open.kind === "job" ? { kind: "job", key: n.open.key } : { kind: "task", key: n.open.key }); };
  return { me, today, now, prefs, all, bell: forBell(all, prefs), reminders, act, openNudge, saveReminders, savePrefs, error: error || tasks.error || "", undo: tasks.undo, undoNow: tasks.undoNow };
}

/** "For you" at the top of the bell: each nudge with its buttons. */
export function NudgeBell({ onNavigate }: { onNavigate: () => void }) {
  const n = useNudges();
  const [busy, setBusy] = useState("");
  if (!n.bell.length && !n.undo && !n.error) return null;
  const press = async (x: Nudge, b: Button) => { setBusy(x.key); try { if (b.act === "finish" || b.act === "stage" || b.act === "open") onNavigate(); await n.act(x, b); } finally { setBusy(""); } };
  return (
    <section className="nz" aria-label="For you">
      <div className="nz-h"><strong>For you</strong><span className="nz-n">{n.bell.length}</span><a href="#/actions?tab=notify" onClick={onNavigate} className="nz-set">Choose what you get</a></div>
      {n.undo && <p className="nz-undo" role="status">{n.undo.label}. <button type="button" className="linkbtn" onClick={() => void n.undoNow()}>Undo</button></p>}
      {n.error && <p className="nz-err" role="alert">{n.error}</p>}
      <ul className="nz-list">
        {n.bell.slice(0, 12).map((x) => (
          <li key={x.key} className={`nz-item nz-${x.type}`} data-key={x.key}>
            <button type="button" className="nz-t" onClick={() => { onNavigate(); n.openNudge(x); }}>{x.title}</button>
            {x.body && <span className="nz-b">{x.body}</span>}
            <div className="nz-btns">
              {x.buttons.map((b, i) => <button key={b.act} type="button" className={`nz-btn${i === 0 ? " main" : ""}`} disabled={busy === x.key} onClick={() => void press(x, b)}>{b.label}</button>)}
              {x.type !== "reminder" && <button type="button" className="nz-x" aria-label={`Clear: ${x.title}`} title="Clear this one" disabled={busy === x.key} onClick={() => void press(x, { act: "clear", label: "Clear" })}>×</button>}
            </div>
          </li>
        ))}
      </ul>
      {n.bell.length > 12 && <p className="nz-more">and {n.bell.length - 12} more</p>}
    </section>
  );
}

/** Carries out a button pressed on a pop-up: sent by the service worker while the planner is open, or in the address when the pop-up reopened it. */
export function NudgeRunner() {
  const n = useNudges();
  const { query } = useRoute();
  const [pending, setPending] = useState<{ key: string; act: string; at: number } | null>(null);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => { const d = e.data as { type?: string; key?: string; act?: string } | null; if (d?.type === "pp-nudge" && d.key && d.act) setPending({ key: d.key, act: d.act, at: Date.now() }); };
    if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", onMsg);
    return () => { if ("serviceWorker" in navigator) navigator.serviceWorker.removeEventListener("message", onMsg); };
  }, []);
  const qKey = query.get("nudge"), qAct = query.get("act");
  useEffect(() => {
    if (!qKey || !qAct) return;
    setPending({ key: qKey, act: qAct, at: Date.now() });
    window.history.replaceState(null, "", window.location.pathname + window.location.search + "#/actions");
  }, [qKey, qAct]);
  useEffect(() => {
    if (!pending || !n.me) return;
    const x = n.all.find((y) => y.key === pending.key);
    // just reopened: the records may still be arriving, so wait a little for it (it may also have gone, if the work was done meanwhile)
    if (!x && Date.now() - pending.at < 15000) { const t = window.setTimeout(() => setPending({ ...pending }), 1000); return () => window.clearTimeout(t); }
    const b = x?.buttons.find((y) => y.act === pending.act) || (pending.act === "clear" ? { act: "clear" as const, label: "Clear" } : undefined);
    setPending(null);
    if (x && b) void n.act(x, b);
  }, [pending, n.me, n.all]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** "Remind me" on a job: quick times, when it reaches a later stage, or a date and time, with an optional note. */
export function RemindMe({ job, stages }: { job: Row; stages: Row[] }) {
  const n = useNudges();
  const [openBox, setOpenBox] = useState(false);
  const [at, setAt] = useState("");
  const [stageNo, setStageNo] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const mine = n.reminders.filter((r) => r.jobKey === job.Key && !r.done);
  const current = Number(job.StageNo || 1);
  const later = stages.filter((s) => Number(s.StageNo) > current);
  const add = async (r: Pick<Reminder, "mode" | "at" | "stageNo" | "stageName">) => {
    const row: Reminder = { id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, jobKey: String(job.Key), clientKey: String(job.ClientKey || ""), title: String(job.Title || "Job"), note: note.trim().slice(0, 300), created: new Date().toISOString(), ...r };
    try { await n.saveReminders([...n.reminders.filter((x) => !x.done || x.created > new Date(Date.now() - 30 * 864e5).toISOString()), row]); setMsg(`Reminder set: ${reminderWhen(row)}.`); setOpenBox(false); setAt(""); setStageNo(""); setNote(""); }
    catch (e) { setMsg(say(e)); }
  };
  const remove = (id: string) => n.saveReminders(n.reminders.filter((r) => r.id !== id)).catch((e) => setMsg(say(e)));
  return (
    <div className="rm">
      <div className="rm-row">
        <button type="button" className="btn small" aria-expanded={openBox} onClick={() => { setOpenBox(!openBox); setMsg(""); }}>Remind me</button>
        {mine.map((r) => <span key={r.id} className="chip rm-chip">{reminderWhen(r)}{r.note ? ` · ${r.note}` : ""}<button type="button" className="rm-del" aria-label={`Remove reminder ${reminderWhen(r)}`} onClick={() => void remove(r.id)}>×</button></span>)}
        {msg && <span className="muted rm-msg" role="status">{msg}</span>}
      </div>
      {openBox && (
        <div className="rm-box" role="group" aria-label="Remind me about this job">
          <input className="input" aria-label="Note (optional)" placeholder="Note (optional), e.g. chase P11D figures" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          <div className="rm-quick">{quickTimes(n.today, String(job.Deadline || "")).map((q) => <button key={q.label} type="button" className="btn small" onClick={() => void add({ mode: "date", at: q.at })}>{q.label}</button>)}</div>
          {later.length > 0 && (
            <div className="rm-line">
              <label>When it reaches <select className="input" value={stageNo} onChange={(e) => setStageNo(e.target.value)}><option value="">Choose a stage</option>{later.map((s) => <option key={String(s.Key)} value={String(s.StageNo)}>{String(s.Title)}</option>)}</select></label>
              <button type="button" className="btn small" disabled={!stageNo} onClick={() => { const s = later.find((x) => String(x.StageNo) === stageNo); void add({ mode: "stage", stageNo: Number(stageNo), stageName: String(s?.Title || "") }); }}>Set</button>
            </div>
          )}
          <div className="rm-line">
            <label>On <input className="input" type="datetime-local" aria-label="Date and time" value={at} min={n.now} onChange={(e) => setAt(e.target.value)} /></label>
            <button type="button" className="btn small" disabled={!at} onClick={() => void add({ mode: "date", at })}>Set</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Which notifications you get, in the bell and as pop-ups, and how far ahead deadlines are flagged. */
export function NudgeSettings() {
  const n = useNudges();
  const [p, setP] = useState<NudgePrefs>(n.prefs);
  const [msg, setMsg] = useState("");
  useEffect(() => setP(n.prefs), [n.prefs]);
  const save = async (next: NudgePrefs) => { setP(next); setMsg(""); try { await n.savePrefs(next); setMsg("Saved."); } catch (e) { setMsg(say(e)); } };
  const flip = (k: string, ch: "bell" | "pop") => save({ ...p, types: { ...p.types, [k]: { ...(p.types[k] || DEFAULT_NUDGE_PREFS.types[k]), [ch]: !(p.types[k] || DEFAULT_NUDGE_PREFS.types[k])[ch] } } });
  const LEADS = [30, 14, 7, 3, 1, 0];
  const groups = [...new Set(NUDGE_TYPES.map((t) => t.group))];
  return (
    <section className="card pad stack nz-set-card" aria-label="Notification types">
      <h2 className="sec-h">What you're told about</h2>
      <p className="muted" style={{ margin: 0 }}>Each one comes with buttons to deal with it there and then: "Already done" opens the job's finish step, "Remind me tomorrow" puts it off until 9am. Pop-ups also need turning on for this device, above.</p>
      <table className="nz-table">
        <thead><tr><th>Type</th><th>In the bell</th><th>Pop-up</th></tr></thead>
        <tbody>
          {groups.map((g) => [
            <tr key={g} className="nz-g"><th colSpan={3}>{g}</th></tr>,
            ...NUDGE_TYPES.filter((t) => t.group === g).map((t) => (
              <tr key={t.key}>
                <td><strong>{t.label}</strong><span className="muted">{t.hint}</span></td>
                <td><input type="checkbox" aria-label={`${t.label} in the bell`} checked={p.types[t.key]?.bell !== false} disabled={t.locked} onChange={() => void flip(t.key, "bell")} /></td>
                <td><input type="checkbox" aria-label={`${t.label} as a pop-up`} checked={p.types[t.key]?.pop !== false} onChange={() => void flip(t.key, "pop")} /></td>
              </tr>
            )),
          ])}
        </tbody>
      </table>
      <div className="nz-leads" role="group" aria-label="Deadline coming up: days ahead">
        <span>Tell me a deadline is coming up</span>
        {LEADS.map((d) => <button key={d} type="button" className={`nz-lead${p.leads.includes(d) ? " on" : ""}`} aria-pressed={p.leads.includes(d)} onClick={() => { const next = p.leads.includes(d) ? p.leads.filter((x) => x !== d) : [...p.leads, d]; if (next.length) void save({ ...p, leads: next.sort((a, b) => b - a) }); }}>{d === 0 ? "On the day" : `${d} day${d === 1 ? "" : "s"} before`}</button>)}
      </div>
      {msg && <p role="status" className="muted" style={{ margin: 0 }}>{msg}</p>}
    </section>
  );
}
