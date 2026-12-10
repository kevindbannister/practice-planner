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

/* ---------------------------------------------------------------- is a job already set up? */

// What an email or a job is about, from plain words. A job's topics come from its service and title.
const TOPICS: [string, RegExp][] = [
  ["VAT", /\bvat\b|\bmtd\b/i],
  ["payroll", /payroll|payslip|\bp60\b|\bp45\b|\bp11d\b|\brti\b|new starter|leaver|auto.?enrol|pension/i],
  ["accounts", /\baccounts\b|year.?end|bank statement|statements|trial balance|balance sheet|profit and loss/i],
  ["self assessment", /self.?assessment|tax return|\bsa100\b|\butr\b|personal tax/i],
  ["corporation tax", /corporation tax|\bct600\b|\bct\b/i],
  ["confirmation statement", /confirmation statement|\bcs01\b|annual return/i],
  ["bookkeeping", /bookkeeping|book.?keeping|receipts|purchase invoices|sales invoices|xero|quickbooks/i],
  ["CIS", /\bcis\b|subcontractor/i],
  ["partnership", /partnership return|\bsa800\b/i],
];
export const topicsOf = (text: string): string[] => TOPICS.filter(([, re]) => re.test(text)).map(([t]) => t);

export type JobCheck =
  | { kind: "no-client" }
  | { kind: "match"; job: Row; topic: string; others: Row[] }
  | { kind: "other-jobs"; jobs: Row[]; topics: string[] }
  | { kind: "no-jobs"; topics: string[] };

/** Whether a job for what the email is about is already set up for its client, and the client's other open jobs. */
export function checkJobs(m: Pick<FlaggedMail, "subject" | "preview">, clientKey: string | undefined, jobs: Row[], services: Row[]): JobCheck {
  if (!clientKey) return { kind: "no-client" };
  const svc = new Map(services.map((x) => [s(x.Key), s(x.Title)]));
  const open = jobs.filter((j) => j.ClientKey === clientKey && isOpen(j as { Status?: string }))
    .sort((a, b) => (s(a.Deadline) || "9999").localeCompare(s(b.Deadline) || "9999"));
  const topics = topicsOf(`${m.subject} ${m.preview}`);
  for (const t of topics) {
    const hit = open.find((j) => topicsOf(`${svc.get(s(j.ServiceKey)) || ""} ${s(j.Title)}`).includes(t));
    if (hit) return { kind: "match", job: hit, topic: t, others: open.filter((j) => j !== hit) };
  }
  return open.length ? { kind: "other-jobs", jobs: open, topics } : { kind: "no-jobs", topics };
}

/* ---------------------------------------------------------------- the task */

/** Ties a task to the email it came from, whichever folder the email is in now. */
export const captureKeyOf = (m: Pick<FlaggedMail, "internetId" | "id">) => `mail:${(m.internetId || m.id).slice(0, 200)}`;

/** The task already made from this email, if there is one (not counting cancelled ones). */
export function taskFor(m: FlaggedMail, tasks: Row[]): Row | undefined {
  const k = captureKeyOf(m);
  return tasks.find((t) => s(t.Status) !== "Cancelled" && (t.CaptureKey === k || (!!m.link && s(t.Description).includes(m.link))));
}

export const defaultTitle = (m: FlaggedMail, client?: Client) => `${client ? `${client.Title}: ` : ""}${m.subject}`.replace(/\s+/g, " ").trim().slice(0, 200);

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

/** The client an email is from, as the rest of the planner works it out. */
export const clientFor = (m: FlaggedMail, clients: Client[], contacts: Row[], links: Row[] = []) => clientOf(m.address, clients, contacts, links);
