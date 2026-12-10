// Focus mode's settings and points for the person signed in (lib/focus.ts). Kept on this device at once, and saved to the
// person's own entry in the practice's Settings list (focusKey) a moment later, so it follows them between computers.
// Copies from two devices are merged: settings from whichever changed last, points from both, so nothing earned is lost.
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { FocusPrefs, POINTS, award, defaultFocus, mergeFocus, readFocus, sameFocus } from "../lib/focus";
import { readTask } from "../lib/work/model";
import { todayIso } from "../lib/domain";
import { Row } from "../lib/schema";
import { readSetting, useData } from "./data";

export const focusKey = (user: string) => `focus:${user.trim().toLowerCase()}`;
const cacheKey = (user: string) => `pp.focus.${user.trim().toLowerCase()}`;

type State = { user: string; prefs: FocusPrefs; dirty: boolean; error: string };
let state: State = { user: "", prefs: defaultFocus(), dirty: false, error: "" };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const cache = (user: string, p: FocusPrefs) => { if (!user) return; try { localStorage.setItem(cacheKey(user), JSON.stringify(p)); } catch { /* this visit only */ } };
const fromCache = (user: string): FocusPrefs | undefined => { try { return readFocus(JSON.parse(localStorage.getItem(cacheKey(user)) || "null")); } catch { return undefined; } };

function useState_(): State { return useSyncExternalStore(subscribe, () => state, () => state); }

/** Change the prefs: shows at once, kept on this device, and saved to the account shortly after. */
export function changeFocus(f: (p: FocusPrefs) => FocusPrefs) {
  const next = f(state.prefs);
  if (next === state.prefs) return;
  cache(state.user, next);
  state = { ...state, prefs: next, dirty: true, error: "" };
  emit();
}
/** Give points once for an event; returns how many were given (0 if already given). */
export function awardFocus(id: string, points: number): number {
  const r = award(state.prefs, id, points, todayIso(), new Date().toISOString());
  if (r.gained) changeFocus(() => r.prefs);
  return r.gained;
}

export function useFocus(): { prefs: FocusPrefs; error: string; change: typeof changeFocus } {
  const s = useState_();
  return { prefs: s.prefs, error: s.error, change: changeFocus };
}
export const useFocusOn = () => useState_().prefs.on;

/** Keeps this device and the account in step, and gives points for your own tasks finished anywhere in the app. Renders nothing. */
export function FocusSync() {
  const { status, data, user, saveSetting } = useData();
  const s = useState_();
  const me = (user || "").trim();
  const account = useMemo(() => (me ? readFocus(readSetting<unknown>(data.settings, focusKey(me))) : undefined), [data.settings, me]);

  // who is signed in: start from what this device remembered for them
  useEffect(() => {
    if (me === state.user) return;
    state = { user: me, prefs: (me && fromCache(me)) || defaultFocus(), dirty: false, error: "" };
    emit();
  }, [me]);

  // the account's copy arrived or changed (another device saved): merge it in
  useEffect(() => {
    if (!account || state.user !== me) return;
    const merged = mergeFocus(account, state.prefs);
    const needsSave = !sameFocus(merged, account);
    if (!sameFocus(merged, state.prefs)) { cache(me, merged); state = { ...state, prefs: merged, dirty: needsSave || state.dirty }; emit(); }
    else if (!needsSave && state.dirty) { state = { ...state, dirty: false }; emit(); }
  }, [account, me]);

  // save a moment after a change, so a burst of changes is one save
  const latest = useRef({ saveSetting, account });
  latest.current = { saveSetting, account };
  useEffect(() => {
    if (!s.dirty || status !== "ready" || !me) return;
    const t = window.setTimeout(async () => {
      const sending = latest.current.account ? mergeFocus(latest.current.account, state.prefs) : state.prefs;
      try {
        await latest.current.saveSetting(focusKey(me), sending);
        if (sameFocus(state.prefs, sending) || state.prefs.updated <= sending.updated) state = { ...state, dirty: false, error: "" };
        emit();
      } catch (e) {
        state = { ...state, dirty: false, error: `Focus mode couldn't save to your account${e instanceof Error && e.message ? ` (${e.message})` : ""}. It is kept on this computer and will try again with your next change.` };
        emit();
      }
    }, 1500);
    return () => window.clearTimeout(t);
  }, [s.dirty, s.prefs, status, me]);

  // your own tasks ticked off today, wherever in the app: points, once each
  useEffect(() => {
    if (!s.prefs.on || !me || status !== "ready") return;
    const today = todayIso();
    for (const r of data.tasks as Row[]) {
      const t = readTask(r);
      if ((t.status === "Done" || t.status === "Complete") && t.completedAt.slice(0, 10) === today && t.completedBy.trim().toLowerCase() === me.toLowerCase()) awardFocus(`done:${t.key}`, POINTS.done);
    }
  }, [data.tasks, s.prefs.on, me, status]);

  // Calm settings apply across the whole app while Focus mode is on
  const calm = s.prefs.on ? s.prefs.calm : undefined;
  useEffect(() => { applyCalm(calm); }, [calm?.counts, calm?.motion, calm?.overdue, calm?.text, calm?.font]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}

const READING_FONT = "https://fonts.googleapis.com/css2?family=Lexend:wght@400;600;700&display=swap";
/** Put the calm settings on the page: attributes the stylesheet reads, and the reading font when it's chosen. */
export function applyCalm(c?: { counts: boolean; motion: boolean; overdue: boolean; text: string; font: string }) {
  const h = document.documentElement;
  const flag = (name: string, on: boolean, value = "") => (on ? h.setAttribute(name, value) : h.removeAttribute(name));
  flag("data-calm-counts", !!c?.counts); flag("data-calm-motion", !!c?.motion); flag("data-calm-overdue", !!c?.overdue);
  flag("data-text", !!c && c.text !== "normal", c?.text || ""); flag("data-font", c?.font === "reading", "reading");
  if (c?.font === "reading" && !document.getElementById("pp-reading-font")) {
    const l = document.createElement("link"); l.id = "pp-reading-font"; l.rel = "stylesheet"; l.href = READING_FONT; document.head.appendChild(l);
  }
}
/** Whether overdue work should be shown calmly, in working days (Focus mode's calm setting). */
export const useCalmOverdue = () => { const p = useState_().prefs; return p.on && p.calm.overdue; };
