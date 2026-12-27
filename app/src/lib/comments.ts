// Comments on tasks and jobs: a thread for the practice's own staff (never shown in the client portal). Typing @ and a colleague's name
// mentions them, which puts the comment in their For you list; assigning a comment makes it something that person must tick off.
// A comment is never deleted: its author can withdraw it, which keeps the row and shows that it was withdrawn. Text is kept as typed
// and always shown as plain text.
import { Row } from "./schema";

export type CommentKind = "task" | "job";
export type Comment = {
  key: string; kind: CommentKind; entityKey: string; clientKey: string; body: string; mentions: string[]; assignedTo: string;
  resolved: boolean; resolvedBy: string; resolvedOn: string; seenBy: string[]; created: string; createdBy: string; edited: string; withdrawn: string; row: Row;
};

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const same = (a: string, b: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const list = (v: unknown): string[] => { const t = str(v).trim(); if (!t) return []; if (t.startsWith("[")) { try { const a = JSON.parse(t); return Array.isArray(a) ? a.map(str).filter(Boolean) : []; } catch { return []; } } return t.split(";").map((x) => x.trim()).filter(Boolean); };
export const MAX_BODY = 4000;

export function toComment(r: Row): Comment {
  return {
    key: str(r.Key), kind: str(r.Kind) === "job" ? "job" : "task", entityKey: str(r.EntityKey), clientKey: str(r.ClientKey), body: str(r.Body),
    mentions: list(r.Mentions), assignedTo: str(r.AssignedTo).trim(), resolved: str(r.Resolved) === "yes", resolvedBy: str(r.ResolvedBy), resolvedOn: str(r.ResolvedOn),
    seenBy: list(r.SeenBy), created: str(r.Created), createdBy: str(r.CreatedBy), edited: str(r.Edited), withdrawn: str(r.Withdrawn), row: r,
  };
}

/** The thread on one task or job, oldest first. */
export function threadFor(rows: Row[], kind: CommentKind, entityKey: string): Comment[] {
  return rows.map(toComment).filter((c) => c.kind === kind && c.entityKey === entityKey).sort((a, b) => a.created.localeCompare(b.created) || a.key.localeCompare(b.key));
}

/** The colleagues @mentioned in some text. Longest names are matched first, so "@Alex Brown" isn't read as "@Alex". Case doesn't matter. */
export function findMentions(body: string, people: string[]): string[] {
  const out: string[] = []; let text = ` ${body} `;
  for (const p of [...new Set(people.map((x) => x.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`@${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w'’-])`, "i");
    if (re.test(text)) { out.push(p); text = text.replace(new RegExp(re.source, "gi"), " "); }
  }
  return out;
}

/** Splits a comment into plain text and mentions, for showing (mentions are highlighted; nothing is read as markup). */
export function pieces(body: string, mentions: string[]): { text: string; mention?: boolean }[] {
  if (!mentions.length) return [{ text: body }];
  const names = [...mentions].sort((a, b) => b.length - a.length).map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(@(?:${names.join("|")}))(?![\\w'’-])`, "gi");
  const out: { text: string; mention?: boolean }[] = []; let last = 0;
  for (const m of body.matchAll(re)) { if (m.index! > last) out.push({ text: body.slice(last, m.index) }); out.push({ text: m[1], mention: true }); last = m.index! + m[1].length; }
  if (last < body.length) out.push({ text: body.slice(last) });
  return out;
}

export type NewComment = { kind: CommentKind; entityKey: string; clientKey: string; body: string; people: string[]; assignTo?: string; files?: { name: string; url: string }[] };
/** A new comment's row, or why it can't be saved. The author has always seen their own comment. */
export function commentRow(c: NewComment, ctx: { user: string; now: string; key: string }): Row | { error: string } {
  const body = c.body.trim();
  if (!body) return { error: "Write something first." };
  if (body.length > MAX_BODY) return { error: `That's too long: keep it under ${MAX_BODY} characters.` };
  const mentions = findMentions(body, c.people).filter((m) => !same(m, ctx.user));
  const assign = c.assignTo && c.people.some((p) => same(p, c.assignTo!)) ? c.people.find((p) => same(p, c.assignTo!))! : "";
  return {
    Key: ctx.key, Kind: c.kind, EntityKey: c.entityKey, ClientKey: c.clientKey, Body: body, Mentions: mentions.join("; "), AssignedTo: assign, Resolved: "",
    SeenBy: JSON.stringify([ctx.user]), Files: c.files?.length ? JSON.stringify(c.files.slice(0, 10)) : "", Created: ctx.now, CreatedBy: ctx.user,
  };
}

/** Patches: marking seen by someone, ticking off an assigned comment (or reopening it), and withdrawing your own. */
export const seenPatch = (c: Comment, who: string): Row | null => (c.seenBy.some((x) => same(x, who)) ? null : { SeenBy: JSON.stringify([...c.seenBy, who].slice(-50)) });
export function resolvePatch(c: Comment, who: string, now: string, done = true): Row | { error: string } {
  if (!c.assignedTo) return { error: "That comment isn't assigned to anyone." };
  return done ? { Resolved: "yes", ResolvedBy: who, ResolvedOn: now, ...(seenPatch(c, who) || {}) } : { Resolved: "", ResolvedBy: "", ResolvedOn: "" };
}
export function withdrawPatch(c: Comment, who: string, now: string): Row | { error: string } {
  if (!same(c.createdBy, who)) return { error: "Only the person who wrote a comment can withdraw it." };
  return { Withdrawn: now };
}

/** The comments that need this person: mentioned and not yet seen, or assigned and not yet done. Their own comments don't count. */
export function forPerson(rows: Row[], me: string): { mentioned: Comment[]; assigned: Comment[] } {
  const all = rows.map(toComment).filter((c) => !c.withdrawn && !same(c.createdBy, me));
  return {
    mentioned: all.filter((c) => c.mentions.some((m) => same(m, me)) && !c.seenBy.some((x) => same(x, me)) && !same(c.assignedTo, me)),
    assigned: all.filter((c) => same(c.assignedTo, me) && !c.resolved),
  };
}

export const filesOf = (c: Comment): { name: string; url: string }[] => { try { const a = JSON.parse(str(c.row.Files) || "[]"); return Array.isArray(a) ? a.filter((f) => f && typeof f.name === "string" && /^https:\/\//.test(String(f.url))).slice(0, 10) : []; } catch { return []; } };
