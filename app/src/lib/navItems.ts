// The Practice menu: one item per page. An item's page shows its views as tabs along the top, and a view's options
// (Week / Month / 6 weeks) as a row beside them. The menu itself has no drop-downs. Settings-type screens live in Settings.
import type { MenuGroup, MenuItem } from "./planMenu";

export interface NavItem { key: string; label: string; to: string; views: MenuGroup[] }

const I = (key: string, label: string, to: string): MenuItem => ({ key, label, to });
const V = (label: string, items: MenuItem[]): MenuGroup => ({ label, items });
const one = (key: string, label: string, to: string): MenuGroup => V(label, [I(key, label, to)]);

// Compliance: Board, List and the audit trail are view buttons; the pages where each kind of item is added and decided sit under them
const COMPLIANCE_VIEWS: [string, string, string][] = [["board", "Board", "#/compliance"], ["list", "List", "#/compliance/list"], ["audit", "Audit trail", "#/compliance/audit"]];
const COMPLIANCE_TABS: [string, string][] = [["obligations", "Our dates"], ["requests", "Requests and incidents"], ["retention", "Retention"], ["aml", "AML across clients"]];
const AML_TABS: [string, string][] = [["overview", "Overview"], ["clients", "Client tracker"], ["fwra", "Risk assessment"], ["policies", "Policies"], ["checklist", "ACCA checklist"], ["annualreturn", "ACCA return"], ["records", "Records"], ["forms", "SAR and blank forms"]];

export const PRACTICE_ITEMS: NavItem[] = [
  { key: "plan", label: "Plan", to: "#/plan", views: [
    one("today", "Today", "#/plan/today"),
    V("Calendar", [I("week", "Week", "#/plan"), I("month", "Month", "#/plan/month"), I("rolling", "6 weeks", "#/plan/rolling")]),
    V("Deadlines", [I("deadlines", "Deadlines", "#/plan/deadlines"), I("months", "Months ahead", "#/plan/months"), I("payroll", "Payroll", "#/plan/payroll")]),
    one("timesheet", "Timesheet", "#/plan/timesheet"),
  ] },
  // Jobs are the practice's pipeline of work for clients (stages, statutory deadlines, fees). Dates on a calendar are Plan's job (Month shows jobs and tasks).
  { key: "jobs", label: "Jobs", to: "#/jobs", views: [
    one("list", "List", "#/jobs"), one("board", "Board", "#/jobs/board"), one("workload", "Workload", "#/jobs/workload"),
  ] },
  // Tasks are everything else: one-off actions, the client's actions, project steps. Jobs appear here only when "Include jobs ready to start" is on.
  { key: "tasks", label: "Tasks", to: "#/plan/tasks", views: [
    one("tasks", "List", "#/plan/tasks"), one("board", "Board", "#/plan/tasks/board"),
    one("timeline", "Timeline", "#/plan/tasks/timeline"), one("map", "Mind map", "#/plan/tasks/map"),
    one("projects", "Projects", "#/plan/projects"), one("done", "Done", "#/plan/done"),
  ] },
  { key: "clients", label: "Clients", to: "#/clients", views: [
    one("groups", "Groups", "#/clients"), one("all", "All clients", "#/clients/all"), one("active", "Active clients", "#/clients/active"),
    one("prospects", "Prospects", "#/clients/prospects"), one("archived", "Archived clients", "#/clients/archived"),
    one("registrations", "Registrations", "#/registrations"),
  ] },
  { key: "sales", label: "Sales", to: "#/sales", views: [
    V("Sales", [
      I("overview", "Home", "#/sales"), I("pipeline", "Pipeline", "#/sales/pipeline"), I("leads", "Leads", "#/sales/leads"),
      I("proposals", "Proposals", "#/sales/proposals"), I("billing", "Billing", "#/sales/billing"), I("s-reports", "Reports", "#/sales/reports"),
    ]),
    V("Letters and reminders", [I("engagements", "Letters and onboarding", "#/sales/engagements"), I("payments", "Clients' tax reminders", "#/comms/payments")]),
  ] },
  { key: "comms", label: "Email", to: "#/comms", views: [
    one("mail", "Mailbox", "#/comms"), one("flagged", "Flagged emails", "#/comms/flagged"), one("mailsettings", "Email settings", "#/comms/settings"),
  ] },
  // letters and emails the planner writes, documents and meetings: kept apart from the Outlook mailbox (same addresses as before)
  { key: "correspondence", label: "Comms", to: "#/comms/all", views: [
    one("all", "Everything", "#/comms/all"), one("letters", "Letters and emails", "#/comms/letters"), one("documents", "Documents", "#/comms/documents"), one("meetings", "Meetings and calls", "#/comms/meetings"), one("notes", "Notes inbox", "#/comms/notes"),
  ] },
  { key: "files", label: "Files", to: "#/files", views: [
    one("clients", "Client folders", "#/files"), one("drive", "OneDrive", "#/files/drive"), one("filing", "Scan filing", "#/files/filing"),
  ] },
  { key: "compliance", label: "Compliance", to: "#/compliance", views: [
    V("Compliance", COMPLIANCE_VIEWS.map(([k, l, to]) => I(`c-${k}`, l, to))),
    V("Registers", COMPLIANCE_TABS.map(([k, l]) => I(`c-${k}`, l, `#/compliance/${k}`))),
    V("AML", AML_TABS.map(([k, l]) => I(`a-${k}`, l, `#/aml/${k}`))),
  ] },
  { key: "reports", label: "Reports", to: "#/practice", views: [
    one("practice", "Practice", "#/practice"), one("notes", "Notes", "#/practice/notes"),
    V("Work", [I("overview", "Overview", "#/plan/overview"), I("reports", "Reports", "#/plan/reports")]),
    one("time", "Time", "#/plan/time"),
    one("fees", "Fees & revenue", "#/sales/fees"),
  ] },
];

export const navItem = (key: string): NavItem | undefined => PRACTICE_ITEMS.find((i) => i.key === key);
/** Where a menu item goes when clicked. */
export const itemHref = (key: string): string => navItem(key)?.to || `#/${key}`;

/** Addresses that belong to a view without being its own tab (a lead's page is under Leads). Matched on the path's start. */
const ALIAS: [string, string][] = [
  ["jobs/table", "jobs"], ["jobs/calendar", "plan/month"], ["plan/tasks/table", "plan/tasks"], ["plan/tasks/calendar", "plan/month"], ["plan/tasks/mindmap", "plan/tasks/map"],
  ["plan/week", "plan"], ["plan/inbox", "plan/today"], ["plan/unblock", "plan/today"], ["plan/history", "plan/done"], ["chase", "plan/today"],
  ["practice/overview", "practice"], ["practice/notes", "practice/notes"],
  ["sales/onboarding", "sales/engagements"], ["sales/onboard", "sales/engagements"], ["sales/engagement", "sales/engagements"],
  ["sales/lead", "sales/leads"], ["sales/opp", "sales/pipeline"], ["sales/proposal", "sales/proposals"], ["sales/proposals", "sales/proposals"], ["sales/billing", "sales/billing"],
  ["comms/mail", "comms"], ["registrations", "registrations"], ["comms/files", "files/drive"], ["groups", "clients"], ["aml", "aml/overview"], ["compliance/overview", "compliance"], ["compliance/board", "compliance"],
];
const MAILBOX_PAGES = ["mail", "flagged", "settings", "files", "read"];
const pathOf = (to: string) => to.replace(/^#\/?/, "").split("?")[0].replace(/\/$/, "");
const INDEX = new Map<string, { item: string; key: string }>();
for (const it of PRACTICE_ITEMS) for (const v of it.views) for (const o of v.items) if (!INDEX.has(pathOf(o.to))) INDEX.set(pathOf(o.to), { item: it.key, key: o.key });
/** Sections whose other pages (a client's own page, a note) still count as that item. */
const SECTION_ITEM: Record<string, string> = { plan: "plan", jobs: "jobs", clients: "clients", groups: "clients", registrations: "clients", sales: "sales", comms: "comms", files: "files", compliance: "compliance", aml: "compliance", practice: "reports", chase: "plan" };

/** The menu item and view a route is: `key` is "" when the route belongs to the item without being one of its tabs. */
export function locate(parts: string[]): { item: string; key: string } | undefined {
  const path = parts.filter(Boolean).join("/");
  const exact = INDEX.get(path);
  if (exact) return exact;
  let best: [string, string] | undefined;
  for (const a of ALIAS) if ((path === a[0] || path.startsWith(`${a[0]}/`)) && (!best || a[0].length > best[0].length)) best = a;
  if (best) { const hit = INDEX.get(best[1]); if (hit) return hit; }
  // the Email section's addresses that aren't the mailbox (a letter being written, a receipt request) belong to Correspondence
  if (parts[0] === "comms" && parts[1] && !MAILBOX_PAGES.includes(parts[1])) return INDEX.get(parts[1] === "meetings" ? "comms/meetings" : "comms/letters");
  const item = SECTION_ITEM[parts[0] || ""];
  return item ? { item, key: "" } : undefined;
}
