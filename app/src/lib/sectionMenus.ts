// The pages of each Practice menu item, as the drop-down under it lists them. A group is one entry in the drop-down; a group
// with more than one view shows the rest as a row of options at the top of the page (see SectionTabs). Plan has its own list (planMenu.ts).
import { MenuGroup, MenuItem, PLAN_MENU, planKeyOf, planPageName, planPageOf } from "./planMenu";

const I = (key: string, label: string, to: string): MenuItem => ({ key, label, to });
const one = (label: string, key: string, to: string): MenuGroup => ({ label, items: [I(key, label, to)] });

export const SECTION_GROUPS: Record<string, MenuGroup[]> = {
  clients: [one("Groups", "groups", "#/clients"), one("All clients", "all", "#/clients/all")],
  sales: [
    one("Overview", "", "#/sales"),
    { label: "Pipeline", items: [I("pipeline", "Pipeline", "#/sales/pipeline"), I("leads", "Leads", "#/sales/leads")] },
    { label: "Proposals", items: [I("proposals", "Proposals", "#/sales/proposals"), I("engagements", "Engagements and onboarding", "#/sales/engagements")] },
    { label: "Money", items: [I("fees", "Fees & revenue", "#/sales/fees"), I("billing", "Billing", "#/sales/billing")] },
  ],
  comms: [one("Email", "mail", "#/comms"), one("Letters and emails", "letters", "#/comms/letters"), one("Documents", "documents", "#/comms/documents"), one("Meetings and calls", "meetings", "#/comms/meetings"), one("Payment reminders", "payments", "#/comms/payments")],
  practice: [one("Overview", "overview", "#/practice"), one("Notes", "notes", "#/practice/notes")],
  aml: [
    one("Overview", "overview", "#/aml/overview"),
    { label: "Clients", items: [I("clients", "Client tracker", "#/aml/clients"), I("fwra", "Risk assessment", "#/aml/fwra")] },
    { label: "Firm", items: [I("policies", "Policies", "#/aml/policies"), I("checklist", "ACCA checklist", "#/aml/checklist"), I("annualreturn", "ACCA return", "#/aml/annualreturn")] },
    { label: "Records", items: [I("records", "Records", "#/aml/records"), I("forms", "SAR and blank forms", "#/aml/forms")] },
  ],
};
/** Addresses that belong to a view without being its own tab (a lead's page is under Leads). */
const ALIAS: Record<string, Record<string, string>> = {
  sales: { reports: "", onboarding: "engagements", onboard: "engagements", lead: "leads", opp: "pipeline", proposal: "proposals", engagement: "engagements" },
  comms: { "": "mail" },
  clients: { "": "groups", all: "all" },
  practice: { "": "overview" },
  aml: { "": "overview" },
};

export const hasMenu = (module: string): boolean => module === "plan" || module in SECTION_GROUPS;

/** The drop-down's entries: one per group, going to the group's first view. */
export const menuEntries = (module: string): MenuGroup[] =>
  module === "plan" ? PLAN_MENU : [{ label: "", items: (SECTION_GROUPS[module] || []).map((g) => ({ key: g.label, label: g.label, to: g.items[0].to })) }];

/** The group a route is in (its label), and the name the top bar shows ("Sales · Leads"). Empty when the route is none of the entries (a client's own page). */
export function whereIs(module: string, parts: string[]): { group: string; text: string } {
  if (module === "plan") {
    const key = planKeyOf(parts);
    const p = planPageOf(key), n = key ? planPageName(key) : null;
    return p && n ? { group: p.key, text: n.text } : { group: "", text: "" };
  }
  const groups = SECTION_GROUPS[module] || [];
  if (parts[0] !== module) return { group: "", text: "" };
  const raw = parts[1] || "";
  const key = ALIAS[module]?.[raw] ?? raw;
  const g = groups.find((x) => x.items.some((i) => i.key === key));
  if (!g) return { group: "", text: "" };
  const it = g.items.find((i) => i.key === key)!;
  return { group: g.label, text: g.items.length > 1 && it.label !== g.label ? `${g.label} · ${it.label}` : g.label };
}
