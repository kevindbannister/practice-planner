// The squares across the top of a client's overview: one per service, showing the period that is live now (the latest one that
// has ended), coloured by where it stands. Green: done (the job was ticked off). Grey: still to do. Orange: within six weeks of
// the deadline. Red: only once late (the deadline has passed). Periods that haven't ended yet are "coming up", and earlier ones are history.
//
// For a client we don't yet do the work for (a prospect, or one being onboarded) there may be no jobs: then the period comes from
// the year end or the tax year, and it only counts as done if something we trust says so (Companies House, for accounts and the
// confirmation statement). Anything we can't check, such as Corporation Tax, is assumed not done.

export type SquareState = "done" | "todo" | "soon" | "late";
export type SquareJob = { Key: string; ServiceKey?: string; PeriodEnd?: string; Deadline?: string; Status?: string; CompletedDate?: string };
export type PastPeriod = { periodEnd: string; deadline: string; done: boolean; doneOn: string; late: boolean; jobKey: string };
export type Square = {
  service: string; label: string; icon: string; period: string; periodEnd: string; deadline: string;
  state: SquareState; daysLeft: number | null; note: string; jobKey: string; source: "job" | "companies-house" | "assumed";
  past: PastPeriod[];
};
export type ComingUp = { service: string; label: string; icon: string; period: string; periodEnd: string; deadline: string; jobKey: string };
/** What Companies House says has been filed, when we have looked. */
export type ChFacts = { accountsMadeUpTo?: string; accountsNextPeriodEnd?: string; accountsNextDue?: string; csMadeUpTo?: string; csNextMadeUpTo?: string; csNextDue?: string };

export const SOON_DAYS = 42; // six weeks
export const LATE_DAYS = 14; // the last two weeks: the note counts the days down

const ORDER = ["ACCS_LTD", "ACCS_LLP", "SE_ACCOUNTS", "CHARITY_ACCOUNTS", "CT600", "VAT", "PAYROLL", "CIS", "CS01", "SA100", "SA800", "MGMT_ACCOUNTS", "BOOKKEEPING"];
const LABELS: Record<string, string> = {
  ACCS_LTD: "Accounts", ACCS_LLP: "Accounts", SE_ACCOUNTS: "Accounts", CHARITY_ACCOUNTS: "Accounts", CT600: "Corporation Tax", VAT: "VAT", PAYROLL: "Payroll",
  CIS: "CIS", CS01: "Confirmation statement", SA100: "Self Assessment", SA800: "Partnership return", MGMT_ACCOUNTS: "Management accounts", BOOKKEEPING: "Bookkeeping",
};
const ICONS: Record<string, string> = {
  ACCS_LTD: "book", ACCS_LLP: "book", SE_ACCOUNTS: "book", CHARITY_ACCOUNTS: "book", CT600: "building", VAT: "coins", PAYROLL: "groups", CIS: "briefcase",
  CS01: "check", SA100: "user", SA800: "user", MGMT_ACCOUNTS: "chart", BOOKKEEPING: "list",
};
const MONTHLY = new Set(["PAYROLL", "CIS", "MGMT_ACCOUNTS", "BOOKKEEPING"]);
const QUARTERLY = new Set(["VAT"]);

export const serviceLabel = (k: string, name?: (k: string) => string | undefined) => LABELS[k] || name?.(k) || k;
export const serviceIcon = (k: string) => ICONS[k] || "list";
const rank = (k: string) => { const i = ORDER.indexOf(k); return i < 0 ? ORDER.length : i; };

const DAY = 86400000;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const isDone = (j: SquareJob) => j.Status === "Complete" || j.Status === "Done";
const cancelled = (j: SquareJob) => j.Status === "Cancelled";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const shortDate = (iso: string, year = true) => { if (!iso) return ""; const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ""}`; };

/** How a period is named on its square: "Year end 31 Mar 2026", "Quarter to 31 Oct", "November 2026", "Year to 5 Apr 2026". */
export function periodText(service: string, periodEnd: string): string {
  if (!periodEnd) return "No period set";
  const [y, m] = periodEnd.split("-").map(Number);
  if (service === "SA100" || service === "SA800") return `Year to ${shortDate(periodEnd)}`;
  if (service === "CS01") return `Made up to ${shortDate(periodEnd)}`;
  if (MONTHLY.has(service)) return `${LONG[m - 1]} ${y}`;
  if (QUARTERLY.has(service)) return `Quarter to ${shortDate(periodEnd)}`;
  return `Year end ${shortDate(periodEnd)}`;
}

/** Green when done; otherwise grey, orange in the last six weeks before the deadline, red only once it is late. */
export function stateFor(done: boolean, deadline: string, today: string): { state: SquareState; daysLeft: number | null } {
  if (done) return { state: "done", daysLeft: null };
  if (!deadline) return { state: "todo", daysLeft: null };
  const left = days(today, deadline);
  return { state: left < 0 ? "late" : left <= SOON_DAYS ? "soon" : "todo", daysLeft: left };
}

function note(s: { state: SquareState; daysLeft: number | null; deadline: string; doneOn: string; source: Square["source"] }): string {
  if (s.state === "done") return s.source === "companies-house" ? "Filed · Companies House" : s.doneOn ? `Done ${shortDate(s.doneOn)}` : "Done";
  const due = s.deadline ? `Due ${shortDate(s.deadline)}` : "No deadline";
  const tail = s.source === "assumed" ? " · assumed not done" : "";
  if (s.daysLeft !== null && s.daysLeft < 0) return `${-s.daysLeft} day${s.daysLeft === -1 ? "" : "s"} late${tail}`;
  if (s.daysLeft !== null && s.daysLeft <= LATE_DAYS) return `${due} · ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"}${tail}`;
  return `${due}${tail}`;
}

/** The squares and the "coming up" periods for one client's services, from their jobs (all of them, done ones included). */
export function squaresFromJobs(services: string[], jobs: SquareJob[], today: string, name?: (k: string) => string | undefined): { now: Square[]; coming: ComingUp[] } {
  const now: Square[] = [];
  const coming: ComingUp[] = [];
  for (const k of [...new Set(services)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
    const mine = jobs.filter((j) => j.ServiceKey === k && !cancelled(j) && j.PeriodEnd).sort((a, b) => (b.PeriodEnd || "").localeCompare(a.PeriodEnd || ""));
    const ended = mine.filter((j) => (j.PeriodEnd || "") <= today);
    const future = mine.filter((j) => (j.PeriodEnd || "") > today);
    const label = serviceLabel(k, name);
    const icon = serviceIcon(k);
    // an open job whose period hasn't ended (work started early) still counts as now if nothing has ended yet
    const cur = ended[0] || (future.length && !ended.length ? future[future.length - 1] : undefined);
    if (cur) {
      const done = isDone(cur);
      const st = stateFor(done, cur.Deadline || "", today);
      now.push({
        service: k, label, icon, period: periodText(k, cur.PeriodEnd || ""), periodEnd: cur.PeriodEnd || "", deadline: cur.Deadline || "", ...st,
        note: note({ ...st, deadline: cur.Deadline || "", doneOn: cur.CompletedDate || "", source: "job" }), jobKey: cur.Key, source: "job",
        past: mine.filter((j) => j !== cur && (j.PeriodEnd || "") < (cur.PeriodEnd || "")).map((j) => ({
          periodEnd: j.PeriodEnd || "", deadline: j.Deadline || "", done: isDone(j), doneOn: j.CompletedDate || "",
          late: !!(j.Deadline && (isDone(j) ? (j.CompletedDate || "") > j.Deadline : j.Deadline < today)), jobKey: j.Key,
        })),
      });
    }
    const next = future.filter((j) => j !== cur).sort((a, b) => (a.PeriodEnd || "").localeCompare(b.PeriodEnd || ""))[0];
    if (next) coming.push({ service: k, label, icon, period: periodText(k, next.PeriodEnd || ""), periodEnd: next.PeriodEnd || "", deadline: next.Deadline || "", jobKey: next.Key });
  }
  return { now, coming };
}

const iso = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.toISOString().slice(0, 10); };
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** The same day n months later, kept at the month's end when it starts there. */
export function plusMonths(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const total = m - 1 + n, ny = y + Math.floor(total / 12), nm = (total % 12 + 12) % 12 + 1;
  return iso(ny, nm, d === lastDay(y, m) ? lastDay(ny, nm) : Math.min(d, lastDay(ny, nm)));
}
/** The latest year end (MM-DD) on or before today. */
export function latestYearEnd(yearEnd: string, today: string): string {
  const [m, d] = yearEnd.split("-").map(Number);
  const y = Number(today.slice(0, 4));
  const day = (yy: number) => iso(yy, m, Math.min(d, lastDay(yy, m)));
  return day(y) <= today ? day(y) : day(y - 1);
}
/** The latest tax year end (5 April) on or before today. */
export const latestTaxYearEnd = (today: string) => (iso(Number(today.slice(0, 4)), 4, 5) <= today ? iso(Number(today.slice(0, 4)), 4, 5) : iso(Number(today.slice(0, 4)) - 1, 4, 5));

/**
 * Squares for a client we don't do the work for yet: worked out from the year end or tax year, using jobs where there are any.
 * Accounts and the confirmation statement are done only if Companies House shows them filed; everything else is assumed not done.
 */
export function squaresFromWhatWeKnow(input: { services: string[]; jobs: SquareJob[]; today: string; yearEnd?: string; company: boolean; ch?: ChFacts; name?: (k: string) => string | undefined }): { now: Square[]; coming: ComingUp[] } {
  const { today, ch } = input;
  const fromJobs = squaresFromJobs(input.services, input.jobs, today, input.name);
  const have = new Set(fromJobs.now.map((s) => s.service));
  const wanted = new Set(input.services);
  // a company always has accounts, Corporation Tax and a confirmation statement to think about, whatever we'll be doing
  if (input.company) { if (![...wanted].some((k) => k.startsWith("ACCS_"))) wanted.add("ACCS_LTD"); wanted.add("CT600"); wanted.add("CS01"); }
  else if (![...wanted].some((k) => k === "SA100" || k === "SA800")) wanted.add("SA100");
  const add: Square[] = [];
  const coming: ComingUp[] = [...fromJobs.coming];
  const push = (k: string, periodEnd: string, deadline: string, done: boolean, source: Square["source"], nextEnd?: string, nextDue?: string) => {
    const st = stateFor(done, deadline, today);
    add.push({ service: k, label: serviceLabel(k, input.name), icon: serviceIcon(k), period: periodText(k, periodEnd), periodEnd, deadline, ...st, note: note({ ...st, deadline, doneOn: "", source }), jobKey: "", source, past: [] });
    if (nextEnd && !coming.some((c) => c.service === k)) coming.push({ service: k, label: serviceLabel(k, input.name), icon: serviceIcon(k), period: periodText(k, nextEnd), periodEnd: nextEnd, deadline: nextDue || "", jobKey: "" });
  };
  for (const k of wanted) {
    if (have.has(k)) continue;
    if (k.startsWith("ACCS_")) {
      const pe = ch?.accountsMadeUpTo && (!input.yearEnd || ch.accountsMadeUpTo >= latestYearEnd(input.yearEnd, today)) ? ch.accountsMadeUpTo : input.yearEnd ? latestYearEnd(input.yearEnd, today) : ch?.accountsNextPeriodEnd && ch.accountsNextPeriodEnd <= today ? ch.accountsNextPeriodEnd : "";
      if (!pe) continue;
      const done = !!ch?.accountsMadeUpTo && ch.accountsMadeUpTo >= pe;
      const due = !done && ch?.accountsNextPeriodEnd === pe && ch.accountsNextDue ? ch.accountsNextDue : plusMonths(pe, 9);
      push(k, pe, due, done, done ? "companies-house" : "assumed", plusMonths(pe, 12), plusMonths(pe, 21));
    } else if (k === "CT600") {
      const pe = input.yearEnd ? latestYearEnd(input.yearEnd, today) : ch?.accountsMadeUpTo || "";
      if (!pe) continue;
      push(k, pe, plusMonths(pe, 12), false, "assumed", plusMonths(pe, 12), plusMonths(pe, 24));
    } else if (k === "CS01") {
      const last = ch?.csMadeUpTo;
      const nextUp = ch?.csNextMadeUpTo;
      if (!last && !nextUp) continue;
      if (nextUp && nextUp <= today) push(k, nextUp, ch?.csNextDue || plusMonths(nextUp, 0), false, "assumed");
      else if (last) push(k, last, "", true, "companies-house", nextUp, ch?.csNextDue);
    } else if (k === "SA100" || k === "SA800") {
      const pe = latestTaxYearEnd(today);
      const due = iso(Number(pe.slice(0, 4)) + 1, 1, 31);
      push(k, pe, due, false, "assumed", iso(Number(pe.slice(0, 4)) + 1, 4, 5), iso(Number(pe.slice(0, 4)) + 2, 1, 31));
    }
  }
  const now = [...fromJobs.now, ...add].sort((a, b) => rank(a.service) - rank(b.service) || a.service.localeCompare(b.service));
  return { now, coming: coming.sort((a, b) => rank(a.service) - rank(b.service)) };
}
