// "From your clients" on Home's Today tab: what clients have done since the last working day, newest first, each with one thing
// to do next. Read from records that already exist: the portal's own list of things waiting for staff (uploads, messages,
// answered requests, change requests, ID documents, signing problems), forms completed, engagement letters signed, proposals
// accepted, and records still to come in. Nothing here sends anything or changes a record; each item only links to where the
// work is. Text a client wrote (a file's title, a message subject) is shown as plain text, never followed as an instruction.
import type { Row } from "./schema";
import type { Attention } from "./portalAdmin";
import type { ChaseGroup } from "./chase";

export type FeedTone = "new" | "done" | "chase";
export type FeedItem = { at: string; clientKey: string; client: string; what: string; action: string; link: string; tone: FeedTone };

const day = (iso: string) => String(iso || "").slice(0, 10);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const enc = encodeURIComponent;

/** The working day before today (Friday on a Monday, and on a weekend), where the feed starts from. */
export function sinceDay(today: string): string {
  let d = addDays(today, -1);
  while (dow(d) === 0 || dow(d) === 6) d = addDays(d, -1);
  return d;
}

const PORTAL_ACTION: Record<string, string> = { document: "File", message: "Reply", request: "Open", change: "Review", identity: "Check", signing: "Open" };

export function clientFeed(o: {
  today: string; clientName: (clientKey: string) => string; attention: Attention[]; formRequests: Row[]; engagements: Row[];
  proposals: Row[]; proposalVersions: Row[]; chase: ChaseGroup[]; limit?: number;
}): { items: FeedItem[]; since: string; more: number } {
  const since = sinceDay(o.today);
  const recent = (at: string) => !!at && day(at) >= since && day(at) <= o.today;
  const out: FeedItem[] = [];
  for (const a of o.attention) {
    // the portal's sentences already name the client
    if (!recent(a.at)) continue;
    out.push({ at: a.at, clientKey: a.clientKey || "", client: "", what: a.text, action: PORTAL_ACTION[a.kind] || "Open", link: a.link || "#/portal", tone: a.kind === "signing" ? "chase" : "new" });
  }
  for (const r of o.formRequests) {
    const at = String(r.CompletedOn || "");
    if (String(r.Status) !== "complete" || !recent(at)) continue;
    const k = String(r.ClientKey || "");
    out.push({ at, clientKey: k, client: o.clientName(k), what: `finished ${String(r.Title || "a form")}`, action: "Open", link: `#/clients/${enc(k)}/portal`, tone: "new" });
  }
  for (const e of o.engagements) {
    const at = String(e.SignedAt || "");
    if (!recent(at)) continue;
    const k = String(e.ClientKey || "");
    out.push({ at, clientKey: k, client: o.clientName(k), what: "signed the engagement letter", action: "Open", link: `#/clients/${enc(k)}/engagement`, tone: "done" });
  }
  for (const v of o.proposalVersions) {
    const at = String(v.AcceptedAt || "");
    if (!recent(at)) continue;
    const p = o.proposals.find((x) => x.Key === v.ProposalKey);
    const k = String(p?.ClientKey || "");
    out.push({ at, clientKey: k, client: k ? o.clientName(k) : String(v.AcceptedBy || "A prospect"), what: `accepted the proposal${p?.Title ? ` "${String(p.Title)}"` : ""}`, action: "Open", link: "#/sales/proposals", tone: "done" });
  }
  out.sort((a, b) => b.at.localeCompare(a.at));
  // records still to come in: the ones already late, oldest first, after what has happened
  const waiting: FeedItem[] = o.chase.filter((g) => g.status === "late").sort((a, b) => a.neededBy.localeCompare(b.neededBy)).map((g) => ({
    at: g.neededBy, clientKey: g.clientKey, client: o.clientName(g.clientKey),
    what: `hasn't sent the records${g.items.length > 1 ? ` for ${g.items.length} jobs` : ""}`, action: "Chase", link: "#/chase", tone: "chase" as FeedTone,
  }));
  const all = [...out, ...waiting];
  const limit = o.limit ?? 6;
  return { items: all.slice(0, limit), since, more: Math.max(0, all.length - limit) };
}

/** When something happened, in a few words: a time today, "Yesterday", or the day. Records still to come in say when they were needed. */
export function whenText(item: FeedItem, today: string): string {
  if (item.tone === "chase" && item.action === "Chase") return `Needed by ${new Date(`${day(item.at)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
  const d = day(item.at);
  if (d === today) return item.at.length > 10 ? `Today, ${new Date(item.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "Today";
  if (d === addDays(today, -1)) return "Yesterday";
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
}
