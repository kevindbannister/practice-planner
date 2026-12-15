// The parts of meeting notes that touch files and SharePoint: reading the text out of a file, saving originals in the
// practice site's document library, and moving them out of the inbox when a note is filed. The rules are in lib/meetingNotes.
import type { SharePointStore } from "../lib/sharepoint";
import { docxText, fileKind, MeetingNote, NoteFile, NoteSource, safeName, siteItem, titleFrom, uniqueName, fingerprint } from "../lib/meetingNotes";
import { newKey } from "../lib/planning";

export type Incoming = { name: string; type: string; bytes: Uint8Array };

/** The words in a file, where they can be read without AI: text files, PDFs with a text layer and Word files.
 *  Photos and handwriting come back empty (the AI can read those, when asked). */
export async function readFileText(f: Incoming): Promise<string> {
  const kind = fileKind(f.name, f.type);
  try {
    if (kind === "text") return new TextDecoder().decode(f.bytes).trim();
    if (kind === "word") {
      const { unzip } = await import("../lib/docx");
      const doc = (await unzip(f.bytes)).find((x) => x.name === "word/document.xml");
      return doc ? docxText(new TextDecoder().decode(doc.data)) : "";
    }
    if (kind === "pdf") {
      const { pdfPageText } = await import("../lib/pdfText");
      const pages = await pdfPageText(f.bytes);
      return pages.map((p) => p.join("\n")).join("\n\n").trim();
    }
  } catch { /* unreadable: kept as a file, with no text */ }
  return "";
}

/** Save one file into a folder of the site's document library, under a name not already used there. */
export async function saveFile(store: SharePointStore, folder: string, f: Incoming, taken: Set<string>): Promise<NoteFile> {
  const name = uniqueName(safeName(f.name || "note"), taken);
  taken.add(name);
  const path = `${folder}/${name}`;
  const r = await store.graph.put<{ id?: string; webUrl?: string; size?: number }>(`${siteItem(store.siteId, path)}:/content`, f.bytes, f.type || "application/octet-stream");
  return { name, path, webUrl: r?.webUrl, size: r?.size ?? f.bytes.byteLength, type: f.type, id: r?.id };
}

/** Move a note's files to another folder (out of the inbox, into the meeting's): copied across, then the old copy removed. */
export async function moveFiles(store: SharePointStore, files: NoteFile[], folder: string): Promise<NoteFile[]> {
  const out: NoteFile[] = [];
  const taken = new Set<string>();
  for (const f of files) {
    if (f.path.startsWith(folder + "/")) { out.push(f); taken.add(f.name); continue; }
    const bytes = await store.graph.download(siteItem(store.siteId, f.path));
    const moved = await saveFile(store, folder, { name: f.name, type: f.type, bytes }, taken);
    await store.graph.delete(siteItem(store.siteId, f.path)).catch(() => undefined); // a copy left behind is untidy, not harmful
    out.push(moved);
  }
  return out;
}

/** A new note from files and/or text. Files are saved first; if one fails, nothing is recorded and the error is passed on. */
export async function buildNote(store: SharePointStore, o: {
  files: Incoming[]; text?: string; title?: string; folder: string; source: NoteSource; meetingKey?: string; clientKey?: string; user: string; sourceUrl?: string;
}): Promise<MeetingNote> {
  const taken = new Set<string>();
  const saved: NoteFile[] = [];
  const texts: string[] = [];
  let firstRead = "";
  if (o.text?.trim()) texts.push(o.text.trim());
  for (const f of o.files) {
    saved.push(await saveFile(store, o.folder, f, taken));
    const t = await readFileText(f);
    if (t && !firstRead) firstRead = t;
    if (t) texts.push(o.files.length > 1 ? `[${f.name}]\n${t}` : t);
  }
  const text = texts.join("\n\n");
  const now = new Date().toISOString();
  const filed = !!o.meetingKey;
  return {
    Key: newKey("MN"), Title: o.title?.trim() || titleFrom(o.text?.trim() ? o.text : firstRead, o.files[0]?.name), MeetingKey: o.meetingKey || "", ClientKey: o.clientKey || "",
    Source: o.source, SourceId: "", SourceUrl: o.sourceUrl || "", Status: filed ? "filed" : "inbox", SourceState: "", Received: now, SourceModified: "",
    Text: text, TextFrom: text ? (o.files.length ? (o.text?.trim() ? "typed" : "file") : "typed") : "", files: saved,
    Fingerprint: fingerprint(text + saved.map((f) => `${f.name}:${f.size}`).join("|")), Version: 1, AddedBy: o.user, Updated: now,
  };
}

/** Files chosen in a picker, as bytes. */
export async function readPicked(list: FileList | File[]): Promise<Incoming[]> {
  return Promise.all([...list].map(async (f) => ({ name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) })));
}
