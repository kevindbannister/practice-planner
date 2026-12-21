// Email suggestions: looks at your recent inbox and picks out emails that probably need action,
// by plain rules (from a client, flagged, wording that asks for something). They come in two kinds:
// client tasks (the sender is one of your clients) and other tasks (suppliers, colleagues, anyone
// else). Each one is offered on the Today screen to add as a task or dismiss; nothing is made without you. Optionally the
// AI can look at the subject and a short preview to judge better (a separate switch, off by default).
import { Client } from "./domain";
import { Graph } from "./graph";
import { Row } from "./schema";
import { addDays } from "./planning";

export type Mail = {
  id: string;
  subject: string;
  from: string; // name
  address: string;
  received: string; // ISO date-time
  preview: string;
  isRead: boolean;
  flagged: boolean;
  link?: string;
};

/** client: suggest tasks from clients' emails. other: suggest tasks from everyone else's. */
export type EmailPrefs = { enabled: boolean; ai: boolean; days: number; client: boolean; other: boolean };
export const DEFAULT_EMAIL_PREFS: EmailPrefs = { enabled: false, ai: false, days: 3, client: true, other: true };

/** A client task is from one of your clients; an other task is from anyone else. */
export type SuggestionKind = "client" | "other";
/** Where an other task can be filed (or it can be given a client instead). */
export type OtherArea = "practice" | "personal" | "inbox";

export type Handled = Record<string, { how: "added" | "dismissed"; on: string }>;

export type Suggestion = {
  mail: Mail;
  kind: SuggestionKind;
  clientKey?: string;
  title: string;
  why: string;
  due?: string;
  hours?: number;
  score: number;
};

export async function fetchInbox(graph: Graph, today: string, days: number): Promise<Mail[]> {
  const since = `${addDays(today, -Math.max(1, days))}T00:00:00Z`;
  const q = new URLSearchParams({
    $top: "50", $orderby: "receivedDateTime desc", $filter: `receivedDateTime ge ${since}`,
    $select: "id,subject,from,receivedDateTime,bodyPreview,isRead,flag,webLink",
  });
  const raw = await graph.getAll<any>(`/me/mailFolders/inbox/messages?${q}`);
  return raw.map((m) => ({
    id: m.id, subject: String(m.subject || "(no subject)"), from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || "",
    address: String(m.from?.emailAddress?.address || "").toLowerCase(), received: String(m.receivedDateTime || ""),
    preview: String(m.bodyPreview || "").replace(/\s+/g, " ").trim().slice(0, 300), isRead: !!m.isRead,
    flagged: m.flag?.flagStatus === "flagged", link: m.webLink,
  }));
}

/** Email providers anyone can use: sharing one of these says nothing about who someone works for. */
const PUBLIC_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.co.uk", "outlook.com", "outlook.co.uk", "live.com", "live.co.uk", "msn.com",
  "yahoo.com", "yahoo.co.uk", "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "aol.co.uk", "btinternet.com", "btopenworld.com",
  "sky.com", "talktalk.net", "virginmedia.com", "ntlworld.com", "blueyonder.co.uk", "protonmail.com", "proton.me", "gmx.com", "gmx.co.uk",
  "mail.com", "zoho.com", "tiscali.co.uk", "plus.net", "orange.net", "fastmail.com",
]);
export const PUBLIC_DOMAINS_FOR_TIMELINE: ReadonlySet<string> = PUBLIC_DOMAINS;
export const emailsOf = (v: unknown) => String(v || "").toLowerCase().split(/[;,\s]+/).filter((x) => x.includes("@"));
/** Every address a client is known by: their email and their second email. */
export const clientEmails = (c: { Email?: unknown; Email2?: unknown }) => [...new Set([...emailsOf(c.Email), ...emailsOf(c.Email2)])];
/** The address emails to the client go to: their second email when they've chosen it ("other"), otherwise their email. */
export const sendEmail = (c: { Email?: unknown; Email2?: unknown; EmailUse?: unknown } | undefined): string =>
  !c ? "" : String((c.EmailUse === "other" && String(c.Email2 || "").trim() ? c.Email2 : c.Email) || "").trim();
const domainOf = (a: string) => a.slice(a.lastIndexOf("@") + 1);

/**
 * Who an email is from: a client by their own address, else by a company email domain that only one
 * client uses (a colleague of your contact). Never a guess from the name, never a public domain like gmail.
 */
export function matchClient(address: string, clients: Client[]): { key: string; by: "address" | "domain" } | undefined {
  const a = address.toLowerCase();
  if (!a.includes("@")) return undefined;
  const direct = clients.find((c) => clientEmails(c).includes(a));
  if (direct) return { key: direct.Key, by: "address" };
  const dom = domainOf(a);
  if (PUBLIC_DOMAINS.has(dom)) return undefined;
  const same = clients.filter((c) => clientEmails(c).some((e) => domainOf(e) === dom));
  return same.length === 1 ? { key: same[0].Key, by: "domain" } : undefined;
}

/** The client an email's sender belongs to (see matchClient), or a linked contact's. */
export function clientOf(address: string, clients: Client[], contacts: Row[], links: Row[] = []): string | undefined {
  const a = address.toLowerCase();
  if (!a) return undefined;
  const direct = clients.find((c) => clientEmails(c).includes(a));
  if (direct) return direct.Key;
  const contact = contacts.find((c) => String(c.Email || "").toLowerCase().split(/[;,\s]+/).includes(a));
  if (contact) {
    const link = links.find((l) => l.MemberKey === contact.Key || l.ContactKey === contact.Key);
    if (link && (link.ClientKey as string)) return link.ClientKey as string;
  }
  return matchClient(a, clients)?.key;
}

const NOISE_SENDER = /(no-?reply|do-?not-?reply|notifications?@|newsletter|mailer|marketing|updates?@|bounce|alerts?@)/i;
const NOISE_SUBJECT = /(newsletter|unsubscribe|webinar|invoice from|your receipt|order confirmation|delivered|out of office|automatic reply|undeliverable)/i;
const ASKS = /(can you|could you|would you|please (?:can|could|let|send|confirm|advise|call|review|check)|let me know|need (?:you|to)|urgent|asap|deadline|by (?:monday|tuesday|wednesday|thursday|friday|tomorrow|today|the \d)|chasing|reminder|query|question|following up|waiting (?:for|on)|attached)/i;
/** A real request, not just "attached": what an other email needs (unless flagged) to be suggested. */
const REQUESTS = new RegExp(ASKS.source.replace("|attached)", ")"), "i");
const TAXY = /(hmrc|companies house|vat|self assessment|payroll|accounts|tax return|corporation tax|p11d|cis|bank statement|confirmation statement)/i;
/** Client emails scoring at least this are suggested. */
export const THRESHOLD = 2;
/**
 * Other emails need less, because they can't score for being from a client: a real person (never
 * automatic mail) asking for something is enough. Chatter that asks for nothing still isn't.
 */
export const OTHER_THRESHOLD = 1.5;

/** Score one email by the rules, with the reasons it gives. Exposed so the rules can be tested. */
export function scoreMail(m: Mail, clientKey?: string, byDomain = false): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const text = `${m.subject} ${m.preview}`;
  if (NOISE_SENDER.test(m.address) || NOISE_SUBJECT.test(m.subject)) return { score: -5, reasons: ["Looks automatic"] };
  if (clientKey) { score += 1.5; reasons.push(byDomain ? "From a client's company" : "From a client"); }
  if (m.flagged) { score += 2; reasons.push("Flagged in Outlook"); }
  if (ASKS.test(text)) { score += 1.5; reasons.push("Asks for something"); }
  if (TAXY.test(text)) { score += 0.5; reasons.push("About tax or filings"); }
  if (!m.isRead) score += 0.25;
  return { score, reasons };
}

/** Suggestions from the inbox, best first, leaving out ones already added or dismissed. */
export function suggest(mails: Mail[], clients: Client[], contacts: Row[], handled: Handled, links: Row[] = [], kinds: { client: boolean; other: boolean } = { client: true, other: true }): Suggestion[] {
  const out: Suggestion[] = [];
  for (const m of mails) {
    if (handled[m.id]) continue;
    const clientKey = clientOf(m.address, clients, contacts, links);
    const kind: SuggestionKind = clientKey ? "client" : "other";
    if (!kinds[kind]) continue;
    const byDomain = !!clientKey && matchClient(m.address, clients)?.by === "domain";
    const { score, reasons } = scoreMail(m, clientKey, byDomain);
    if (kind === "client" ? score < THRESHOLD : score < OTHER_THRESHOLD || !(m.flagged || REQUESTS.test(`${m.subject} ${m.preview}`))) continue;
    const who = clientKey ? clients.find((c) => c.Key === clientKey)?.Title : m.from;
    out.push({ mail: m, kind, clientKey, score, why: reasons.join(" · "), title: `Reply to ${who || "email"}: ${m.subject}`.slice(0, 120) });
  }
  return out.sort((a, b) => b.score - a.score || b.mail.received.localeCompare(a.mail.received));
}

export type AiVerdict = { id: string; needsAction: boolean; title?: string; due?: string; hours?: number; why?: string };

/** The AI's view laid over the rules: it can drop an email, or give it a better title, due date and time. */
export function applyVerdicts(list: Suggestion[], verdicts: AiVerdict[]): Suggestion[] {
  const by = new Map(verdicts.map((v) => [v.id, v]));
  const out: Suggestion[] = [];
  for (const s of list) {
    const v = by.get(s.mail.id);
    if (!v) { out.push(s); continue; }
    if (!v.needsAction) continue;
    out.push({ ...s, title: v.title || s.title, due: v.due || s.due, hours: v.hours || s.hours, why: v.why || s.why });
  }
  return out;
}

/** What the AI is given about each email: the sender, subject and a short preview, never more. */
export function aiPayload(list: Suggestion[], clients: Client[], names: boolean): Record<string, unknown>[] {
  return list.slice(0, 20).map((s) => ({
    id: s.mail.id, from: names ? s.mail.from : undefined, client: s.clientKey ? (names ? clients.find((c) => c.Key === s.clientKey)?.Title : s.clientKey) : undefined,
    subject: s.mail.subject, preview: s.mail.preview.slice(0, 240), received: s.mail.received.slice(0, 10),
  }));
}

/** Split suggestions into client tasks and other tasks, keeping their order. */
export function splitByKind(list: Suggestion[]): Record<SuggestionKind, Suggestion[]> {
  return { client: list.filter((s) => s.kind === "client"), other: list.filter((s) => s.kind === "other") };
}

/**
 * The task to make from a suggestion. A client task is filed as client work for that client. An other
 * task goes where you choose (practice admin by default), or to a client you pick if it's really about one.
 */
export function taskFromSuggestion(s: Suggestion, clients: Client[], planned: string, key: string, file: { clientKey?: string; area?: OtherArea } = {}): Row {
  const ck = s.clientKey || file.clientKey;
  const c = ck ? clients.find((x) => x.Key === ck) : undefined;
  return {
    Key: key, Title: s.title, ClientKey: c?.Key || "", ClientName: c?.Title || "", PlannedDate: planned, DueDate: s.due || "",
    Area: c ? "client" : file.area || "practice",
    EstimateHours: s.hours || 0.5, Status: "Open", Type: "Email",
    Notes: `From an email by ${s.mail.from || s.mail.address} on ${s.mail.received.slice(0, 10)}: ${s.mail.subject}${s.mail.link ? `\n${s.mail.link}` : ""}`,
  };
}

/** Keep the record of handled emails short: forget ones older than 60 days. */
export function pruneHandled(h: Handled, today: string): Handled {
  const cut = addDays(today, -60);
  return Object.fromEntries(Object.entries(h).filter(([, v]) => v.on >= cut));
}
