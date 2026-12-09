// Focus mode (lib/focus.ts): the one next thing to do, your work in four boxes by how soon it is needed and how much energy it
// takes, and points for getting going. Each person turns it on for themselves.
import { useEffect, useMemo, useRef, useState } from "react";
import { Job, isOnHold, todayIso } from "../lib/domain";
import { Energy, FocusItem, FocusPrefs, Mood, Placed, QUADRANTS, Quadrant, addDays, donePoints, dueText, matrix, nextUp, nextWorkingDay, place, POINTS, snooze, streak, tidySnoozes, totalPoints } from "../lib/focus";
import { readTask } from "../lib/work/model";
import { readTime, runningTimer, startRow, stopPatch } from "../lib/jobTime";
import { newKey } from "../lib/planning";
import { waitingForRecords } from "../lib/chase";
import { inFinalise, waitingForClient } from "../lib/waiting";
import { Row } from "../lib/schema";
import { Icon, href } from "./bits";
import { useData, useIndex } from "./data";
import { useTaskChanges } from "./taskKit";
import { awardFocus, changeFocus, useFocus } from "./focusStore";

const MOODS: [Mood, string][] = [["low", "Low"], ["medium", "Medium"], ["high", "High"]];
const MOOD_KEY = "pp.focus.mood";
function useMood(today: string): [Mood, (m: Mood) => void] {
  const read = (): Mood => { try { const v = JSON.parse(localStorage.getItem(MOOD_KEY) || "null"); return v?.date === today && (v.mood === "low" || v.mood === "high") ? v.mood : "medium"; } catch { return "medium"; } };
  const [m, setM] = useState<Mood>(read);
  return [m, (x) => { setM(x); try { localStorage.setItem(MOOD_KEY, JSON.stringify({ date: today, mood: x })); } catch { /* this visit only */ } }];
}

/** Your open jobs and tasks as Focus mode sees them. */
function useFocusItems(): { items: FocusItem[]; showingAll: boolean } {
  const { data, user } = useData();
  const idx = useIndex();
  return useMemo(() => {
    const me = (user || "").trim().toLowerCase();
    const same = (v: unknown) => !!me && String(v || "").trim().toLowerCase() === me;
    const svc = new Map(data.services.map((s) => [String(s.Key), String(s.Title || "")]));
    const items: FocusItem[] = [];
    for (const j of idx.openJobs as Job[]) {
      const c = idx.clientByKey.get(j.ClientKey);
      const stages = idx.stagesByService.get(j.ServiceKey || "") || [];
      const blocked = isOnHold(j) || waitingForClient(j, stages) || (!inFinalise(j) && waitingForRecords(j, data.services, data.stageTemplates));
      items.push({
        key: j.Key, kind: "job", title: j.Title, client: String(c?.Title || j.ClientName || ""), clientKey: j.ClientKey,
        typeKey: j.ServiceKey ? `svc:${j.ServiceKey}` : "", typeName: svc.get(j.ServiceKey || "") || j.Title,
        due: String(j.Deadline || "").slice(0, 10), flagged: j.Priority === "urgent", blocked,
        mine: same(j.Owner) || (!String(j.Owner || "").trim() && (same(c?.Manager) || same(c?.Partner))), importance: String(c?.Importance || "normal"),
      });
    }
    for (const r of idx.openTasks as Row[]) {
      const t = readTask(r);
      if (t.ownerType !== "user") continue; // the client's or someone else's action, not ours to do
      const c = t.clientKey ? idx.clientByKey.get(t.clientKey) : undefined;
      const type = String(r.Type || "").trim();
      items.push({
        key: t.key, kind: "task", title: t.title, client: String(c?.Title || ""), clientKey: t.clientKey,
        typeKey: type ? `type:${type.toLowerCase()}` : "", typeName: `${type} ${t.title}`.trim(),
        due: t.dueDate || t.internalTarget, flagged: t.priority === "high", blocked: t.status === "On hold" || !!t.blockedReason,
        mine: same(t.owner) || (!t.owner && same(t.createdBy)), importance: String(c?.Importance || "normal"),
      });
    }
    const mine = items.filter((i) => i.mine);
    return mine.length ? { items, showingAll: false } : { items, showingAll: true };
  }, [data.services, data.stageTemplates, idx, user]);
}

/* ---------------------------------------------------------------- celebration */

function chime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx(); const t = ctx.currentTime;
    for (const [i, f] of [523.25, 659.25, 783.99].entries()) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.type = "sine"; g.gain.setValueAtTime(0.0001, t + i * 0.09); g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.09 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.35);
      o.connect(g).connect(ctx.destination); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.4);
    }
    window.setTimeout(() => void ctx.close(), 900);
  } catch { /* no sound */ }
}
function confetti() {
  if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = document.createElement("div"); box.className = "fo-confetti"; box.setAttribute("aria-hidden", "true");
  const colours = ["#2bb6c9", "#5fd0e0", "#f2b84b", "#84cf97", "#e88a7a", "#a8e1ec"];
  for (let i = 0; i < 36; i++) {
    const p = document.createElement("i");
    p.style.left = `${Math.random() * 100}%`; p.style.background = colours[i % colours.length];
    p.style.animationDelay = `${Math.random() * 0.25}s`; p.style.setProperty("--dx", `${(Math.random() - 0.5) * 160}px`); p.style.setProperty("--rot", `${Math.random() * 720 - 360}deg`);
    box.appendChild(p);
  }
  document.body.appendChild(box);
  window.setTimeout(() => box.remove(), 2200);
}

/* ---------------------------------------------------------------- the page */

export function FocusPage() {
  const { prefs, error, change } = useFocus();
  const today = todayIso();
  useEffect(() => { change((p) => tidySnoozes(p, today)); }, [today]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!prefs.on) return <FocusIntro onOn={() => change((p) => ({ ...p, on: true, updated: new Date().toISOString() }))} />;
  return <FocusOn prefs={prefs} error={error} />;
}

function FocusIntro({ onOn }: { onOn: () => void }) {
  return (
    <div className="fo-page">
      <div className="card pad fo-intro">
        <h1>Focus mode</h1>
        <p>A calmer way to see your own work, designed with ADHD in mind. It's just for you: turning it on changes nothing for anyone else.</p>
        <ul>
          <li><strong>Now:</strong> one thing to do next, with Start, Done, Not now and Snooze.</li>
          <li><strong>The energy matrix:</strong> your work in four boxes (Urgent, Deadline, Admin, Creative) by how soon it's needed and how much energy it takes.</li>
          <li><strong>Points:</strong> for starting as well as finishing, a daily target you choose, and streaks that forgive a missed day. Your points are private.</li>
        </ul>
        <button type="button" className="btn primary" onClick={onOn}>Turn on Focus mode</button>
      </div>
    </div>
  );
}

function FocusOn({ prefs, error }: { prefs: FocusPrefs; error: string }) {
  const { data, user, create, update } = useData();
  const idx = useIndex();
  const tasks = useTaskChanges();
  const today = todayIso();
  const [mood, setMood] = useMood(today);
  const { items, showingAll } = useFocusItems();
  const [everyone, setEveryone] = useState(false);
  const shown = useMemo(() => (prefs.mineOnly && !showingAll && !everyone ? items.filter((i) => i.mine) : items), [items, prefs.mineOnly, showingAll, everyone]);
  const placed = useMemo(() => place(shown, prefs, today), [shown, prefs, today]);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const now = nextUp(placed, mood, prefs, today, skipped);
  const [toast, setToast] = useState<{ text: string; id: number }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [offer, setOffer] = useState<{ it: Placed; energy: Energy }>();
  const targetMet = useRef((prefs.days[today] || 0) >= prefs.target);

  const gained = (points: number, why: string) => {
    if (!points) return;
    setToast({ text: `+${points} · ${why}`, id: Date.now() });
    const after = (prefs.days[today] || 0) + points;
    if (!targetMet.current && after >= prefs.target) {
      targetMet.current = true;
      if (prefs.celebrate) confetti();
      if (prefs.sound) chime();
      setToast({ text: `Daily target reached! +${points}`, id: Date.now() });
    } else if (prefs.sound) chime();
  };
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(undefined), 2600); return () => window.clearTimeout(t); }, [toast]);

  const entries = useMemo(() => data.jobTime.map(readTime), [data.jobTime]);
  const running = runningTimer(entries);
  const job = (k: string) => data.jobs.find((j) => j.Key === k);
  const act = async (work: () => Promise<void>) => { setBusy(true); setProblem(""); try { await work(); } catch (e) { setProblem(e instanceof Error && e.message ? e.message : "That didn't save. Try again."); } finally { setBusy(false); } };

  const start = (it: Placed) => act(async () => {
    if (it.kind === "job") {
      const j = job(it.key); if (!j) return;
      if (running?.jobKey === it.key) return;
      if (running) { const row = data.jobTime.find((r) => r.Key === running.key); if (row) await update("JobTime", row, stopPatch(running, new Date())); }
      const stages = idx.stagesByService.get(String(j.ServiceKey || "")) || [];
      const no = Number(j.StageNo) || 1;
      await create("JobTime", startRow(j, no, String(stages.find((s) => Number(s.StageNo) === no)?.Title || ""), user || "", new Date(), newKey));
    } else {
      const t = data.tasks.find((r) => r.Key === it.key);
      if (t && readTask(t).status === "Open") await tasks.one(it.key, { status: "In progress" }, "Started");
    }
    gained(awardFocus(`start:${it.key}:${today}`, POINTS.start), "you started");
  });
  const done = (it: Placed) => act(async () => {
    const pts = donePoints(it, prefs);
    if (it.kind === "job") {
      if (running?.jobKey === it.key) { const row = data.jobTime.find((r) => r.Key === running.key); if (row) await update("JobTime", row, stopPatch(running, new Date())); }
      gained(awardFocus(`session:${it.key}:${today}`, pts), "session done");
      setSkipped((s) => new Set(s).add(it.key));
    } else {
      gained(awardFocus(`done:${it.key}`, pts), it.quadrant === "urgent" ? "urgent cleared" : "done");
      await tasks.one(it.key, { status: "Done" }, "Completed");
    }
  });
  const notNow = (it: Placed) => setSkipped((s) => new Set(s).add(it.key));
  const snoozeIt = (it: Placed, until: string) => changeFocus((p) => snooze(p, it.key, until, new Date().toISOString()));
  const setEnergy = (it: Placed, energy: Energy) => {
    if (it.energy === energy) return;
    changeFocus((p) => ({ ...p, updated: new Date().toISOString(), energyByItem: { ...p.energyByItem, [it.key]: energy } }));
    if (it.typeKey) setOffer({ it, energy });
  };
  const forAll = () => {
    if (!offer) return;
    const k = offer.it.typeKey, e = offer.energy;
    changeFocus((p) => {
      const byItem = { ...p.energyByItem };
      for (const x of items) if (x.typeKey === k) delete byItem[x.key];
      return { ...p, updated: new Date().toISOString(), energyByType: { ...p.energyByType, [k]: e }, energyByItem: byItem };
    });
    setOffer(undefined);
  };
  const m = matrix(placed);

  return (
    <div className="fo-page">
      <div className="fo-head">
        <h1>Focus</h1>
        <div className="fo-mood" role="group" aria-label="How much energy have you got?">
          <span className="muted">My energy</span>
          {MOODS.map(([k, label]) => <button key={k} type="button" className={`btn small${mood === k ? " primary" : ""}`} aria-pressed={mood === k} onClick={() => setMood(k)}>{label}</button>)}
        </div>
      </div>
      {(error || problem || tasks.error) && <p role="alert" className="fo-alert">{problem || tasks.error || error}</p>}
      <PointsBar prefs={prefs} today={today} />
      {showingAll && <p className="muted fo-note">Nothing is assigned to you, so this shows the practice's work.</p>}
      {!showingAll && prefs.mineOnly && <p className="muted fo-note"><button type="button" className="linkbtn" onClick={() => setEveryone((v) => !v)}>{everyone ? "Show only my work" : "Show everyone's work"}</button></p>}

      <NowCard it={now} running={!!now && running?.jobKey === now.key} busy={busy} today={today} onStart={start} onDone={done} onNotNow={notNow} onSnooze={snoozeIt} skipped={skipped.size} onReset={() => setSkipped(new Set())} />

      {offer && (
        <div className="fo-offer" role="status">
          Moved to {offer.energy === "low" ? "low" : "high"} energy. Do the same for every <strong>{offer.it.kind === "job" ? (data.services.find((s) => `svc:${s.Key}` === offer.it.typeKey)?.Title || "job of this type") : offer.it.typeKey.slice(5)}</strong>?
          <button type="button" className="btn small" onClick={forAll}>Yes, all of them</button>
          <button type="button" className="linkbtn" onClick={() => setOffer(undefined)}>Just this one</button>
        </div>
      )}

      <div className="fo-matrix">
        <div className="fo-axis fo-axis-top" aria-hidden="true"><span>Low energy · routine</span><span>High energy · thinking</span></div>
        {QUADRANTS.map((q) => <Box key={q.key} q={q} list={m[q.key]} mood={mood} prefs={prefs} today={today} nowKey={now?.key} onEnergy={setEnergy} />)}
      </div>
      <p className="muted fo-note">Rows come from the dates: anything due within {prefs.soonDays} working days, overdue or flagged urgent is in the top row. Drag a card left or right, or use its energy button, if the energy is wrong.</p>

      <FocusSettings prefs={prefs} />
      {toast && <div key={toast.id} className="fo-toast" role="status">{toast.text}</div>}
    </div>
  );
}

function PointsBar({ prefs, today }: { prefs: FocusPrefs; today: string }) {
  const pts = prefs.days[today] || 0;
  const pc = Math.min(100, Math.round((pts / prefs.target) * 100));
  const st = streak(prefs, today);
  return (
    <div className="card pad fo-points" aria-label="Your points today">
      <div className="fo-points-top">
        <strong>{pts} / {prefs.target} points today</strong>
        <span className="muted">{totalPoints(prefs)} in total · private to you</span>
      </div>
      <div className="fo-bar" role="progressbar" aria-valuemin={0} aria-valuemax={prefs.target} aria-valuenow={pts}><i style={{ width: `${pc}%` }} /></div>
      <div className="fo-streak">
        <span>Target hit on <strong>{st.hit} of the last {st.of}</strong> working days</span>
        <span className="fo-dots" aria-hidden="true">{st.days.map((d) => <i key={d.date} className={d.hit ? "on" : ""} title={`${d.date}: ${d.points} points`} />)}</span>
      </div>
    </div>
  );
}

function NowCard({ it, running, busy, today, onStart, onDone, onNotNow, onSnooze, skipped, onReset }: {
  it?: Placed; running: boolean; busy: boolean; today: string; skipped: number; onReset: () => void;
  onStart: (it: Placed) => void; onDone: (it: Placed) => void; onNotNow: (it: Placed) => void; onSnooze: (it: Placed, until: string) => void;
}) {
  if (!it) return (
    <div className="card pad fo-now fo-now-empty">
      <h2>Nothing to pick right now</h2>
      <p className="muted">{skipped ? `You've put ${skipped} aside for now.` : "Everything is done, snoozed or waiting on a client or someone else."}</p>
      {skipped > 0 && <button type="button" className="btn small" onClick={onReset}>Show them again</button>}
    </div>
  );
  const q = QUADRANTS.find((x) => x.key === it.quadrant)!;
  return (
    <div className={`card pad fo-now fo-q-${it.quadrant}`}>
      <div className="fo-now-label"><span>{q.icon} Now · {q.label}</span><span className="muted">{it.kind === "job" ? "Job" : "Task"}</span></div>
      <h2>{it.title}</h2>
      <p className="fo-now-meta">{it.client && <>{it.clientKey ? <a href={href("clients", it.clientKey, "work")}>{it.client}</a> : it.client} · </>}<span className={it.overdue ? "fo-late" : ""}>{dueText(today, it.due)}</span>{it.flagged && " · flagged urgent"}</p>
      <p className="muted fo-now-step">{it.kind === "job" ? "Done here means you've finished a stint on it for now. Start runs the job's timer, so your time is recorded." : "Start marks it in progress. Done ticks it off."}</p>
      <div className="fo-now-actions">
        {running ? <span className="chip green">Timer running</span> : <button type="button" className="btn primary" disabled={busy} onClick={() => onStart(it)}>Start</button>}
        <button type="button" className="btn" disabled={busy} onClick={() => onDone(it)}><Icon name="check" size={16} /> {it.kind === "job" ? "Done for now" : "Done"}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => onNotNow(it)}>Not now</button>
        <SnoozeButton onPick={(d) => onSnooze(it, d)} today={today} disabled={busy} />
      </div>
    </div>
  );
}

function SnoozeButton({ onPick, today, disabled }: { onPick: (until: string) => void; today: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="fo-snooze">
      <button type="button" className="btn" disabled={disabled} aria-expanded={open} onClick={() => setOpen((v) => !v)}><Icon name="clock" size={16} /> Snooze</button>
      {open && (
        <span className="fo-snooze-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { onPick(nextWorkingDay(today)); setOpen(false); }}>Until next working day</button>
          <button type="button" role="menuitem" onClick={() => { onPick(addDays(today, 7)); setOpen(false); }}>For a week</button>
        </span>
      )}
    </span>
  );
}

function Box({ q, list, mood, prefs, today, nowKey, onEnergy }: { q: (typeof QUADRANTS)[number]; list: Placed[]; mood: Mood; prefs: FocusPrefs; today: string; nowKey?: string; onEnergy: (it: Placed, e: Energy) => void }) {
  const [all, setAll] = useState(false);
  const [showWaiting, setShowWaiting] = useState(false);
  const [over, setOver] = useState(false);
  const faded = (mood === "low" && q.energy === "high") || (mood === "high" && q.energy === "low");
  const notSnoozed = list.filter((x) => !(prefs.snoozed[x.key] && prefs.snoozed[x.key] > today));
  const snoozed = list.length - notSnoozed.length;
  // work waiting on a client or someone else can't be done now, so it is kept out of the way
  const waiting = notSnoozed.filter((x) => x.blocked);
  const live = [...notSnoozed.filter((x) => !x.blocked), ...(showWaiting ? waiting : [])];
  const shown = all ? live : live.slice(0, 6);
  const byKey = new Map(list.map((x) => [x.key, x]));
  return (
    <section className={`card fo-box fo-q-${q.key}${faded ? " fo-faded" : ""}${over ? " fo-over" : ""}`} aria-label={`${q.label}: ${live.length}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const raw = e.dataTransfer.getData("application/x-focus"); try { const it = JSON.parse(raw) as Placed; onEnergy(it, q.energy); } catch { /* not ours */ } }}>
      <header><h3>{q.icon} {q.label} <span className="fo-count">{live.length - (showWaiting ? waiting.length : 0)}</span></h3><span className="muted">{q.blurb}</span></header>
      {shown.length ? (
        <ul>
          {shown.map((it) => (
            <li key={it.key} draggable className={it.key === nowKey ? "fo-is-now" : ""} onDragStart={(e) => { e.dataTransfer.setData("application/x-focus", JSON.stringify(byKey.get(it.key))); e.dataTransfer.effectAllowed = "move"; }}>
              <div className="fo-item">
                <span className="fo-title">{it.title}{it.blocked && <span className="chip"> waiting</span>}</span>
                <span className="muted fo-sub">{it.client ? `${it.client} · ` : ""}<span className={it.overdue ? "fo-late" : ""}>{dueText(today, it.due)}</span></span>
              </div>
              <button type="button" className="fo-energy" title={`Takes ${it.energy} energy. Click to change.`} aria-label={`Energy ${it.energy}. Change to ${it.energy === "low" ? "high" : "low"}`} onClick={() => onEnergy(it, it.energy === "low" ? "high" : "low")}>{it.energy === "low" ? "Low" : "High"}</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted fo-empty">Nothing here.</p>}
      {live.length > 6 && <button type="button" className="linkbtn" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${live.length}`}</button>}
      {waiting.length > 0 && <button type="button" className="linkbtn fo-waiting" onClick={() => setShowWaiting((v) => !v)}>{showWaiting ? "Hide" : "Show"} {waiting.length} waiting on someone else</button>}
      {snoozed > 0 && <p className="muted fo-empty">{snoozed} snoozed</p>}
    </section>
  );
}

function FocusSettings({ prefs }: { prefs: FocusPrefs }) {
  const set = (patch: Partial<FocusPrefs>) => changeFocus((p) => ({ ...p, ...patch, updated: new Date().toISOString() }));
  const choices = Object.keys(prefs.energyByItem).length + Object.keys(prefs.energyByType).length;
  return (
    <details className="card pad fo-settings">
      <summary><Icon name="sliders" size={16} /> Focus mode settings</summary>
      <div className="fo-settings-grid">
        <label>Counts as soon: due within <input type="number" min={1} max={40} value={prefs.soonDays} onChange={(e) => set({ soonDays: Math.max(1, Math.min(40, Number(e.target.value) || 1)) })} /> working days</label>
        <label>Daily points target <input type="number" min={5} max={1000} step={5} value={prefs.target} onChange={(e) => set({ target: Math.max(5, Math.min(1000, Number(e.target.value) || 5)) })} /></label>
        <label><input type="checkbox" checked={prefs.mineOnly} onChange={(e) => set({ mineOnly: e.target.checked })} /> Only my own work</label>
        <label><input type="checkbox" checked={prefs.celebrate} onChange={(e) => set({ celebrate: e.target.checked })} /> Confetti when I hit my target</label>
        <label><input type="checkbox" checked={prefs.sound} onChange={(e) => set({ sound: e.target.checked })} /> Play a sound for points</label>
      </div>
      <p className="muted">Points: {POINTS.start} for starting, {POINTS.done} for finishing a task or a stint on a job, +{POINTS.urgentBonus} for clearing something urgent, +{POINTS.snoozedBonus} for finishing something you'd snoozed twice. Tasks you tick off anywhere in the app count too.</p>
      <div className="row-wrap" style={{ gap: 8 }}>
        {choices > 0 && <button type="button" className="btn small" onClick={() => set({ energyByItem: {}, energyByType: {} })}>Forget my {choices} energy choice{choices === 1 ? "" : "s"}</button>}
        <button type="button" className="btn small" onClick={() => set({ on: false })}>Turn off Focus mode</button>
      </div>
    </details>
  );
}
