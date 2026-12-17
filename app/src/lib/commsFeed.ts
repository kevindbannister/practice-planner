// Comms › Everything: letters, emails, meetings, calls, documents and notes in one list, with the same filters for all of
// them. Built from the records the app already keeps; nothing here changes a record.
import { Row } from "./schema";
import { MeetingKind, readJson, templateFor, Action } from "./meetings";

export type FeedKind = "letter" | "email" | "meeting" | "call" | "document" | "note";
export type FeedTone = "amber" | "blue" | "green" | "purple" | "grey";
/** What an item is waiting on you for, if anything. */
export type FeedNeed = "" | "draft" | "writeup" | "file";

export type FeedItem = {
  key: string; kind: FeedKind; title: string; clientKey: string; jobKey: string;
  status: string; tone: FeedTone; need: FeedNeed;
  /** "status group" for the Status filter */
  state: "draft" | "upcoming" | "open" | "done";
  who: string; when: string; href: string; external?: boolean; snippet: string;
};

export const KIND_LABEL: Record<FeedKind, string> = { letter: "Letter", email: "Email", meeting: "Meeting", call: "Call", document: "Document", note: "Note" };
export const KIND_PLURAL: Record<FeedKind, string> = { letter: "Letters", email: "Emails", meeting: "Meetings", call: "Calls", document: "Documents", note: "Notes" };
export const FEED_KINDS: FeedKind[] = ["letter", "email", "meeting", "call", "document", "note"];

const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const clip = (t: string, n = 140) => t.replace(/\s+/g, " ").trim().slice(0, n);
const plain = (t: string) => t.replace(/<[^>]+>/g, " ").replace(/\*\*/g, "");

/** Everything as one list, newest first (meetings still to come sort to the top). */
export function buildFeed(d: { comms?: Row[]; meetings?: Row[]; documents?: Row[]; meetingNotes?: Row[] }, nowIso: string): FeedItem[] {
  const out: FeedItem[] = [];
  const today = nowIso.slice(0, 10);
  for (const r of d.comms || []) {
    const kind: FeedKind = s(r.Kind) === "email" ? "email" : "letter";
    const st = s(r.Status) || "draft";
    out.push({
      key: `c:${s(r.Key)}`, kind, title: s(r.Subject) || "No subject yet", clientKey: s(r.ClientKey), jobKey: s(r.JobKey),
      status: st === "word" ? "Word letter made" : st === "outlook" ? "In Outlook drafts" : "Draft",
      tone: st === "draft" ? "amber" : "blue", need: st === "draft" ? "draft" : "", state: st === "draft" ? "draft" : "done",
      who: s(r.CreatedBy), when: s(r.Updated) || s(r.Created), href: `#/comms/${encodeURIComponent(s(r.Key))}`, snippet: clip(plain(s(r.Body))),
    });
  }
  for (const r of d.meetings || []) {
    const kind: FeedKind = (s(r.Kind) as MeetingKind) === "call" ? "call" : "meeting";
    const when = s(r.When);
    const done = s(r.Status) === "done";
    const actions = readJson<Action[]>(r.Actions, []).filter((a) => a && s(a.text).trim());
    const open = actions.filter((a) => !a.done).length;
    const written = !!s(r.Summary).trim() || actions.length > 0;
    const upcoming = !done && when.slice(0, 10) >= today && when > nowIso.slice(0, 16);
    let status = "Done", tone: FeedTone = "green", need: FeedNeed = "", state: FeedItem["state"] = "done";
    if (upcoming) { status = "Coming up"; tone = "blue"; state = "upcoming"; }
    else if (!done || !written) { status = "Notes to write up"; tone = "amber"; need = "writeup"; state = "open"; }
    else if (open) { status = `${open} action${open === 1 ? "" : "s"} open`; tone = "purple"; state = "open"; }
    out.push({
      key: `m:${s(r.Key)}`, kind, title: templateFor(s(r.Template)).name || (kind === "call" ? "Call" : "Meeting"), clientKey: s(r.ClientKey), jobKey: s(r.JobKey),
      status, tone, need, state, who: s(r.Attendees), when, href: `#/comms/meetings/${encodeURIComponent(s(r.Key))}`, snippet: clip(s(r.Summary)),
    });
  }
  for (const r of d.documents || []) {
    const st = s(r.Status) || "Saved";
    const sent = /sent/i.test(st);
    out.push({
      key: `d:${s(r.Key)}`, kind: "document", title: s(r.Title) || s(r.TemplateName) || "Document", clientKey: s(r.ClientKey), jobKey: s(r.JobKey),
      status: st, tone: sent ? "green" : "blue", need: "", state: sent ? "done" : "open",
      who: s(r.CreatedBy), when: s(r.SentOn) || s(r.Created), href: s(r.FileUrl) || "#/comms/documents/history", external: !!s(r.FileUrl), snippet: s(r.TemplateName),
    });
  }
  for (const r of d.meetingNotes || []) {
    const filed = s(r.Status) === "filed";
    out.push({
      key: `n:${s(r.Key)}`, kind: "note", title: s(r.Title) || "Note", clientKey: s(r.ClientKey), jobKey: "",
      status: filed ? "Filed" : "To file", tone: filed ? "green" : "grey", need: filed ? "" : "file", state: filed ? "done" : "open",
      who: s(r.AddedBy), when: s(r.Received) || s(r.Updated),
      href: filed && s(r.MeetingKey) ? `#/comms/meetings/${encodeURIComponent(s(r.MeetingKey))}` : "#/comms/notes", snippet: clip(s(r.Text)),
    });
  }
  return out.sort((a, b) => {
    const ua = a.state === "upcoming", ub = b.state === "upcoming";
    if (ua !== ub) return ua ? -1 : 1;
    return ua ? a.when.localeCompare(b.when) : b.when.localeCompare(a.when);
  });
}

export type FeedRange = "all" | "7" | "30" | "90";
export type FeedFilter = { kinds: FeedKind[]; clientKey: string; state: "" | FeedItem["state"]; need: FeedNeed; jobKey: string; range: FeedRange; search: string };
export const NO_FILTER: FeedFilter = { kinds: [], clientKey: "", state: "", need: "", jobKey: "", range: "all", search: "" };

const daysBefore = (iso: string, n: number) => { const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

export function filterFeed(items: FeedItem[], f: FeedFilter, nowIso: string, clientName: (key: string) => string = () => ""): FeedItem[] {
  const from = f.range === "all" ? "" : daysBefore(nowIso, Number(f.range));
  const q = f.search.trim().toLowerCase();
  return items.filter((i) =>
    (!f.kinds.length || f.kinds.includes(i.kind)) &&
    (!f.clientKey || i.clientKey === f.clientKey) &&
    (!f.state || i.state === f.state) &&
    (!f.need || i.need === f.need) &&
    (!f.jobKey || i.jobKey === f.jobKey) &&
    (!from || i.state === "upcoming" || i.when.slice(0, 10) >= from) &&
    (!q || `${i.title} ${i.snippet} ${clientName(i.clientKey)} ${KIND_LABEL[i.kind]}`.toLowerCase().includes(q)));
}

/** How many filters are on (the type buttons don't count: they're always visible). */
export const filterCount = (f: FeedFilter) => [f.clientKey, f.jobKey, f.state, f.need, f.range !== "all" ? f.range : "", f.search.trim()].filter(Boolean).length;

/** The things waiting on you, for the "Needs you" strip. */
export function needsYou(items: FeedItem[]): { need: Exclude<FeedNeed, "">; count: number; label: string }[] {
  const n = (k: FeedNeed) => items.filter((i) => i.need === k).length;
  const plural = (c: number, one: string, many: string) => (c === 1 ? one : many);
  return ([
    ["draft", n("draft"), plural(n("draft"), "draft to finish", "drafts to finish")],
    ["writeup", n("writeup"), plural(n("writeup"), "meeting to write up", "meetings to write up")],
    ["file", n("file"), plural(n("file"), "note to file to a client", "notes to file to a client")],
  ] as [Exclude<FeedNeed, "">, number, string][]).filter(([, c]) => c > 0).map(([need, count, label]) => ({ need, count, label }));
}

export type FeedGroupBy = "date" | "client" | "kind";

/** Group into labelled sections: by date (Coming up, Today, Yesterday, This week, This month, Earlier), client or type. */
export function groupFeed(items: FeedItem[], by: FeedGroupBy, nowIso: string, clientName: (key: string) => string): { key: string; label: string; items: FeedItem[] }[] {
  const order: string[] = [];
  const map = new Map<string, { key: string; label: string; items: FeedItem[] }>();
  const add = (key: string, label: string, i: FeedItem) => {
    if (!map.has(key)) { map.set(key, { key, label, items: [] }); order.push(key); }
    map.get(key)!.items.push(i);
  };
  const today = nowIso.slice(0, 10);
  for (const i of items) {
    if (by === "client") add(i.clientKey || "-", clientName(i.clientKey) || "No client yet", i);
    else if (by === "kind") add(i.kind, KIND_PLURAL[i.kind], i);
    else {
      const d = i.when.slice(0, 10);
      if (i.state === "upcoming") add("up", "Coming up", i);
      else if (d >= today) add("today", "Today", i);
      else if (d >= daysBefore(today, 1)) add("yday", "Yesterday", i);
      else if (d >= daysBefore(today, 7)) add("week", "This week", i);
      else if (d >= daysBefore(today, 31)) add("month", "This month", i);
      else add("older", "Earlier", i);
    }
  }
  const groups = order.map((k) => map.get(k)!);
  if (by === "client") groups.sort((a, b) => (a.key === "-" ? 1 : b.key === "-" ? -1 : a.label.localeCompare(b.label)));
  if (by === "kind") groups.sort((a, b) => FEED_KINDS.indexOf(a.key as FeedKind) - FEED_KINDS.indexOf(b.key as FeedKind));
  return groups;
}
