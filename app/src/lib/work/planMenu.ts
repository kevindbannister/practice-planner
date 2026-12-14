// The Plan week's secondary menu: quick filters over the unplanned work, and where "Plan ›" puts a card.

export type PlanQuick = "all" | "late" | "week";

export const PLAN_QUICK: { key: PlanQuick; label: string; title: string }[] = [
  { key: "all", label: "All", title: "Everything unplanned" },
  { key: "late", label: "Late", title: "Past its deadline" },
  { key: "week", label: "This week", title: "Due by the end of the week shown" },
];

export const readQuick = (v: unknown): PlanQuick => (v === "late" || v === "week" ? v : "all");

type Dated = { deadline?: string };
const day = (d?: string) => (d ? String(d).slice(0, 10) : "");

/** Does an unplanned card pass the quick filter? `weekEnd` is the last day of the week on screen. */
export function quickMatch(i: Dated, q: PlanQuick, today: string, weekEnd: string): boolean {
  const d = day(i.deadline);
  if (q === "late") return !!d && d < today;
  if (q === "week") return !!d && d <= weekEnd;
  return true;
}

export function quickCounts(list: Dated[], today: string, weekEnd: string): Record<PlanQuick, number> {
  return {
    all: list.length,
    late: list.filter((i) => quickMatch(i, "late", today, weekEnd)).length,
    week: list.filter((i) => quickMatch(i, "week", today, weekEnd)).length,
  };
}

/**
 * The day "Plan ›" puts a card on: the first day of the week, from today on, that still has room for it
 * (kept under `fill` of the day's hours); if none has room, the day from today on with the most hours free.
 * None when the whole week is in the past.
 */
export function firstFreeDay(
  days: string[], today: string, hours: number, load: (d: string) => number, capacity: (d: string) => number, fill = 1,
): string | undefined {
  const open = days.filter((d) => d >= today);
  if (!open.length) return undefined;
  const room = open.find((d) => load(d) + hours <= capacity(d) * fill + 1e-9);
  if (room) return room;
  return open.reduce((best, d) => (capacity(d) - load(d) > capacity(best) - load(best) ? d : best), open[0]);
}

/** "6 jobs · 19h" */
export function trayTotal(n: number, hoursText: string): string {
  return `${n} ${n === 1 ? "item" : "items"}${hoursText ? ` · ${hoursText}` : ""}`;
}
