// What you can do to one email from the planner: reply, reply all or forward (written here, kept as an Outlook
// draft, and sent only when you press Send with the Outlook send permission allowed), delete (to Deleted Items),
// report as junk (to Junk Email), archive, print, and turn it into a task. Moves go to Outlook's own folders, so
// they can be undone in Outlook as well as here. Nothing here runs by itself: every call is one button press.
import { Graph } from "./graph";
import { addDays, weekday } from "./planning";

export type Respond = "reply" | "replyAll" | "forward";
export const RESPOND_LABEL: Record<Respond, string> = { reply: "Reply", replyAll: "Reply all", forward: "Forward" };

/** Outlook's well-known folders a message can be moved to. */
export type Bin = "deleteditems" | "junkemail" | "archive" | "inbox";
export const BIN_LABEL: Record<Bin, string> = { deleteditems: "Deleted Items", junkemail: "Junk Email", archive: "Archive", inbox: "Inbox" };

const enc = encodeURIComponent;

/** Moves a message to another folder. Outlook gives the moved message a new id, which is returned (for Undo). */
export async function moveTo(graph: Graph, id: string, dest: Bin | string): Promise<string> {
  const m = await graph.post<{ id?: string }>(`/me/messages/${enc(id)}/move`, { destinationId: dest });
  return String(m?.id || id);
}

const ADDRESS = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

/** Addresses typed into a To box: split on commas, semicolons or spaces; "Name <a@b.c>" keeps the address. */
export function parseAddresses(text: string): { ok: string[]; bad: string[] } {
  const ok: string[] = [], bad: string[] = [];
  for (const part of text.split(/[;,\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const inner = /<([^>]+)>/.exec(part)?.[1]?.trim();
    const list = inner ? [inner] : part.split(/\s+/);
    for (const a of list) {
      const x = a.trim().toLowerCase();
      if (!x) continue;
      if (ADDRESS.test(x)) { if (!ok.includes(x)) ok.push(x); } else bad.push(a.trim());
    }
  }
  return { ok, bad };
}

export type Draft = { id: string; webLink?: string };

/**
 * Writes a reply, reply all or forward as a draft in your Outlook Drafts, with your words above the quoted
 * email (Outlook adds the quote, the subject and, for replies, who it goes to). A forward needs the addresses.
 */
export async function draftResponse(graph: Graph, id: string, kind: Respond, text: string, to: string[] = []): Promise<Draft> {
  if (kind === "forward" && !to.length) throw new Error("Say who to forward it to.");
  const action = kind === "reply" ? "createReply" : kind === "replyAll" ? "createReplyAll" : "createForward";
  const d = await graph.post<{ id: string; webLink?: string }>(`/me/messages/${enc(id)}/${action}`, kind === "forward"
    ? { comment: text.trim(), message: { toRecipients: to.map((address) => ({ emailAddress: { address } })) } }
    : { comment: text.trim() });
  return { id: d.id, webLink: d.webLink };
}

/** Sends a draft (needs the Outlook send permission). */
export async function sendDraft(graph: Graph, draftId: string): Promise<void> {
  await graph.post(`/me/messages/${enc(draftId)}/send`, {});
}

/** Who a reply goes to, for the line above the box: the sender, or for reply all everyone else on it too. */
export function replyTo(kind: Respond, m: { from: string; address: string; to: string[]; toNames: string[] }, cc: string[], me: string): string {
  if (kind === "forward") return "";
  const first = m.from || m.address;
  if (kind === "reply") return first;
  const mine = me.toLowerCase();
  const others = [...m.to.filter((a) => a.toLowerCase() !== mine && a.toLowerCase() !== m.address.toLowerCase()), ...cc];
  return others.length ? `${first} and ${others.length} other${others.length === 1 ? "" : "s"}` : first;
}

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const nextWorkday = (d: string) => { let x = d; while (weekday(x) > 5) x = addDays(x, 1); return x; };

/**
 * A due date for a task made from an email, read from what it asks: "by Friday" is the coming Friday (today if
 * it's Friday), "tomorrow" the next day, "end of the week" Friday, "next week" the Monday after. Otherwise today.
 * Weekends roll on to Monday. Returns the date and the words it was read from (for "read as" under the box).
 */
export function dueFromText(text: string, today: string): { date: string; from?: string } {
  const t = text.toLowerCase();
  const day = new RegExp(`\\b(?:by|before|on|until|this)\\s+(${DAYS.join("|")})\\b`).exec(t);
  if (day) {
    const want = DAYS.indexOf(day[1]) + 1; // 1 = Monday
    let n = want - weekday(today);
    if (n < 0) n += 7;
    return { date: nextWorkday(addDays(today, n)), from: day[0] };
  }
  const tm = /\b(?:by\s+)?tomorrow\b/.exec(t);
  if (tm) return { date: nextWorkday(addDays(today, 1)), from: tm[0] };
  const eow = /\b(?:by\s+)?(?:the\s+)?end of (?:the |this )?week\b/.exec(t);
  if (eow) { const n = 5 - weekday(today); return { date: n >= 0 ? addDays(today, n) : nextWorkday(today), from: eow[0] }; }
  const nw = /\bnext week\b/.exec(t);
  if (nw) return { date: addDays(today, 8 - weekday(today)), from: nw[0] };
  const asap = /\b(?:asap|as soon as possible|urgent(?:ly)?|today)\b/.exec(t);
  if (asap) return { date: nextWorkday(today), from: asap[0] };
  return { date: nextWorkday(today) };
}

/** The subject for a task made from an email: "Reply to Jo Bright: VAT return question", without Re:/Fw:. */
export function taskTitle(who: string, subject: string): string {
  const s = subject.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, "").trim() || "email";
  return `Reply to ${who || "email"}: ${s}`.slice(0, 120);
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A page to print one email: who it's from and to, when, the subject, then the body. Like the reading pane it
 * runs no scripts and loads nothing from the internet (pictures sent as links don't print).
 */
export function printDoc(m: { subject: string; from: string; address: string; toNames: string[]; to: string[]; received: string }, body: { html: boolean; content: string; cc: string[] }, whenText: string): string {
  const csp = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";
  const row = (k: string, v: string) => (v ? `<tr><th>${k}</th><td>${escHtml(v)}</td></tr>` : "");
  const content = body.html ? body.content.replace(/<script[\s\S]*?<\/script>/gi, "") : `<pre>${escHtml(body.content)}</pre>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${escHtml(m.subject)}</title>`
    + `<style>body{font:13px/1.5 system-ui,sans-serif;color:#000;margin:24px}h1{font-size:18px;margin:0 0 10px}table{border-collapse:collapse;margin-bottom:14px}th{text-align:left;padding:2px 12px 2px 0;color:#555;font-weight:600;vertical-align:top}td{padding:2px 0}hr{border:0;border-top:1px solid #999;margin:0 0 14px}pre{white-space:pre-wrap;font:inherit}img{max-width:100%}</style></head><body>`
    + `<h1>${escHtml(m.subject)}</h1><table>${row("From", m.from && m.address && m.from !== m.address ? `${m.from} <${m.address}>` : m.from || m.address)}${row("To", (m.toNames.length ? m.toNames : m.to).join(", "))}${row("Cc", body.cc.join(", "))}${row("Sent", whenText)}</table><hr>${content}</body></html>`;
}
