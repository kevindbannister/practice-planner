// The combined inbox (lib/inbox.ts) and Plan my day, at the top of Plan > Inbox. Everything that needs you in one list, sorted with the keyboard:
// J/K or the arrows to move, Enter to open, D to complete or clear, P to plan it for today, S to snooze until tomorrow, T to make a task.
// Emails, To Do and Planner tasks are only read: clearing one here never changes it in Outlook, To Do or Planner.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Row } from "../lib/schema";
import { fmtDate, fmtHours, todayIso } from "../lib/domain";
import { newKey } from "../lib/planning";
import { dayHours } from "../lib/dayTypes";
import { addScope, hasExtraScope } from "../lib/auth";
import { captureKeyOf, fetchFlagged } from "../lib/flaggedMail";
import { readTask } from "../lib/work/model";
import { ignoreKey } from "../lib/shortcuts";
import { EMPTY_INBOX_STATE, InboxItem, Outside, SOURCE_LABEL, TASKS_SCOPE, buildInbox, markInbox, planDay, readInboxState, readSources, sourcesKeyFor, stateKeyFor, taskFromOutside, toPlanner, toTodo, visible } from "../lib/inbox";
import { readSetting, useData, useIndex } from "./data";
import { useEditor } from "./Editors";
import { useNudges } from "./nudgeKit";
import { useTaskChanges } from "./taskKit";
import { isDemo, mailAllowed } from "./commsKit";

const say = (e: unknown) => (e instanceof Error && e.message ? e.message : "That didn't work. Try again.");
const tasksAllowed = () => isDemo() || hasExtraScope(TASKS_SCOPE);

export function CombinedInbox() {
  const { data, user, store, settings, update, create, saveSetting } = useData();
  const idx = useIndex();
  const { open } = useEditor();
  const nz = useNudges();
  const k = useTaskChanges();
  const me = user || "", today = todayIso();
  const st = useMemo(() => (me ? readInboxState(readSetting(data.settings, stateKeyFor(me))) : EMPTY_INBOX_STATE), [data.settings, me]);
  const sources = useMemo(() => readSources(me ? readSetting(data.settings, sourcesKeyFor(me)) : undefined), [data.settings, me]);
  const [outside, setOutside] = useState<{ flagged: Outside[]; todo: Outside[]; planner: Outside[] }>({ flagged: [], todo: [], planner: [] });
  const [loadErr, setLoadErr] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const [showSources, setShowSources] = useState(false);

  // read what's outside the planner: only the sources you've turned on, and only with the permission for them
  const load = useCallback(async () => {
    const errs: string[] = [];
    const next = { flagged: [] as Outside[], todo: [] as Outside[], planner: [] as Outside[] };
    if (sources.flagged && mailAllowed()) {
      try { next.flagged = (await fetchFlagged(store.graph)).map((m) => ({ id: m.id, title: m.subject, due: "", at: m.received, link: m.link, from: m.from, capture: captureKeyOf(m) })); } catch { errs.push("Couldn't read your flagged emails just now."); }
    }
    if (sources.todo && tasksAllowed()) {
      try {
        const lists = await store.graph.getAll<{ id: string; displayName?: string }>("/me/todo/lists");
        const by: Record<string, unknown[]> = {};
        for (const l of lists.slice(0, 20)) by[l.id] = await store.graph.getAll(`/me/todo/lists/${encodeURIComponent(l.id)}/tasks?$filter=${encodeURIComponent("status ne 'completed'")}&$top=50`);
        next.todo = toTodo(lists, by);
      } catch { errs.push("Couldn't read Microsoft To Do just now."); }
    }
    if (sources.planner && tasksAllowed()) {
      try { next.planner = toPlanner(await store.graph.getAll("/me/planner/tasks")); } catch { errs.push("Couldn't read Microsoft Planner just now."); }
    }
    setOutside(next); setLoadErr(errs);
  }, [store, sources.flagged, sources.todo, sources.planner]);
  useEffect(() => { void load(); }, [load]);

  const tasks = useMemo(() => (data.tasks as Row[]).map(readTask), [data.tasks]);
  const madeFrom = useMemo(() => new Set((data.tasks as Row[]).filter((t) => t.Status !== "Cancelled" && t.CaptureKey).map((t) => String(t.CaptureKey))), [data.tasks]);
  const clientName = useCallback((key: string) => String(idx.clientByKey.get(key)?.Title || ""), [idx.clientByKey]);
  const all = useMemo(() => buildInbox({ me, today, tasks, nudges: nz.bell, flagged: outside.flagged, todo: outside.todo, planner: outside.planner, madeFrom, clientName }), [me, today, tasks, nz.bell, outside, madeFrom, clientName]);
  const items = useMemo(() => visible(all, st, today), [all, st, today]);
  useEffect(() => { if (at >= items.length) setAt(Math.max(0, items.length - 1)); }, [items.length, at]);

  const hours = useMemo(() => { const h = dayHours(today, settings); return h.client + h.business; }, [today, settings]);
  const day = useMemo(() => planDay(tasks, me, today, hours), [tasks, me, today, hours]);

  const mark = async (i: InboxItem, how: "done" | "snooze") => { await saveSetting(stateKeyFor(me), markInbox(st, all.map((x) => x.key), i.key, how, today)); };
  const run = async (f: () => Promise<unknown>, done: string) => { setErr(""); setMsg(""); try { await f(); setMsg(done); } catch (e) { setErr(say(e)); } };
  const rowOf = (key: string) => (data.tasks as Row[]).find((t) => t.Key === key);

  const complete = (i: InboxItem) => run(async () => {
    if (i.source === "task" && i.taskKey) await k.done(i.taskKey);
    else if (i.source === "notice" && i.nudge) await nz.act(i.nudge, { act: "clear", label: "Clear" });
    else await mark(i, "done");
  }, i.source === "task" ? "Completed." : "Cleared.");
  const snooze = (i: InboxItem) => run(async () => {
    if (i.source === "notice" && i.nudge) await nz.act(i.nudge, { act: "snooze", label: "Tomorrow" });
    else await mark(i, "snooze");
  }, "Snoozed until tomorrow.");
  const makeTask = (i: InboxItem, planToday: boolean) => run(async () => {
    const row = taskFromOutside(i, { user: me, now: new Date().toISOString(), key: newKey("T"), today, planToday });
    await create("Tasks", row as Row);
    if (!planToday) open({ kind: "task", key: String(row.Key) });
  }, planToday ? "Made a task and planned it for today." : "Made a task.");
  const planToday = (i: InboxItem) => {
    if (i.outside) return makeTask(i, true);
    return run(async () => {
      const stamp = { PlannedDate: today, Updated: new Date().toISOString() };
      if (i.taskKey) { const r = rowOf(i.taskKey); if (r) await update("Tasks", r, { ...stamp, Version: (Number(r.Version) || 0) + 1 }); }
      else if (i.jobKey) { const j = (data.jobs as Row[]).find((x) => x.Key === i.jobKey); if (j) await update("Jobs", j, { PlannedDate: today }); }
      if (i.source === "notice" && i.nudge) await nz.act(i.nudge, { act: "clear", label: "Clear" });
    }, "Planned for today.");
  };
  const openItem = (i: InboxItem) => {
    if (i.taskKey) open({ kind: "task", key: i.taskKey });
    else if (i.jobKey) open({ kind: "job", key: i.jobKey });
    else if (i.link) window.open(i.link, "_blank", "noopener,noreferrer");
  };

  // the keys, while this page is showing and nothing else is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || ignoreKey(e) || document.querySelector(".drawer, .search-wrap, .kb-wrap")) return;
      const i = items[at];
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === "j" || key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(items.length - 1, a + 1)); return; }
      if (key === "k" || key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); return; }
      if (!i) return;
      if (key === "Enter") { e.preventDefault(); openItem(i); }
      else if (key === "d") { e.preventDefault(); void complete(i); }
      else if (key === "s") { e.preventDefault(); void snooze(i); }
      else if (key === "p") { e.preventDefault(); void planToday(i); }
      else if (key === "t" && i.outside) { e.preventDefault(); void makeTask(i, false); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => { document.querySelector(`.ci-item[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" }); }, [at]);

  const setSource = (p: Partial<typeof sources>) => void saveSetting(sourcesKeyFor(me), { ...sources, ...p });
  const needTasksScope = (sources.todo || sources.planner) && !tasksAllowed();
  return (
    <div className="ci">
      <section className="ci-day" aria-label="Plan my day">
        <div className="ci-day-head">
          <h3>Plan my day</h3>
          <span className={`ci-day-sum${day.overBy ? " over" : ""}`}>{day.items.length} planned · {fmtHours(day.minutes / 60) || "0h"}{hours ? ` of ${fmtHours(hours)}` : ", not a working day"}{day.unknown ? ` (${day.unknown} without a time)` : ""}{day.overBy ? ` · ${fmtHours(day.overBy / 60)} too much` : ""}</span>
          <a href="#/plan/today" className="ci-link">Today's plan</a>
        </div>
        {day.items.length === 0 ? <p className="muted ci-empty">Nothing planned for today yet. Press P on anything below to add it.</p> : (
          <ul className="ci-day-list">{day.items.map((t) => <li key={t.key}><button type="button" className="linkbtn" onClick={() => open({ kind: "task", key: t.key })}>{t.title}</button>{(t.remainingMinutes ?? t.estimateMinutes) ? <span className="muted">{fmtHours((t.remainingMinutes ?? t.estimateMinutes ?? 0) / 60)}</span> : null}</li>)}</ul>
        )}
      </section>

      <div className="ci-head">
        <h3>Everything that needs you <span className="cmt-n">{items.length}</span></h3>
        <span className="ci-keys muted"><kbd>J</kbd><kbd>K</kbd> move · <kbd>Enter</kbd> open · <kbd>D</kbd> done · <kbd>P</kbd> plan today · <kbd>S</kbd> snooze · <kbd>T</kbd> make a task</span>
        <button type="button" className="cmt-btn" aria-expanded={showSources} onClick={() => setShowSources(!showSources)}>Sources</button>
        <button type="button" className="cmt-btn" onClick={() => void load()}>Refresh</button>
      </div>
      {showSources && (
        <div className="ci-sources">
          <p className="muted">Things from outside the planner are only read. Clearing one here never changes it in Outlook, To Do or Planner.</p>
          <label><input type="checkbox" checked={sources.flagged} onChange={(e) => setSource({ flagged: e.target.checked })} /> Flagged Outlook emails{sources.flagged && !mailAllowed() ? <> · <button type="button" className="linkbtn" onClick={() => void addScope("Mail.ReadWrite", true)}>Allow Outlook</button></> : null}</label>
          <label><input type="checkbox" checked={sources.todo} onChange={(e) => setSource({ todo: e.target.checked })} /> Microsoft To Do</label>
          <label><input type="checkbox" checked={sources.planner} onChange={(e) => setSource({ planner: e.target.checked })} /> Microsoft Planner (tasks assigned to you)</label>
          {needTasksScope && <p className="ci-need">To Do and Planner need you to allow the planner to read your Microsoft tasks. <button type="button" className="btn small" onClick={() => void addScope(TASKS_SCOPE, true)}>Allow reading my tasks</button></p>}
          <p className="muted">Teams mentions aren't here yet: they need your Microsoft 365 admin to approve access first.</p>
        </div>
      )}
      {loadErr.map((x) => <p key={x} className="cmt-err">{x}</p>)}
      {items.length === 0 ? <div className="card empty">Nothing needs you right now.</div> : (
        <ul className="ci-list" role="listbox" aria-label="Everything that needs you">
          {items.map((i, n) => (
            <li key={i.key} data-i={n} role="option" aria-selected={n === at} className={`ci-item src-${i.source}${n === at ? " on" : ""}`} onClick={() => setAt(n)}>
              <span className="ci-src">{SOURCE_LABEL[i.source]}</span>
              <div className="ci-main">
                <button type="button" className="ci-title" onClick={() => openItem(i)}>{i.title}</button>
                {(i.sub || i.due) && <span className="ci-sub">{[i.sub, i.due ? `due ${fmtDate(i.due, { year: false })}` : ""].filter(Boolean).join(" · ")}</span>}
              </div>
              <span className="ci-acts">
                <button type="button" className="cmt-btn main" onClick={() => void planToday(i)} title="Plan it for today (P)">Today</button>
                {i.outside && <button type="button" className="cmt-btn" onClick={() => void makeTask(i, false)} title="Make a task (T)">Task</button>}
                <button type="button" className="cmt-btn" onClick={() => void snooze(i)} title="Snooze until tomorrow (S)">Tomorrow</button>
                <button type="button" className="cmt-btn" onClick={() => void complete(i)} title={i.source === "task" ? "Complete it (D)" : "Clear it from here (D)"}>{i.source === "task" ? "Done" : "Clear"}</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {(msg || err || nz.error) && <p className={err || nz.error ? "cmt-err" : "muted"} role={err ? "alert" : "status"}>{err || nz.error || msg}</p>}
    </div>
  );
}
