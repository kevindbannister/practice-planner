// Snoozing a job: while it's with someone else (out for signing, with the client), it drops out of the job lists, the
// plan and the alerts until a chosen date, then comes back by itself. The practice turns this on in Settings › Types of
// work. Statutory deadlines don't pause, so snoozed jobs still show on the deadline calendar and the client's page.
import { fmtDate } from "./domain";
import type { Row } from "./schema";

export const SNOOZE_SETTING = "jobs.snooze";
const ISO = /^\d{4}-\d{2}-\d{2}$/;

type Snoozable = { SnoozeUntil?: unknown; SnoozeReason?: unknown; Notes?: unknown };

/** True while the job is snoozed: it has a wake-up date after today. */
export const isSnoozed = (job: object, today: string): boolean => {
  const j = job as Snoozable;
  const until = String(j.SnoozeUntil || "").slice(0, 10);
  return ISO.test(until) && until > today;
};

/** "Snoozed until 4 Mar: out for signing" */
export const snoozeText = (job: object): string => snoozeLine(job as Snoozable);
const snoozeLine = (j: Snoozable): string =>
  `Snoozed until ${fmtDate(String(j.SnoozeUntil || "").slice(0, 10), { year: false })}${j.SnoozeReason ? `: ${String(j.SnoozeReason)}` : ""}`;

/** Fields to save to snooze a job; undefined when the date isn't after today. */
export function snoozePatch(until: string, reason: string, today: string): Row | undefined {
  if (!ISO.test(until) || until <= today) return undefined;
  return { SnoozeUntil: until, SnoozeReason: reason.trim().slice(0, 200) };
}

/** Fields to save to wake a job early; the snooze is noted in its Notes for the record. */
export function wakePatch(job: object, today: string): Row {
  const j = job as Snoozable;
  const line = `Snoozed until ${fmtDate(String(j.SnoozeUntil || "").slice(0, 10))}, woken ${fmtDate(today)}${j.SnoozeReason ? `: ${String(j.SnoozeReason)}` : ""}`;
  return { SnoozeUntil: "", SnoozeReason: "", Notes: j.Notes ? `${String(j.Notes).trimEnd()}\n${line}` : line };
}

/** The usual choices offered when snoozing: a week, two weeks, a month. */
export function snoozeChoices(today: string): [string, string][] {
  const add = (days: number) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
  return [["1 week", add(7)], ["2 weeks", add(14)], ["1 month", add(30)]];
}
