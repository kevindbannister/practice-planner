// An individual's personal tax details kept on their client record, and the other clients each client is connected to.
import { Row } from "./schema";

const s = (v: unknown) => (v == null ? "" : String(v).trim());

export const MARITAL: [string, string][] = [["", "Not recorded"], ["single", "Single"], ["married", "Married"], ["civil", "Civil partnership"], ["cohabiting", "Living together"], ["separated", "Separated"], ["divorced", "Divorced or dissolved"], ["widowed", "Widowed"]];
export const STUDENT_LOAN: [string, string][] = [["", "Not recorded"], ["none", "None"], ["plan1", "Plan 1"], ["plan2", "Plan 2"], ["plan4", "Plan 4 (Scotland)"], ["plan5", "Plan 5"], ["pg", "Postgraduate loan"], ["plan2+pg", "Plan 2 and postgraduate"]];
export const CHILD_BENEFIT: [string, string][] = [["", "Not recorded"], ["no", "No"], ["yes", "Yes, claimed in the household"], ["opted-out", "Entitled but opted out"]];
export const INCOME_SOURCES: [string, string][] = [
  ["employment", "Employment"], ["self-employment", "Self-employment"], ["partnership", "Partnership"], ["property", "Property"], ["dividends", "Dividends"],
  ["interest", "Savings interest"], ["pension", "Pensions"], ["foreign", "Foreign income"], ["gains", "Capital gains"], ["other", "Other"],
];
export const label = (list: [string, string][], v: unknown) => list.find(([k]) => k === s(v))?.[1] || s(v);

export function readSources(v: unknown): string[] {
  try { const a = JSON.parse(s(v) || "[]"); return Array.isArray(a) ? a.map(String).filter(Boolean) : []; } catch { return s(v).split(/[,;]/).map((x) => x.trim()).filter(Boolean); }
}

/** Age in whole years on a date, or null without a date of birth. */
export function ageOn(dob: unknown, today: string): number | null {
  const d = s(dob).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const a = Number(today.slice(0, 4)) - Number(d.slice(0, 4));
  return today.slice(5) < d.slice(5) ? a - 1 : a;
}

/** Points worth knowing from the details, for the person preparing the return. */
export function personalNotes(c: Row, today: string): string[] {
  const out: string[] = [];
  if (s(c.ChildBenefit) === "yes") out.push("Child benefit is claimed: check the High Income Child Benefit Charge if either partner's income is over £60,000.");
  if (s(c.StudentLoan) && s(c.StudentLoan) !== "none") out.push("Student loan repayments may be due through Self Assessment on income not taxed under PAYE.");
  const age = ageOn(c.DateOfBirth, today);
  if (age !== null && age >= 66) out.push("Over State Pension age: no Class 4 National Insurance on profits.");
  if (["married", "civil"].includes(s(c.MaritalStatus))) out.push("Married or in a civil partnership: consider the marriage allowance and splitting jointly held income.");
  return out;
}

export type Connection = { clientKey: string; relation: string };
/** Other clients this one is linked to: directors and companies (from the Co Sec registers' link to a person's client record), people with
 *  significant control, a spouse or partner, and the other members of any group. One line per client, with every relation joined. */
export function connections(clientKey: string, d: { clients: Row[]; cosecOfficers: Row[]; cosecPscs: Row[]; members: Row[] }): Connection[] {
  const by = new Map<string, Set<string>>();
  const add = (k: string, why: string) => { if (!k || k === clientKey) return; if (!by.has(k)) by.set(k, new Set()); by.get(k)!.add(why); };
  const role = (r: Row) => (s(r.Role) === "secretary" ? "Secretary" : s(r.Role) === "member" ? "LLP member" : "Director");
  for (const o of d.cosecOfficers) {
    if (s(o.Status) !== "current" || !s(o.PersonClientKey)) continue;
    if (s(o.ClientKey) === clientKey) add(s(o.PersonClientKey), role(o));
    if (s(o.PersonClientKey) === clientKey) add(s(o.ClientKey), `${role(o)} of`);
  }
  for (const p of d.cosecPscs) {
    if (s(p.Status) !== "current" || !s(p.PersonClientKey)) continue;
    if (s(p.ClientKey) === clientKey) add(s(p.PersonClientKey), "Person with significant control");
    if (s(p.PersonClientKey) === clientKey) add(s(p.ClientKey), "Has significant control of");
  }
  const me = d.clients.find((c) => s(c.Key) === clientKey);
  if (me && s(me.SpouseClientKey)) add(s(me.SpouseClientKey), "Spouse or partner");
  for (const c of d.clients) if (s(c.SpouseClientKey) === clientKey) add(s(c.Key), "Spouse or partner");
  const groups = new Set(d.members.filter((m) => s(m.MemberKey) === clientKey).map((m) => s(m.GroupKey)));
  for (const m of d.members) if (groups.has(s(m.GroupKey))) add(s(m.MemberKey), "Same group");
  const known = new Set(d.clients.map((c) => s(c.Key)));
  return [...by.entries()].filter(([k]) => known.has(k)).map(([k, set]) => ({ clientKey: k, relation: [...set].join(", ") }));
}
