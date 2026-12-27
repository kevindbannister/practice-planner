// Extra filters for the all-clients task page, on top of the status filters (All outstanding, Our actions...). Pure functions, so they can be tested alone.
import { WorkTask, isFinished, isOnTask } from "./model";
import { addDays } from "./taskViews";
import { whoOf } from "./taskViews";

export type DueFilter = "" | "overdue" | "week" | "month" | "none";
export type Extra = { q: string; client: string; person: string; priority: string; due: DueFilter };
export const NO_EXTRA: Extra = { q: "", client: "", person: "", priority: "", due: "" };
export const DUE_OPTIONS: [DueFilter, string][] = [["", "Any date"], ["overdue", "Overdue"], ["week", "Due in 7 days"], ["month", "Due in 30 days"], ["none", "No due date"]];
export const isFiltered = (e: Extra) => !!(e.q.trim() || e.client || e.person || e.priority || e.due);

/** Tasks that match every extra filter. `clientTitle` lets the search match client names too. */
export function applyExtra(list: WorkTask[], e: Extra, today: string, clientTitle: (key: string) => string): WorkTask[] {
  const words = e.q.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((t) => {
    if (e.client && (e.client.startsWith("cat:") ? t.clientKey || t.category !== e.client.slice(4) : t.clientKey !== e.client)) return false;
    if (e.person && whoOf(t) !== e.person && !(t.ownerType === "user" && isOnTask(t, e.person))) return false;
    if (e.priority && (e.priority === "none" ? !!t.priority : t.priority !== e.priority)) return false;
    if (e.due) {
      const d = t.dueDate;
      if (e.due === "none" ? !!d : e.due === "overdue" ? !(d && d < today && !isFinished(t.status)) : e.due === "week" ? !(d && d >= today && d <= addDays(today, 7)) : !(d && d >= today && d <= addDays(today, 30))) return false;
    }
    if (words.length) { const hay = `${t.title} ${clientTitle(t.clientKey)} ${t.category} ${whoOf(t)} ${t.description}`.toLowerCase(); if (!words.every((w) => hay.includes(w))) return false; }
    return true;
  });
}

/** The people tasks are with, for the Person filter. */
export const peopleOf = (list: WorkTask[]): string[] => [...new Set(list.map(whoOf).filter(Boolean))].sort((a, b) => a.localeCompare(b));
