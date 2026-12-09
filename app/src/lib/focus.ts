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
// Everything is kept in one setting per person (focusKey), so it follows them between computers.

export type Energy = "low" | "high";
export type Quadrant = "urgent" | "deadline" | "admin" | "creative";
export type Mood = "low" | "medium" | "high";

export const QUADRANTS: { key: Quadrant; label: string; icon: string; soon: boolean; energy: Energy; blurb: string }[] = [
  { key: "urgent", label: "Urgent", icon: "⚡", soon: true, energy: "low", blurb: "Quick and needed soon" },
  { key: "deadline", label: "Deadline", icon: "🎯", soon: true, energy: "high", blurb: "Thinking work with a date coming" },
  { key: "admin", label: "Admin", icon: "📋", soon: false, energy: "low", blurb: "Routine, no rush" },
  { key: "creative", label: "Creative", icon: "💡", soon: false, energy: "high", blurb: "Thinking work, no rush" },
];
export const quadrantOf = (soon: boolean, energy: Energy): Quadrant => (soon ? (energy === "low" ? "urgent" : "deadline") : energy === "low" ? "admin" : "creative");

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
};

export const defaultFocus = (): FocusPrefs => ({
  on: false, updated: "", soonDays: 10, target: 50, celebrate: true, sound: false, mineOnly: true,
  energyByItem: {}, energyByType: {}, snoozed: {}, snoozes: {}, days: {}, awarded: [],
});

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strMap = <T extends string>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> => {
  const out: Record<string, T> = {}; if (isObj(v)) for (const [k, x] of Object.entries(v)) if (ok(x)) out[k] = x; return out;
};
const isEnergy = (x: unknown): x is Energy => x === "low" || x === "high";
const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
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
    energyByItem: strMap(raw.energyByItem, isEnergy), energyByType: strMap(raw.energyByType, isEnergy),
    snoozed: strMap(raw.snoozed, isDate), snoozes: counts, days: nums,
    awarded: Array.isArray(raw.awarded) ? raw.awarded.filter((x): x is string => typeof x === "string").slice(-KEEP_AWARDS) : [],
  };
}

/** Two copies (this device's and the account's) made one: settings from whichever changed last, points from both. */
export function mergeFocus(a: FocusPrefs, b: FocusPrefs): FocusPrefs {
  const [old, neu] = a.updated > b.updated ? [b, a] : [a, b];
  const days: Record<string, number> = { ...old.days };
  for (const [k, v] of Object.entries(neu.days)) days[k] = Math.max(days[k] || 0, v);
  const awarded = [...new Set([...old.awarded, ...neu.awarded])].slice(-KEEP_AWARDS);
  return { ...neu, days: trimDays(days), awarded };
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
};

// Words that suggest routine (low energy) or thinking (high energy) work. Routine is checked first, so "chase accounts"
// is routine even though it mentions accounts.
const LOW = /\b(chas\w*|remind\w*|email\w*|call|calls|calling|phone|post|send|file|filing|upload\w*|scan\w*|tidy|update\w*|renew\w*|invoice\w*|payroll|rti|p60|p11d|pension\w*|confirmation statement|cs01|book-?keeping|bank rec\w*|reconcil\w*|cis|admin\w*|sign\w*|book\w*|chase|onboard\w*|id check|aml check|engagement letter|letter|forward|request\w*)\b/i;
const HIGH = /\b(accounts?|year.?end|tax return|self.?assessment|sa100|sa800|corporation tax|ct600|tax plan\w*|planning|advis\w*|review\w*|forecast\w*|budget\w*|management accounts|r ?& ?d|valuation|restructur\w*|proposal\w*|strategy|analys\w*|report\w*|vat return|vat)\b/i;
/** A first guess at the energy a piece of work takes, from its name. Jobs default to thinking work, tasks to routine. */
export function guessEnergy(name: string, kind: "job" | "task"): Energy {
  if (LOW.test(name)) return "low";
  if (HIGH.test(name)) return "high";
  return kind === "job" ? "high" : "low";
}
export const energyOf = (it: FocusItem, p: FocusPrefs): Energy =>
  p.energyByItem[it.key] || (it.typeKey && p.energyByType[it.typeKey]) || guessEnergy(it.typeName || it.title, it.kind);
export const isSoon = (it: FocusItem, today: string, soonDays: number) => it.flagged || (!!it.due && workingDaysUntil(today, it.due) <= soonDays);
export const isSnoozed = (it: FocusItem, p: FocusPrefs, today: string) => !!p.snoozed[it.key] && p.snoozed[it.key] > today;

export type Placed = FocusItem & { energy: Energy; soon: boolean; quadrant: Quadrant; overdue: boolean; days: number | null };
export function place(items: FocusItem[], p: FocusPrefs, today: string): Placed[] {
  return items.map((it) => {
    const energy = energyOf(it, p), soon = isSoon(it, today, p.soonDays), days = it.due ? workingDaysUntil(today, it.due) : null;
    return { ...it, energy, soon, quadrant: quadrantOf(soon, energy), overdue: !!it.due && it.due < today, days };
  });
}
const IMP: Record<string, number> = { key: 0, normal: 1, low: 2 };
/** Most pressing first: overdue, then flagged, then by date, then key clients. */
export const byPressure = (a: Placed, b: Placed) =>
  Number(b.overdue) - Number(a.overdue) || Number(b.flagged) - Number(a.flagged) || (a.due || "9999").localeCompare(b.due || "9999") || (IMP[a.importance] ?? 1) - (IMP[b.importance] ?? 1) || a.title.localeCompare(b.title);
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
  const m = matrix(placed.filter((it) => !it.blocked && !isSnoozed(it, p, today) && !skipped.has(it.key)));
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
