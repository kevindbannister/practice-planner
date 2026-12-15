// Notes and files for client meetings: one record per thing brought in (a typed note, a photo of paper notes, a PDF or
// Word file, a Samsung Notes export shared from a phone, a OneNote page). Whatever the source, it becomes the same
// kind of record, so the meeting page, the inbox and the AI treat them all alike.
//
// The original file is kept in the practice's SharePoint document library (so everyone using the app can open it),
// under "Client meeting notes / client / year / date and meeting". The text read from it is kept on the record.
// Nothing here touches the network: the screens call these rules, so each can be tested alone.
import { clientFolder } from "./comms";
import { Row } from "./schema";

export const NOTES_ROOT = "Client meeting notes";
export const INBOX_FOLDER = `${NOTES_ROOT}/Inbox`;
/** The largest file that can be brought in. Photos and Samsung Notes PDFs are well under this. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES = 10;

export type NoteSource = "typed" | "upload" | "share" | "onenote";
export type NoteStatus = "inbox" | "filed";
/** Where the source stands, for notes that come from somewhere else (OneNote). */
export type SourceState = "" | "changed" | "gone";
export type NoteFile = { name: string; path: string; webUrl?: string; size: number; type: string; id?: string };

export type MeetingNote = {
  Key: string; Title: string; MeetingKey: string; ClientKey: string; Source: NoteSource; SourceId: string; SourceUrl: string;
  Status: NoteStatus; SourceState: SourceState; Received: string; SourceModified: string; Text: string;
  /** How the text was got: typed, read from the file, read by the AI, or OneNote's own text. */
  TextFrom: "" | "typed" | "file" | "ai" | "onenote";
  files: NoteFile[]; Fingerprint: string; Version: number; AddedBy: string; Updated: string;
};

export const SOURCE_LABEL: Record<NoteSource, string> = { typed: "Typed", upload: "Uploaded", share: "Shared from phone", onenote: "OneNote" };
export const TEXT_FROM_LABEL: Record<MeetingNote["TextFrom"], string> = { "": "", typed: "Typed", file: "Text from the file", ai: "Read by AI: check it", onenote: "From OneNote" };

const s = (v: unknown) => (v == null ? "" : String(v));
const SOURCES: NoteSource[] = ["typed", "upload", "share", "onenote"];

export function readFiles(v: unknown): NoteFile[] {
  try {
    const a = JSON.parse(s(v) || "[]");
    return Array.isArray(a) ? a.filter((f) => f && typeof f.name === "string" && typeof f.path === "string").map((f) => ({ name: f.name, path: f.path, webUrl: typeof f.webUrl === "string" ? f.webUrl : undefined, size: Number(f.size) || 0, type: s(f.type), id: typeof f.id === "string" ? f.id : undefined })) : [];
  } catch { return []; }
}

export function fromNoteRow(r: Row): MeetingNote {
  const src = s(r.Source) as NoteSource;
  const st = s(r.SourceState);
  const tf = s(r.TextFrom);
  return {
    Key: s(r.Key), Title: s(r.Title), MeetingKey: s(r.MeetingKey), ClientKey: s(r.ClientKey), Source: SOURCES.includes(src) ? src : "upload",
    SourceId: s(r.SourceId), SourceUrl: s(r.SourceLink) || s(r.SourceUrl), Status: s(r.Status) === "filed" ? "filed" : "inbox",
    SourceState: st === "changed" || st === "gone" ? st : "", Received: s(r.Received), SourceModified: s(r.SourceModified), Text: s(r.Text),
    TextFrom: (["typed", "file", "ai", "onenote"].includes(tf) ? tf : "") as MeetingNote["TextFrom"], files: readFiles(r.Files),
    Fingerprint: s(r.Fingerprint), Version: Number(r.Version) || 1, AddedBy: s(r.AddedBy), Updated: s(r.Updated),
  };
}

/** A single line of text in SharePoint holds at most 255 characters; a longer value makes the whole save fail ("Invalid request"). */
export const SHORT_TEXT = 255;
/** Where a note's link to its source (a OneNote page) is saved: always the long-text SourceLink, and SourceUrl too when it fits. */
export const linkFields = (url: string) => ({ SourceLink: url, SourceUrl: url.length <= SHORT_TEXT ? url : "" });

export function toNoteRow(n: MeetingNote): Row {
  return {
    Key: n.Key, Title: n.Title.slice(0, 250), MeetingKey: n.MeetingKey, ClientKey: n.ClientKey, Source: n.Source, SourceId: n.SourceId, ...linkFields(n.SourceUrl),
    Status: n.Status, SourceState: n.SourceState, Received: n.Received, SourceModified: n.SourceModified, Text: n.Text.slice(0, TEXT_LIMIT), TextFrom: n.TextFrom,
    Files: JSON.stringify(n.files), Fingerprint: n.Fingerprint, Version: n.Version, AddedBy: n.AddedBy, Updated: n.Updated,
  };
}
/** SharePoint's multi-line text holds far more, but a note longer than this is not a note. */
export const TEXT_LIMIT = 60000;

/** A file or folder name SharePoint will take: no \ / : * ? " < > |, no leading or trailing dots or spaces, not too long. */
export function safeName(name: string, max = 120): string {
  const cleaned = s(name).replace(/[\\/:*?"<>|#%]+/g, " ").replace(/[\u0000-\u001f]/g, "").replace(/\s+/g, " ").replace(/ +\.(?=[a-z0-9]{1,8}$)/i, ".").trim().replace(/^[.\s]+|[.\s]+$/g, "");
  if (cleaned.length <= max) return cleaned || "Note";
  const dot = cleaned.lastIndexOf(".");
  const ext = dot > 0 && cleaned.length - dot <= 8 ? cleaned.slice(dot) : "";
  return cleaned.slice(0, max - ext.length).trim() + ext;
}

/** "photo.jpg", or "photo (2).jpg" when that name is taken. */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const have = new Set([...taken].map((x) => x.toLowerCase()));
  if (!have.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let i = 2; ; i++) { const n = `${base} (${i})${ext}`; if (!have.has(n.toLowerCase())) return n; }
}

/** The folder for one meeting's files: "Client meeting notes/Acme Ltd/2026/2026-12-15 Year-end accounts review". */
export function meetingFolder(clientName: string, when: string, title: string): string {
  const day = /^\d{4}-\d{2}-\d{2}/.test(when) ? when.slice(0, 10) : "Undated";
  const year = day === "Undated" ? "Undated" : day.slice(0, 4);
  return [NOTES_ROOT, safeName(clientFolder(clientName) || "Client", 80), year, safeName(`${day === "Undated" ? "" : day + " "}${title}`, 100)].join("/");
}

/** The Graph address of a file or folder in the practice site's document library, by its path. */
export const siteItem = (siteId: string, path: string) => `/sites/${siteId}/drive/root:/${path.split("/").map(encodeURIComponent).join("/")}`;

export type FileKind = "image" | "pdf" | "word" | "text" | "other";
export function fileKind(name: string, type = ""): FileKind {
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (type.startsWith("image/") || /^(png|jpe?g|gif|webp|heic|heif|bmp)$/.test(ext)) return "image";
  if (type === "application/pdf" || ext === "pdf") return "pdf";
  if (/wordprocessingml/.test(type) || ext === "docx") return "word";
  if (type.startsWith("text/") || /^(txt|md)$/.test(ext)) return "text";
  return "other";
}
/** What the file pickers offer. Audio is not taken yet: recordings are on the roadmap. */
export const ACCEPT = "image/*,application/pdf,.pdf,.docx,.txt,.md,text/plain";

/** Why a file can't be brought in, or "" if it can. */
export function fileProblem(f: { name: string; size: number; type: string }): string {
  if (!f.size) return `${f.name} is empty.`;
  if (f.size > MAX_FILE_BYTES) return `${f.name} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`;
  if (fileKind(f.name, f.type) === "other") return `${f.name} isn't a photo, PDF, Word or text file.`;
  return "";
}

/** A title from the first useful line of text, or the file name without its extension. */
export function titleFrom(text: string, fileName = ""): string {
  const line = s(text).split(/\r?\n/).map((l) => l.replace(/^[#*\-•\s]+/, "").trim()).find((l) => l.length > 2) || "";
  const fromFile = fileName.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_]+/g, " ").trim();
  return (line || fromFile || "Note").replace(/\s+/g, " ").slice(0, 120);
}

/** Notes waiting to be given a client and meeting, newest first. */
export const inboxNotes = (notes: MeetingNote[]) => notes.filter((n) => n.Status === "inbox").sort((a, b) => b.Received.localeCompare(a.Received));
/** A meeting's notes, oldest first (the order they were taken in). */
export const notesFor = (notes: MeetingNote[], meetingKey: string) => notes.filter((n) => n.MeetingKey === meetingKey && n.Status === "filed").sort((a, b) => a.Received.localeCompare(b.Received));

/** Everything written down for a meeting, as one piece of text for the AI: the notes typed on the meeting first, then each
 *  attached note under its own heading. Kept within `limit` characters; the last notes are cut first. */
export function notesText(o: { typed: string; notes: MeetingNote[] }, limit = 18000): string {
  const parts = [o.typed.trim()];
  for (const n of o.notes) {
    const t = n.Text.trim();
    if (!t) continue;
    parts.push(`--- ${n.Title || "Note"} (${SOURCE_LABEL[n.Source].toLowerCase()}${n.TextFrom === "ai" ? ", handwriting read by AI" : ""})\n${t}`);
  }
  const all = parts.filter(Boolean).join("\n\n");
  return all.length > limit ? all.slice(0, limit) : all;
}

/** A short, stable fingerprint of some text (FNV-1a, 32-bit, as hex): enough to notice a change or a repeat, not a security check. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/** The words of a Word file's main text (word/document.xml), one paragraph a line. */
export function docxText(xml: string): string {
  const unescape = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  return (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [])
    .map((p) => (p.match(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g) || []).map((r) => (r === "<w:tab/>" ? "\t" : unescape(r.replace(/<[^>]+>/g, "")))).join(""))
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Clients to offer first when choosing one: those with a meeting today or recently, then the rest by name. */
export function clientChoices(clients: Row[], meetings: Row[], today: string, limit = 6): { recent: Row[]; rest: Row[] } {
  const live = clients.filter((c) => s(c.Status) !== "Archived");
  const last = new Map<string, string>();
  for (const m of meetings) { const k = s(m.ClientKey), w = s(m.When).slice(0, 10); if (k && w && w <= today && w > (last.get(k) || "")) last.set(k, w); }
  const recent = live.filter((c) => last.has(s(c.Key))).sort((a, b) => (last.get(s(b.Key)) || "").localeCompare(last.get(s(a.Key)) || "")).slice(0, limit);
  const rest = live.filter((c) => !recent.includes(c)).sort((a, b) => s(a.Title).localeCompare(s(b.Title)));
  return { recent, rest };
}

/** A client's meetings to offer for filing a note: today's and the most recent first. */
export function meetingChoices(meetings: Row[], clientKey: string, limit = 8): Row[] {
  return meetings.filter((m) => s(m.ClientKey) === clientKey).sort((a, b) => s(b.When).localeCompare(s(a.When))).slice(0, limit);
}

// ------------------------------------------------------------------ things shared from a phone

/** What the phone's Share menu sent, as the service worker keeps it until you choose where it goes. */
export type SharedMeta = { id: string; at: string; title: string; text: string; url: string; files: { name: string; type: string; size: number }[]; skipped: string[] };

export function readShared(raw: unknown): SharedMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string" || !/^[a-z0-9]{4,40}$/.test(o.id)) return null;
  const files = Array.isArray(o.files) ? o.files.filter((f) => f && typeof f.name === "string").map((f) => ({ name: String(f.name), type: s(f.type), size: Number(f.size) || 0 })) : [];
  return { id: o.id, at: s(o.at), title: s(o.title), text: s(o.text), url: s(o.url), files, skipped: Array.isArray(o.skipped) ? o.skipped.map(String) : [] };
}

/** The text of a share: the text, with the link added if it isn't already in it. A phone often sends the title again as the first line. */
export function sharedText(m: SharedMeta): string {
  const text = m.text.trim(), url = m.url.trim();
  return [text, url && !text.includes(url) ? url : ""].filter(Boolean).join("\n");
}

export type Suggestion = { clientKey: string; meetingKey?: string; why: string };
type CalLike = { subject?: string; start: Date; end: Date; cancelled?: boolean; allDay?: boolean };

const words = (x: string) => s(x).toLowerCase().replace(/&/g, " and ").replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\b(limited|ltd|llp|plc|the|and)\b/g, " ").trim().split(/\s+/).filter((w) => w.length > 1);
/** Whether an appointment's subject names a client: all the client's main words appear in it (so "Acme" matches "Acme Ltd year end"). */
export function subjectNames(subject: string, clientName: string): boolean {
  const have = new Set(words(subject)), want = words(clientName).filter((w) => !/^(mr|mrs|ms|miss|dr|mx)$/.test(w));
  return want.length > 0 && want.every((w) => have.has(w)) && want.join("").length >= 3;
}

/** The client (and meeting) a note shared now most likely belongs to: a meeting in XProFlow from three hours ago to an hour
 *  ahead, else an Outlook appointment in that window whose subject names exactly one client. Only ever a suggestion. */
export function suggestFor(now: Date, o: { meetings: Row[]; clients: Row[]; events?: CalLike[] }): Suggestion | null {
  const from = now.getTime() - 3 * 3600_000, to = now.getTime() + 3600_000;
  const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const lo = localIso(new Date(from)), hi = localIso(new Date(to));
  const near = o.meetings.filter((m) => s(m.ClientKey) && s(m.When).length >= 16 && s(m.When).slice(0, 16) >= lo && s(m.When).slice(0, 16) <= hi)
    .sort((a, b) => Math.abs(new Date(s(a.When)).getTime() - now.getTime()) - Math.abs(new Date(s(b.When)).getTime() - now.getTime()));
  if (near[0]) {
    const c = o.clients.find((x) => x.Key === near[0].ClientKey);
    return { clientKey: s(near[0].ClientKey), meetingKey: s(near[0].Key), why: `You have a meeting with ${s(c?.Title) || "this client"} at ${s(near[0].When).slice(11, 16)}.` };
  }
  const live = o.clients.filter((c) => s(c.Status) !== "Archived");
  const events = (o.events || []).filter((e) => !e.cancelled && !e.allDay && e.start.getTime() <= to && e.end.getTime() >= from)
    .sort((a, b) => Math.abs(a.start.getTime() - now.getTime()) - Math.abs(b.start.getTime() - now.getTime()));
  for (const e of events) {
    const hits = live.filter((c) => subjectNames(s(e.subject), s(c.Title)));
    if (hits.length === 1) return { clientKey: s(hits[0].Key), why: `Your calendar has "${s(e.subject).slice(0, 80)}" at ${localIso(e.start).slice(11, 16)}.` };
  }
  return null;
}
