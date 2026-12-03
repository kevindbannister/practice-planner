// Where a client stands with the practice: a prospect (we're trying to win them), being onboarded, active, or archived (ceased).
// Worked out from what's recorded, so it keeps itself up to date; a status typed on the record ("Prospect") is respected too.
import type { Row } from "./schema";

export type ClientStage = "prospect" | "onboarding" | "active" | "archived";
export const STAGE_LABEL: Record<ClientStage, string> = { prospect: "Prospect", onboarding: "Onboarding", active: "Active", archived: "Archived" };
export const STAGE_CHIP: Record<ClientStage, string> = { prospect: "blue", onboarding: "amber", active: "green", archived: "" };

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const liveOnboarding = (o: Row) => str(o.Status) !== "cancelled" && str(o.Status) !== "activated";
const openOpp = (o: Row) => !str(o.Outcome);

/**
 * Archived if the record says so; onboarding while an onboarding is in progress; a prospect when the record says so, or when
 * there's an open sales opportunity and no work has ever been set up for them; otherwise active.
 */
export function clientStage(c: Row, d: { onboardings: Row[]; opportunities: Row[]; jobs: Row[]; clientServices: Row[] }): ClientStage {
  const status = str(c.Status).toLowerCase();
  if (status === "archived" || status === "ceased") return "archived";
  const key = str(c.Key);
  if (d.onboardings.some((o) => str(o.ClientKey) === key && liveOnboarding(o))) return "onboarding";
  if (status === "prospect") return "prospect";
  const worked = d.jobs.some((j) => str(j.ClientKey) === key) || d.clientServices.some((s) => str(s.ClientKey) === key && s.Off !== true && s.Off !== "true");
  if (!worked && d.opportunities.some((o) => str(o.ClientKey) === key && openOpp(o))) return "prospect";
  return "active";
}

/** The open opportunity a prospect's bar follows: the most recently changed one. */
export function currentOpportunity(clientKey: string, opportunities: Row[]): Row | undefined {
  return opportunities.filter((o) => str(o.ClientKey) === clientKey && openOpp(o)).sort((a, b) => str(b.Updated || b.Created).localeCompare(str(a.Updated || a.Created)))[0];
}
/** The onboarding a client's bar follows: the live one, newest first. */
export function currentOnboarding(clientKey: string, onboardings: Row[]): Row | undefined {
  return onboardings.filter((o) => str(o.ClientKey) === clientKey && liveOnboarding(o)).sort((a, b) => str(b.Created).localeCompare(str(a.Created)))[0];
}

/** Every client's stage at once (the sets are built once, so a long client list stays quick). */
export function stagesFor(clients: Row[], d: { onboardings: Row[]; opportunities: Row[]; jobs: Row[]; clientServices: Row[] }): Map<string, ClientStage> {
  const onboarding = new Set(d.onboardings.filter(liveOnboarding).map((o) => str(o.ClientKey)));
  const worked = new Set([...d.jobs.map((j) => str(j.ClientKey)), ...d.clientServices.filter((s) => s.Off !== true && s.Off !== "true").map((s) => str(s.ClientKey))]);
  const selling = new Set(d.opportunities.filter(openOpp).map((o) => str(o.ClientKey)));
  const out = new Map<string, ClientStage>();
  for (const c of clients) {
    const key = str(c.Key);
    const status = str(c.Status).toLowerCase();
    out.set(key, status === "archived" || status === "ceased" ? "archived" : onboarding.has(key) ? "onboarding" : status === "prospect" ? "prospect" : !worked.has(key) && selling.has(key) ? "prospect" : "active");
  }
  return out;
}
