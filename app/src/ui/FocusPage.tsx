// Focus mode (lib/focus.ts): the one next thing to do, your work in four boxes you can name yourself, points, levels, badges and
// boss battles, a focus timer that records time, top 3 for the day, quick capture, breaking work into small steps, welcome back
// after a break and an end-of-day summary. Each person turns it on for themselves.
import { useEffect, useMemo, useRef, useState } from "react";
import { Job, isOnHold, todayIso } from "../lib/domain";
import {
  BOSS_POINTS, BOX_PRESETS, Boxes, BoxDef, Calm, Energy, FocusFilters, FocusItem, FocusPrefs, FocusTimer, Mood, POINTS, Placed, Stats, applyFilters, defaultFilters, filtersOn,
  addDays, applyBoxes, badges, bossesOf, boxesDiffer, boxesOf, bump, choicesCleared, defaultBoxes, donePoints, dueText, isSnoozed,
  leaderboard, levelOf, matrix, mmss, nextUp, nextWorkingDay, place, readFocus, sessionHours, snooze, streak, suggestSteps,
  summaryDue, tidySnoozes, timerLeft, totalPoints, welcomeBack, byPressure,
} from "../lib/focus";
import { newTaskRow, readTask } from "../lib/work/model";
import { readTime, round2, runningTimer, startRow, stopPatch } from "../lib/jobTime";
import { newKey } from "../lib/planning";
import { waitingForRecords } from "../lib/chase";
import { inFinalise, waitingForClient } from "../lib/waiting";
import { Row } from "../lib/schema";
import { Icon, href } from "./bits";
import { useData, useIndex } from "./data";
import { QuickAdd, useTaskChanges } from "./taskKit";
import { awardFocus, changeFocus, focusKey, useFocus } from "./focusStore";
import { useEditor } from "./Editors";

const MOODS: [Mood, string][] = [["low", "Low"], ["medium", "Medium"], ["high", "High"]];
const MOOD_KEY = "pp.focus.mood";
const AWAY_KEY = "pp.focus.away";
const stamp = () => new Date().toISOString();
const hhmm = (d = new Date()) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* this visit only */ } } };

function useMood(today: string): [Mood, (m: Mood) => void] {
  const read = (): Mood => { try { const v = JSON.parse(store.get(MOOD_KEY) || "null"); return v?.date === today && (v.mood === "low" || v.mood === "high") ? v.mood : "medium"; } catch { return "medium"; } };
  const [m, setM] = useState<Mood>(read);
  return [m, (x) => { setM(x); store.set(MOOD_KEY, JSON.stringify({ date: today, mood: x })); }];
}
/** A clock that ticks every second while something needs it. */
function useNow(on: boolean, ms = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { if (!on) return; const t = window.setInterval(() => setNow(new Date()), ms); return () => window.clearInterval(t); }, [on, ms]);
  return now;
}

type JobExtra = { stageNo: number; stages: string[]; hours: number };
/** Your open jobs and tasks as Focus mode sees them. */
function useFocusItems(): { items: FocusItem[]; showingAll: boolean; jobInfo: Map<string, JobExtra> } {
  const { data, user } = useData();
  const idx = useIndex();
  return useMemo(() => {
    const me = (user || "").trim().toLowerCase();
    const same = (v: unknown) => !!me && String(v || "").trim().toLowerCase() === me;
    const svc = new Map(data.services.map((s) => [String(s.Key), String(s.Title || "")]));
    const items: FocusItem[] = [];
    const jobInfo = new Map<string, JobExtra>();
    for (const j of idx.openJobs as Job[]) {
      const c = idx.clientByKey.get(j.ClientKey);
      const stages = idx.stagesByService.get(j.ServiceKey || "") || [];
      const waitWhy = isOnHold(j) ? "On hold" : waitingForClient(j, stages) ? "With the client" : !inFinalise(j) && waitingForRecords(j, data.services, data.stageTemplates) ? "Waiting for records" : "";
      const blocked = !!waitWhy;
      jobInfo.set(j.Key, { stageNo: Number(j.StageNo) || 1, stages: stages.map((s) => String(s.Title || "")), hours: Number(j.EstimateHours) || 0 });
      items.push({
        key: j.Key, kind: "job", title: j.Title, client: String(c?.Title || j.ClientName || ""), clientKey: j.ClientKey,
        typeKey: j.ServiceKey ? `svc:${j.ServiceKey}` : "", typeName: svc.get(j.ServiceKey || "") || j.Title,
        due: String(j.Deadline || "").slice(0, 10), flagged: j.Priority === "urgent", blocked, waitWhy,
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
        waitWhy: t.status === "On hold" ? "On hold" : t.blockedReason ? `Blocked: ${t.blockedReason}` : "", step: type.toLowerCase() === "step",
        mine: same(t.owner) || (!t.owner && same(t.createdBy)), importance: String(c?.Importance || "normal"),
      });
    }
    const mine = items.filter((i) => i.mine);
    return { items, showingAll: !mine.length, jobInfo };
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
  if (document.documentElement.hasAttribute("data-calm-motion")) return;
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
  if (!prefs.on) return <FocusIntro onOn={() => change((p) => ({ ...p, on: true, updated: stamp() }))} />;
  return <FocusOn prefs={prefs} error={error} />;
}

function FocusIntro({ onOn }: { onOn: () => void }) {
  return (
    <div className="fo-page">
      <div className="card pad fo-intro">
        <h1>Focus mode</h1>
        <p>A calmer way to see your own work, designed with ADHD in mind. It's just for you: turning it on changes nothing for anyone else.</p>
        <ul>
          <li><strong>Now:</strong> one thing to do next, with Start, a focus timer, Done, Not now, Snooze and Break it down.</li>
          <li><strong>Four boxes:</strong> your work by how soon it's needed and how much energy it takes. Name the boxes your own way.</li>
          <li><strong>Points, levels and badges:</strong> for starting as well as finishing, with boss battles for big jobs. Your points are private unless you join the team leaderboard.</li>
          <li><strong>Getting started:</strong> pick your top 3 each day, dump thoughts into your inbox, and get a nudge when a timer runs long.</li>
          <li><strong>Calm:</strong> optionally hide counts, stop animation, show overdue work in a calm colour, and use larger text or a reading-friendly font across the app.</li>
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
  const { items, showingAll, jobInfo } = useFocusItems();
  const [everyone, setEveryone] = useState(false);
  const shown = useMemo(() => (prefs.mineOnly && !showingAll && !everyone ? items.filter((i) => i.mine) : items), [items, prefs.mineOnly, showingAll, everyone]);
  const all = useMemo(() => place(shown, prefs, today), [shown, prefs, today]);
  const placed = useMemo(() => applyFilters(all, prefs.filters, prefs, today), [all, prefs, today]);
  const { open } = useEditor();
  const openIt = (it: { kind: "job" | "task"; key: string }) => open(it.kind === "job" ? { kind: "job", key: it.key } : { kind: "task", key: it.key });
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const now = nextUp(placed, mood, prefs, today, skipped);
  const [toast, setToast] = useState<{ text: string; id: number }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [offer, setOffer] = useState<{ it: Placed; energy: Energy }>();
  const [breaking, setBreaking] = useState<Placed>();
  const targetMet = useRef((prefs.days[today] || 0) >= prefs.target);
  const boxes = useMemo(() => boxesOf(prefs.boxes), [prefs.boxes]);
  const tick = useNow(true, 1000);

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
  const count = (k: keyof Stats, by = 1) => changeFocus((p) => ({ ...bump(p, k, by), updated: stamp() }));

  const entries = useMemo(() => data.jobTime.map(readTime), [data.jobTime]);
  const running = runningTimer(entries);
  const job = (k: string) => data.jobs.find((j) => j.Key === k);
  const act = async (work: () => Promise<void>) => { setBusy(true); setProblem(""); try { await work(); } catch (e) { setProblem(e instanceof Error && e.message ? e.message : "That didn't save. Try again."); } finally { setBusy(false); } };
  const stopJobTimer = async (jobKey?: string) => {
    if (!running || (jobKey && running.jobKey !== jobKey)) return;
    const row = data.jobTime.find((r) => r.Key === running.key); if (row) await update("JobTime", row, stopPatch(running, new Date()));
  };
  const addTaskTime = async (key: string, hours: number) => {
    const row = (data.tasks as Row[]).find((r) => r.Key === key); if (!row || hours <= 0) return;
    await update("Tasks", row, { ActualHours: round2((Number(row.ActualHours) || 0) + hours), Updated: stamp(), Version: (Number(row.Version) || 0) + 1 });
  };

  const startWork = async (it: { key: string; kind: "job" | "task"; title: string; client: string }) => {
    if (it.kind === "job") {
      const j = job(it.key); if (!j) return;
      if (running?.jobKey !== it.key) {
        await stopJobTimer();
        const stages = idx.stagesByService.get(String(j.ServiceKey || "")) || [];
        const no = Number(j.StageNo) || 1;
        await create("JobTime", startRow(j, no, String(stages.find((s) => Number(s.StageNo) === no)?.Title || ""), user || "", new Date(), newKey));
      }
    } else {
      const t = data.tasks.find((r) => r.Key === it.key);
      if (t && readTask(t).status === "Open") await tasks.one(it.key, { status: "In progress" }, "Started");
    }
    changeFocus((p) => ({ ...p, updated: stamp(), last: { key: it.key, title: it.title, client: it.client, at: stamp() } }));
    const pts = awardFocus(`start:${it.key}:${today}`, POINTS.start);
    if (pts) { count("starts"); gained(pts, "you started"); }
  };
  const start = (it: Placed) => act(() => startWork(it));
  const startFocus = (it: { key: string; kind: "job" | "task"; title: string; client: string }) => act(async () => {
    await startWork(it);
    changeFocus((p) => ({ ...p, updated: stamp(), timer: { key: it.key, kind: it.kind, title: it.title, started: stamp(), minutes: p.sessionMinutes, phase: "focus" } }));
  });
  const done = (it: Placed) => act(async () => {
    const pts = donePoints(it, prefs);
    if (prefs.timer?.key === it.key) await endTimer(false);
    if (it.kind === "job") {
      await stopJobTimer(it.key);
      const got = awardFocus(`session:${it.key}:${today}`, pts);
      if (got) { count("sessions"); gained(got, "session done"); }
      setSkipped((s) => new Set(s).add(it.key));
    } else {
      const got = awardFocus(`done:${it.key}`, pts);
      if (got) {
        changeFocus((p) => {
          let n = bump(p, "done");
          if (it.quadrant === "urgent") n = bump(n, "urgent");
          if ((p.snoozes[it.key] || 0) >= 2) n = bump(n, "comeback");
          return { ...n, updated: stamp() };
        });
        gained(got, it.quadrant === "urgent" ? "urgent cleared" : "done");
      }
      await tasks.one(it.key, { status: "Done" }, "Completed");
    }
  });
  /** End the focus timer: record the time and give the points when a session was completed. */
  const endTimer = async (completed: boolean, then?: FocusTimer["phase"]) => {
    const t = prefs.timer; if (!t) return;
    if (t.phase === "focus") {
      const hrs = sessionHours(t, new Date());
      if (t.kind === "task") await addTaskTime(t.key, hrs);
      if (completed) { const got = awardFocus(`focus:${t.started}`, POINTS.session); if (got) { count("focus"); gained(got, "focus session"); } }
      if (then === "break" && t.kind === "job") await stopJobTimer(t.key);
    }
    changeFocus((p) => ({ ...p, updated: stamp(), timer: then === "break" ? { ...t, started: stamp(), minutes: p.breakMinutes, phase: "break" } : undefined }));
  };
  const notNow = (it: Placed) => setSkipped((s) => new Set(s).add(it.key));
  const snoozeIt = (it: Placed, until: string) => changeFocus((p) => snooze(p, it.key, until, stamp()));
  const replan = (it: Placed, date: string) => act(async () => {
    if (it.kind === "job") { const j = job(it.key); if (j) await update("Jobs", j, { PlannedDate: date }); }
    else await tasks.one(it.key, { due: date }, "Re-planned");
    setToast({ text: it.kind === "job" ? `Planned for ${date}. The deadline hasn't changed.` : `Now due ${date}`, id: Date.now() });
  });
  const setEnergy = (it: Placed, energy: Energy) => {
    if (it.energy === energy) return;
    changeFocus((p) => ({ ...p, updated: stamp(), energyByItem: { ...p.energyByItem, [it.key]: energy } }));
    if (it.typeKey) setOffer({ it, energy });
  };
  const forAll = () => {
    if (!offer) return;
    const k = offer.it.typeKey, e = offer.energy;
    changeFocus((p) => {
      const byItem = { ...p.energyByItem };
      for (const x of items) if (x.typeKey === k) delete byItem[x.key];
      return { ...p, updated: stamp(), energyByType: { ...p.energyByType, [k]: e }, energyByItem: byItem };
    });
    setOffer(undefined);
  };

  // bosses: big jobs of yours, worn down a stage at a time
  const bosses = useMemo(() => bossesOf(shown.filter((i) => i.kind === "job").map((i) => ({ ...i, ...(jobInfo.get(i.key) || { stageNo: 1, stages: [], hours: 0 }) }))), [shown, jobInfo]);
  useEffect(() => {
    const next: Record<string, number> = { ...prefs.bosses };
    let changed = false;
    for (const [k, was] of Object.entries(prefs.bosses)) {
      const j = data.jobs.find((x) => x.Key === k);
      if (!j) { delete next[k]; changed = true; continue; }
      const finished = j.Status === "Complete" || j.Status === "Done";
      if (finished) {
        const got = awardFocus(`boss:${k}`, BOSS_POINTS.slain);
        if (got) { count("bosses"); gained(got, "boss defeated"); }
        delete next[k]; changed = true;
      } else if ((Number(j.StageNo) || 1) > was) {
        const got = awardFocus(`hit:${k}:${Number(j.StageNo)}`, BOSS_POINTS.hit);
        if (got) gained(got, "a hit on the boss");
        next[k] = Number(j.StageNo) || 1; changed = true;
      }
    }
    for (const b of bosses) if (next[b.key] === undefined) { next[b.key] = b.max - b.hp + 1; changed = true; }
    if (changed) changeFocus((p) => ({ ...p, updated: stamp(), bosses: next }));
  }, [bosses, data.jobs]); // eslint-disable-line react-hooks/exhaustive-deps

  // top 3: all done today earns a bonus once
  const top3 = prefs.top3?.date === today ? prefs.top3.keys : undefined;
  const isDone = (k: string) => {
    const t = (data.tasks as Row[]).find((r) => r.Key === k);
    if (t) return ["Done", "Complete"].includes(String(t.Status));
    const j = data.jobs.find((x) => x.Key === k);
    return !j || j.Status === "Complete" || prefs.awarded.includes(`session:${k}:${today}`);
  };
  const top3Done = top3 ? top3.filter(isDone).length : 0;
  useEffect(() => {
    if (!top3?.length || top3Done < top3.length) return;
    const got = awardFocus(`top3:${today}`, POINTS.session);
    if (got) { count("top3"); gained(got, "top 3 done"); }
  }, [top3Done, top3?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const m = matrix(placed);
  // what the filters are hiding, so it's never a mystery
  const hiddenWaiting = prefs.filters.waiting ? 0 : applyFilters(all, { ...prefs.filters, waiting: true }, prefs, today).filter((i) => i.blocked).length;
  const hiddenSnoozed = prefs.filters.snoozed ? 0 : applyFilters(all, { ...prefs.filters, snoozed: true }, prefs, today).filter((i) => isSnoozed(i, prefs, today)).length;
  const level = levelOf(totalPoints(prefs));
  const hm = hhmm(tick);
  const titleOf = (k: string) => items.find((i) => i.key === k);

  return (
    <div className="fo-page">
      <div className="fo-head">
        <h1>Focus <span className="fo-level" title={`${totalPoints(prefs)} points in total`}>Level {level.level} · {level.name}</span></h1>
        <div className="fo-mood" role="group" aria-label="How much energy have you got?">
          <span className="muted">My energy</span>
          {MOODS.map(([k, label]) => <button key={k} type="button" className={`btn small${mood === k ? " primary" : ""}`} aria-pressed={mood === k} onClick={() => setMood(k)}>{label}</button>)}
        </div>
      </div>
      {(error || problem || tasks.error) && <p role="alert" className="fo-alert">{problem || tasks.error || error}</p>}

      {prefs.review && (
        <div className="fo-offer fo-review" role="status">
          <span><strong>Your boxes have changed,</strong> so all your work has been sorted again from scratch. Have a look through each box and move anything that's in the wrong place.</span>
          <button type="button" className="btn small" onClick={() => changeFocus((p) => ({ ...p, review: false, updated: stamp() }))}>I've reviewed them</button>
        </div>
      )}
      <WelcomeBack prefs={prefs} onCarryOn={(k) => { const it = items.find((i) => i.key === k); if (it) void startFocus(it); }} />
      {summaryDue(prefs, today, hm) && <DaySummary prefs={prefs} today={today} top3={top3} top3Done={top3Done} />}
      {!top3 && <Top3Pick placed={all.filter((i) => !i.blocked && !isSnoozed(i, prefs, today)).sort(byPressure).slice(0, 12)} today={today} />}

      <div className="card pad fo-capture">
        <strong>Quick capture</strong>
        <QuickAdd voice context={{ area: "inbox" }} placeholder="Type or speak a thought and press Enter. It goes to your Inbox to sort later." />
      </div>

      <PointsBar prefs={prefs} today={today} level={level} />
      {top3 && top3.length > 0 && (
        <div className="fo-top3" aria-label="Your top 3 today">
          <strong>Top 3 today</strong>
          {top3.map((k) => <span key={k} className={`fo-top3-item${isDone(k) ? " done" : ""}`}>{isDone(k) ? "✓ " : ""}{titleOf(k)?.title || "Finished"}</span>)}
          <button type="button" className="linkbtn" onClick={() => changeFocus((p) => ({ ...p, top3: undefined, updated: stamp() }))}>Change</button>
        </div>
      )}
      {showingAll && <p className="muted fo-note">Nothing is assigned to you, so this shows the practice's work.</p>}
      {!showingAll && prefs.mineOnly && <p className="muted fo-note"><button type="button" className="linkbtn" onClick={() => setEveryone((v) => !v)}>{everyone ? "Show only my work" : "Show everyone's work"}</button></p>}

      {prefs.timer && <TimerCard t={prefs.timer} now={tick} busy={busy} sound={prefs.sound} onEnd={(c, then) => act(() => endTimer(c, then))} onAgain={() => { const t = prefs.timer!; void startFocus({ key: t.key, kind: t.kind, title: t.title, client: titleOf(t.key)?.client || "" }); }} />}

      <NowCard it={now} boxes={boxes} running={!!now && running?.jobKey === now.key} timing={!!prefs.timer} busy={busy} today={today} onStart={start} onFocus={(it) => void startFocus(it)} onDone={done} onNotNow={notNow} onSnooze={snoozeIt} onReplan={replan} onBreak={setBreaking} onOpen={openIt} skipped={skipped.size} onReset={() => setSkipped(new Set())} minutes={prefs.sessionMinutes} />
      {breaking && <BreakDown it={breaking} remaining={(() => { const ji = jobInfo.get(breaking.key); return ji ? ji.stages.slice(Math.max(0, ji.stageNo - 1)) : []; })()} onClose={() => setBreaking(undefined)} onMade={(n) => { const got = awardFocus(`steps:${breaking.key}`, POINTS.start); count("steps"); if (got) gained(got, `${n} steps made`); setBreaking(undefined); }} />}

      {offer && (
        <div className="fo-offer" role="status">
          Moved to {offer.energy === "low" ? prefs.boxes.left : prefs.boxes.right}. Do the same for every <strong>{offer.it.kind === "job" ? (data.services.find((s) => `svc:${s.Key}` === offer.it.typeKey)?.Title || "job of this type") : offer.it.typeKey.slice(5)}</strong>?
          <button type="button" className="btn small" onClick={forAll}>Yes, all of them</button>
          <button type="button" className="linkbtn" onClick={() => setOffer(undefined)}>Just this one</button>
        </div>
      )}

      <FilterBar f={prefs.filters} items={all} hiddenWaiting={hiddenWaiting} hiddenSnoozed={hiddenSnoozed} showing={placed.length} total={all.length} />
      <div className="fo-matrix">
        <div className="fo-axis fo-axis-top" aria-hidden="true"><span>{prefs.boxes.left}</span><span>{prefs.boxes.right}</span></div>
        {boxes.map((q) => <Box key={q.key} q={q} prefs={prefs} list={m[q.key]} mood={mood} today={today} nowKey={now?.key} onEnergy={setEnergy} onReplan={replan} onOpen={openIt} />)}
      </div>
      <p className="muted fo-note">Rows come from the dates: anything due within {prefs.soonDays} working days, overdue or flagged urgent is in the top row. Drag a card left or right, or use its arrow, if it's in the wrong column.</p>

      <Bosses list={bosses} today={today} />
      <Badges prefs={prefs} today={today} />
      {prefs.leaderboard && <Leaderboard today={today} />}

      <FocusSettings prefs={prefs} />
      {toast && <div key={toast.id} className="fo-toast" role="status">{toast.text}</div>}
    </div>
  );
}

function PointsBar({ prefs, today, level }: { prefs: FocusPrefs; today: string; level: ReturnType<typeof levelOf> }) {
  const pts = prefs.days[today] || 0;
  const pc = Math.min(100, Math.round((pts / prefs.target) * 100));
  const st = streak(prefs, today);
  return (
    <div className="card pad fo-points" aria-label="Your points today">
      <div className="fo-points-top">
        <strong>{pts} / {prefs.target} points today</strong>
        <span className="muted">{totalPoints(prefs)} in total{level.to ? ` · ${level.to - totalPoints(prefs)} to level ${level.level + 1}` : ""} · {prefs.leaderboard ? "on the team leaderboard" : "private to you"}</span>
      </div>
      <div className="fo-bar" role="progressbar" aria-valuemin={0} aria-valuemax={prefs.target} aria-valuenow={pts}><i style={{ width: `${pc}%` }} /></div>
      <div className="fo-streak">
        <span>Target hit on <strong>{st.hit} of the last {st.of}</strong> working days</span>
        <span className="fo-dots" aria-hidden="true">{st.days.map((d) => <i key={d.date} className={d.hit ? "on" : ""} title={`${d.date}: ${d.points} points`} />)}</span>
      </div>
    </div>
  );
}

function NowCard({ it, boxes, running, timing, busy, today, minutes, onStart, onFocus, onDone, onNotNow, onSnooze, onReplan, onBreak, onOpen, skipped, onReset }: {
  it?: Placed; boxes: BoxDef[]; running: boolean; timing: boolean; busy: boolean; today: string; minutes: number; skipped: number; onReset: () => void;
  onStart: (it: Placed) => void; onFocus: (it: Placed) => void; onDone: (it: Placed) => void; onNotNow: (it: Placed) => void; onSnooze: (it: Placed, until: string) => void;
  onReplan: (it: Placed, date: string) => void; onBreak: (it: Placed) => void; onOpen: (it: Placed) => void;
}) {
  if (!it) return (
    <div className="card pad fo-now fo-now-empty">
      <h2>Nothing to pick right now</h2>
      <p className="muted">{skipped ? `You've put ${skipped} aside for now.` : "Everything is done, snoozed, waiting on a client or someone else, or hidden by your filters."}</p>
      {skipped > 0 && <button type="button" className="btn small" onClick={onReset}>Show them again</button>}
    </div>
  );
  const q = boxes.find((x) => x.key === it.quadrant)!;
  return (
    <div className={`card pad fo-now fo-q-${it.quadrant}`}>
      <div className="fo-now-label"><span>{q.icon} Now · {q.label}</span><span className="muted">{it.kind === "job" ? "Job" : "Task"}</span></div>
      <h2><button type="button" className="fo-open" onClick={() => onOpen(it)} title={`Open the ${it.kind}`}>{it.title}</button></h2>
      <p className="fo-now-meta">{it.client && <>{it.clientKey ? <a href={href("clients", it.clientKey, "work")}>{it.client}</a> : it.client} · </>}<span className={it.overdue ? "fo-late" : ""}>{dueText(today, it.due)}</span>{it.flagged && " · flagged urgent"}</p>
      <p className="muted fo-now-step">{it.kind === "job" ? "Done here means you've finished a stint on it for now. Start runs the job's timer, so your time is recorded." : "Start marks it in progress. The focus timer adds the time to the task. Done ticks it off."}</p>
      <div className="fo-now-actions">
        {!timing && <button type="button" className="btn primary" disabled={busy} onClick={() => onFocus(it)}><Icon name="clock" size={16} /> Focus for {minutes} min</button>}
        {running ? <span className="chip green">Timer running</span> : <button type="button" className="btn" disabled={busy} onClick={() => onStart(it)}>Start</button>}
        <button type="button" className="btn" disabled={busy} onClick={() => onDone(it)}><Icon name="check" size={16} /> {it.kind === "job" ? "Done for now" : "Done"}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => onBreak(it)}>Break it down</button>
        <button type="button" className="btn" disabled={busy} onClick={() => onNotNow(it)}>Not now</button>
        <SnoozeButton onPick={(d) => onSnooze(it, d)} today={today} disabled={busy} />
        {it.overdue && <ReplanButton it={it} today={today} onPick={(d) => onReplan(it, d)} />}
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

/** Pick a new date for overdue work. A job's statutory deadline never moves: this sets when you'll do it. */
function ReplanButton({ it, today, onPick, small }: { it: Placed; today: string; onPick: (d: string) => void; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState(nextWorkingDay(today));
  return (
    <span className="fo-snooze">
      <button type="button" className={small ? "linkbtn fo-replan" : "btn"} aria-expanded={open} onClick={() => setOpen((v) => !v)}>Re-plan</button>
      {open && (
        <span className="fo-snooze-menu fo-replan-menu" role="dialog" aria-label="Re-plan">
          <label>{it.kind === "job" ? "Work on it on" : "New due date"} <input type="date" value={d} min={today} onChange={(e) => setD(e.target.value)} /></label>
          {it.kind === "job" && <span className="muted">The statutory deadline stays as it is.</span>}
          <button type="button" className="btn small primary" disabled={!d} onClick={() => { onPick(d); setOpen(false); }}>Save</button>
        </span>
      )}
    </span>
  );
}

function Box({ q, list, mood, prefs, today, nowKey, onEnergy, onReplan, onOpen }: { q: BoxDef; list: Placed[]; mood: Mood; prefs: FocusPrefs; today: string; nowKey?: string; onEnergy: (it: Placed, e: Energy) => void; onReplan: (it: Placed, d: string) => void; onOpen: (it: Placed) => void }) {
  const [all, setAll] = useState(false);
  const [over, setOver] = useState(false);
  const faded = (mood === "low" && q.energy === "high") || (mood === "high" && q.energy === "low");
  // work you can start comes first; waiting and snoozed (when the filters show them) after
  const later = (x: Placed) => x.blocked || isSnoozed(x, prefs, today);
  const live = [...list.filter((x) => !later(x)), ...list.filter(later)];
  const ready = list.filter((x) => !later(x)).length;
  const shown = all ? live : live.slice(0, 6);
  const byKey = new Map(list.map((x) => [x.key, x]));
  const other = q.energy === "low" ? prefs.boxes.right : prefs.boxes.left;
  return (
    <section className={`card fo-box fo-q-${q.key}${faded ? " fo-faded" : ""}${over ? " fo-over" : ""}`} aria-label={`${q.label}: ${ready}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const raw = e.dataTransfer.getData("application/x-focus"); try { const it = JSON.parse(raw) as Placed; onEnergy(it, q.energy); } catch { /* not ours */ } }}>
      <header><h3>{q.icon} {q.label} <span className="fo-count">{ready}{live.length > ready ? ` + ${live.length - ready} later` : ""}</span></h3><span className="muted">{q.blurb}</span></header>
      {shown.length ? (
        <ul>
          {shown.map((it) => {
            const snoozedTo = isSnoozed(it, prefs, today) ? prefs.snoozed[it.key] : "";
            return (
              <li key={it.key} draggable className={`${it.key === nowKey ? "fo-is-now" : ""}${later(it) ? " fo-later" : ""}`} onDragStart={(e) => { e.dataTransfer.setData("application/x-focus", JSON.stringify(byKey.get(it.key))); e.dataTransfer.effectAllowed = "move"; }}>
                <div className="fo-item">
                  <button type="button" className="fo-open fo-title" onClick={() => onOpen(it)} title={`Open the ${it.kind}`}>{it.title}</button>
                  <span className="muted fo-sub">
                    <span className="fo-kind">{it.kind === "job" ? "Job" : it.step ? "Step" : "Task"}</span>
                    {it.client ? ` · ${it.client}` : ""} · <span className={it.overdue ? "fo-late" : ""}>{dueText(today, it.due)}</span>
                    {it.overdue && <> · <ReplanButton small it={it} today={today} onPick={(d) => onReplan(it, d)} /></>}
                  </span>
                  {(it.blocked || snoozedTo) && <span className="fo-why">{it.blocked ? `Can't start yet: ${it.waitWhy || "waiting on someone else"}` : `Snoozed until ${snoozedTo}`}</span>}
                </div>
                <button type="button" className="fo-energy" title={`Move to ${other}`} aria-label={`Move ${it.title} to ${other}`} onClick={() => onEnergy(it, it.energy === "low" ? "high" : "low")}>{q.energy === "low" ? "→" : "←"}</button>
              </li>
            );
          })}
        </ul>
      ) : <p className="muted fo-empty">Nothing here.</p>}
      {live.length > 6 && <button type="button" className="linkbtn" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${live.length}`}</button>}
    </section>
  );
}

/** Choose what the page shows. Kept with your Focus settings, so it's the same next time and on other computers. */
function FilterBar({ f, items, hiddenWaiting, hiddenSnoozed, showing, total }: { f: FocusFilters; items: Placed[]; hiddenWaiting: number; hiddenSnoozed: number; showing: number; total: number }) {
  const set = (patch: Partial<FocusFilters>) => changeFocus((p) => ({ ...p, filters: { ...p.filters, ...patch }, updated: stamp() }));
  const clients = useMemo(() => [...new Map(items.filter((i) => i.clientKey).map((i) => [i.clientKey, i.client || i.clientKey])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [items]);
  const on = filtersOn(f);
  return (
    <div className="fo-filters" role="group" aria-label="Filters">
      <div className="fo-seg" role="group" aria-label="Jobs or tasks">
        {([["all", "Jobs and tasks"], ["jobs", "Jobs"], ["tasks", "Tasks"]] as const).map(([k, l]) => <button key={k} type="button" className={f.kinds === k ? "on" : ""} aria-pressed={f.kinds === k} onClick={() => set({ kinds: k })}>{l}</button>)}
      </div>
      <label>Due <select value={f.due} onChange={(e) => set({ due: e.target.value as FocusFilters["due"] })}>
        <option value="any">Any time</option><option value="overdue">Overdue</option><option value="week">Within a week</option><option value="month">Within a month</option><option value="nodate">No date</option>
      </select></label>
      {clients.length > 0 && <label>Client <select value={f.client} onChange={(e) => set({ client: e.target.value })}><option value="">All clients</option>{clients.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>}
      <label className="fo-check"><input type="checkbox" checked={f.waiting} onChange={(e) => set({ waiting: e.target.checked })} /> Show work that can't be started yet{!f.waiting && hiddenWaiting ? ` (${hiddenWaiting})` : ""}</label>
      <label className="fo-check"><input type="checkbox" checked={f.snoozed} onChange={(e) => set({ snoozed: e.target.checked })} /> Show snoozed{!f.snoozed && hiddenSnoozed ? ` (${hiddenSnoozed})` : ""}</label>
      <label className="fo-check"><input type="checkbox" checked={f.steps} onChange={(e) => set({ steps: e.target.checked })} /> Show steps</label>
      <span className="muted fo-showing">Showing {showing} of {total}{on ? <> · <button type="button" className="linkbtn" onClick={() => set(defaultFilters())}>Clear filters</button></> : ""}</span>
    </div>
  );
}

/* ---------------------------------------------------------------- getting started */

function TimerCard({ t, now, busy, sound, onEnd, onAgain }: { t: FocusTimer; now: Date; busy: boolean; sound: boolean; onEnd: (completed: boolean, then?: FocusTimer["phase"]) => void; onAgain: () => void }) {
  const left = timerLeft(t, now);
  const up = left <= 0;
  const rang = useRef(false);
  useEffect(() => { if (up && !rang.current) { rang.current = true; if (sound) chime(); } if (!up) rang.current = false; }, [up, sound]);
  useEffect(() => {
    const was = document.title;
    if (up) document.title = t.phase === "focus" ? "⏰ Time for a break" : "⏰ Break's over";
    return () => { document.title = was; };
  }, [up, t.phase]);
  const pc = Math.min(100, Math.max(0, Math.round((1 - left / t.minutes) * 100)));
  return (
    <div className={`card pad fo-timer${t.phase === "break" ? " fo-timer-break" : ""}${up ? " fo-timer-up" : ""}`} role="timer" aria-live="polite">
      <div className="fo-timer-top">
        <span>{t.phase === "focus" ? "Focusing on" : "On a break from"} <strong>{t.title}</strong></span>
        <span className="fo-timer-clock">{up ? (t.phase === "focus" ? "Time's up" : "Break over") : mmss(left)}</span>
      </div>
      <div className="fo-bar"><i style={{ width: `${pc}%` }} /></div>
      <div className="fo-now-actions">
        {t.phase === "focus" && !up && <button type="button" className="btn" disabled={busy} onClick={() => onEnd(false)}>Stop</button>}
        {t.phase === "focus" && up && <>
          <button type="button" className="btn primary" disabled={busy} onClick={() => onEnd(true, "break")}>Take a break</button>
          <button type="button" className="btn" disabled={busy} onClick={() => { onEnd(true); onAgain(); }}>Keep going</button>
          <button type="button" className="btn" disabled={busy} onClick={() => onEnd(true)}>Stop here</button>
        </>}
        {t.phase === "break" && <>
          <button type="button" className={`btn${up ? " primary" : ""}`} disabled={busy} onClick={() => { onEnd(false); onAgain(); }}>Back to it</button>
          <button type="button" className="btn" disabled={busy} onClick={() => onEnd(false)}>Finish for now</button>
        </>}
      </div>
      {t.phase === "focus" && <p className="muted fo-note">{t.kind === "task" ? "The time goes on the task when you stop." : "The job's timer is running, so the time is recorded."}</p>}
    </div>
  );
}

function Top3Pick({ placed, today }: { placed: Placed[]; today: string }) {
  const [pick, setPick] = useState<string[]>([]);
  if (placed.length < 2) return null;
  const toggle = (k: string) => setPick((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length >= 3 ? p : [...p, k]));
  const save = (keys: string[]) => changeFocus((p) => ({ ...p, top3: { date: today, keys }, updated: stamp() }));
  return (
    <div className="card pad fo-pick">
      <h2>Pick your top 3 for today</h2>
      <p className="muted">Just three. They come first on the Now card, and finishing all three earns a bonus.</p>
      <ul>
        {placed.map((it) => (
          <li key={it.key}><label><input type="checkbox" checked={pick.includes(it.key)} disabled={!pick.includes(it.key) && pick.length >= 3} onChange={() => toggle(it.key)} /> <span>{it.title}{it.client ? <span className="muted"> · {it.client}</span> : ""} <span className={`muted${it.overdue ? " fo-late" : ""}`}>· {dueText(today, it.due)}</span></span></label></li>
        ))}
      </ul>
      <div className="row-wrap" style={{ gap: 8 }}>
        <button type="button" className="btn primary small" disabled={!pick.length} onClick={() => save(pick)}>Save my top {pick.length || 3}</button>
        <button type="button" className="linkbtn" onClick={() => save([])}>Not today</button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- breaking work down and coming back */

function BreakDown({ it, remaining, onClose, onMade }: { it: Placed; remaining: string[]; onClose: () => void; onMade: (n: number) => void }) {
  const { data, create, user } = useData();
  const [text, setText] = useState(() => suggestSteps(it.title, it.typeName, remaining).join("\n"));
  const [mins, setMins] = useState(10);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const steps = text.split(/\r?\n/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean).slice(0, 12);
  const make = async () => {
    setBusy(true); setProblem("");
    try {
      const parent = it.kind === "task" ? (data.tasks as Row[]).find((r) => r.Key === it.key) : undefined;
      for (const title of steps) {
        const made = newTaskRow({ title, clientKey: it.clientKey || undefined, jobKey: it.kind === "job" ? it.key : undefined, parentKey: it.kind === "task" ? it.key : undefined, area: parent ? (String(parent.Area || "") as never) || undefined : undefined }, { user: user || "", now: stamp(), key: newKey("T") });
        if (!made.row) throw new Error(made.error || "A step couldn't be made.");
        await create("Tasks", { ...made.row, EstimateMinutes: mins, Type: "Step" });
      }
      onMade(steps.length);
    } catch (e) { setProblem(e instanceof Error && e.message ? e.message : "That didn't save. Try again."); } finally { setBusy(false); }
  };
  return (
    <div className="card pad fo-break">
      <h2>Break it down: {it.title}</h2>
      <p className="muted">Small steps of 5 to 15 minutes. Change, add or remove lines; each line becomes a task {it.kind === "job" ? "on this job" : "under this one"}.</p>
      <textarea rows={Math.min(10, Math.max(4, steps.length + 1))} value={text} onChange={(e) => setText(e.target.value)} aria-label="Steps, one per line" />
      <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
        <label>Each step about <select value={mins} onChange={(e) => setMins(Number(e.target.value))}>{[5, 10, 15].map((n) => <option key={n} value={n}>{n} minutes</option>)}</select></label>
        <button type="button" className="btn primary small" disabled={busy || !steps.length} onClick={() => void make()}>{busy ? "Making…" : `Make ${steps.length} step${steps.length === 1 ? "" : "s"}`}</button>
        <button type="button" className="linkbtn" onClick={onClose}>Cancel</button>
      </div>
      {problem && <p role="alert" className="fo-alert">{problem}</p>}
    </div>
  );
}

function WelcomeBack({ prefs, onCarryOn }: { prefs: FocusPrefs; onCarryOn: (key: string) => void }) {
  const [away, setAway] = useState<number | undefined>(() => Number(store.get(AWAY_KEY)) || undefined);
  useEffect(() => {
    const on = () => {
      if (document.visibilityState === "hidden") store.set(AWAY_KEY, String(Date.now()));
      else setAway(Number(store.get(AWAY_KEY)) || undefined);
    };
    document.addEventListener("visibilitychange", on);
    const leave = () => store.set(AWAY_KEY, String(Date.now()));
    window.addEventListener("pagehide", leave);
    return () => { document.removeEventListener("visibilitychange", on); window.removeEventListener("pagehide", leave); };
  }, []);
  const dismiss = () => { store.set(AWAY_KEY, null); setAway(undefined); };
  if (!prefs.last || prefs.timer || !welcomeBack(prefs, new Date(), away)) return null;
  return (
    <div className="card pad fo-welcome" role="status">
      <span>👋 Welcome back. You were working on <strong>{prefs.last.title}</strong>{prefs.last.client ? ` for ${prefs.last.client}` : ""}. Carry on?</span>
      <div className="row-wrap" style={{ gap: 8 }}>
        <button type="button" className="btn primary small" onClick={() => { dismiss(); onCarryOn(prefs.last!.key); }}>Carry on</button>
        <button type="button" className="btn small" onClick={dismiss}>Something else</button>
      </div>
    </div>
  );
}

function DaySummary({ prefs, today, top3, top3Done }: { prefs: FocusPrefs; today: string; top3?: string[]; top3Done: number }) {
  const { data, user } = useData();
  const me = (user || "").trim().toLowerCase();
  const finished = (data.tasks as Row[]).map(readTask).filter((t) => (t.status === "Done" || t.status === "Complete") && t.completedAt.slice(0, 10) === today && t.completedBy.trim().toLowerCase() === me);
  const hours = round2(data.jobTime.map(readTime).filter((e) => e.by.trim().toLowerCase() === me && e.started.slice(0, 10) === today && e.ended).reduce((t, e) => t + e.hours, 0));
  const sessions = prefs.awarded.filter((a) => a.startsWith(`focus:${today}`)).length;
  return (
    <div className="card pad fo-summary">
      <h2>Today, in short</h2>
      <ul>
        <li><strong>{prefs.days[today] || 0}</strong> points (target {prefs.target})</li>
        <li><strong>{finished.length}</strong> task{finished.length === 1 ? "" : "s"} finished{finished.length ? `: ${finished.slice(0, 4).map((t) => t.title).join(", ")}${finished.length > 4 ? "…" : ""}` : ""}</li>
        <li><strong>{hours}h</strong> recorded on jobs, <strong>{sessions}</strong> focus session{sessions === 1 ? "" : "s"}</li>
        {top3 && top3.length > 0 && <li>Top 3: <strong>{top3Done} of {top3.length}</strong> done</li>}
      </ul>
      <p className="muted">Whatever's left will still be here tomorrow. Well done for today.</p>
      <button type="button" className="btn small" onClick={() => changeFocus((p) => ({ ...p, summaryDate: today, updated: stamp() }))}>Close for today</button>
    </div>
  );
}

/* ---------------------------------------------------------------- game */

function Bosses({ list, today }: { list: ReturnType<typeof bossesOf>; today: string }) {
  if (!list.length) return null;
  return (
    <section className="card pad fo-bosses" aria-label="Boss battles">
      <h2>🐉 Boss battles</h2>
      <p className="muted">Your big jobs. Each stage you move on is a hit (+{BOSS_POINTS.hit}); finishing the job defeats the boss (+{BOSS_POINTS.slain}).</p>
      <ul>
        {list.map((b) => (
          <li key={b.key}>
            <div className="fo-boss-top"><a href={href("clients", b.clientKey, "work")}><strong>{b.title}</strong></a><span className="muted">{b.client} · {dueText(today, b.due)}</span></div>
            <div className="fo-hp" role="meter" aria-label="Boss health" aria-valuemin={0} aria-valuemax={b.max} aria-valuenow={b.hp}><i style={{ width: `${Math.round((b.hp / b.max) * 100)}%` }} /></div>
            <span className="muted fo-sub">{b.hp} of {b.max} health left{b.stage ? ` · now at ${b.stage}` : ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Badges({ prefs, today }: { prefs: FocusPrefs; today: string }) {
  const list = badges(prefs, today);
  const got = list.filter((b) => b.got).length;
  return (
    <details className="card pad fo-badges">
      <summary>🏅 Badges <span className="muted">{got} of {list.length}</span></summary>
      <ul>
        {list.map((b) => (
          <li key={b.key} className={b.got ? "got" : ""}>
            <span className="fo-badge-icon" aria-hidden="true">{b.icon}</span>
            <span><strong>{b.name}</strong><span className="muted fo-sub">{b.how}{b.progress ? ` · ${b.progress}` : ""}</span></span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Leaderboard({ today }: { today: string }) {
  const { data, user } = useData();
  const rows = useMemo(() => {
    const entries = data.settings.filter((r) => String(r.Key || "").startsWith("focus:")).flatMap((r) => {
      try { const p = readFocus(JSON.parse(String(r.Value || "null"))); return p ? [{ user: String(r.Key).slice(6), prefs: p }] : []; } catch { return []; }
    });
    return leaderboard(entries, today);
  }, [data.settings, today]);
  const me = focusKey(user || "").slice(6);
  const name = (u: string) => (u.includes("@") ? u.split("@")[0] : u).replace(/[._]/g, " ");
  return (
    <section className="card pad fo-leader" aria-label="Team leaderboard">
      <h2>🏆 This week</h2>
      {rows.length < 2 ? <p className="muted">Only you have joined so far. It shows once someone else turns it on too.</p> : (
        <ol>{rows.map((r) => <li key={r.user} className={r.user === me ? "me" : ""}><span>{name(r.user)}</span><strong>{r.points}</strong></li>)}</ol>
      )}
      <p className="muted fo-note">Only people who have joined are shown, with their points for this week. Nothing else is shared.</p>
    </section>
  );
}

/* ---------------------------------------------------------------- settings */

function FocusSettings({ prefs }: { prefs: FocusPrefs }) {
  const set = (patch: Partial<FocusPrefs>) => changeFocus((p) => ({ ...p, ...patch, updated: stamp() }));
  const setCalm = (patch: Partial<Calm>) => changeFocus((p) => ({ ...p, calm: { ...p.calm, ...patch }, updated: stamp() }));
  const choices = choicesCleared(prefs);
  return (
    <details className="card pad fo-settings">
      <summary><Icon name="sliders" size={16} /> Focus mode settings</summary>
      <h3>General</h3>
      <div className="fo-settings-grid">
        <label>Counts as soon: due within <input type="number" min={1} max={40} value={prefs.soonDays} onChange={(e) => set({ soonDays: Math.max(1, Math.min(40, Number(e.target.value) || 1)) })} /> working days</label>
        <label>Daily points target <input type="number" min={5} max={1000} step={5} value={prefs.target} onChange={(e) => set({ target: Math.max(5, Math.min(1000, Number(e.target.value) || 5)) })} /></label>
        <label><input type="checkbox" checked={prefs.mineOnly} onChange={(e) => set({ mineOnly: e.target.checked })} /> Only my own work</label>
        <label><input type="checkbox" checked={prefs.celebrate} onChange={(e) => set({ celebrate: e.target.checked })} /> Confetti when I hit my target</label>
        <label><input type="checkbox" checked={prefs.sound} onChange={(e) => set({ sound: e.target.checked })} /> Play a sound for points and timers</label>
      </div>

      <BoxSettings prefs={prefs} />

      <h3>Getting started</h3>
      <div className="fo-settings-grid">
        <label>Focus timer <input type="number" min={5} max={120} value={prefs.sessionMinutes} onChange={(e) => set({ sessionMinutes: Math.max(5, Math.min(120, Number(e.target.value) || 25)) })} /> minutes on</label>
        <label>Break <input type="number" min={1} max={60} value={prefs.breakMinutes} onChange={(e) => set({ breakMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 5)) })} /> minutes</label>
        <label>Nudge me when a timer has run <input type="number" min={20} max={480} step={5} value={prefs.nudgeMinutes} onChange={(e) => set({ nudgeMinutes: Math.max(20, Math.min(480, Number(e.target.value) || 90)) })} /> minutes</label>
        <label><input type="checkbox" checked={prefs.summary} onChange={(e) => set({ summary: e.target.checked })} /> End-of-day summary after <input type="time" value={prefs.summaryAt} onChange={(e) => set({ summaryAt: e.target.value || "16:30" })} /></label>
      </div>

      <h3>Calm (applies across the whole app)</h3>
      <div className="fo-settings-grid">
        <label><input type="checkbox" checked={prefs.calm.counts} onChange={(e) => setCalm({ counts: e.target.checked })} /> Hide counts and number badges</label>
        <label><input type="checkbox" checked={prefs.calm.motion} onChange={(e) => setCalm({ motion: e.target.checked })} /> No animation</label>
        <label><input type="checkbox" checked={prefs.calm.overdue} onChange={(e) => setCalm({ overdue: e.target.checked })} /> Overdue work in a calm colour, counted in working days</label>
        <label>Text size <select value={prefs.calm.text} onChange={(e) => setCalm({ text: e.target.value as Calm["text"] })}><option value="normal">Normal</option><option value="large">Large</option><option value="larger">Larger</option></select></label>
        <label>Font <select value={prefs.calm.font} onChange={(e) => setCalm({ font: e.target.value as Calm["font"] })}><option value="standard">Standard</option><option value="reading">Reading-friendly (Lexend)</option></select></label>
      </div>

      <h3>Game</h3>
      <div className="fo-settings-grid">
        <label><input type="checkbox" checked={prefs.leaderboard} onChange={(e) => set({ leaderboard: e.target.checked })} /> Join the team leaderboard (shares only my points for the week, with others who have joined)</label>
      </div>
      <p className="muted">Points: {POINTS.start} for starting, {POINTS.done} for finishing a task or a stint on a job, {POINTS.session} for a completed focus session, +{POINTS.urgentBonus} for clearing something urgent, +{POINTS.snoozedBonus} for finishing something you'd snoozed twice, {POINTS.session} for finishing your top 3. Tasks you tick off anywhere in the app count too.</p>
      <div className="row-wrap" style={{ gap: 8 }}>
        {choices > 0 && <button type="button" className="btn small" onClick={() => set({ energyByItem: {}, energyByType: {}, notSoon: {} })}>Forget my {choices} energy choice{choices === 1 ? "" : "s"}</button>}
        <button type="button" className="btn small" onClick={() => set({ on: false })}>Turn off Focus mode</button>
      </div>
    </details>
  );
}

/** Name your four boxes and say which words put work in each column. Saving re-sorts everything, so you're warned first. */
function BoxSettings({ prefs }: { prefs: FocusPrefs }) {
  const [draft, setDraft] = useState<Boxes>(prefs.boxes);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { setDraft(prefs.boxes); }, [prefs.boxes]);
  const changed = boxesDiffer(draft, prefs.boxes);
  const choices = choicesCleared(prefs);
  const preset = (key: string) => {
    const p = BOX_PRESETS.find((x) => x.key === key);
    setDraft((d) => (p ? { ...d, ...JSON.parse(JSON.stringify(p.boxes)), preset: key } : { ...d, preset: "custom" }));
  };
  const name = (q: keyof Boxes["names"], patch: Partial<Boxes["names"]["urgent"]>) => setDraft((d) => ({ ...d, preset: "custom", names: { ...d.names, [q]: { ...d.names[q], ...patch } } }));
  const order = boxesOf(draft);
  return (
    <div className="fo-boxset">
      <h3>Your four boxes</h3>
      <p className="muted">Name the boxes the way you think about your work, and say which words mean the left or right column. The top row is always work needed soon.</p>
      <label>Start from <select value={BOX_PRESETS.some((p) => p.key === draft.preset) ? draft.preset : "custom"} onChange={(e) => preset(e.target.value)}>
        {BOX_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
        <option value="custom">My own names</option>
      </select></label>
      <div className="fo-boxset-cols">
        <label>Left column means <input value={draft.left} maxLength={40} onChange={(e) => setDraft((d) => ({ ...d, preset: "custom", left: e.target.value }))} /></label>
        <label>Right column means <input value={draft.right} maxLength={40} onChange={(e) => setDraft((d) => ({ ...d, preset: "custom", right: e.target.value }))} /></label>
      </div>
      <div className="fo-boxset-grid">
        {order.map((q) => (
          <fieldset key={q.key}>
            <legend>{q.soon ? "Soon" : "No rush"} · {q.energy === "low" ? "left" : "right"}</legend>
            <div className="fo-boxset-name">
              <input aria-label={`Icon for ${q.label}`} className="fo-boxset-icon" value={draft.names[q.key].icon} maxLength={8} onChange={(e) => name(q.key, { icon: e.target.value })} />
              <input aria-label={`Name for the ${q.soon ? "soon" : "no rush"} ${q.energy === "low" ? "left" : "right"} box`} value={draft.names[q.key].label} maxLength={30} onChange={(e) => name(q.key, { label: e.target.value })} />
            </div>
            <input aria-label={`Description for ${q.label}`} value={draft.names[q.key].blurb} maxLength={80} onChange={(e) => name(q.key, { blurb: e.target.value })} />
          </fieldset>
        ))}
      </div>
      <div className="fo-boxset-cols">
        <label>Words that mean the left column <textarea rows={2} value={draft.leftWords} placeholder="e.g. chase, bank rec, filing" onChange={(e) => setDraft((d) => ({ ...d, preset: "custom", leftWords: e.target.value }))} /></label>
        <label>Words that mean the right column <textarea rows={2} value={draft.rightWords} placeholder="e.g. review, tax planning, accounts" onChange={(e) => setDraft((d) => ({ ...d, preset: "custom", rightWords: e.target.value }))} /></label>
      </div>
      {!confirm ? (
        <div className="row-wrap" style={{ gap: 8 }}>
          <button type="button" className="btn small primary" disabled={!changed} onClick={() => setConfirm(true)}>Save my boxes</button>
          {changed && <button type="button" className="linkbtn" onClick={() => setDraft(prefs.boxes)}>Undo changes</button>}
          {!changed && boxesDiffer(prefs.boxes, defaultBoxes()) && <button type="button" className="linkbtn" onClick={() => setDraft(defaultBoxes())}>Back to the standard boxes</button>}
        </div>
      ) : (
        <div className="fo-warn" role="alertdialog" aria-label="Change your boxes?">
          <strong>⚠️ This will move all your current work.</strong>
          <p>Everything is sorted into the new boxes from scratch{choices ? `, and the ${choices} energy choice${choices === 1 ? "" : "s"} you've made for items and types of work will be cleared` : ""}. You'll need to review each box again and move anything that's in the wrong place.</p>
          <div className="row-wrap" style={{ gap: 8 }}>
            <button type="button" className="btn small primary" onClick={() => { changeFocus((p) => applyBoxes(p, { ...draft, left: draft.left.trim() || "Left", right: draft.right.trim() || "Right" }, stamp())); setConfirm(false); }}>Yes, change my boxes</button>
            <button type="button" className="btn small" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
