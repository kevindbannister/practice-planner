// Flagged emails: everything you have flagged in Outlook, in one place in the planner, ready to become a task.
// For each email: the client it is from (by address, a linked contact or the company's own email domain), whether a job
// for what it is about is already set up for that client, and whether a task has already been made from it. Archiving
// takes the flag off, marks it read and moves it to your Outlook Archive folder; a task made from it keeps a working link.
import { Client, isOpen } from "./domain";
import { Graph } from "./graph";
import { Row } from "./schema";
import { clientOf } from "./emailTasks";
import { Area, newTaskRow } from "./work/model";

export type FlaggedMail = {
  id: string;
  /** Outlook's id for the email itself, which stays the same when it is moved (the id above changes). */
  internetId: string;
  subject: string; from: string; address: string; received: string; preview: string; isRead: boolean; link: string;
};

const SELECT = "id,internetMessageId,subject,from,receivedDateTime,bodyPreview,isRead,flag,webLink";
const s = (v: unknown) => (v == null ? "" : String(v));

export function toFlagged(m: any): FlaggedMail {
  return {
    id: s(m.id), internetId: s(m.internetMessageId), subject: s(m.subject) || "(no subject)",
    from: s(m.from?.emailAddress?.name || m.from?.emailAddress?.address), address: s(m.from?.emailAddress?.address).toLowerCase(),
    received: s(m.receivedDateTime), preview: s(m.bodyPreview).replace(/\s+/g, " ").trim().slice(0, 300), isRead: !!m.isRead, link: s(m.webLink),
  };
}

/** Every flagged email, in any folder, newest first. */
export async function fetchFlagged(graph: Graph): Promise<FlaggedMail[]> {
  const q = new URLSearchParams({ $filter: "flag/flagStatus eq 'flagged'", $top: "100", $select: SELECT });
  const raw = await graph.getAll<any>(`/me/messages?${q}`);
  return raw.filter((m) => m?.flag?.flagStatus === "flagged").map(toFlagged).sort((a, b) => b.received.localeCompare(a.received));
}

/** Take the flag off, mark it read and move it to the Archive folder. Returns the email's new link (moving changes it). */
export async function archiveMail(graph: Graph, id: string): Promise<{ id: string; link: string }> {
  await graph.patch(`/me/messages/${encodeURIComponent(id)}`, { flag: { flagStatus: "notFlagged" }, isRead: true });
  const moved = await graph.post<any>(`/me/messages/${encodeURIComponent(id)}/move`, { destinationId: "archive" });
  return { id: s(moved?.id) || id, link: s(moved?.webLink) };
}

/* ---------------------------------------------------------------- what the email is about */

export type Topic = "annual-accounts" | "management-accounts" | "vat" | "payroll" | "bookkeeping" | "self-assessment" | "corporation-tax" | "confirmation-statement" | "cis" | "partnership";
export const TOPIC_LABEL: Record<Topic, string> = {
  "annual-accounts": "annual accounts", "management-accounts": "management accounts", vat: "VAT", payroll: "payroll", bookkeeping: "bookkeeping",
  "self-assessment": "self assessment", "corporation-tax": "corporation tax", "confirmation-statement": "confirmation statement", cis: "CIS", partnership: "partnership return",
};

const MGMT = /management (accounts|pack|information|reports?|figures)|\bmgmt\b|\bmi pack\b|monthly (accounts|figures|reports?)|quarterly (accounts|figures|reports?)/i;
// annual (statutory) accounts: said outright, or the plain word "accounts" when nothing says management accounts
const ANNUAL = /annual accounts|statutory accounts|year.?end|final accounts|filleted|abridged|micro.?entity|dormant accounts|accounts (are |were )?(due|overdue|late)|accounts (filing )?deadline|deadline for (your |the )?(company'?s? )?accounts|(file|filing) (your |the )?(company'?s? )?accounts|accounts (for|to) (the )?(year|period)|\baa01\b|accounting reference date|period end/i;
const PLAIN_ACCOUNTS = /\baccounts\b(?! (payable|receivable|department|team|software|login|package))/i;

/** What a piece of text is about. Management accounts and annual accounts are kept apart. */
export function topicsOf(text: string): Topic[] {
  const t = text.replace(/\s+/g, " ");
  const out = new Set<Topic>();
  const mgmt = MGMT.test(t);
  if (mgmt) out.add("management-accounts");
  if (ANNUAL.test(t) || (!mgmt && PLAIN_ACCOUNTS.test(t))) out.add("annual-accounts");
  if (/\bvat\b|\bmtd\b|making tax digital/i.test(t)) out.add("vat");
  if (/payroll|payslip|\bp60\b|\bp45\b|\bp11d\b|\brti\b|\bfps\b|\beps\b|new starter|leaver|auto.?enrol|workplace pension|\bpaye\b/i.test(t)) out.add("payroll");
  if (/bookkeeping|book.?keeping|purchase invoices|sales invoices|receipts|bank feed|\bxero\b|quickbooks/i.test(t)) out.add("bookkeeping");
  if (/company tax return|corporation tax|\bct600\b|\bct ?return\b/i.test(t)) out.add("corporation-tax");
  if (/self.?assessment|personal tax|\bsa100\b|\butr\b|payment on account/i.test(t) || (/tax return/i.test(t) && !/company tax return|vat return/i.test(t))) out.add("self-assessment");
  if (/confirmation statement|\bcs01\b/i.test(t)) out.add("confirmation-statement");
  if (/\bcis\b|subcontractor/i.test(t)) out.add("cis");
  if (/partnership (tax )?return|\bsa800\b/i.test(t)) out.add("partnership");
  return [...out];
}

/* ---------------------------------------------------------------- which client */

const FORWARDED = /^\s*(fw|fwd)\s*:/i;
const ADDRESS = /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/;
/** The original sender of a forwarded email, from the "From:" line in its text. */
export function forwardedFrom(m: Pick<FlaggedMail, "subject" | "preview">): string | undefined {
  const at = m.preview.search(/\bFrom:\s/i);
  if (at < 0 && !FORWARDED.test(m.subject)) return undefined;
  const hit = ADDRESS.exec(m.preview.slice(Math.max(0, at)));
  return hit ? hit[0].toLowerCase() : undefined;
}
const plainName = (t: string) => t.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")
  .replace(/\b(ltd|limited|llp|plc|and co|co)\b/g, " ").replace(/\s+/g, " ").trim();
/** A client named in the subject or text, when exactly one is. */
export function clientNamed(text: string, clients: Client[]): string | undefined {
  const t = ` ${plainName(text)} `;
  const hits = clients.filter((c) => { const n = plainName(String(c.Title || "")); return n.length >= 4 && t.includes(` ${n} `); });
  return hits.length === 1 ? hits[0].Key : undefined;
}
export type ClientFound = { key: string; by: "sender" | "forwarded" | "name" };
/** The client an email is about: its sender, else the original sender of a forwarded email, else a client it names. */
export function findClient(m: FlaggedMail, clients: Client[], contacts: Row[], links: Row[] = []): ClientFound | undefined {
  const direct = clientOf(m.address, clients, contacts, links);
  if (direct) return { key: direct, by: "sender" };
  const fwd = forwardedFrom(m);
  const viaFwd = fwd ? clientOf(fwd, clients, contacts, links) : undefined;
  if (viaFwd) return { key: viaFwd, by: "forwarded" };
  const named = clientNamed(`${m.subject} ${m.preview}`, clients);
  return named ? { key: named, by: "name" } : undefined;
}

/* ---------------------------------------------------------------- is a job or task already set up? */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Year-months (yyyy-mm) and years the text mentions, e.g. "31 March 2026", "March 2026", "03/2026", "2026". */
export function periodsIn(text: string): { months: Set<string>; years: Set<string> } {
  const months = new Set<string>(), years = new Set<string>();
  const t = text.toLowerCase();
  for (const x of t.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,? (20\d\d)\b/g)) months.add(`${x[2]}-${String(MONTHS.indexOf(x[1]) + 1).padStart(2, "0")}`);
  for (const x of t.matchAll(/\b\d{1,2}[/.-](\d{1,2})[/.-](20\d\d)\b/g)) if (Number(x[1]) >= 1 && Number(x[1]) <= 12) months.add(`${x[2]}-${x[1].padStart(2, "0")}`);
  for (const x of t.matchAll(/\b(20\d\d)-(\d\d)-\d\d\b/g)) months.add(`${x[1]}-${x[2]}`);
  for (const x of t.matchAll(/\b(20\d\d)\b/g)) years.add(x[1]);
  return { months, years };
}
const ym = (d: unknown) => s(d).slice(0, 7);

export type JobCheck =
  | { kind: "no-client" }
  | { kind: "match"; job: Row; topic: Topic; why: string; alternatives: Row[] }
  | { kind: "other-jobs"; jobs: Row[]; topics: Topic[] }
  | { kind: "no-jobs"; topics: Topic[] };

/**
 * Whether a job for what the email is about is already set up for its client. A job counts only when it is for the same kind
 * of work (management accounts never stand in for annual accounts). Among several, the one whose period or deadline the email
 * mentions wins; otherwise the next one due.
 */
export function checkJobs(m: Pick<FlaggedMail, "subject" | "preview">, clientKey: string | undefined, jobs: Row[], services: Row[], today = new Date().toISOString().slice(0, 10)): JobCheck {
  if (!clientKey) return { kind: "no-client" };
  const svc = new Map(services.map((x) => [s(x.Key), s(x.Title)]));
  const open = jobs.filter((j) => j.ClientKey === clientKey && isOpen(j as { Status?: string }))
    .sort((a, b) => (s(a.Deadline) || "9999").localeCompare(s(b.Deadline) || "9999"));
  const text = `${m.subject} ${m.preview}`;
  const topics = topicsOf(text);
  if (!topics.length) return open.length ? { kind: "other-jobs", jobs: open, topics } : { kind: "no-jobs", topics };
  const { months, years } = periodsIn(text);
  // a job's kind of work comes from its service first; its title only when the service says nothing
  const jobTopics = (j: Row) => { const fromSvc = topicsOf(svc.get(s(j.ServiceKey)) || ""); return fromSvc.length ? fromSvc : topicsOf(s(j.Title)); };
  const scored = open.map((j) => {
    const shared = jobTopics(j).filter((t) => topics.includes(t));
    if (!shared.length) return undefined;
    let score = 10 * shared.length, why = "";
    const pe = ym(j.PeriodEnd), dl = ym(j.Deadline);
    if (pe && months.has(pe)) { score += 6; why = "the period it mentions"; }
    else if (dl && months.has(dl)) { score += 5; why = "the deadline it mentions"; }
    else if (pe && years.has(pe.slice(0, 4))) { score += 2; why = "the year it mentions"; }
    // otherwise the next one due, overdue first
    const due = s(j.Deadline).slice(0, 10);
    return { j, topic: shared[0], score, why, due: due || "9999", overdue: !!due && due < today };
  }).filter((x): x is NonNullable<typeof x> => !!x)
    .sort((a, b) => b.score - a.score || a.due.localeCompare(b.due));
  if (scored.length) {
    const best = scored[0];
    return { kind: "match", job: best.j, topic: best.topic, why: best.why || (scored.length > 1 ? "the next one due" : ""), alternatives: scored.slice(1).filter((x) => x.topic === best.topic).map((x) => x.j) };
  }
  return open.length ? { kind: "other-jobs", jobs: open, topics } : { kind: "no-jobs", topics };
}

const STOP = new Set(["the", "and", "for", "with", "your", "you", "our", "from", "this", "that", "are", "was", "has", "have", "about", "please", "re", "fw", "fwd", "ltd", "limited", "email", "reply", "to", "of", "on", "in", "a", "an", "is", "it", "be", "by", "we", "us", "my", "me"]);
const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((w) => w.length > 2 && !STOP.has(w)));
/** Open tasks for the same client that look like the same thing: the same kind of work, or most of the subject's words. */
export function similarTasks(m: FlaggedMail, clientKey: string | undefined, tasks: Row[]): Row[] {
  if (!clientKey) return [];
  const k = captureKeyOf(m), topics = topicsOf(`${m.subject} ${m.preview}`), mine = words(cleanSubject(m.subject));
  return tasks.filter((t) => t.ClientKey === clientKey && t.CaptureKey !== k && !["Done", "Complete", "Cancelled"].includes(s(t.Status)))
    .map((t) => {
      const text = `${s(t.Title)} ${s(t.Description)}`;
      const sameTopic = topicsOf(text).some((x) => topics.includes(x));
      const theirs = words(s(t.Title));
      const shared = [...mine].filter((w) => theirs.has(w)).length;
      const overlap = mine.size ? shared / Math.min(mine.size, Math.max(1, theirs.size)) : 0;
      return { t, rank: (sameTopic ? 2 : 0) + (shared >= 2 && overlap >= 0.6 ? 2 : 0) };
    })
    .filter((x) => x.rank >= 2).sort((a, b) => b.rank - a.rank).slice(0, 3).map((x) => x.t);
}

/** The subject without Re:, Fw: and Fwd: in front. */
export const cleanSubject = (subject: string) => subject.replace(/^(\s*(re|fw|fwd|aw|wg)\s*:\s*)+/i, "").trim() || subject;

/* ---------------------------------------------------------------- the task */

/** Ties a task to the email it came from, whichever folder the email is in now. */
export const captureKeyOf = (m: Pick<FlaggedMail, "internetId" | "id">) => `mail:${(m.internetId || m.id).slice(0, 200)}`;

/** The task already made from this email, if there is one (not counting cancelled ones). */
export function taskFor(m: FlaggedMail, tasks: Row[]): Row | undefined {
  const k = captureKeyOf(m);
  return tasks.find((t) => s(t.Status) !== "Cancelled" && (t.CaptureKey === k || (!!m.link && s(t.Description).includes(m.link))));
}

export const defaultTitle = (m: FlaggedMail, client?: Client) => `${client ? `${client.Title}: ` : ""}${cleanSubject(m.subject)}`.replace(/\s+/g, " ").trim().slice(0, 200);

export function describe(m: FlaggedMail, link = m.link): string {
  const day = m.received ? new Date(m.received).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
  return [`From an email by ${m.from || m.address}${m.address && m.from !== m.address ? ` <${m.address}>` : ""}${day ? ` on ${day}` : ""}: "${m.subject}"`, m.preview ? `"${m.preview.slice(0, 200)}${m.preview.length > 200 ? "…" : ""}"` : "", link ? `Open the email: ${link}` : ""].filter(Boolean).join("\n");
}

export type TaskChoice = { title: string; clientKey?: string; area: Area; jobKey?: string; due?: string };

/** A task made the same way Quick Add makes one, with the email's details and link in the description. */
export function taskFromFlagged(m: FlaggedMail, c: TaskChoice, ctx: { user: string; now: string; key: string }): { row?: Row; error?: string } {
  const area: Area = c.clientKey ? "client" : c.area === "client" ? "inbox" : c.area;
  const made = newTaskRow({ title: c.title, clientKey: c.clientKey, jobKey: c.jobKey, area, due: c.due, captureKey: captureKeyOf(m) }, ctx);
  if (!made.row) return made;
  return { row: { ...made.row, Description: describe(m), Type: "Email" } };
}

/** After the email is archived its link changes: put the new one in the task's description. */
export function relink(description: string, oldLink: string, newLink: string): string {
  if (!newLink || !oldLink || oldLink === newLink) return description;
  return description.split(oldLink).join(newLink);
}

