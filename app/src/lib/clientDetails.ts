// Settings › Client details: every client's record checked for what's missing or looks wrong, so it can be filled in on one
// screen. What's checked depends on the kind of client and the work you do for them (a year end for a company or anyone whose
// accounts you prepare, a UTR for a Self Assessment client). Each check can be turned off for the practice, and an item can be
// marked "not needed" for one client (no mobile, say) so it stops being flagged.
import { Row } from "./schema";
import { check as refCheck } from "./taxRefs";
import { parseYearEnd } from "./onboarding";

export type Input = "text" | "email" | "tel" | "yearEnd" | "date" | "address" | "name";

export type DetailCheck = {
  key: string;
  label: string;
  /** the record column it fills (the first name for "name") */
  field: (c: Row) => string;
  input: Input;
  /** why it's asked for this client, shown on hover */
  why: (c: Row, svc: Set<string>) => string;
  applies: (c: Row, svc: Set<string>) => boolean;
  /** off unless the practice turns it on */
  optional?: boolean;
  sensitive?: boolean;
};

const s = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const company = (c: Row) => c.Kind === "Ltd" || c.Kind === "LLP";
const person = (c: Row) => c.Kind === "Individual";
const accountsWork = (svc: Set<string>) => [...svc].some((k) => /^ACCS|ACCOUNTS$/i.test(k));
const vatWork = (c: Row, svc: Set<string>) => svc.has("VAT") || !!s(c.VATRegistered) && !/^(no|false)$/i.test(s(c.VATRegistered));
const payeWork = (svc: Set<string>) => svc.has("PAYROLL") || svc.has("CIS");

/** Where the client's address is kept: the registered office for a company, home for a person, otherwise the trading address. */
export const addressField = (c: Row) => (company(c) ? "RegisteredOffice" : person(c) ? "HomeAddress" : "TradingAddress");

export const CHECKS: DetailCheck[] = [
  { key: "email", label: "Email", field: () => "Email", input: "email", applies: () => true, why: () => "Every client: for letters, reminders and the portal." },
  { key: "phone", label: "Mobile or phone", field: () => "Mobile", input: "tel", applies: () => true, why: () => "Every client: to reach them quickly." },
  { key: "contact", label: "Main contact", field: () => "ContactFirst", input: "name", applies: (c) => !person(c), why: () => "Companies, partnerships and trusts: who letters are addressed to." },
  { key: "yearEnd", label: "Year end", field: () => "YearEnd", input: "yearEnd", applies: (c, svc) => company(c) || accountsWork(svc), why: (c) => (company(c) ? "Companies: sets accounts and tax deadlines." : "You prepare their accounts: sets the deadlines.") },
  { key: "address", label: "Address", field: addressField, input: "address", applies: () => true, why: (c) => (company(c) ? "Companies: the registered office." : person(c) ? "Individuals: their home address." : "Their trading address.") },
  { key: "companyNumber", label: "Company number", field: () => "CompanyNumber", input: "text", applies: company, why: () => "Companies: links them to Companies House." },
  { key: "chAuth", label: "Companies House auth code", field: () => "CHAuthCode", input: "text", applies: (c) => c.Kind === "Ltd", why: () => "Limited companies: needed to file at Companies House.", sensitive: true },
  { key: "ctUtr", label: "Corporation tax UTR", field: () => "CTUTR", input: "text", applies: (c) => c.Kind === "Ltd", why: () => "Limited companies: for the corporation tax return.", sensitive: true },
  { key: "utr", label: "Self Assessment UTR", field: () => "UTR", input: "text", applies: (c, svc) => person(c) || svc.has("SA100"), why: (c, svc) => (svc.has("SA100") ? "You do their tax return." : "Individuals: for their tax return."), sensitive: true },
  { key: "ni", label: "NI number", field: () => "NINumber", input: "text", applies: (c, svc) => person(c) || svc.has("SA100"), why: () => "Individuals and tax return clients.", sensitive: true },
  { key: "dob", label: "Date of birth", field: () => "DateOfBirth", input: "date", applies: person, why: () => "Individuals: for ID checks and the tax return." },
  { key: "vat", label: "VAT number", field: () => "VATNumber", input: "text", applies: vatWork, why: () => "You do their VAT, or they're VAT registered." },
  { key: "paye", label: "PAYE reference", field: () => "PAYERef", input: "text", applies: (_c, svc) => payeWork(svc), why: () => "You run their payroll or CIS." },
  { key: "aoRef", label: "Accounts Office reference", field: () => "AccountsOfficeRef", input: "text", applies: (_c, svc) => payeWork(svc), why: () => "You run their payroll or CIS: for paying HMRC." },
  { key: "partner", label: "Partner", field: () => "Partner", input: "text", applies: () => true, why: () => "Who is responsible for the client.", optional: true },
  { key: "manager", label: "Manager", field: () => "Manager", input: "text", applies: () => true, why: () => "Who looks after the client day to day.", optional: true },
];
/** Who each check applies to, for the list of what's checked. */
export const ABOUT: Record<string, string> = {
  email: "Every client.", phone: "Every client (mobile, or phone if there's no mobile).", contact: "Companies, partnerships and trusts: who letters are addressed to.",
  yearEnd: "Companies, and anyone whose accounts you prepare.", address: "Every client: registered office, home or trading address.",
  companyNumber: "Limited companies and LLPs.", chAuth: "Limited companies.", ctUtr: "Limited companies.", utr: "Individuals and tax return clients.",
  ni: "Individuals and tax return clients.", dob: "Individuals.", vat: "VAT registered, or you do their VAT.", paye: "You run their payroll or CIS.",
  aoRef: "You run their payroll or CIS.", partner: "Every client. Off unless you turn it on.", manager: "Every client. Off unless you turn it on.",
};
export const checkByKey = (k: string) => CHECKS.find((x) => x.key === k);

const EMAIL = /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/;
const parts = (v: string) => v.split(/[;,\s]+/).filter(Boolean);

/** A problem with a value as typed or stored, or "" if it's fine. */
export function problemWith(k: string, value: string): string {
  const v = value.trim();
  if (!v) return "";
  switch (k) {
    case "email": return parts(v).every((x) => EMAIL.test(x)) ? "" : "That doesn't look like an email address.";
    case "phone": return v.replace(/[^\d]/g, "").length >= 10 ? "" : "A phone number has at least 10 digits.";
    case "yearEnd": return parseYearEnd(v) ? "" : "Write it as a day and month, e.g. 31 March or 31/03.";
    case "dob": return /^\d{4}-\d{2}-\d{2}$/.test(v) && v > "1900" ? "" : "Choose a date.";
    case "companyNumber": return refCheck("CompanyNumber", v);
    case "chAuth": return refCheck("CHAuthCode", v);
    case "ctUtr": return refCheck("CTUTR", v);
    case "utr": return refCheck("UTR", v);
    case "ni": return refCheck("NINumber", v);
    case "vat": return refCheck("VATNumber", v);
    case "paye": return refCheck("PAYERef", v);
    case "aoRef": return refCheck("AccountsOfficeRef", v);
    default: return "";
  }
}

/** Problems that stop a value being saved (it couldn't be used); the rest are warnings and can be saved anyway. */
export const blocks = (k: string) => k === "email" || k === "yearEnd" || k === "dob";

/** What's on the record for a check, as one string (the contact is first and last name). */
export function current(k: string, c: Row): string {
  if (k === "phone") return s(c.Mobile) || s(c.Phone);
  if (k === "contact") return [s(c.ContactFirst), s(c.ContactLast)].filter(Boolean).join(" ");
  const def = checkByKey(k);
  return def ? s(c[def.field(c)]) : "";
}

/** The record changes that store a typed value: a year end becomes "MM-DD", a contact is split into first and last name. */
export function patchFor(k: string, c: Row, value: string): Row {
  const v = value.trim();
  if (k === "yearEnd") {
    const ye = parseYearEnd(v);
    return ye ? { YearEnd: `${String(ye.m).padStart(2, "0")}-${String(ye.d).padStart(2, "0")}` } : {};
  }
  if (k === "contact") {
    const words = v.split(/\s+/).filter(Boolean);
    return { ContactFirst: words.slice(0, -1).join(" ") || words[0] || "", ContactLast: words.length > 1 ? words[words.length - 1] : "" };
  }
  if (k === "email") return { Email: parts(v).join("; ") };
  if (["utr", "ctUtr", "ni", "vat", "chAuth", "companyNumber"].includes(k)) return { [checkByKey(k)!.field(c)]: v.replace(/\s+/g, "").toUpperCase() };
  const def = checkByKey(k);
  return def ? { [def.field(c)]: v } : {};
}

export type Gap = { key: string; label: string; state: "missing" | "wrong"; problem?: string; value: string; why: string };

export type DetailPrefs = { off: string[]; on: string[]; notNeeded: Record<string, string[]> };
export const PREFS_KEY = "clientDetails.prefs";
export function readPrefs(v: unknown): DetailPrefs {
  const o = v && typeof v === "object" ? (v as Partial<DetailPrefs>) : {};
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === "string") : []);
  const nn: Record<string, string[]> = {};
  if (o.notNeeded && typeof o.notNeeded === "object") for (const [k, x] of Object.entries(o.notNeeded)) { const l = list(x); if (l.length) nn[k] = l; }
  return { off: list(o.off), on: list(o.on), notNeeded: nn };
}
/** Whether the practice checks this (optional checks are off until turned on). */
export const isOn = (d: DetailCheck, p: DetailPrefs) => (d.optional ? p.on.includes(d.key) : !p.off.includes(d.key));

/** What's missing or looks wrong on one client's record. */
export function gapsFor(c: Row, svc: Set<string>, prefs: DetailPrefs): Gap[] {
  const skip = new Set(prefs.notNeeded[s(c.Key)] || []);
  const out: Gap[] = [];
  for (const d of CHECKS) {
    if (!isOn(d, prefs) || skip.has(d.key) || !d.applies(c, svc)) continue;
    const value = current(d.key, c);
    const why = d.why(c, svc);
    if (!value) { out.push({ key: d.key, label: d.label, state: "missing", value, why }); continue; }
    const problem = d.key === "contact" ? "" : problemWith(d.key, value);
    if (problem) out.push({ key: d.key, label: d.label, state: "wrong", problem, value, why });
  }
  return out;
}

/**
 * How complete one client's record is: the checks that apply to them (left out: ones switched off
 * or marked not needed), what's missing or looks wrong, and the share filled in correctly.
 */
export function completeness(c: Row, svc: Set<string>, prefs: DetailPrefs): { checked: number; gaps: Gap[]; pct: number } {
  const skip = new Set(prefs.notNeeded[s(c.Key)] || []);
  const checked = CHECKS.filter((d) => isOn(d, prefs) && !skip.has(d.key) && d.applies(c, svc)).length;
  const gaps = gapsFor(c, svc, prefs);
  return { checked, gaps, pct: checked ? Math.round(((checked - gaps.length) / checked) * 100) : 100 };
}

export type ClientGaps = { client: Row; gaps: Gap[] };

/** Every client with something to fill in, most gaps first, then by name; and how many clients each check flags. */
export function review(clients: Row[], servicesOf: (key: string) => Set<string>, prefs: DetailPrefs): { rows: ClientGaps[]; counts: Map<string, number>; checked: number } {
  const counts = new Map<string, number>();
  const rows: ClientGaps[] = [];
  for (const c of clients) {
    const gaps = gapsFor(c, servicesOf(s(c.Key)), prefs);
    for (const g of gaps) counts.set(g.key, (counts.get(g.key) || 0) + 1);
    if (gaps.length) rows.push({ client: c, gaps });
  }
  rows.sort((a, b) => b.gaps.length - a.gaps.length || s(a.client.Title).localeCompare(s(b.client.Title)));
  return { rows, counts, checked: clients.length };
}

/** The year end as people say it ("31 March"), from "MM-DD" or anything parseYearEnd reads. */
export function yearEndWords(v: string): string {
  const ye = parseYearEnd(v);
  if (!ye) return "";
  return new Date(Date.UTC(2001, ye.m - 1, ye.d)).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}
