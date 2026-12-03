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

/** The main pages: what the Plan menu lists. Everything else is an option on one of them (the options sit in a row at the top of the page). */
export type PlanPage = { key: string; label: string; to: string; options: MenuItem[] };
export const PLAN_PAGES: PlanPage[] = [
  { key: "today", label: "Today", to: "#/plan/today", options: [] },
  { key: "calendar", label: "Calendar", to: "#/plan", options: [T("week", "Week", "#/plan"), T("month", "Month", "#/plan/month"), T("rolling", "6 weeks", "#/plan/rolling")] },
  { key: "tasks", label: "Tasks", to: "#/plan/tasks", options: [T("tasks", "All tasks", "#/plan/tasks"), T("projects", "Projects", "#/plan/projects"), T("done", "Done", "#/plan/done")] },
  { key: "deadlines", label: "Deadlines", to: "#/plan/deadlines", options: [T("deadlines", "Deadlines", "#/plan/deadlines"), T("months", "Months ahead", "#/plan/months"), T("payroll", "Payroll", "#/plan/payroll")] },
  { key: "reports", label: "Reports", to: "#/plan/overview", options: [T("overview", "Overview", "#/plan/overview"), T("reports", "Reports", "#/plan/reports")] },
  { key: "time", label: "Time", to: "#/plan/timesheet", options: [T("timesheet", "Timesheet", "#/plan/timesheet"), T("time", "Time reports", "#/plan/time")] },
];
/** The menu's one list of main pages (no group headings). */
export const PLAN_MENU: MenuGroup[] = [{ label: "", items: PLAN_PAGES.map((p) => ({ key: p.key, label: p.label, to: p.to })) }];
export const planPageOf = (sub: string): PlanPage | undefined => PLAN_PAGES.find((p) => p.key === sub || p.options.some((o) => o.key === sub));

/** "Calendar · Week" style name for a Plan page (just "Today" where the group has one page). */
export function planPageName(key: string): { group: string; page: string; text: string } | null {
  const p = planPageOf(key);
  if (!p) return null;
  const o = p.options.find((x) => x.key === key);
  return { group: p.label, page: o?.label || p.label, text: p.options.length > 1 && o && o.label !== p.label ? `${p.label} · ${o.label}` : p.label };
}
