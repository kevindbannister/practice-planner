// Focus mode's nudge, anywhere in the app: when your job timer (or a focus session) has run well past plan, a gentle
// suggestion to take a break. Hyperfocus is easy to fall into; this is the tap on the shoulder. Only with Focus mode on.
import { useEffect, useMemo, useState } from "react";
import { lengthText, readTime, runningTimer, stopPatch } from "../lib/jobTime";
import { runningLong, timerLeft } from "../lib/focus";
import { useData } from "./data";
import { changeFocus, useFocus } from "./focusStore";

export function FocusNudge() {
  const { prefs } = useFocus();
  const { data, user, update } = useData();
  const [now, setNow] = useState(() => new Date());
  const [quietUntil, setQuietUntil] = useState(0);
  useEffect(() => { if (!prefs.on) return; const t = window.setInterval(() => setNow(new Date()), 30000); return () => window.clearInterval(t); }, [prefs.on]);
  const me = (user || "").trim().toLowerCase();
  const timer = useMemo(() => { const r = runningTimer(data.jobTime.map(readTime)); return r && r.by.trim().toLowerCase() === me ? r : undefined; }, [data.jobTime, me]);
  if (!prefs.on || now.getTime() < quietUntil) return null;
  const job = timer && runningLong(timer.started, now, prefs.nudgeMinutes) ? data.jobs.find((j) => j.Key === timer.jobKey) : undefined;
  const over = prefs.timer?.phase === "focus" && timerLeft(prefs.timer, now) <= -15;
  if (!job && !over) return null;
  const mins = job ? (now.getTime() - Date.parse(timer!.started)) / 3600000 : 0;
  const stop = async () => {
    const row = timer && data.jobTime.find((r) => r.Key === timer.key);
    if (row && timer) { try { await update("JobTime", row, stopPatch(timer, new Date())); } catch { /* the timer keeps running; try again from the job */ } }
    if (prefs.timer) changeFocus((p) => ({ ...p, timer: undefined, updated: new Date().toISOString() }));
    setQuietUntil(Date.now() + 10 * 60000);
  };
  return (
    <div className="fo-nudge" role="status">
      <span>☕ {job ? <>You've been on <strong>{job.Title}</strong> for {lengthText(mins)}.</> : <>Your focus session ended a while ago.</>} Time for a stretch and a drink?</span>
      <div className="row-wrap" style={{ gap: 6 }}>
        {job && <button type="button" className="btn small" onClick={() => void stop()}>Stop the timer</button>}
        <button type="button" className="btn small" onClick={() => setQuietUntil(Date.now() + 30 * 60000)}>Keep going (30 min)</button>
      </div>
    </div>
  );
}
