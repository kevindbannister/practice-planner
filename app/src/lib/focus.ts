// Focus mode: a view of your own work designed with ADHD in mind. Each person turns it on for themselves; nothing here changes
// what anyone else sees.
//
// - The energy matrix: every open job and task goes in one of four boxes, by how soon it is needed (from its dates, worked out
//   for you) and how much energy it takes (a first guess from the type of work, which you can change for one item or for
//   every item of that type).
// - Now: the single next thing to do, picked from the box that suits how much energy you have.
// - Points: for starting as well as finishing. Streaks forgive a missed day ("4 of the last 5"). Points are your own: they are
//   never shown to anyone else or used to judge performance.
//
// - Your own four boxes: rename them and say which words mean routine or thinking work (changing them re-sorts everything).
// - Game: levels, badges and boss battles (a big job worn down stage by stage); an opt-in team leaderboard.
// - Calm: fewer counts and no animation app-wide, larger text, a reading-friendly font, overdue work in a calm colour.
// - Getting started: a focus timer that records time, a nudge when a timer runs long, top 3 for the day, quick capture.
// - Breaking work down and coming back: small steps, welcome back after a break, an end-of-day summary.
//
// Everything is kept in one setting per person (focusKey), so it follows them between computers.

export type Energy = "low" | "high";
export type Quadrant = "urgent" | "deadline" | "admin" | "creative";
export type Mood = "low" | "medium" | "high";

export type BoxText = { label: string; icon: string; blurb: string };
export type Boxes = {
  preset: string;
  names: Record<Quadrant, BoxText>;
  /** What the two columns mean (left is routine / low energy, right is thinking / high energy). */
  left: string; right: string;
  /** Extra words (comma separated) that put work in the left or right column, checked before the built-in guess. */
  leftWords: string; rightWords: string;
};
export const BOX_PRESETS: { key: string; name: string; boxes: Omit<Boxes, "preset" | "leftWords" | "rightWords"> }[] = [
  { key: "standard", name: "Urgent, Deadline, Admin, Creative", boxes: { left: "Low energy · routine", right: "High energy · thinking", names: {
    urgent: { label: "Urgent", icon: "⚡", blurb: "Quick and needed soon" }, deadline: { label: "Deadline", icon: "🎯", blurb: "Thinking work with a date coming" },
    admin: { label: "Admin", icon: "📋", blurb: "Routine, no rush" }, creative: { label: "Creative", icon: "💡", blurb: "Thinking work, no rush" } } } },
  { key: "wins", name: "Quick wins, Deep work, Routine, Ideas", boxes: { left: "Quick and easy", right: "Needs a clear head", names: {
    urgent: { label: "Quick wins", icon: "✅", blurb: "Easy, and needed soon" }, deadline: { label: "Deep work", icon: "🧠", blurb: "Hard thinking with a date coming" },
    admin: { label: "Routine", icon: "🔁", blurb: "Easy, whenever" }, creative: { label: "Ideas", icon: "🌱", blurb: "Hard thinking, whenever" } } } },
  { key: "batch", name: "Do now, Schedule, Batch, Explore", boxes: { left: "Can do on autopilot", right: "Needs focus time", names: {
    urgent: { label: "Do now", icon: "🔥", blurb: "Small and pressing" }, deadline: { label: "Schedule", icon: "📅", blurb: "Book focus time before the date" },
    admin: { label: "Batch", icon: "📦", blurb: "Group these and do them together" }, creative: { label: "Explore", icon: "🧭", blurb: "When you have the headspace" } } } },
];
export const defaultBoxes = (): Boxes => ({ preset: "standard", ...JSON.parse(JSON.stringify(BOX_PRESETS[0].boxes)), leftWords: "", rightWords: "" });
const QPOS: { key: Quadrant; soon: boolean; energy: Energy }[] = [
  { key: "urgent", soon: true, energy: "low" }, { key: "deadline", soon: true, energy: "high" },
  { key: "admin", soon: false, energy: "low" }, { key: "creative", soon: false, energy: "high" },
];
export type BoxDef = { key: Quadrant; label: string; icon: string; soon: boolean; energy: Energy; blurb: string };
/** The four boxes as this person has named them, in screen order (top row first, left column first). */
export const boxesOf = (b: Boxes = defaultBoxes()): BoxDef[] => QPOS.map((q) => ({ ...q, ...b.names[q.key] }));
export const QUADRANTS: BoxDef[] = boxesOf();
export const quadrantOf = (soon: boolean, energy: Energy): Quadrant => (soon ? (energy === "low" ? "urgent" : "deadline") : energy === "low" ? "admin" : "creative");
/** Whether a change to the boxes changes how work is sorted or named, so the person is warned and asked to review. */
export const boxesDiffer = (a: Boxes, b: Boxes) => JSON.stringify({ ...a, preset: "" }) !== JSON.stringify({ ...b, preset: "" });
const wordList = (t: string) => t.split(/[,\n]/).map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 2).slice(0, 60);
const hasWord = (name: string, words: string[]) => { const t = ` ${name.toLowerCase().replace(/[^a-z0-9&]+/g, " ")} `; return words.some((w) => t.includes(` ${w.replace(/[^a-z0-9&]+/g, " ").trim()} `)); };

export type FocusPrefs = {
  on: boolean;
  updated: string;
  /** Work due within this many working days counts as "soon". */
  soonDays: number;
  /** Points to aim for each day. */
  target: number;
  celebrate: boolean;
  sound: boolean;
  /** Only my own work, not the whole practice's. */
  mineOnly: boolean;
  /** Energy chosen for one job or task (by its Key). */
  energyByItem: Record<string, Energy>;
  /** Put in a "no rush" box by hand although its date or flag says soon (by Key), with the date it had then ("" if none).
   *  It counts as not soon only while that date is unchanged, so a new date sorts it again. */
  notSoon: Record<string, string>;
  /** Energy chosen for a type of work: a service ("svc:<ServiceKey>") or a task type ("type:<Type>"). */
  energyByType: Record<string, Energy>;
  /** Snoozed until this date (yyyy-mm-dd), by Key. */
  snoozed: Record<string, string>;
  /** How often each item has been snoozed, for the bonus when it is finally done. */
  snoozes: Record<string, number>;
  /** Points by day (yyyy-mm-dd). */
  days: Record<string, number>;
  /** The points already given, so nothing scores twice (e.g. "done:T12", "start:J4:2026-12-09"). */
  awarded: string[];
  /** Your four boxes; after a change, review is true until you say you've looked them over. */
  boxes: Boxes; review: boolean;
  /** Counts for badges. */
  stats: Stats;
  /** Big jobs being fought as bosses: the stage each was at when last seen. */
  bosses: Record<string, number>;
  /** Show my weekly points to others who have also opted in. */
  leaderboard: boolean;
  calm: Calm;
  /** Focus timer: minutes on, minutes off; nudge when any timer has run this many minutes. */
  sessionMinutes: number; breakMinutes: number; nudgeMinutes: number;
  timer?: FocusTimer;
  top3?: { date: string; keys: string[] };
  /** The last thing you started, for "welcome back". */
  last?: { key: string; title: string; client: string; at: string };
  /** End-of-day summary: shown after this time (hh:mm), once a day. */
  summary: boolean; summaryAt: string; summaryDate: string;
  filters: FocusFilters;
};
/** What the Focus page shows. Waiting and snoozed work is shown in the boxes when asked for, but never picked for Now. */
export type FocusFilters = { kinds: "all" | "jobs" | "tasks"; waiting: boolean; snoozed: boolean; steps: boolean; due: "any" | "overdue" | "week" | "month" | "nodate"; client: string };
export const defaultFilters = (): FocusFilters => ({ kinds: "all", waiting: false, snoozed: false, steps: true, due: "any", client: "" });
export const filtersOn = (f: FocusFilters) => { const d = defaultFilters(); return (Object.keys(d) as (keyof FocusFilters)[]).filter((k) => f[k] !== d[k]).length; };
function readFilters(v: unknown): FocusFilters {
  const d = defaultFilters(); if (!isObj(v)) return d;
  return {
    kinds: v.kinds === "jobs" || v.kinds === "tasks" ? v.kinds : "all", waiting: v.waiting === true, snoozed: v.snoozed === true, steps: v.steps !== false,
    due: v.due === "overdue" || v.due === "week" || v.due === "month" || v.due === "nodate" ? v.due : "any", client: typeof v.client === "string" ? v.client.slice(0, 80) : "",
  };
}
/**
 * The work the filters let through. Waiting (can't be started yet) and snoozed work only when asked for. "This week" is due
 * within 5 working days (or overdue), "this month" within 20.
 */
export function applyFilters<T extends FocusItem & { overdue?: boolean }>(list: T[], f: FocusFilters, p: FocusPrefs, today: string): T[] {
  return list.filter((it) => {
    if (f.kinds === "jobs" && it.kind !== "job") return false;
    if (f.kinds === "tasks" && it.kind !== "task") return false;
    if (!f.waiting && it.blocked) return false;
    if (!f.snoozed && isSnoozed(it, p, today)) return false;
    if (!f.steps && it.step) return false;
    if (f.client && it.clientKey !== f.client) return false;
    const days = it.due ? workingDaysUntil(today, it.due) : null;
    if (f.due === "overdue" && !(it.due && it.due < today)) return false;
    if (f.due === "week" && (days === null || days > 5)) return false;
    if (f.due === "month" && (days === null || days > 20)) return false;
    if (f.due === "nodate" && it.due) return false;
    return true;
  });
}
export type Stats = { starts: number; done: number; urgent: number; sessions: number; focus: number; bosses: number; steps: number; comeback: number; top3: number };
export type Calm = { counts: boolean; motion: boolean; overdue: boolean; text: "normal" | "large" | "larger"; font: "standard" | "reading" };
export type FocusTimer = { key: string; kind: "job" | "task"; title: string; started: string; minutes: number; phase: "focus" | "break" };

export const defaultFocus = (): FocusPrefs => ({
  on: false, updated: "", soonDays: 10, target: 50, celebrate: true, sound: false, mineOnly: true,
  energyByItem: {}, notSoon: {}, energyByType: {}, snoozed: {}, snoozes: {}, days: {}, awarded: [],
  boxes: defaultBoxes(), review: false, stats: emptyStats(), bosses: {}, leaderboard: false,
  calm: { counts: false, motion: false, overdue: false, text: "normal", font: "standard" },
  sessionMinutes: 25, breakMinutes: 5, nudgeMinutes: 90, summary: false, summaryAt: "16:30", summaryDate: "", filters: defaultFilters(),
});
export const emptyStats = (): Stats => ({ starts: 0, done: 0, urgent: 0, sessions: 0, focus: 0, bosses: 0, steps: 0, comeback: 0, top3: 0 });

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strMap = <T extends string>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> => {
  const out: Record<string, T> = {}; if (isObj(v)) for (const [k, x] of Object.entries(v)) if (ok(x)) out[k] = x; return out;
};
const isEnergy = (x: unknown): x is Energy => x === "low" || x === "high";
const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
const isDateOrNone = (x: unknown): x is string => x === "" || isDate(x);
const clampInt = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const KEEP_AWARDS = 800;
const KEEP_DAYS = 400;

/** A saved copy, checked; anything missing or odd takes the default. */
export function readFocus(raw: unknown): FocusPrefs | undefined {
  if (!isObj(raw)) return undefined;
  const d = defaultFocus();
  const nums: Record<string, number> = {}; if (isObj(raw.days)) for (const [k, v] of Object.entries(raw.days)) if (isDate(k) && Number.isFinite(Number(v)) && Number(v) >= 0) nums[k] = Math.round(Number(v));
  const counts: Record<string, number> = {}; if (isObj(raw.snoozes)) for (const [k, v] of Object.entries(raw.snoozes)) if (Number(v) > 0) counts[k] = Math.round(Number(v));
  return {
    on: raw.on === true, updated: typeof raw.updated === "string" ? raw.updated : "",
    soonDays: clampInt(raw.soonDays, 1, 40, d.soonDays), target: clampInt(raw.target, 5, 1000, d.target),
    celebrate: raw.celebrate !== false, sound: raw.sound === true, mineOnly: raw.mineOnly !== false,
    energyByItem: strMap(raw.energyByItem, isEnergy), notSoon: strMap(raw.notSoon, isDateOrNone), energyByType: strMap(raw.energyByType, isEnergy),
    snoozed: strMap(raw.snoozed, isDate), snoozes: counts, days: nums,
    awarded: Array.isArray(raw.awarded) ? raw.awarded.filter((x): x is string => typeof x === "string").slice(-KEEP_AWARDS) : [],
    boxes: readBoxes(raw.boxes), review: raw.review === true, stats: readStats(raw.stats), bosses: numMap(raw.bosses), leaderboard: raw.leaderboard === true,
    calm: readCalm(raw.calm),
    sessionMinutes: clampInt(raw.sessionMinutes, 5, 120, d.sessionMinutes), breakMinutes: clampInt(raw.breakMinutes, 1, 60, d.breakMinutes), nudgeMinutes: clampInt(raw.nudgeMinutes, 20, 480, d.nudgeMinutes),
    timer: readTimer(raw.timer),
    top3: isObj(raw.top3) && isDate(raw.top3.date) && Array.isArray(raw.top3.keys) ? { date: raw.top3.date, keys: raw.top3.keys.filter((x): x is string => typeof x === "string").slice(0, 3) } : undefined,
    last: isObj(raw.last) && typeof raw.last.key === "string" && typeof raw.last.at === "string" ? { key: raw.last.key, title: String(raw.last.title || ""), client: String(raw.last.client || ""), at: raw.last.at } : undefined,
    summary: raw.summary === true, summaryAt: typeof raw.summaryAt === "string" && /^\d{2}:\d{2}$/.test(raw.summaryAt) ? raw.summaryAt : d.summaryAt,
    summaryDate: isDate(raw.summaryDate) ? raw.summaryDate : "",
    filters: readFilters(raw.filters),
  };
}
const str = (v: unknown, d: string, max = 80) => (typeof v === "string" ? v.slice(0, max) : d);
function readBoxes(v: unknown): Boxes {
  const d = defaultBoxes();
  if (!isObj(v)) return d;
  const names = { ...d.names };
  if (isObj(v.names)) for (const q of Object.keys(names) as Quadrant[]) {
    const x = v.names[q];
    if (isObj(x)) names[q] = { label: str(x.label, d.names[q].label, 30).trim() || d.names[q].label, icon: str(x.icon, d.names[q].icon, 8), blurb: str(x.blurb, d.names[q].blurb, 80) };
  }
  return { preset: str(v.preset, "custom", 20), names, left: str(v.left, d.left, 40), right: str(v.right, d.right, 40), leftWords: str(v.leftWords, "", 600), rightWords: str(v.rightWords, "", 600) };
}
function readStats(v: unknown): Stats { const d = emptyStats(); if (!isObj(v)) return d; for (const k of Object.keys(d) as (keyof Stats)[]) d[k] = clampInt(v[k], 0, 1e7, 0); return d; }
const numMap = (v: unknown): Record<string, number> => { const o: Record<string, number> = {}; if (isObj(v)) for (const [k, x] of Object.entries(v)) if (Number.isFinite(Number(x))) o[k] = Number(x); return o; };
function readCalm(v: unknown): Calm {
  const o = isObj(v) ? v : {};
  return { counts: o.counts === true, motion: o.motion === true, overdue: o.overdue === true, text: o.text === "large" || o.text === "larger" ? o.text : "normal", font: o.font === "reading" ? "reading" : "standard" };
}
function readTimer(v: unknown): FocusTimer | undefined {
  if (!isObj(v) || typeof v.key !== "string" || typeof v.started !== "string" || Number.isNaN(Date.parse(v.started))) return undefined;
  return { key: v.key, kind: v.kind === "job" ? "job" : "task", title: String(v.title || ""), started: v.started, minutes: clampInt(v.minutes, 1, 120, 25), phase: v.phase === "break" ? "break" : "focus" };
}

/** Two copies (this device's and the account's) made one: settings from whichever changed last, points from both. */
export function mergeFocus(a: FocusPrefs, b: FocusPrefs): FocusPrefs {
  const [old, neu] = a.updated > b.updated ? [b, a] : [a, b];
  const days: Record<string, number> = { ...old.days };
  for (const [k, v] of Object.entries(neu.days)) days[k] = Math.max(days[k] || 0, v);
  const awarded = [...new Set([...old.awarded, ...neu.awarded])].slice(-KEEP_AWARDS);
  const stats = { ...neu.stats }; for (const k of Object.keys(stats) as (keyof Stats)[]) stats[k] = Math.max(old.stats[k] || 0, neu.stats[k] || 0);
  return { ...neu, days: trimDays(days), awarded, stats };
}
const trimDays = (d: Record<string, number>) => Object.fromEntries(Object.entries(d).sort(([x], [y]) => x.localeCompare(y)).slice(-KEEP_DAYS));
export const sameFocus = (a: FocusPrefs, b: FocusPrefs) => JSON.stringify(a) === JSON.stringify(b);

/* ---------------------------------------------------------------- dates, in working days */

const DAY = 86400000;
const dayNo = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY);
const isWeekend = (n: number) => { const w = new Date(n * DAY).getUTCDay(); return w === 0 || w === 6; };
/** Working days from today to the date: 0 today, 1 the next working day, negative when it has passed. */
export function workingDaysUntil(today: string, due: string): number {
  const a = dayNo(today), b = dayNo(due);
  if (b === a) return 0;
  let n = 0;
  if (b > a) { for (let d = a + 1; d <= b; d++) if (!isWeekend(d)) n++; return n; }
  for (let d = b; d < a; d++) if (!isWeekend(d)) n--;
  return n;
}
export function dueText(today: string, due: string): string {
  if (!due) return "No date";
  const n = workingDaysUntil(today, due);
  if (n < 0) return `${-n} working day${n === -1 ? "" : "s"} overdue`;
  if (n === 0) return dayNo(due) < dayNo(today) ? "Overdue" : "Due today";
  if (n === 1) return "Due next working day";
  return `${n} working days`;
}
export const addDays = (iso: string, n: number) => new Date(dayNo(iso) * DAY + n * DAY).toISOString().slice(0, 10);
/** The next working day after the date. */
export const nextWorkingDay = (iso: string) => { let d = dayNo(iso) + 1; while (isWeekend(d)) d++; return new Date(d * DAY).toISOString().slice(0, 10); };

/* ---------------------------------------------------------------- the matrix */

export type FocusItem = {
  key: string; kind: "job" | "task"; title: string; client: string; clientKey: string;
  /** "svc:<ServiceKey>" for a job, "type:<Type>" for a task with a type, or "" */
  typeKey: string;
  /** The words to guess energy from: the service's name, or the task's type and title. */
  typeName: string;
  due: string; flagged: boolean; blocked: boolean; mine: boolean;
  importance: string;
  /** Why it can't be started yet, when blocked (e.g. "Waiting for the client's records"). */
  waitWhy?: string;
  /** A step made by Break it down. */
  step?: boolean;
};

// Words that suggest routine (low energy) or thinking (high energy) work. Routine is checked first, so "chase accounts"
// is routine even though it mentions accounts.
const LOW = /\b(chas\w*|remind\w*|email\w*|call|calls|calling|phone|post|send|file|filing|upload\w*|scan\w*|tidy|update\w*|renew\w*|invoice\w*|payroll|rti|p60|p11d|pension\w*|confirmation statement|cs01|book-?keeping|bank rec\w*|reconcil\w*|cis|admin\w*|sign\w*|book\w*|chase|onboard\w*|id check|aml check|engagement letter|letter|forward|request\w*)\b/i;
const HIGH = /\b(accounts?|year.?end|tax return|self.?assessment|sa100|sa800|corporation tax|ct600|tax plan\w*|planning|advis\w*|review\w*|forecast\w*|budget\w*|management accounts|r ?& ?d|valuation|restructur\w*|proposal\w*|strategy|analys\w*|report\w*|vat return|vat)\b/i;
/** A first guess at the energy a piece of work takes, from its name. Jobs default to thinking work, tasks to routine. */
export function guessEnergy(name: string, kind: "job" | "task", boxes?: Boxes): Energy {
  if (boxes) {
    if (hasWord(name, wordList(boxes.leftWords))) return "low";
    if (hasWord(name, wordList(boxes.rightWords))) return "high";
  }
  if (LOW.test(name)) return "low";
  if (HIGH.test(name)) return "high";
  return kind === "job" ? "high" : "low";
}
export const energyOf = (it: FocusItem, p: FocusPrefs): Energy =>
  p.energyByItem[it.key] || (it.typeKey && p.energyByType[it.typeKey]) || guessEnergy(it.typeName || it.title, it.kind, p.boxes);
export const isSoon = (it: FocusItem, today: string, soonDays: number) => it.flagged || (!!it.due && workingDaysUntil(today, it.due) <= soonDays);
/** Soon, unless you put it in a "no rush" box yourself and its date hasn't changed since. */
export const soonFor = (it: FocusItem, p: FocusPrefs, today: string) => (p.notSoon?.[it.key] === it.due ? false : isSoon(it, today, p.soonDays));
export const isSnoozed = (it: FocusItem, p: FocusPrefs, today: string) => !!p.snoozed[it.key] && p.snoozed[it.key] > today;

export type Placed = FocusItem & { energy: Energy; soon: boolean; quadrant: Quadrant; overdue: boolean; days: number | null };
export function place(items: FocusItem[], p: FocusPrefs, today: string): Placed[] {
  return items.map((it) => {
    const energy = energyOf(it, p), soon = soonFor(it, p, today), days = it.due ? workingDaysUntil(today, it.due) : null;
    return { ...it, energy, soon, quadrant: quadrantOf(soon, energy), overdue: !!it.due && it.due < today, days };
  });
}
const IMP: Record<string, number> = { key: 0, normal: 1, low: 2 };
/** Most pressing first: overdue, then flagged, then by date, then key clients. */
export const byPressure = (a: Placed, b: Placed) =>
  Number(b.overdue) - Number(a.overdue) || Number(b.flagged) - Number(a.flagged) || (a.due || "9999").localeCompare(b.due || "9999") || (IMP[a.importance] ?? 1) - (IMP[b.importance] ?? 1) || a.title.localeCompare(b.title);
/** Which box a task sits in, worked out exactly as the Focus page does it (its date or flag, and its energy: your choice for this
 *  task or its type, else a guess from its type and name). Used by the Tasks page's Energy grouping, so the two always agree. */
export function taskQuadrant(t: { key: string; title: string; dueDate: string; internalTarget: string; priority: string }, type: string, p: FocusPrefs, today: string, kind: "job" | "task" = "task"): Quadrant {
  const it: FocusItem = {
    key: t.key, kind, title: t.title, client: "", clientKey: "", typeKey: type ? `type:${type.toLowerCase()}` : "", typeName: `${type} ${t.title}`.trim(),
    due: t.dueDate || t.internalTarget, flagged: t.priority === "high", blocked: false, mine: true, importance: "normal",
  };
  return quadrantOf(soonFor(it, p, today), energyOf(it, p));
}
export function matrix(placed: Placed[]): Record<Quadrant, Placed[]> {
  const out: Record<Quadrant, Placed[]> = { urgent: [], deadline: [], admin: [], creative: [] };
  for (const it of placed) out[it.quadrant].push(it);
  for (const q of Object.keys(out) as Quadrant[]) out[q].sort(byPressure);
  return out;
}
/** Which boxes to pick from first, for how much energy you have. */
export const ORDER: Record<Mood, Quadrant[]> = {
  low: ["urgent", "admin", "deadline", "creative"],
  medium: ["urgent", "deadline", "admin", "creative"],
  high: ["deadline", "urgent", "creative", "admin"],
};
/** The one thing to do now: not blocked, not snoozed, not skipped this visit. */
export function nextUp(placed: Placed[], mood: Mood, p: FocusPrefs, today: string, skipped: ReadonlySet<string> = new Set()): Placed | undefined {
  const ready = placed.filter((it) => !it.blocked && !isSnoozed(it, p, today) && !skipped.has(it.key));
  // your top 3 for today come first, in the order you picked them
  if (p.top3?.date === today) for (const k of p.top3.keys) { const hit = ready.find((it) => it.key === k); if (hit) return hit; }
  const m = matrix(ready);
  for (const q of ORDER[mood]) if (m[q].length) return m[q][0];
  return undefined;
}

/* ---------------------------------------------------------------- points */

export const POINTS = { start: 5, done: 10, session: 10, urgentBonus: 5, snoozedBonus: 5 } as const;

/** Give points once for an event. Returns the same prefs (and 0) when it has already been given. */
export function award(p: FocusPrefs, id: string, points: number, today: string, now: string): { prefs: FocusPrefs; gained: number } {
  if (p.awarded.includes(id) || points <= 0) return { prefs: p, gained: 0 };
  return {
    prefs: { ...p, updated: now, awarded: [...p.awarded, id].slice(-KEEP_AWARDS), days: trimDays({ ...p.days, [today]: (p.days[today] || 0) + points }) },
    gained: points,
  };
}
/** Points for finishing an item: more for something urgent, and for something put off more than once. */
export function donePoints(it: { key: string; quadrant?: Quadrant; kind: "job" | "task" }, p: FocusPrefs): number {
  return (it.kind === "job" ? POINTS.session : POINTS.done) + (it.quadrant === "urgent" ? POINTS.urgentBonus : 0) + ((p.snoozes[it.key] || 0) >= 2 ? POINTS.snoozedBonus : 0);
}
export function snooze(p: FocusPrefs, key: string, until: string, now: string): FocusPrefs {
  return { ...p, updated: now, snoozed: { ...p.snoozed, [key]: until }, snoozes: { ...p.snoozes, [key]: (p.snoozes[key] || 0) + 1 } };
}
/** Forget snoozes that have run out, so the setting doesn't grow for ever. */
export function tidySnoozes(p: FocusPrefs, today: string): FocusPrefs {
  const live = Object.entries(p.snoozed).filter(([, d]) => d > today);
  return live.length === Object.keys(p.snoozed).length ? p : { ...p, snoozed: Object.fromEntries(live) };
}

/** The last few working days (today included once it has met the target, or the day is over), and how many hit the target. */
export function streak(p: FocusPrefs, today: string, of = 5): { hit: number; of: number; days: { date: string; points: number; hit: boolean }[] } {
  const list: string[] = [];
  let d = dayNo(today);
  const todayHit = (p.days[today] || 0) >= p.target;
  if (isWeekend(d) || !todayHit) d--; // today only counts once you have made it
  while (list.length < of) { if (!isWeekend(d)) list.push(new Date(d * DAY).toISOString().slice(0, 10)); d--; }
  const days = list.reverse().map((date) => ({ date, points: p.days[date] || 0, hit: (p.days[date] || 0) >= p.target }));
  return { hit: days.filter((x) => x.hit).length, of, days };
}
export const totalPoints = (p: FocusPrefs) => Object.values(p.days).reduce((a, b) => a + b, 0);

/** Count something towards badges. */
export const bump = (p: FocusPrefs, k: keyof Stats, by = 1): FocusPrefs => ({ ...p, stats: { ...p.stats, [k]: (p.stats[k] || 0) + by } });

/* ---------------------------------------------------------------- your own boxes */

/** New boxes: everything is re-sorted, so the energy you chose for items and types is cleared and you're asked to review. */
export function applyBoxes(p: FocusPrefs, boxes: Boxes, now: string): FocusPrefs {
  return { ...p, updated: now, boxes, review: true, energyByItem: {}, energyByType: {} };
}
/** How many choices a change to the boxes would clear. */
export const choicesCleared = (p: FocusPrefs) => Object.keys(p.energyByItem).length + Object.keys(p.energyByType).length;

/* ---------------------------------------------------------------- game: levels, badges, bosses */

export const LEVELS: { at: number; name: string }[] = [
  { at: 0, name: "Getting going" }, { at: 100, name: "Warming up" }, { at: 250, name: "Steady" }, { at: 500, name: "On a roll" },
  { at: 900, name: "In the flow" }, { at: 1500, name: "Unstoppable" }, { at: 2400, name: "Calm and in control" }, { at: 3600, name: "Focus master" },
];
/** Your level from all the points you've earned, and how far to the next one. */
export function levelOf(total: number): { level: number; name: string; from: number; to?: number; pct: number } {
  let i = 0; while (i + 1 < LEVELS.length && total >= LEVELS[i + 1].at) i++;
  const from = LEVELS[i].at, to = LEVELS[i + 1]?.at;
  return { level: i + 1, name: LEVELS[i].name, from, to, pct: to ? Math.round(((total - from) / (to - from)) * 100) : 100 };
}
export type Badge = { key: string; icon: string; name: string; how: string; got: boolean; progress?: string };
export function badges(p: FocusPrefs, today: string): Badge[] {
  const s = p.stats, st = streak(p, today), total = totalPoints(p);
  const b = (key: string, icon: string, name: string, how: string, have: number, need: number): Badge => ({ key, icon, name, how, got: have >= need, progress: have >= need ? undefined : `${Math.min(have, need)} of ${need}` });
  return [
    b("first-start", "🚀", "Off the blocks", "Start something from Focus", s.starts, 1),
    b("urgent-10", "⚡", "Firefighter", "Clear 10 urgent items", s.urgent, 10),
    b("done-25", "✅", "Ticker", "Finish 25 tasks", s.done, 25),
    b("done-100", "🏅", "Centurion", "Finish 100 tasks", s.done, 100),
    b("focus-10", "⏱️", "In the zone", "Complete 10 focus timer sessions", s.focus, 10),
    b("boss-1", "🐉", "Boss slayer", "Finish a boss job", s.bosses, 1),
    b("boss-5", "👑", "Dragon tamer", "Finish 5 boss jobs", s.bosses, 5),
    b("steps-5", "🪜", "Step by step", "Break 5 things down into steps", s.steps, 5),
    b("comeback", "🔄", "Came back to it", "Finish something you'd snoozed twice", s.comeback, 1),
    b("top3-5", "🥉", "Top of the list", "Finish all your top 3 on 5 days", s.top3, 5),
    b("streak", "🔥", "Five for five", "Hit your target 5 working days running", st.hit, 5),
    b("points-1000", "💎", "Thousand club", "Earn 1,000 points", total, 1000),
  ];
}
export const BOSS_POINTS = { hit: 5, slain: 25 } as const;
export type Boss = { key: string; title: string; client: string; clientKey: string; due: string; hp: number; max: number; stage: string };
/**
 * Bosses: your big jobs (three or more stages, or six hours or more), each worn down a stage at a time. The ones due soonest
 * come first.
 */
export function bossesOf(jobs: { key: string; title: string; client: string; clientKey: string; due: string; stageNo: number; stages: string[]; hours: number }[], limit = 3): Boss[] {
  return jobs.filter((j) => j.stages.length >= 3 || j.hours >= 6)
    .map((j) => {
      const max = Math.max(1, j.stages.length || 1);
      const at = Math.min(Math.max(1, j.stageNo || 1), max);
      return { key: j.key, title: j.title, client: j.client, clientKey: j.clientKey, due: j.due, hp: max - at + 1, max, stage: j.stages[at - 1] || "" };
    })
    .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).slice(0, limit);
}

/** Points by person for the week (Monday to today) from the settings of those who opted in to the leaderboard. */
export function leaderboard(entries: { user: string; prefs: FocusPrefs }[], today: string): { user: string; points: number }[] {
  const d = dayNo(today), dow = (new Date(d * DAY).getUTCDay() + 6) % 7, monday = new Date((d - dow) * DAY).toISOString().slice(0, 10);
  return entries.filter((e) => e.prefs.on && e.prefs.leaderboard)
    .map((e) => ({ user: e.user, points: Object.entries(e.prefs.days).filter(([k]) => k >= monday && k <= today).reduce((t, [, v]) => t + v, 0) }))
    .sort((a, b) => b.points - a.points || a.user.localeCompare(b.user));
}

/* ---------------------------------------------------------------- getting started: the focus timer */

/** Minutes left on the timer (negative once it has run over). */
export const timerLeft = (t: FocusTimer, now: Date) => t.minutes - (now.getTime() - Date.parse(t.started)) / 60000;
export const mmss = (min: number) => { const s = Math.max(0, Math.round(min * 60)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
/** Whether a timer has run long enough to nudge about a break (hyperfocus). */
export const runningLong = (startedIso: string, now: Date, nudgeMinutes: number) => (now.getTime() - Date.parse(startedIso)) / 60000 >= nudgeMinutes;
/** Hours to add to a task's recorded time for a finished focus session. */
export const sessionHours = (t: FocusTimer, now: Date) => Math.round(Math.min(t.minutes * 2, Math.max(0, (now.getTime() - Date.parse(t.started)) / 60000)) / 60 * 100) / 100;

/* ---------------------------------------------------------------- breaking work down */

const STEPS: [RegExp, string[]][] = [
  [/accounts|year.?end/i, ["Check the records we have and list what's missing", "Bank reconciliation", "Post the year-end adjustments", "Draft the accounts", "Write up the queries for the client"]],
  [/vat/i, ["Check the bookkeeping is up to date for the quarter", "Reconcile the bank", "Review the VAT report for odd items", "Prepare the return for approval"]],
  [/self.?assessment|tax return|sa100/i, ["List the income sources from last year", "Check what the client has sent", "Enter the figures", "Review and note the questions"]],
  [/payroll/i, ["Collect the changes (starters, leavers, hours)", "Run the payroll", "Check the payslips", "Send the RTI and payslips"]],
  [/tax plan|planning|advis/i, ["Read the notes from the last meeting", "Write the three options", "Work out the figures for each", "Draft the email"]],
  [/email|reply|letter/i, ["Read it properly and note what's being asked", "Find what you need to answer", "Write a rough reply", "Tidy it and send"]],
];
/** Suggested 5–15 minute steps for a piece of work: the job's remaining stages, then steps for the type of work. */
export function suggestSteps(title: string, typeName: string, remainingStages: string[] = []): string[] {
  const words = `${typeName} ${title}`;
  const typed = STEPS.find(([re]) => re.test(words))?.[1] || ["Open it and read what's needed", "Write down the very first step", "Do that first step", "Check it and decide what's next"];
  const out: string[] = [];
  for (const x of [...remainingStages.map((st) => `${st}: get it started`), ...typed]) if (!out.some((o) => o.toLowerCase() === x.toLowerCase())) out.push(x);
  return out.slice(0, 8);
}

/* ---------------------------------------------------------------- coming back */

/** Whether to offer "welcome back": you started something today and have been away a while. */
export const welcomeBack = (p: FocusPrefs, now: Date, awaySince: number | undefined, minAway = 30) =>
  !!p.last && p.last.at.slice(0, 10) === now.toISOString().slice(0, 10) && !!awaySince && (now.getTime() - awaySince) / 60000 >= minAway;
/** Whether the end-of-day summary is due: switched on, past the time, not shown today. */
export const summaryDue = (p: FocusPrefs, today: string, hhmm: string) => p.summary && hhmm >= p.summaryAt && p.summaryDate !== today;
