// Test: Co Sec as a page of the client (Compliance › Co Sec in the client's menu) instead of a separate Co Sec company page.
// Switched on per person in Settings › Appearance › Test pages; off by default, so nothing changes until someone tries it.
const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));

/** The setting that holds one person's choice. */
export const cosecInClientKeyFor = (me: string) => `test.cosecInClient.${me.trim().toLowerCase()}`;
export const readCosecInClient = (v: unknown): boolean => v === true || v === "true";
/** Only limited companies and LLPs have a statutory record. */
export const isCompanyClient = (c: { Kind?: unknown } | undefined) => !!c && (s(c.Kind) === "Ltd" || s(c.Kind) === "LLP");

/** Where a company's Co Sec view lives: on the client page when the test is on, else the Co Sec section. */
export function cosecCompanyHref(clientKey: string, view: string | undefined, inClient: boolean): string {
  const v = view && view !== "details" && view !== "overview" ? `/${view}` : "";
  return inClient ? `#/clients/${clientKey}/cosec${v}` : `#/cosec/company/${clientKey}${v}`;
}

/** With the test on, the old company address (#/cosec/company/KEY/VIEW) moves to the client page; anything else stays. */
export function cosecRedirect(parts: string[], inClient: boolean): string | undefined {
  if (!inClient || parts[0] !== "cosec" || parts[1] !== "company" || !parts[2]) return undefined;
  return cosecCompanyHref(parts[2], parts[3], true);
}
