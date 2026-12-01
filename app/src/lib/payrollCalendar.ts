// A payroll calendar for a client's tax year: twelve monthly pay periods, each with a pay date. A preset fills the year (last Friday of
// the month, last working day, or a set date), and any single date can then be changed (for example December, which most employers
// bring forward for Christmas). The calendar drives the planner's payroll jobs: a job's period end is the end of its pay period and its
// deadline is the pay date. Nothing here touches the screen or the network.
import type { Row } from "./schema";

export type PayPreset = { kind: "last-friday" | "last-working" | "date"; day?: number; move?: "before" | "after" };
export type CalRow = { n: number; from: string; to: string; pay: string };
export type YearCal = { preset: PayPreset; rows: CalRow[]; updated?: string };
export type Calendars = Record<string, YearCal>; // by the year the tax year starts: "2026" is 6 April 2026 to 5 April 2027

export const calKey = (clientKey: string) => `payroll-cal:${clientKey}`;
export const PAYROLL_SERVICE = "PAYROLL";
export const PRESET_LABEL: Record<PayPreset["kind"], string> = { "last-friday": "Last Friday of the month", "last-working": "Last working day of the month", date: "A set date each month" };
export const DEFAULT_PRESET: PayPreset = { kind: "last-working" };

/* ---------- dates ---------- */

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const parse = (iso: string) => utc(+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8, 10));
export const addDays = (iso: string, n: number) => toIso(new Date(parse(iso).getTime() + n * 86400000));
export const dow = (iso: string) => parse(iso).getUTCDay(); // 0 Sunday … 6 Saturday
export const isIso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(parse(v).getTime());
const lastDayOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Easter Sunday (Gregorian calendar). */
function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(y, month, day);
}

/** Bank holidays in England and Wales for a year (the usual eight, with substitute days). One-off extra holidays, such as a coronation, aren't included. */
export function bankHolidays(y: number): Set<string> {
  const out = new Set<string>();
  const isWeekend = (d: Date) => d.getUTCDay() === 0 || d.getUTCDay() === 6;
  const mondayOnOrAfter = (d: Date) => { const x = new Date(d); while (x.getUTCDay() !== 1) x.setUTCDate(x.getUTCDate() + 1); return x; };
  const lastMonday = (m: number) => { const x = utc(y, m, lastDayOf(y, m)); while (x.getUTCDay() !== 1) x.setUTCDate(x.getUTCDate() - 1); return x; };
  const ny = utc(y, 1, 1);
  out.add(toIso(isWeekend(ny) ? mondayOnOrAfter(ny) : ny));
  const e = easter(y);
  out.add(toIso(new Date(e.getTime() - 2 * 86400000))); // Good Friday
  out.add(toIso(new Date(e.getTime() + 86400000))); // Easter Monday
  out.add(toIso(mondayOnOrAfter(utc(y, 5, 1)))); // early May
  out.add(toIso(lastMonday(5))); // spring
  out.add(toIso(lastMonday(8))); // summer
  // Christmas Day and Boxing Day, each moved to the next weekday when it falls at a weekend
  const xmas = utc(y, 12, 25), boxing = utc(y, 12, 26);
  const sub = (d: Date, taken: Set<string>) => { const x = new Date(d); while (isWeekend(x) || taken.has(toIso(x))) x.setUTCDate(x.getUTCDate() + 1); return x; };
  const t = new Set<string>();
  const xm = isWeekend(xmas) ? sub(xmas, t) : xmas; t.add(toIso(xm));
  const bx = isWeekend(boxing) || t.has(toIso(boxing)) ? sub(boxing, t) : boxing; t.add(toIso(bx));
  t.forEach((x) => out.add(x));
  return out;
}
const holidayCache = new Map<number, Set<string>>();
export const isBankHoliday = (iso: string) => { const y = +iso.slice(0, 4); if (!holidayCache.has(y)) holidayCache.set(y, bankHolidays(y)); return holidayCache.get(y)!.has(iso); };
export const isWorkingDay = (iso: string) => dow(iso) !== 0 && dow(iso) !== 6 && !isBankHoliday(iso);
/** "Saturday", "Sunday" or "Bank holiday" when the date isn't a working day. */
export const notWorking = (iso: string) => (dow(iso) === 6 ? "Saturday" : dow(iso) === 0 ? "Sunday" : isBankHoliday(iso) ? "Bank holiday" : "");

const back = (iso: string) => { let x = iso; while (!isWorkingDay(x)) x = addDays(x, -1); return x; };
const forward = (iso: string) => { let x = iso; while (!isWorkingDay(x)) x = addDays(x, 1); return x; };

/* ---------- the presets ---------- */

/** The pay date a preset gives for a calendar month. A date that isn't a working day moves to the working day before (or after, if chosen). */
export function payDateFor(p: PayPreset, year: number, month: number): string {
  const last = lastDayOf(year, month);
  if (p.kind === "last-friday") {
    let x = `${year}-${pad(month)}-${pad(last)}`;
    while (dow(x) !== 5) x = addDays(x, -1);
    return back(x);
  }
  if (p.kind === "last-working") return back(`${year}-${pad(month)}-${pad(last)}`);
  const day = Math.min(Math.max(1, Math.floor(p.day || 25)), last);
  const x = `${year}-${pad(month)}-${pad(day)}`;
  return p.move === "after" ? forward(x) : back(x);
}

/** The twelve pay periods of a tax year (April to March, calendar months) with the pay dates a preset gives. */
export function buildYear(startYear: number, p: PayPreset): CalRow[] {
  return Array.from({ length: 12 }, (_, i) => {
    const month = ((3 + i) % 12) + 1, year = startYear + (month < 4 ? 1 : 0);
    return { n: i + 1, from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(lastDayOf(year, month))}`, pay: payDateFor(p, year, month) };
  });
}

/**
 * Fill the year from a preset. With `keepChanged`, a row that was changed by hand (it differs from what the year's own preset gave) is
 * kept, so choosing another preset doesn't undo the December that was brought forward.
 */
export function applyPreset(startYear: number, next: PayPreset, existing?: YearCal, keepChanged = true): CalRow[] {
  const fresh = buildYear(startYear, next);
  if (!existing || !keepChanged) return fresh;
  const was = buildYear(startYear, existing.preset);
  return fresh.map((r, i) => {
    const mine = existing.rows[i];
    const edited = !!mine && (mine.from !== was[i].from || mine.to !== was[i].to || mine.pay !== was[i].pay);
    return edited ? { ...mine, n: i + 1 } : r;
  });
}

/** Which rows differ from what the preset would give. */
export function changedRows(startYear: number, y: YearCal): boolean[] {
  const base = buildYear(startYear, y.preset);
  return y.rows.map((r, i) => !base[i] || r.from !== base[i].from || r.to !== base[i].to || r.pay !== base[i].pay);
}

/* ---------- saving and reading ---------- */

export function readCalendars(raw: unknown): Calendars {
  const out: Calendars = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [year, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}$/.test(year) || !v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>, pr = (o.preset && typeof o.preset === "object" ? o.preset : {}) as Record<string, unknown>;
    const kind = pr.kind === "last-friday" || pr.kind === "date" ? pr.kind : "last-working";
    const preset: PayPreset = { kind, ...(kind === "date" ? { day: Math.min(31, Math.max(1, Math.floor(Number(pr.day)) || 25)), move: pr.move === "after" ? "after" : "before" } : {}) };
    const base = buildYear(+year, preset);
    const given = Array.isArray(o.rows) ? (o.rows as Record<string, unknown>[]) : [];
    const rows = base.map((b, i) => {
      const g = given[i] || {};
      return { n: i + 1, from: isIso(g.from) ? g.from : b.from, to: isIso(g.to) ? g.to : b.to, pay: isIso(g.pay) ? g.pay : b.pay };
    });
    out[year] = { preset, rows, updated: typeof o.updated === "string" ? o.updated : undefined };
  }
  return out;
}

/** Problems with a calendar a person should see before relying on it. */
export function calProblems(y: YearCal): string[] {
  const out: string[] = [];
  y.rows.forEach((r, i) => {
    if (r.to < r.from) out.push(`Month ${i + 1}: the period ends before it starts.`);
    if (i > 0 && y.rows[i - 1].to >= r.from) out.push(`Month ${i + 1}: the period overlaps the one before.`);
  });
  return out;
}

/* ---------- using it for the planner's payroll jobs ---------- */

/** The next pay period after a given period end, across every year saved: the period end and pay date the next job should have. */
export function nextFromCalendar(cals: Calendars, afterPeriodEnd: string): { PeriodEnd: string; Deadline: string } | undefined {
  let best: CalRow | undefined;
  for (const y of Object.values(cals)) for (const r of y.rows) if (r.to > afterPeriodEnd && (!best || r.to < best.to)) best = r;
  return best ? { PeriodEnd: best.to, Deadline: best.pay } : undefined;
}

/** The row whose pay period holds a date (a job's period end). */
export const rowFor = (cals: Calendars, date: string): CalRow | undefined => {
  for (const y of Object.values(cals)) { const r = y.rows.find((x) => date >= x.from && date <= x.to); if (r) return r; }
  return undefined;
};

/** Open payroll jobs whose dates differ from the calendar, with the change each needs. */
export function jobChanges(cals: Calendars, jobs: Row[]): { job: Row; row: CalRow; patch: Row }[] {
  const out: { job: Row; row: CalRow; patch: Row }[] = [];
  for (const job of jobs) {
    if (String(job.ServiceKey || "") !== PAYROLL_SERVICE || !job.PeriodEnd) continue;
    const row = rowFor(cals, String(job.PeriodEnd).slice(0, 10));
    if (!row) continue;
    if (String(job.PeriodEnd).slice(0, 10) !== row.to || String(job.Deadline || "").slice(0, 10) !== row.pay) out.push({ job, row, patch: { PeriodEnd: row.to, Deadline: row.pay, DeadlineSource: "Payroll calendar" } });
  }
  return out;
}
