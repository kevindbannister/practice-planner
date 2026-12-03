// The Plan section's pages, in the groups the Plan menu shows (and the pages the old row of tabs held).
export type MenuItem = { key: string; label: string; to: string; badge?: number };
export type MenuGroup = { label: string; items: MenuItem[] };

const T = (key: string, label: string, to: string): MenuItem => ({ key, label, to });
export const PLAN_GROUPS: MenuGroup[] = [
  { label: "Today", items: [T("today", "Today", "#/plan/today")] },
  { label: "Calendar", items: [T("week", "Week", "#/plan"), T("month", "Month", "#/plan/month"), T("rolling", "6 weeks", "#/plan/rolling")] },
  { label: "List", items: [T("deadlines", "Deadlines", "#/plan/deadlines"), T("tasks", "All tasks", "#/plan/tasks"), T("months", "Months ahead", "#/plan/months"), T("projects", "Projects", "#/plan/projects"), T("done", "Done", "#/plan/done"), T("overview", "Overview", "#/plan/overview"), T("reports", "Reports", "#/plan/reports"), T("payroll", "Payroll", "#/plan/payroll")] },
  { label: "Time", items: [T("timesheet", "Timesheet", "#/plan/timesheet"), T("time", "Time reports", "#/plan/time")] },
];
export const PLAN_ALIAS: Record<string, string> = { inbox: "today", unblock: "today", history: "done" };

/** Which Plan page a route is: the key used in the menu, or "" when the route is not in Plan. */
export function planKeyOf(parts: string[]): string {
  if (parts[0] !== "plan") return "";
  const k = parts[1] || "week";
  return PLAN_ALIAS[k] || k;
}

/** "Calendar · Week" style name for a Plan page (just "Today" where the group has one page). */
export function planPageName(key: string): { group: string; page: string; text: string } | null {
  for (const g of PLAN_GROUPS) {
    const i = g.items.find((x) => x.key === key);
    if (i) return { group: g.label, page: i.label, text: g.items.length > 1 ? `${g.label} · ${i.label}` : i.label };
  }
  return null;
}
