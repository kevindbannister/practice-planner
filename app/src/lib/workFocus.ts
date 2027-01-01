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
