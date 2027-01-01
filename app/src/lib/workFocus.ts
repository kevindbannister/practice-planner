// The rule for Work and Advisory: every client, or one client, the same in every section.

/** Sections whose list of every client gives way to the chosen client's page. */
export const FOCUS_SECTIONS = new Set(["papers", "tax", "payroll", "cosec", "reporting", "advisory", "taxplan"]);
/** Whether a page is a section's list of every client (so showing it means every client), given a client is chosen.
 *  Returns the section, or "". Co Sec's Overview, Filings and Companies are all its list. */
export function focusSection(parts: string[], focus: string): string {
  const [section, sub] = parts;
  if (!focus || !FOCUS_SECTIONS.has(section)) return "";
  if (section === "cosec") return !sub || sub === "filings" || sub === "companies" ? section : "";
  return parts.length === 1 ? section : "";
}

/** The Work section where each kind of work (by its colour family) is done: accounts, management and VAT in
 *  working papers, personal and corporation tax in Tax, Companies House in Co Sec, payroll and CIS in Payroll. */
const SECTION_OF_FAMILY: Record<number, string> = { 1: "papers", 4: "papers", 5: "papers", 2: "tax", 7: "tax", 3: "cosec", 6: "payroll" };
export const sectionOfFamily = (family: number): string => SECTION_OF_FAMILY[family] || "";

/** Open work for one client, counted by the section it is done in: how many items, and how many are late. */
export function countBySection(items: { family: number; late: boolean }[]): Record<string, { open: number; late: number }> {
  const out: Record<string, { open: number; late: number }> = {};
  for (const i of items) {
    const s = sectionOfFamily(i.family);
    if (!s) continue;
    const o = (out[s] ||= { open: 0, late: 0 });
    o.open++;
    if (i.late) o.late++;
  }
  return out;
}

const SECTION_NAMES: Record<string, string> = { papers: "Working papers", tax: "Tax", payroll: "Payroll", cosec: "Co Sec", reporting: "Reporting", advisory: "Freedom Plans", taxplan: "Tax planning", clients: "Clients" };
const COSEC_TABS: Record<string, string> = { overview: "Overview", officers: "Officers", shares: "Shareholders", chart: "Ownership chart", pscs: "People with significant control", registers: "Registers", filings: "Filings", companies: "Companies", filing: "Filing" };
const REPORTING_TOOLS: Record<string, string> = { financials: "Financials", reports: "Reports" };

/** Where you are, as a trail: the mode, the section (none on a mode's home), and the tab or part of the page after the
 *  client, if the page has one. The client sits between the section and the tab. */
export function crumbOf(parts: string[], mode: "Work" | "Advisory"): { mode: string; section: string; tab: string } {
  const [section, a, , c] = parts;
  const name = SECTION_NAMES[section] || "";
  let tab = "";
  if (section === "cosec") tab = a === "company" ? COSEC_TABS[c || "overview"] || "" : COSEC_TABS[a || ""] || (a ? "" : "Overview");
  if (section === "reporting" && a) tab = REPORTING_TOOLS[parts[2] || "financials"] || "";
  return { mode, section: name, tab };
}
