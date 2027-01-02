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
    one("engagements", "Letters and onboarding", "#/sales/engagements"),
  ] },
  // Comms: the Outlook mailbox and everything the planner writes, meets and files, in one item. The six views are buttons in the
  // menu; chasing, capture and settings are pages under them. Every page keeps its address.
  { key: "comms", label: "Comms", to: "#/comms/all", views: [
    one("all", "Everything", "#/comms/all"), one("mail", "Inbox", "#/comms"), one("flagged", "Flagged", "#/comms/flagged"),
    one("letters", "Letters", "#/comms/letters"), one("meetings", "Meetings", "#/comms/meetings"), one("documents", "Documents", "#/comms/documents"),
    one("payments", "Payment reminders", "#/comms/payments"), one("receipts", "Receipt requests", "#/comms/receipts"),
    one("notes", "Notes inbox", "#/comms/notes"), one("mailsettings", "Comms settings", "#/comms/settings"),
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

/** Work and Advisory: each section's pages, shown in the same panel down the left as the Practice sections' views. */
export const WORK_ITEMS: NavItem[] = [
  { key: "papers", label: "Working papers", to: "#/papers", views: [
    one("companies", "Companies", "#/papers"), one("others", "Sole traders and partnerships", "#/papers/others"), one("production", "Production status", "#/papers/production"),
  ] },
  { key: "tax", label: "Tax", to: "#/tax", views: [one("returns", "Tax returns", "#/tax")] },
  { key: "payroll", label: "Payroll", to: "#/payroll", views: [one("payrolls", "Payrolls", "#/payroll")] },
  { key: "cosec", label: "Co Sec", to: "#/cosec", views: [
    one("overview", "Overview", "#/cosec"), one("filings", "Filings", "#/cosec/filings"), one("companies", "Companies", "#/cosec/companies"),
  ] },
  { key: "reporting", label: "Reporting", to: "#/reporting", views: [one("clients", "Clients", "#/reporting")] },
  { key: "advisory", label: "Freedom Plans", to: "#/advisory", views: [one("plans", "Freedom Plans", "#/advisory")] },
  { key: "taxplan", label: "Tax planning", to: "#/taxplan", views: [one("plans", "Tax plans", "#/taxplan")] },
];
export const WORK_KEYS = new Set(WORK_ITEMS.map((i) => i.key));

export const navItem = (key: string): NavItem | undefined => PRACTICE_ITEMS.find((i) => i.key === key) || WORK_ITEMS.find((i) => i.key === key);
/** Where a menu item goes when clicked. */
export const itemHref = (key: string): string => navItem(key)?.to || `#/${key}`;

/** Addresses that belong to a view without being its own tab (a lead's page is under Leads). Matched on the path's start. */
const ALIAS: [string, string][] = [
  ["cosec/company", "cosec/companies"], ["cosec/filing", "cosec/filings"],
  ["jobs/table", "jobs"], ["jobs/calendar", "plan/month"], ["plan/tasks/table", "plan/tasks"], ["plan/tasks/calendar", "plan/month"], ["plan/tasks/mindmap", "plan/tasks/map"],
  ["plan/week", "plan"], ["plan/inbox", "plan/today"], ["plan/unblock", "plan/today"], ["plan/history", "plan/done"], ["chase", "plan/today"],
  ["practice/overview", "practice"], ["practice/notes", "practice/notes"],
  ["sales/onboarding", "sales/engagements"], ["sales/onboard", "sales/engagements"], ["sales/engagement", "sales/engagements"],
  ["sales/lead", "sales/leads"], ["sales/opp", "sales/pipeline"], ["sales/proposal", "sales/proposals"], ["sales/proposals", "sales/proposals"], ["sales/billing", "sales/billing"],
  ["comms/mail", "comms"], ["comms/read", "comms"], ["comms/share", "comms/notes"], ["registrations", "registrations"], ["comms/files", "files/drive"], ["groups", "clients"], ["aml", "aml/overview"], ["compliance/overview", "compliance"], ["compliance/board", "compliance"],
];
const pathOf = (to: string) => to.replace(/^#\/?/, "").split("?")[0].replace(/\/$/, "");
const INDEX = new Map<string, { item: string; key: string }>();
for (const it of [...PRACTICE_ITEMS, ...WORK_ITEMS]) for (const v of it.views) for (const o of v.items) if (!INDEX.has(pathOf(o.to))) INDEX.set(pathOf(o.to), { item: it.key, key: o.key });
/** Sections whose other pages (a client's own page, a note) still count as that item. */
const SECTION_ITEM: Record<string, string> = { plan: "plan", jobs: "jobs", clients: "clients", groups: "clients", registrations: "clients", sales: "sales", comms: "comms", files: "files", compliance: "compliance", aml: "compliance", practice: "reports", chase: "plan",
  papers: "papers", tax: "tax", payroll: "payroll", cosec: "cosec", reporting: "reporting", advisory: "advisory", taxplan: "taxplan" };

/** The menu item and view a route is: `key` is "" when the route belongs to the item without being one of its tabs. */
export function locate(parts: string[]): { item: string; key: string } | undefined {
  const path = parts.filter(Boolean).join("/");
  const exact = INDEX.get(path);
  if (exact) return exact;
  let best: [string, string] | undefined;
  for (const a of ALIAS) if ((path === a[0] || path.startsWith(`${a[0]}/`)) && (!best || a[0].length > best[0].length)) best = a;
  if (best) { const hit = INDEX.get(best[1]); if (hit) return hit; }
  // a letter or email being written, or a meeting, is under its view
  if (parts[0] === "comms" && parts[1]) return INDEX.get(parts[1] === "meetings" ? "comms/meetings" : "comms/letters");
  const item = SECTION_ITEM[parts[0] || ""];
  return item ? { item, key: "" } : undefined;
}
