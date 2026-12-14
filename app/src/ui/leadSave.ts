// Saving a new lead, shared by the full New lead form and the quick-add form on the Leads page. It runs the duplicate check
// first (a lead, client or contact with the same name, email, phone or company number) and only creates anyway when told to,
// writing the audit line for that override. What they're asking for starts a deal in the first stage.
import { Match, createLead, createOpp, findDuplicates, logRow } from "../lib/sales";
import { Row, ListKey } from "../lib/schema";
import { useSales } from "./salesKit";

export type LeadForm = { name: string; kind: "business" | "individual"; contactName?: string; email?: string; phone?: string; companyNumber?: string; source?: string; owner?: string; work?: string; notes?: string };
type Deps = { s: ReturnType<typeof useSales>; data: { clients: Parameters<typeof findDuplicates>[2]; contacts: Row[] }; create: (list: ListKey, row: Row) => Promise<unknown> };

export async function saveLead(f: LeadForm, override: boolean, { s, data, create }: Deps): Promise<{ matches: Match[] } | { error: string } | { leadKey: string; oppKey: string }> {
  const matches = findDuplicates({ name: f.name, email: f.email, phone: f.phone, companyNumber: f.companyNumber }, s.leads, data.clients, data.contacts);
  if (matches.length && !override) return { matches };
  const o = s.ctx();
  const r = createLead({ name: f.name, kind: f.kind, contactName: f.contactName, email: f.email, phone: f.phone, source: f.source, owner: f.owner, notes: f.notes }, o);
  if ("error" in r) return { error: r.error };
  await create("Leads", { ...r.lead, ...(f.companyNumber ? { Notes: `${r.lead.Notes ? r.lead.Notes + "\n" : ""}Company number: ${f.companyNumber}` } : {}) });
  await create("SalesLog", r.log);
  await create("Activities", r.activity);
  if (override && matches.length) await create("SalesLog", logRow(o, "duplicate-override", "lead", String(r.lead.Key), { leadKey: String(r.lead.Key) }, { matches: matches.map((m) => ({ kind: m.kind, key: m.key, title: m.title, why: m.why })) }));
  let oppKey = "";
  if ((f.work || "").trim()) {
    const op = createOpp({ title: f.work!.trim(), leadKey: String(r.lead.Key), stage: s.stages[0].key, owner: f.owner }, s.opps, o);
    if (!("error" in op)) { await create("Opportunities", op.opp); await create("SalesLog", op.log); await create("Activities", op.activity); oppKey = String(op.opp.Key); }
  }
  return { leadKey: String(r.lead.Key), oppKey };
}
