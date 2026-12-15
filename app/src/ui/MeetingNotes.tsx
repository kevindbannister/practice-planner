// Notes and files on a client meeting, and the inbox of notes not yet given a client and meeting.
// Originals are saved in the practice site's document library, so everyone using the app can open them; the text read from them
// is kept on the note, clearly marked with where it came from (typed, read from the file, read by AI, or OneNote).
import { useMemo, useRef, useState } from "react";
import { fmtDate, todayIso } from "../lib/domain";
import {
  ACCEPT, INBOX_FOLDER, MAX_FILES, MeetingNote, meetingFolder, SOURCE_LABEL, TEXT_FROM_LABEL, clientChoices, fileProblem, fromNoteRow, inboxNotes, meetingChoices,
  notesFor, toNoteRow,
} from "../lib/meetingNotes";
import { fmtWhen, templateFor } from "../lib/meetings";
import { newKey } from "../lib/planning";
import { Row } from "../lib/schema";
import { Icon, go } from "./bits";
import { CommsTabs } from "./commsKit";
import { useData, useIndex } from "./data";
import { Incoming, buildNote, moveFiles, readPicked } from "./meetingNotesKit";
import { WaitingShares } from "./ShareCapture";
import { OneNoteCard, PageMeeting, oneNoteError, useOneNote } from "./oneNoteSync";

const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function useMeetingNotes(): MeetingNote[] {
  const { data } = useData();
  return useMemo(() => (data.meetingNotes || []).map(fromNoteRow), [data.meetingNotes]);
}

// ------------------------------------------------------------------ on a meeting

export function MeetingNotesCard({ meetingKey, clientKey, ensureFolder, onRead, meeting, clientName }: {
  meetingKey: string; clientKey: string;
  /** The meeting as it is on screen and the client's name, for starting its page in OneNote. */
  meeting?: PageMeeting; clientName?: string;
  /** The meeting's folder in the document library, made the first time it's needed. */
  ensureFolder: () => Promise<string>;
  /** Ask the AI to read a note's handwriting or photo (when the AI is set up). */
  onRead?: (n: MeetingNote) => void;
}) {
  const { store, create, user } = useData();
  const all = useMeetingNotes();
  const notes = notesFor(all, meetingKey);
  const waiting = inboxNotes(all);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [typing, setTyping] = useState(false), [text, setText] = useState(""), [picking, setPicking] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const add = async (files: Incoming[], typed = "") => {
    const bad = files.map((f) => fileProblem({ name: f.name, type: f.type, size: f.bytes.byteLength })).find(Boolean);
    if (bad) { setError(bad); return; }
    if (files.length > MAX_FILES) { setError(`Add up to ${MAX_FILES} files at a time.`); return; }
    setBusy(files.length ? "Saving the files…" : "Saving…"); setError("");
    try {
      const folder = await ensureFolder();
      const n = await buildNote(store, { files, text: typed, folder, source: files.length ? "upload" : "typed", meetingKey, clientKey, user: user || "" });
      await create("MeetingNotes", toNoteRow(n));
      setTyping(false); setText("");
    } catch { setError("The note couldn't be saved. Check your connection and try again."); } finally { setBusy(""); }
  };

  const file = async (n: MeetingNote) => {
    setBusy("Moving the note…"); setError("");
    try { await fileNote(n, { meetingKey, clientKey, folder: await ensureFolder() }); setPicking(false); }
    catch { setError("The note couldn't be moved here. Try again."); } finally { setBusy(""); }
  };
  const fileNote = useFileNote();
  const one = useOneNote();
  const page = notes.find((n) => n.Source === "onenote" && n.SourceUrl && n.SourceState !== "gone");
  const startPage = async () => {
    if (!meeting) return;
    setBusy("Starting the OneNote page…"); setError("");
    try { await ensureFolder(); await one.startPage(meeting, clientName || "Client"); }
    catch (e) { setError(oneNoteError(e)); } finally { setBusy(""); }
  };

  return (
    <section className="card pad stack" aria-labelledby="mn-h">
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <h2 id="mn-h" className="composer-h">Notes and files</h2>
        <div className="row-wrap">
          {one.cfg && one.allowed && (page
            ? <a className="btn small" href={page.SourceUrl} target="_blank" rel="noreferrer noopener">Open in OneNote</a>
            : meeting && <button type="button" className="btn small" disabled={!!busy} onClick={startPage} title="Start this meeting's page in the shared OneNote notebook. What you write there comes back here.">Notes in OneNote</button>)}
          <button type="button" className="btn small" disabled={!!busy} onClick={() => setTyping((x) => !x)}><Icon name="edit" size={14} />Write a note</button>
          <button type="button" className="btn small" disabled={!!busy} onClick={() => input.current?.click()}><Icon name="file" size={14} />Add photos or files</button>
          {waiting.length > 0 && <button type="button" className="btn small" disabled={!!busy} aria-expanded={picking} onClick={() => setPicking((x) => !x)}>From the notes inbox ({waiting.length})</button>}
          <input ref={input} type="file" multiple accept={ACCEPT} hidden aria-label="Photos or files to add" onChange={async (e) => { const f = [...(e.target.files || [])]; e.target.value = ""; if (f.length) await add(await readPicked(f)); }} />
        </div>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Photos of paper notes, Samsung Notes exports, PDFs and Word files. The originals are kept in the practice's SharePoint, so everyone can open them.</p>
      {typing && (
        <div className="stack" style={{ gap: 6 }}>
          <textarea className="input" rows={5} value={text} aria-label="Note" placeholder="Type or paste the note" onChange={(e) => setText(e.target.value)} />
          <div className="row-wrap"><button type="button" className="btn small primary" disabled={!text.trim() || !!busy} onClick={() => add([], text)}>Save note</button><button type="button" className="btn small" onClick={() => { setTyping(false); setText(""); }}>Cancel</button></div>
        </div>
      )}
      {picking && (
        <ul className="mn-list" aria-label="Notes in the inbox">
          {waiting.map((n) => (
            <li key={n.Key} className="mn-pick">
              <span className="stack" style={{ gap: 2, minWidth: 0 }}><strong>{n.Title}</strong><span className="muted" style={{ fontSize: 13 }}>{SOURCE_LABEL[n.Source]} · {fmtWhen(n.Received.slice(0, 16))}{n.files.length ? ` · ${n.files.length} file${n.files.length === 1 ? "" : "s"}` : ""}</span></span>
              <button type="button" className="btn small" disabled={!!busy} onClick={() => file(n)}>Add to this meeting</button>
            </li>
          ))}
        </ul>
      )}
      {busy && <p className="muted" role="status" style={{ margin: 0 }}>{busy}</p>}
      {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
      {notes.length ? <ul className="mn-list">{notes.map((n) => <NoteItem key={n.Key} note={n} onRead={onRead} />)}</ul>
        : !typing && <p className="muted" style={{ margin: 0 }}>Nothing added yet.</p>}
    </section>
  );
}

/** One note: where it came from, its files, and its text (which can be corrected; the original file never changes). */
export function NoteItem({ note, onRead, extra }: { note: MeetingNote; onRead?: (n: MeetingNote) => void; extra?: React.ReactNode }) {
  const { data, update, remove } = useData();
  const [open, setOpen] = useState(false), [editing, setEditing] = useState(false), [text, setText] = useState(note.Text), [busy, setBusy] = useState(false);
  const row = () => data.meetingNotes.find((r) => r.Key === note.Key);
  const save = async () => {
    const r = row(); if (!r) return;
    setBusy(true);
    try { await update("MeetingNotes", r, { Text: text, TextFrom: text.trim() === note.Text.trim() ? note.TextFrom : "typed", Updated: new Date().toISOString() }); setEditing(false); } finally { setBusy(false); }
  };
  const unfile = async () => {
    const r = row(); if (!r) return;
    await update("MeetingNotes", r, { Status: "inbox", MeetingKey: "", Updated: new Date().toISOString() });
  };
  const del = async () => {
    const r = row(); if (!r) return;
    if (!window.confirm(`Delete "${note.Title}"?${note.files.length ? " Its files stay in SharePoint." : ""}`)) return;
    await remove("MeetingNotes", r);
  };
  const one = useOneNote();
  const [taking, setTaking] = useState(""), [takeError, setTakeError] = useState("");
  const take = async () => {
    setTaking("Copying the OneNote version…"); setTakeError("");
    const r = await one.takeVersion(note);
    setTaking(""); if (r.error) setTakeError(r.error);
  };
  const canRead = !!onRead && note.files.some((f) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|pdf)$/i.test(f.name));
  return (
    <li className="mn-item">
      <div className="mn-head">
        <button type="button" className="mn-toggle" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
          <Icon name={open ? "down" : "right"} size={14} />
          <strong>{note.Title}</strong>
        </button>
        <span className="row-wrap" style={{ gap: 4 }}>
          <span className="chip">{SOURCE_LABEL[note.Source]}</span>
          {note.TextFrom === "ai" && <span className="chip amber" title="The AI read this from the handwriting or photo. Check it against the original.">Read by AI</span>}
          {note.SourceState === "changed" && <span className="chip amber">Changed in OneNote</span>}
          {note.SourceState === "gone" && <span className="chip red">Removed from OneNote</span>}
          {extra}
        </span>
      </div>
      <div className="muted mn-meta">
        {fmtWhen(note.Received.slice(0, 16))}{note.AddedBy ? ` · ${note.AddedBy}` : ""}
        {note.files.map((f) => <span key={f.path}> · {f.webUrl ? <a href={f.webUrl} target="_blank" rel="noreferrer noopener">{f.name}</a> : f.name} ({sizeText(f.size)})</span>)}
        {note.SourceUrl && note.SourceState !== "gone" && <span> · <a href={note.SourceUrl} target="_blank" rel="noreferrer noopener">Open in OneNote</a></span>}
      </div>
      {note.SourceState === "changed" && (
        <div className="row-wrap muted" style={{ fontSize: 13 }}>
          <span>The page has changed in OneNote since this text was corrected here, so the corrected text has been kept.</span>
          <button type="button" className="btn small" disabled={!!taking || !one.cfg} onClick={take}>{taking || "Use the OneNote version"}</button>
          {takeError && <span className="error-text" role="alert">{takeError}</span>}
        </div>
      )}
      {note.SourceState === "gone" && <p className="muted" style={{ fontSize: 13, margin: 0 }}>The OneNote page has been deleted or can't be reached. What was copied here is kept.</p>}
      {open && (
        <div className="stack" style={{ gap: 6 }}>
          {editing ? (
            <>
              <textarea className="input" rows={8} value={text} aria-label={`Text of ${note.Title}`} onChange={(e) => setText(e.target.value)} />
              <div className="row-wrap"><button type="button" className="btn small primary" disabled={busy} onClick={save}>Save</button><button type="button" className="btn small" onClick={() => { setEditing(false); setText(note.Text); }}>Cancel</button></div>
            </>
          ) : note.Text ? (
            <>
              {TEXT_FROM_LABEL[note.TextFrom] && <span className="muted" style={{ fontSize: 12 }}>{TEXT_FROM_LABEL[note.TextFrom]}</span>}
              <div className="mn-text">{note.Text}</div>
            </>
          ) : <p className="muted" style={{ margin: 0 }}>No text yet{note.files.length ? ": it's a photo or handwriting." : "."}</p>}
          {!editing && (
            <div className="row-wrap">
              {canRead && <button type="button" className="btn small" onClick={() => onRead!(note)}><Icon name="spark" size={14} />{note.Text ? "Read again with AI" : "Read the handwriting with AI"}</button>}
              <button type="button" className="btn small" onClick={() => { setText(note.Text); setEditing(true); }}>{note.Text ? "Correct the text" : "Type the text"}</button>
              {note.Status === "filed" && <button type="button" className="linkbtn" onClick={unfile}>Move to the inbox</button>}
              <button type="button" className="linkbtn danger-link" onClick={del}>Delete</button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** File a note against a client's meeting: moves its files into the meeting's folder and records where it belongs. */
export function useFileNote() {
  const { data, store, update } = useData();
  return async (n: MeetingNote, to: { meetingKey: string; clientKey: string; folder: string }) => {
    const r = data.meetingNotes.find((x) => x.Key === n.Key);
    if (!r) throw new Error("gone");
    const files = n.files.length ? await moveFiles(store, n.files, to.folder) : [];
    await update("MeetingNotes", r, { Status: "filed", MeetingKey: to.meetingKey, ClientKey: to.clientKey, Files: JSON.stringify(files), Updated: new Date().toISOString() });
  };
}

// ------------------------------------------------------------------ the inbox

export function NotesInbox() {
  const { store, create, user } = useData();
  const notes = inboxNotes(useMeetingNotes());
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const add = async (files: Incoming[]) => {
    const bad = files.map((f) => fileProblem({ name: f.name, type: f.type, size: f.bytes.byteLength })).find(Boolean);
    if (bad) { setError(bad); return; }
    setBusy("Saving…"); setError("");
    try { await create("MeetingNotes", toNoteRow(await buildNote(store, { files, folder: INBOX_FOLDER, source: "upload", user: user || "" }))); }
    catch { setError("The files couldn't be saved. Try again."); } finally { setBusy(""); }
  };
  return (
    <div className="page">
      <CommsTabs current="notes" />
      <div className="page-head">
        <div>
          <h1>Notes inbox</h1>
          <p className="muted tip" style={{ margin: "4px 0 0" }}>Notes shared from your phone or added here wait until you say which client and meeting they belong to.</p>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn" onClick={() => input.current?.click()}><Icon name="plus" />Add photos or files</button>
          <input ref={input} type="file" multiple accept={ACCEPT} hidden aria-label="Photos or files to add" onChange={async (e) => { const f = [...(e.target.files || [])]; e.target.value = ""; if (f.length) await add(await readPicked(f)); }} />
        </div>
      </div>
      <OneNoteCard />
      <WaitingShares />
      {busy && <p className="muted" role="status">{busy}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <section className="card pad stack" aria-label="Notes waiting">
        {notes.length ? <ul className="mn-list">{notes.map((n) => <InboxItem key={n.Key} note={n} />)}</ul> : <div className="empty" style={{ padding: 24 }}>Nothing waiting. Share a note from your phone, or add photos or files here.</div>}
      </section>
    </div>
  );
}

function InboxItem({ note }: { note: MeetingNote }) {
  const [filing, setFiling] = useState(false);
  return (
    <>
      <NoteItem note={note} extra={<button type="button" className="btn small primary" aria-expanded={filing} onClick={() => setFiling((x) => !x)}>File it…</button>} />
      {filing && <li className="mn-file"><FileTo note={note} onDone={() => setFiling(false)} /></li>}
    </>
  );
}

/** Choose the client (recent ones first) and then one of their meetings, or start a new meeting from the note. */
export function FileTo({ note, onDone }: { note: MeetingNote; onDone: (meetingKey: string) => void }) {
  const fileNote = useFileNote();
  const target = useMeetingTarget();
  const [pick, setPick] = useState<Pick>({ clientKey: note.ClientKey, meetingKey: "" }), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const submit = async () => {
    if (!pick.clientKey) return;
    setBusy(true); setError("");
    try {
      const t = await target(pick.clientKey, pick.meetingKey, note.Received);
      await fileNote(note, { meetingKey: t.meetingKey, clientKey: pick.clientKey, folder: t.folder });
      onDone(t.meetingKey);
    } catch { setError("It couldn't be filed. Try again."); } finally { setBusy(false); }
  };
  return (
    <div className="mn-fileto stack" role="group" aria-label={`File ${note.Title}`}>
      <div className="row-wrap" style={{ alignItems: "flex-end" }}>
        <ClientMeetingPicker value={pick} onChange={setPick} />
        <button type="button" className="btn primary" disabled={!pick.clientKey || busy} onClick={submit}>{busy ? "Filing…" : "File"}</button>
      </div>
      {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}

export type Pick = { clientKey: string; meetingKey: string };
/** A client (recent ones first) and one of their meetings, or "a new meeting" (meetingKey ""). */
export function ClientMeetingPicker({ value, onChange }: { value: Pick; onChange: (p: Pick) => void }) {
  const { data } = useData();
  const { recent, rest } = clientChoices(data.clients, data.meetings, todayIso());
  const choices = value.clientKey ? meetingChoices(data.meetings, value.clientKey) : [];
  return (
    <>
      <label>Client
        <select className="input" value={value.clientKey} onChange={(e) => onChange({ clientKey: e.target.value, meetingKey: "" })}>
          <option value="">Choose…</option>
          {recent.length > 0 && <optgroup label="Recent">{recent.map((c) => <option key={`r${c.Key}`} value={c.Key}>{c.Title}</option>)}</optgroup>}
          <optgroup label="All clients">{rest.map((c) => <option key={c.Key} value={c.Key}>{c.Title}</option>)}</optgroup>
        </select>
      </label>
      <label>Meeting
        <select className="input" value={value.meetingKey} disabled={!value.clientKey} onChange={(e) => onChange({ ...value, meetingKey: e.target.value })}>
          <option value="">A new meeting</option>
          {choices.map((m) => <option key={String(m.Key)} value={String(m.Key)}>{templateFor(String(m.Template)).name} · {fmtDate(String(m.When).slice(0, 10))}</option>)}
        </select>
      </label>
    </>
  );
}

/** "2026-12-15T14:30" in local time, from an ISO time. */
const localWhen = (iso: string) => { const d = iso ? new Date(iso) : new Date(); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

/** The meeting a note goes to, and its folder: an existing meeting, or a new one dated when the note was taken. */
export function useMeetingTarget() {
  const { create } = useData();
  const idx = useIndex();
  const ensure = useEnsureFolder();
  return async (clientKey: string, meetingKey: string, at: string): Promise<{ meetingKey: string; folder: string }> => {
    let key = meetingKey, fresh: Row | undefined;
    if (!key) {
      key = newKey("MT");
      const c = idx.clientByKey.get(clientKey);
      fresh = await create("Meetings", { Key: key, Title: `Meeting: ${c?.Title || ""}`.slice(0, 250), ClientKey: clientKey, Kind: "meeting", Template: "blank", Status: "done", When: localWhen(at), Minutes: 30, Agenda: "[]", Decisions: "[]", Actions: "[]", Updated: new Date().toISOString() });
    }
    return { meetingKey: key, folder: await ensure(key, clientKey, fresh) };
  };
}

/** The folder for a meeting's files: kept on the meeting once made, so a later change of title or date doesn't split its files. */
export function useEnsureFolder() {
  const { data, update } = useData();
  const idx = useIndex();
  return async (meetingKey: string, clientKey: string, fresh?: Row): Promise<string> => {
    const m = fresh || data.meetings.find((r) => r.Key === meetingKey);
    if (m && String(m.Folder || "")) return String(m.Folder);
    const client = idx.clientByKey.get(clientKey);
    const folder = meetingFolder(String(client?.Title || "Client"), String(m?.When || todayIso()), templateFor(String(m?.Template || "")).name);
    if (m) await update("Meetings", m, { Folder: folder }).catch(() => undefined);
    return folder;
  };
}

export const openMeeting = (key: string) => go(`/comms/meetings/${encodeURIComponent(key)}`);
