// OneNote for client meetings: connecting (one extra Microsoft permission), setting up the shared "Client Meetings" notebook on
// the practice site, starting a meeting's page, and copying pages back into XProFlow (text, pictures and handwriting) when the app
// opens, every 15 minutes while it's open, and with Sync now. Rules are in lib/oneNote; nothing here deletes or edits a OneNote page.
import { useCallback, useEffect, useRef, useState } from "react";
import { addScope, hasExtraScope } from "../lib/auth";
import { GraphError } from "../lib/graph";
import { KIND_NAMES, MeetingKind, readJson, templateFor } from "../lib/meetings";
import { INBOX_FOLDER, TEXT_LIMIT, linkFields, MeetingNote, fingerprint, fromNoteRow, meetingFolder, safeName, siteItem, toNoteRow } from "../lib/meetingNotes";
import {
  CONFIG_KEY, INBOX_SECTION, MEETINGS_SECTION, NOTEBOOK_NAME, NOTES_SCOPE, OneNoteConfig, PAGE_SELECT, PageInfo, SYNC_EVERY_MS, htmlToText, inkStrokes,
  mayReplaceText, meetingPageHtml, oneNoteBase, pageImages, pageTitle, planSync, readConfig, readPages, splitMultipart,
} from "../lib/oneNote";
import { newKey } from "../lib/planning";
import { Row } from "../lib/schema";
import type { SharePointStore } from "../lib/sharepoint";
import { isDemo } from "./commsKit";
import { readSetting, useData } from "./data";
import { Incoming, saveFile } from "./meetingNotesKit";

export const oneNoteAllowed = () => isDemo() || hasExtraScope(NOTES_SCOPE);

/** Plain words for what went wrong talking to OneNote. */
export function oneNoteError(e: unknown): string {
  if (e instanceof GraphError) {
    // Microsoft's own reason (a status, a code and a short message: never note content) so a problem can be pinned down.
    const said = ` (Microsoft said: ${e.status}${e.code ? ` ${e.code}` : ""}${e.message ? ` – ${e.message.slice(0, 160)}` : ""})`;
    if (e.path && !e.path.includes("/onenote/")) return "Saving it in XProFlow or SharePoint didn't work." + said;
    if (e.status === 401 || e.status === 403) return "Microsoft didn't let XProFlow use OneNote. Sign in again with Connect OneNote, and allow it when asked." + said;
    if (e.status === 404) return "The notebook or section couldn't be found. It may have been moved or deleted, or OneNote hasn't caught up with a new one yet: try again in a minute, or set it up again." + said;
    if (e.status === 429 || e.status >= 500) return "OneNote is busy or having a problem. Try again in a few minutes." + said;
    if (e.code === "10008" || /5,?000/.test(e.message)) return "Microsoft won't list OneNote pages because the site's document library holds more than 5,000 OneNote items." + said;
    return "OneNote turned the request down." + said;
  }
  if (e instanceof TypeError && /fetch|network/i.test(e.message)) return "OneNote couldn't be reached. Check your connection and try again.";
  return `Something went wrong: ${e instanceof Error ? e.message.slice(0, 160) : String(e).slice(0, 160)}`;
}

/** Microsoft's OneNote service often answers a first request with a passing server error; try once more after a pause. */
async function again<T>(f: () => Promise<T>): Promise<T> {
  try { return await f(); } catch (e) {
    if (!(e instanceof GraphError) || !(e.status >= 500 || e.status === 404)) throw e;
    await new Promise((r) => setTimeout(r, 2500));
    return f();
  }
}

type Ctx = { store: SharePointStore; data: { meetingNotes: Row[]; meetings: Row[]; clients: Row[] }; create: (l: "MeetingNotes", r: Row) => Promise<Row>; update: (l: "MeetingNotes" | "Meetings", row: Row, patch: Row) => Promise<void>; user: string };

/** Find or make the "Client Meetings" notebook on the practice site, with its Meetings and Inbox sections. */
export async function setUpNotebook(store: SharePointStore, user: string): Promise<OneNoteConfig> {
  const base = oneNoteBase(store.siteId);
  const books = await store.graph.getAll<{ id: string; displayName: string; links?: { oneNoteWebUrl?: { href?: string } } }>(`${base}/notebooks?$select=id,displayName,links`);
  type Book = { id: string; displayName: string; links?: { oneNoteWebUrl?: { href?: string } } };
  const book: Book = books.find((b) => b.displayName === NOTEBOOK_NAME) || ((await store.graph.post(`${base}/notebooks`, { displayName: NOTEBOOK_NAME })) as Book);
  const sections = await store.graph.getAll<{ id: string; displayName: string }>(`${base}/notebooks/${book.id}/sections?$select=id,displayName`);
  const section = async (name: string) => sections.find((s) => s.displayName === name) || (await store.graph.post<{ id: string; displayName: string }>(`${base}/notebooks/${book.id}/sections`, { displayName: name }));
  const meetings = await section(MEETINGS_SECTION), inbox = await section(INBOX_SECTION);
  return { notebookId: book.id, notebookName: book.displayName || NOTEBOOK_NAME, notebookUrl: book.links?.oneNoteWebUrl?.href || "", meetingsSectionId: meetings.id, inboxSectionId: inbox.id, setupBy: user, setupAt: new Date().toISOString() };
}

/** The lines XProFlow itself put on a meeting's page, so a page nobody has written on yet counts as empty. */
function templateLines(meeting?: Row): Set<string> {
  const agenda = meeting ? readJson<{ item: string }[]>(meeting.Agenda, []).map((a) => a.item) : [];
  const html = meetingPageHtml({ title: "", when: String(meeting?.When || ""), kind: KIND_NAMES[(String(meeting?.Kind || "meeting")) as MeetingKind] || "", location: String(meeting?.Location || ""), attendees: String(meeting?.Attendees || ""), agenda });
  return new Set([...htmlToText(html).split("\n"), ...agenda, "Notes"].map((l) => l.trim()).filter(Boolean));
}

/** What a meeting's page starts with. */
export type PageMeeting = { Key: string; ClientKey: string; When: string; Kind: string; Template: string; Location: string; Attendees: string; agenda: string[] };

/** Start a meeting's page in the Meetings section and record it as a note on the meeting. */
export async function startMeetingPage(ctx: Ctx, cfg: OneNoteConfig, m: PageMeeting, clientName: string): Promise<{ note: MeetingNote; webUrl: string }> {
  const base = oneNoteBase(ctx.store.siteId);
  const title = pageTitle(m.When, clientName, templateFor(m.Template).name);
  const html = meetingPageHtml({ title, when: m.When, kind: KIND_NAMES[(m.Kind || "meeting") as MeetingKind] || "Meeting", location: m.Location, attendees: m.Attendees, agenda: m.agenda.filter((a) => a.trim()) });
  const r = await ctx.store.graph.raw!("POST", `${base}/sections/${cfg.meetingsSectionId}/pages`, html, "text/html");
  const page = r.json<{ id: string; links?: { oneNoteWebUrl?: { href?: string } } }>();
  const now = new Date().toISOString();
  const note: MeetingNote = {
    Key: newKey("MN"), Title: title, MeetingKey: m.Key, ClientKey: m.ClientKey, Source: "onenote", SourceId: page.id,
    SourceUrl: page.links?.oneNoteWebUrl?.href || "", Status: "filed", SourceState: "", Received: now, SourceModified: "", Text: "", TextFrom: "onenote",
    files: [], Fingerprint: "", Version: 1, AddedBy: ctx.user, Updated: now,
  };
  await ctx.create("MeetingNotes", toNoteRow(note));
  return { note, webUrl: note.SourceUrl };
}

/** Pen strokes drawn as a picture (black on white), for keeping with the note and for the AI to read. */
async function inkPicture(strokes: number[][]): Promise<Uint8Array | null> {
  if (typeof document === "undefined" || !strokes.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (let i = 0; i < s.length; i += 2) { x0 = Math.min(x0, s[i]); x1 = Math.max(x1, s[i]); y0 = Math.min(y0, s[i + 1]); y1 = Math.max(y1, s[i + 1]); }
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), k = Math.min(1600 / w, 2200 / h), pad = 24;
  const c = document.createElement("canvas");
  c.width = Math.round(w * k) + pad * 2; c.height = Math.round(h * k) + pad * 2;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "#111"; g.lineWidth = 3; g.lineCap = "round"; g.lineJoin = "round";
  for (const s of strokes) {
    g.beginPath(); g.moveTo(pad + (s[0] - x0) * k, pad + (s[1] - y0) * k);
    if (s.length === 2) g.lineTo(pad + (s[0] - x0) * k + 0.5, pad + (s[1] - y0) * k);
    for (let i = 2; i < s.length; i += 2) g.lineTo(pad + (s[i] - x0) * k, pad + (s[i + 1] - y0) * k);
    g.stroke();
  }
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** A page's typed text, its pictures and its handwriting. */
async function readPage(store: SharePointStore, page: PageInfo): Promise<{ text: string; files: Incoming[] }> {
  const base = oneNoteBase(store.siteId);
  const r = await store.graph.raw!("GET", `${base}/pages/${page.id}/content?includeinkML=true`);
  const parts = splitMultipart(r.contentType, r.text());
  const html = parts.find((p) => p.type.includes("html"))?.body || (parts.length === 1 ? parts[0].body : "");
  const inkml = parts.find((p) => p.type.includes("inkml"))?.body || "";
  const files: Incoming[] = [];
  const stem = safeName(page.title || "OneNote page", 80);
  let n = 0;
  for (const im of pageImages(html)) {
    try {
      const a = await store.graph.raw!("GET", im.url);
      n++;
      files.push({ name: `${stem} - picture ${n}.${im.type === "image/jpeg" ? "jpg" : im.type.split("/")[1]}`, type: im.type, bytes: a.bytes });
    } catch { /* a picture that can't be fetched is left out; the text is still copied */ }
  }
  const ink = inkml ? await inkPicture(inkStrokes(inkml)) : null;
  if (ink) files.push({ name: `${stem} - handwriting.png`, type: "image/png", bytes: ink });
  return { text: htmlToText(html), files };
}

let running: Promise<SyncResult> | null = null;
export type SyncResult = { added: number; updated: number; gone: number; kept: number; failed?: number; error?: string };

/** Copy new and changed pages into XProFlow. Safe to call twice at once (the second waits for the first). */
export function syncOneNote(ctx: Ctx, cfg: OneNoteConfig, take = ""): Promise<SyncResult> {
  if (running) return take ? running.then(() => syncOneNote(ctx, cfg, take)) : running;
  running = (async () => {
    const out: Required<Omit<SyncResult, "error">> & { error?: string } = { added: 0, updated: 0, gone: 0, kept: 0, failed: 0 };
    let step = "list the pages in the Meetings section";
    try {
      const base = oneNoteBase(ctx.store.siteId);
      const meetingPages = readPages(await again(() => ctx.store.graph.getAll(`${base}/sections/${cfg.meetingsSectionId}/pages?${PAGE_SELECT}`)), "meetings");
      step = "list the pages in the Inbox section";
      const inboxPages = readPages(await again(() => ctx.store.graph.getAll(`${base}/sections/${cfg.inboxSectionId}/pages?${PAGE_SELECT}`)), "inbox");
      const pages = [...meetingPages, ...inboxPages];
      step = "copy the pages";
      const notes = ctx.data.meetingNotes.map(fromNoteRow);
      const plan = planSync(pages, notes);
      if (take && !plan.refresh.some((x) => x.note.Key === take)) {
        const n = notes.find((x) => x.Key === take), page = n && pages.find((p) => p.id === n.SourceId);
        if (n && page) plan.refresh.push({ note: n, page });
      }
      const rowOf = (n: MeetingNote) => ctx.data.meetingNotes.find((r) => r.Key === n.Key);
      const meetingOf = (n: MeetingNote) => ctx.data.meetings.find((m) => m.Key === n.MeetingKey);
      const folderFor = async (n: MeetingNote): Promise<string> => {
        const m = n.Status === "filed" ? meetingOf(n) : undefined;
        if (!m) return `${INBOX_FOLDER}/OneNote`;
        if (m.Folder) return String(m.Folder);
        const client = ctx.data.clients.find((c) => c.Key === m.ClientKey);
        const folder = meetingFolder(String(client?.Title || "Client"), String(m.When || ""), templateFor(String(m.Template)).name);
        await ctx.update("Meetings", m, { Folder: folder }).catch(() => undefined);
        return folder;
      };
      const copy = async (n: MeetingNote, page: PageInfo) => {
        const read = await again(() => readPage(ctx.store, page));
        const boiler = templateLines(meetingOf(n));
        const written = read.text.split("\n").some((l) => l.trim() && !boiler.has(l.trim()));
        const text = written ? read.text : "";
        const folder = await folderFor(n);
        const saved = [];
        for (const f of read.files) saved.push(await saveFile(ctx.store, folder, f, new Set())); // same names each time, so a newer copy replaces the older
        const keepText = n.Key !== take && !mayReplaceText(n) && n.Text.trim() !== text.trim();
        const row = rowOf(n);
        const patch: Row = {
          Title: (page.title || n.Title).slice(0, 250), SourceModified: page.lastModifiedDateTime, ...linkFields(page.webUrl || n.SourceUrl), SourceState: keepText ? "changed" : "",
          Files: JSON.stringify(saved), Version: n.Version + 1, Updated: new Date().toISOString(), Fingerprint: fingerprint(text + saved.map((f) => `${f.name}:${f.size}`).join("|")),
          ...(keepText ? {} : { Text: text.slice(0, TEXT_LIMIT), TextFrom: "onenote" }),
        };
        if (row) await ctx.update("MeetingNotes", row, patch);
        if (keepText) out.kept++;
      };
      // One page that can't be read doesn't stop the others; the first problem is reported, and the page is tried again next time.
      const each = async (title: string, f: () => Promise<void>) => {
        try { await f(); } catch (e) { out.failed++; if (!out.error) out.error = `"${title.slice(0, 60)}" couldn't be copied. ${oneNoteError(e)}`; }
      };
      for (const { note, page } of [...plan.refresh, ...plan.back]) await each(page.title, async () => { await copy(note, page); out.updated++; });
      for (const page of plan.add) await each(page.title, async () => {
        const now = new Date().toISOString();
        const n: MeetingNote = {
          Key: newKey("MN"), Title: page.title || "OneNote page", MeetingKey: "", ClientKey: "", Source: "onenote", SourceId: page.id, SourceUrl: page.webUrl, Status: "inbox",
          SourceState: "", Received: page.createdDateTime || now, SourceModified: "", Text: "", TextFrom: "onenote", files: [], Fingerprint: "", Version: 0, AddedBy: ctx.user, Updated: now,
        };
        const row = await ctx.create("MeetingNotes", toNoteRow(n));
        ctx.data.meetingNotes = [...ctx.data.meetingNotes, row]; // so copy() can find it straight away
        await copy(n, page);
        out.added++;
      });
      for (const n of plan.gone) { const row = rowOf(n); if (row) { await ctx.update("MeetingNotes", row, { SourceState: "gone", Updated: new Date().toISOString() }); out.gone++; } }
      try { localStorage.setItem(LAST_SYNC, new Date().toISOString()); } catch { /* fine */ }
    } catch (e) {
      out.error = `XProFlow couldn't ${step}. ${oneNoteError(e)}`;
    }
    return out;
  })().finally(() => { running = null; });
  return running;
}

export const LAST_SYNC = "pp.onenote.lastSync";
export const lastSync = () => { try { return localStorage.getItem(LAST_SYNC) || ""; } catch { return ""; } };

/** The notebook settings, and the sync with this app's data. */
export function useOneNote() {
  const { data, store, create, update, saveSetting, user } = useData();
  const cfg = readConfig(readSetting(data.settings, CONFIG_KEY));
  const latest = useRef(data); latest.current = data;
  const ctx = (): Ctx => ({ store, data: { meetingNotes: latest.current.meetingNotes, meetings: latest.current.meetings, clients: latest.current.clients }, create: (l, r) => create(l, r), update: (l, row, p) => update(l, row, p), user: user || "" });
  return {
    cfg, allowed: oneNoteAllowed(),
    connect: () => addScope(NOTES_SCOPE, true),
    setUp: async () => { const c = await setUpNotebook(store, user || ""); await saveSetting(CONFIG_KEY, c); return c; },
    sync: (c = cfg) => (c ? syncOneNote(ctx(), c) : Promise.resolve({ added: 0, updated: 0, gone: 0, kept: 0, error: "OneNote isn't set up yet." })),
    startPage: (meeting: PageMeeting, clientName: string) => { if (!cfg) throw new Error("OneNote isn't set up yet."); return startMeetingPage(ctx(), cfg, meeting, clientName); },
    /** "Use the OneNote version": replace text corrected here with the page as it is now. */
    takeVersion: (n: MeetingNote) => (cfg ? syncOneNote(ctx(), cfg, n.Key) : Promise.resolve({ added: 0, updated: 0, gone: 0, kept: 0, error: "OneNote isn't set up yet." })),
  };
}

/** Keeps OneNote in step while the app is open: once when it opens (if the last sync was over 15 minutes ago), then every 15 minutes. */
export function OneNoteAutoSync({ ready }: { ready: boolean }) {
  const one = useOneNote();
  const sync = useRef(one.sync); sync.current = one.sync;
  const on = ready && !!one.cfg && one.allowed;
  const run = useCallback(() => {
    const last = Date.parse(lastSync() || "") || 0;
    if (Date.now() - last < SYNC_EVERY_MS - 5000) return;
    void sync.current();
  }, []);
  useEffect(() => {
    if (!on) return;
    const first = window.setTimeout(run, 3000);
    const t = window.setInterval(run, SYNC_EVERY_MS);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [on, run]);
  return null;
}

/** The OneNote box on the notes inbox: connect, set up the notebook, see when it last synced, and sync now. */
export function OneNoteCard() {
  const one = useOneNote();
  const [busy, setBusy] = useState(""), [msg, setMsg] = useState(""), [error, setError] = useState(""), [when, setWhen] = useState(lastSync());
  const act = async (label: string, f: () => Promise<void>) => { setBusy(label); setError(""); setMsg(""); try { await f(); } catch (e) { setError(oneNoteError(e)); } finally { setBusy(""); setWhen(lastSync()); } };
  const syncNow = () => act("Syncing…", async () => {
    const r = await one.sync();
    if (r.error) setError(r.error);
    const bits = [r.added && `${r.added} new page${r.added === 1 ? "" : "s"}`, r.updated && `${r.updated} updated`, r.gone && `${r.gone} no longer in OneNote`, r.kept && `${r.kept} kept as corrected here`].filter(Boolean);
    if (bits.length || !r.error) setMsg(bits.length ? `Synced: ${bits.join(", ")}.` : "Synced: nothing new.");
  });
  return (
    <section className="card pad stack" aria-labelledby="on-h">
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <h2 id="on-h" className="composer-h">OneNote</h2>
        {one.cfg && one.allowed && <button type="button" className="btn small" disabled={!!busy} onClick={syncNow}>{busy === "Syncing…" ? "Syncing…" : "Sync now"}</button>}
      </div>
      {!one.allowed ? (
        <>
          <p className="muted" style={{ margin: 0 }}>Connect your work Microsoft account's OneNote. Microsoft will ask you to allow XProFlow to read and create OneNote pages; XProFlow never changes or deletes a page you've written in.</p>
          <div><button type="button" className="btn primary" disabled={!!busy} onClick={() => act("Connecting…", one.connect)}>Connect OneNote</button></div>
        </>
      ) : !one.cfg ? (
        <>
          <p className="muted" style={{ margin: 0 }}>Set up a shared notebook, "{NOTEBOOK_NAME}", on the practice's SharePoint site, with a Meetings section (pages started from a meeting here) and an Inbox section (pages you start yourself, to file later). If it's already there, it's used.</p>
          <div><button type="button" className="btn primary" disabled={!!busy} onClick={() => act("Setting up…", async () => { const c = await one.setUp(); const r = await one.sync(c); if (r.error) setError(r.error); else setMsg("The notebook is ready."); })}>{busy || "Set up the notebook"}</button></div>
        </>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          {one.cfg.notebookUrl ? <a href={one.cfg.notebookUrl} target="_blank" rel="noreferrer noopener">{one.cfg.notebookName}</a> : one.cfg.notebookName} notebook. Pages are copied in when XProFlow opens, every 15 minutes while it's open, and with Sync now.
          {when ? ` Last synced ${new Date(when).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : ""}
        </p>
      )}
      {msg && <p role="status" style={{ margin: 0 }}>{msg}</p>}
      {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
    </section>
  );
}
