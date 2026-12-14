// From proposal to client, as one line per proposal: which step it is at (draft, sent, accepted, letter out, onboarding,
// a client), who it is waiting on, how long it has been there and the one thing to do next. The Proposals board, the
// Sales home funnel and its "Do next" list all read these lines. Nothing here changes a record.
// Proposals don't record whether the client opened them, so a sent proposal with no answer is "no reply", never "not opened".
import { Row } from "./schema";
import { effectiveStatus } from "./proposals";

export type FlowCol = "draft" | "sent" | "accepted" | "letter" | "onboarding" | "client";
export type Waiting = "me" | "client" | "both" | "";
export const FLOW_COLS: { key: FlowCol; label: string; waiting: string }[] = [
  { key: "draft", label: "Draft", waiting: "Waiting on you" },
  { key: "sent", label: "Sent", waiting: "Waiting on client" },
  { key: "accepted", label: "Accepted", waiting: "Waiting on you" },
  { key: "letter", label: "Letter out", waiting: "Waiting on client" },
  { key: "onboarding", label: "Onboarding", waiting: "Waiting on both" },
  { key: "client", label: "Client", waiting: "Last 30 days" },
];
export type FlowTone = "late" | "soon" | "ok" | "done" | "";
export type FlowItem = {
  key: string; col: FlowCol; party: string; partyHref: string; title: string; value: number; owner: string;
  since: string; days: number; chip: string; tone: FlowTone; waiting: Waiting; action: string; href: string; stuck: boolean;
  proposalKey: string; clientKey: string; leadKey: string; oppKey: string;
};

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const day = (v: unknown) => str(v).slice(0, 10);
export const daysBetween = (a: string, b: string) => (a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) : 0);
const ago = (n: number) => (n <= 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`);
/** Seven days in one step counts as stuck. */
export const STUCK_DAYS = 7;

export type FlowInput = {
  proposals: Row[]; versions: Row[]; engagements: Row[]; onboardings: Row[];
  clientName: (k: string) => string; leadName: (k: string) => string; today: string;
};

export function flowItems(i: FlowInput): FlowItem[] {
  const out: FlowItem[] = [];
  const latest = new Map<string, Row>();
  for (const v of i.versions) { const k = str(v.ProposalKey); const cur = latest.get(k); if (!cur || Number(v.Version) > Number(cur.Version)) latest.set(k, v); }
  for (const p of i.proposals) {
    const v = latest.get(str(p.Key));
    if (!v) continue;
    const st = effectiveStatus(v, i.today);
    if (st === "rejected" || st === "expired" || st === "superseded") continue;
    const clientKey = str(p.ClientKey);
    const party = clientKey ? i.clientName(clientKey) : i.leadName(str(p.LeadKey));
    const base = {
      key: str(p.Key), party: party || "No client or lead", partyHref: clientKey ? `#/clients/${clientKey}` : p.LeadKey ? `#/sales/lead/${str(p.LeadKey)}` : "",
      title: str(p.Title || v.Title) || "Proposal", value: Number(v.FirstYearGross) || 0, owner: str(p.Owner || p.CreatedBy || v.CreatedBy),
      proposalKey: str(p.Key), clientKey, leadKey: str(p.LeadKey), oppKey: str(p.OppKey),
    };
    const propHref = `#/sales/proposal/${str(p.Key)}`;
    const push = (x: Omit<FlowItem, keyof typeof base | "days" | "stuck"> & { stuckAt?: number }) => {
      const days = Math.max(0, daysBetween(day(x.since), i.today));
      const { stuckAt, ...rest } = x;
      out.push({ ...base, ...rest, days, stuck: x.col !== "client" && days >= (stuckAt ?? STUCK_DAYS) });
    };
    if (st === "draft" || st === "review" || st === "approved") {
      const since = day(v.Updated || p.Updated || p.Created);
      push({ col: "draft", since, chip: st === "approved" ? "Approved, not sent" : st === "review" ? "In review" : "Draft", tone: st === "approved" ? "soon" : "", waiting: "me", action: st === "approved" ? "Send" : "Finish", href: propHref });
      continue;
    }
    if (st === "sent") {
      const since = day(v.SentOn || v.Updated);
      const n = daysBetween(since, i.today);
      push({ col: "sent", since, chip: n >= STUCK_DAYS ? `Sent ${n} days, no reply` : `Sent ${ago(n)}`, tone: n >= STUCK_DAYS ? "soon" : "", waiting: "client", action: n >= STUCK_DAYS ? "Chase" : "Open", href: propHref });
      continue;
    }
    // accepted: follow it on to the letter, then onboarding, then a client
    const onb = i.onboardings.filter((o) => str(o.ProposalKey) === base.proposalKey && str(o.Status) !== "cancelled").sort((a, b) => str(b.Created).localeCompare(str(a.Created)))[0];
    const letters = i.engagements.filter((e) => str(e.ProposalKey) === base.proposalKey && !["superseded", "ended"].includes(str(e.Status)));
    const letter = letters.find((e) => str(e.Status) === "signed") || letters.find((e) => str(e.Status) === "out") || letters[0];
    if (onb && str(onb.Status) === "activated") {
      const since = day(onb.ActivatedOn || onb.Updated);
      if (daysBetween(since, i.today) > 30) continue;
      push({ col: "client", since, chip: `Client since ${new Date(`${since}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`, tone: "done", waiting: "", action: "Open client", href: `#/clients/${str(onb.ClientKey) || clientKey}` });
      continue;
    }
    if (onb) {
      const since = day(onb.Created);
      const n = daysBetween(since, i.today);
      push({ col: "onboarding", since, chip: n >= STUCK_DAYS ? `${n} days in onboarding` : `Started ${ago(n)}`, tone: n >= STUCK_DAYS ? "soon" : "", waiting: "both", action: "Open", href: `#/sales/onboard/${str(onb.Key)}` });
      continue;
    }
    if (letter && str(letter.Status) === "out") {
      const since = day(letter.SentOn || letter.Updated);
      const n = daysBetween(since, i.today);
      push({ col: "letter", since, chip: n >= 5 ? `Not signed, ${n} days` : `Sent ${ago(n)}`, tone: n >= 5 ? "soon" : "", waiting: "client", action: "Open letter", href: `#/sales/engagement/${str(letter.Key)}`, stuckAt: 5 });
      continue;
    }
    const since = day(letter?.Updated || v.AcceptedAt || v.Updated);
    const signed = letter && str(letter.Status) === "signed";
    push({
      col: "accepted", since, chip: signed ? "Letter signed" : letter ? "Letter not sent" : "No letter yet", tone: signed ? "ok" : "soon", waiting: "me",
      action: signed ? "Start onboarding" : letter ? "Send letter" : "Make letter", href: letter && !signed ? `#/sales/engagement/${str(letter.Key)}` : propHref,
    });
  }
  return out;
}

export type FlowPrefs = { view: "board" | "list"; search: string; quick: "" | "me" | "client" | "mine" | "stuck"; owner: string };
export const DEFAULT_FLOW_PREFS: FlowPrefs = { view: "board", search: "", quick: "", owner: "" };
export const FLOW_QUICK: [Exclude<FlowPrefs["quick"], "">, string, string][] = [
  ["me", "Waiting on me", "Drafts to finish, and accepted proposals that need a letter or onboarding"],
  ["client", "Waiting on client", "Proposals and letters the client hasn't answered"],
  ["mine", "Mine", "Proposals you own"],
  ["stuck", "Stuck 7+ days", "A week or more at the same step"],
];
export function readFlowPrefs(v: unknown): FlowPrefs {
  const x = (v && typeof v === "object" ? v : {}) as Partial<FlowPrefs>;
  return {
    view: x.view === "list" ? "list" : "board", search: typeof x.search === "string" ? x.search.slice(0, 100) : "",
    quick: (["", "me", "client", "mine", "stuck"] as const).includes(x.quick as FlowPrefs["quick"]) ? (x.quick as FlowPrefs["quick"]) : "", owner: typeof x.owner === "string" ? x.owner : "",
  };
}
const same = (a: string, b: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const quickOk = (x: FlowItem, q: FlowPrefs["quick"], me: string) =>
  !q || (q === "me" ? x.waiting === "me" || x.waiting === "both" : q === "client" ? x.waiting === "client" || x.waiting === "both" : q === "mine" ? same(x.owner, me) : x.stuck);
export function filterFlow(items: FlowItem[], p: FlowPrefs, me: string): FlowItem[] {
  const q = p.search.trim().toLowerCase();
  return items.filter((x) => (!q || `${x.party} ${x.title} ${x.owner}`.toLowerCase().includes(q)) && quickOk(x, p.quick, me) && (!p.owner || same(x.owner, p.owner)));
}
export function flowQuickCounts(items: FlowItem[], p: FlowPrefs, me: string): Record<Exclude<FlowPrefs["quick"], "">, number> {
  const n = (q: FlowPrefs["quick"]) => filterFlow(items, { ...p, quick: q }, me).length;
  return { me: n("me"), client: n("client"), mine: n("mine"), stuck: n("stuck") };
}
export function flowColumns(items: FlowItem[]): { key: FlowCol; label: string; waiting: string; items: FlowItem[]; value: number }[] {
  return FLOW_COLS.map((c) => {
    const its = items.filter((x) => x.col === c.key).sort((a, b) => b.days - a.days || a.party.localeCompare(b.party));
    return { ...c, items: its, value: its.reduce((t, x) => t + x.value, 0) };
  });
}
export function flowTotals(items: FlowItem[]) {
  const undecided = items.filter((x) => x.col === "draft" || x.col === "sent");
  return {
    proposed: undecided.reduce((t, x) => t + x.value, 0), undecided: undecided.length,
    me: items.filter((x) => x.waiting === "me" || x.waiting === "both").length, client: items.filter((x) => x.waiting === "client" || x.waiting === "both").length,
    clients: items.filter((x) => x.col === "client").length,
  };
}
export function flowCsv(items: FlowItem[]): string[][] {
  const label = (c: FlowCol) => FLOW_COLS.find((x) => x.key === c)!.label;
  return [["Client or lead", "Proposal", "Step", "Since", "Days", "Waiting on", "Value", "Owner"],
    ...items.map((x) => [x.party, x.title, label(x.col), x.since, String(x.days), x.waiting === "me" ? "Us" : x.waiting === "client" ? "Client" : x.waiting === "both" ? "Both" : "", x.value ? String(x.value) : "", x.owner])];
}
