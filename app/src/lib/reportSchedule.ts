// Scheduled reports: a template, the clients it is for, and when each period's report is due (so many working days after the period
// ends). Saved as a setting each (report.schedule.<id>).
//
// What happens on the day: the morning email lists the reports that are due, and in the planner one click reads each client's latest
// figures from Xero and makes the drafts. The server can't make them itself: the figures come from Xero through the person's own
// sign-in and are kept on their OneDrive. Nothing is published or sent by a schedule; each draft is checked and published as usual.
// Plain functions with no screen or server parts, so the planner and the morning email (src/server/digest) work it out the same way.

export type SchedKind = "month" | "quarter" | "year";
export type Schedule = {
  id: string; name: string;
  /** "b:<built-in template name>" or "c:<the practice's own template id>" */
  template: string;
  kind: SchedKind;
  clients: string[];
  /** working days after the period ends (1 to 20) */
  day: number;
  on: boolean;
  /** the period (its last month, yyyy-mm) each client's draft was last made for */
  made?: Record<string, string>;
};

export const SCHEDULE_PREFIX = "report.schedule.";
export const KIND_WORDS: Record<SchedKind, string> = { month: "month", quarter: "quarter", year: "year" };

const addMonths = (ym: string, n: number): string => {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};
const monthNo = (ym: string) => Number(ym.slice(5, 7));
export const endMonthOf = (yearEnd?: unknown) => Number((/^(\d{2})-/.exec(String(yearEnd || "")) || [])[1]) || 12;

/** The last month of the latest period that has ended by `today`: a month, a quarter of the client's financial year, or the year itself. */
export function latestPeriod(kind: SchedKind, today: string, endMonth: number): string {
  let m = addMonths(today.slice(0, 7), -1);
  for (let i = 0; i < 12; i++, m = addMonths(m, -1)) {
    const off = (((monthNo(m) - endMonth) % 12) + 12) % 12;
    if (kind === "month" || (kind === "quarter" && off % 3 === 0) || (kind === "year" && off === 0)) return m;
  }
  return m;
}

/** The date a period's report is due: `day` working days (Monday to Friday) after the period's last day. Bank holidays count as working days. */
export function dueDate(periodEnd: string, day: number): string {
  const [y, m] = periodEnd.split("-").map(Number);
  let t = Date.UTC(y, m, 1); // the 1st of the next month
  let n = Math.max(1, Math.min(20, Math.round(day) || 1));
  for (;;) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6 && --n === 0) break;
    t += 86400000;
  }
  return new Date(t).toISOString().slice(0, 10);
}

export type DueReport = { schedule: Schedule; clientKey: string; period: string; due: string };

/** The drafts a schedule should make now: for each of its clients, the latest period that has ended, once its due date has come, if
 *  that client's draft hasn't been made for it yet. Switched-off schedules make nothing. */
export function dueReports(s: Schedule, today: string, endMonthFor: (clientKey: string) => number): DueReport[] {
  if (!s.on) return [];
  return s.clients.flatMap((clientKey) => {
    const period = latestPeriod(s.kind, today, endMonthFor(clientKey));
    const due = dueDate(period, s.day);
    const made = s.made?.[clientKey] || "";
    return today >= due && made < period ? [{ schedule: s, clientKey, period, due }] : [];
  });
}

/** The next date a schedule has something to make, for the list of schedules. */
export function nextDue(s: Schedule, today: string, endMonthFor: (clientKey: string) => number): string {
  const now = dueReports(s, today, endMonthFor);
  if (now.length) return today;
  const dates = s.clients.map((k) => {
    const e = endMonthFor(k), step = s.kind === "month" ? 1 : s.kind === "quarter" ? 3 : 12;
    const p = latestPeriod(s.kind, today, e), d = dueDate(p, s.day);
    return d > today ? d : dueDate(addMonths(p, step), s.day);
  });
  return dates.sort()[0] || "";
}

/** Reads the schedules from the settings rows. */
export function readSchedules(settings: { Key?: unknown; Value?: unknown }[]): Schedule[] {
  return settings.filter((r) => String(r.Key || "").startsWith(SCHEDULE_PREFIX)).flatMap((r) => {
    try {
      const v = JSON.parse(String(r.Value || "")) as Schedule;
      return v && v.id && Array.isArray(v.clients) && typeof v.template === "string" ? [{ ...v, day: Number(v.day) || 5, on: v.on !== false }] : [];
    } catch { return []; }
  });
}

/** In words: "5 working days after each month ends". */
export const whenWords = (s: Pick<Schedule, "day" | "kind">) => `${s.day} working day${s.day === 1 ? "" : "s"} after each ${KIND_WORDS[s.kind]} ends`;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "November 2026", "Quarter to November 2026", "Year to November 2026". */
export function periodName(kind: SchedKind, period: string): string {
  const m = `${MONTHS[monthNo(period) - 1] || ""} ${period.slice(0, 4)}`;
  return kind === "month" ? m : `${kind === "quarter" ? "Quarter" : "Year"} to ${m}`;
}
