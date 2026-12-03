// Handwritten notes, in Practice view > Notes: a list of notes (about a client, or general) and the page to write them on. The words are not typed, so a note is a
// small file on the signed-in person's OneDrive (see lib/handwriting.ts), and the list of notes is kept in the account's settings.
import { useCallback, useEffect, useRef, useState } from "react";
import { fmtDate } from "../lib/domain";
import { INDEX_KEY, NoteDoc, NoteMeta, emptyDoc, filterNotes, newNoteId, noteItem, noteTitle, parseDoc, readIndex, serializeDoc, sortNotes } from "../lib/handwriting";
import { SectionTabs } from "./bits";
import { readSetting, useData } from "./data";
import { HandwritingEditor } from "./HandwritingEditor";

export const PRACTICE_TABS = [{ label: "Overview", items: [{ key: "overview", label: "Overview", to: "#/practice" }] }, { label: "Notes", items: [{ key: "notes", label: "Notes", to: "#/practice/notes" }] }, { label: "Compliance", items: [{ key: "compliance", label: "Compliance", to: "#/compliance" }] }, { label: "AML", items: [{ key: "aml", label: "AML", to: "#/aml/overview" }] }];

export function NotesPage({ id }: { id?: string }) {
  const { data, store, saveSetting } = useData();
  const clientTitle = useCallback((k: string) => String(data.clients.find((c) => c.Key === k)?.Title || ""), [data.clients]);
  const index = readIndex(readSetting(data.settings, INDEX_KEY));
  const latest = useRef(index); latest.current = index;
  const saveIndex = useCallback(async (next: NoteMeta[]) => { latest.current = next; await saveSetting(INDEX_KEY, next); }, [saveSetting]);

  const meta = id ? index.find((n) => n.id === id) : undefined;
  if (id) return <div className="page"><SectionTabs groups={PRACTICE_TABS} current="notes" label="Practice view" />{meta ? <NoteHost key={meta.id} meta={meta} clientTitle={clientTitle} saveIndex={saveIndex} latest={latest} /> : <div className="card empty">That note couldn't be found. <a href="#/practice/notes">Back to the notes</a></div>}</div>;
  return <NoteList index={index} clientTitle={clientTitle} saveIndex={saveIndex} store={store} />;
}

/* ---------- the list ---------- */

function NoteList({ index, clientTitle, saveIndex, store }: { index: NoteMeta[]; clientTitle: (k: string) => string; saveIndex: (n: NoteMeta[]) => Promise<void>; store: ReturnType<typeof useData>["store"] }) {
  const { data } = useData();
  const [scope, setScope] = useState(""), [q, setQ] = useState(""), [client, setClient] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const clients = [...data.clients].filter((c) => String(c.Status || "active") !== "Archived").sort((a, b) => String(a.Title).localeCompare(String(b.Title)));
  const shown = sortNotes(filterNotes(index, scope, q, clientTitle));
  const create = async () => {
    setBusy(true); setError("");
    try {
      const now = new Date().toISOString(), m: NoteMeta = { id: newNoteId(), title: "", clientKey: client, created: now, updated: now, pages: 1 };
      await store.graph.put(`${noteItem(m.id)}:/content`, new TextEncoder().encode(serializeDoc(emptyDoc())), "application/json");
      await saveIndex([...index, m]);
      window.location.hash = `#/practice/notes/${m.id}`;
    } catch { setError("The note couldn't be created. Try again."); } finally { setBusy(false); }
  };
  const remove = async (n: NoteMeta) => {
    if (!window.confirm(`Delete "${noteTitle(n, clientTitle)}"? The handwriting will be removed.`)) return;
    try { await saveIndex(index.filter((x) => x.id !== n.id)); try { await store.graph.delete(noteItem(n.id)); } catch { /* the list no longer shows it */ } } catch { setError("The note couldn't be deleted. Try again."); }
  };
  return (
    <div className="page">
      <SectionTabs groups={PRACTICE_TABS} current="notes" label="Practice view" />
      <div className="page-head"><h1>Handwritten notes</h1></div>
      <p className="muted tip" style={{ margin: "0 0 12px" }}>Write with a pen on a tablet (or a finger or mouse). Pick a client to keep a note with their work, or leave it as a general note. Notes are saved to your OneDrive as you write.</p>
      <section className="card pad stack" style={{ gap: 10 }} aria-label="New note">
        <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
          <label className="row-wrap" style={{ gap: 6, alignItems: "center" }}><span>About</span>
            <select className="input" value={client} onChange={(e) => setClient(e.target.value)} aria-label="Who the note is about"><option value="">General note (no client)</option>{clients.map((c) => <option key={String(c.Key)} value={String(c.Key)}>{String(c.Title)}</option>)}</select></label>
          <button type="button" className="btn primary" onClick={() => void create()} disabled={busy}>{busy ? "Creating…" : "New note"}</button>
          {error && <span className="chip red" role="alert">{error}</span>}
        </div>
      </section>
      <div className="row-wrap hnd-filters" style={{ gap: 8, alignItems: "center", margin: "12px 0" }}>
        <div className="seg" role="group" aria-label="Show">{([["", "All"], ["general", "General"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)}>{l}</button>)}</div>
        <select className="input" aria-label="Notes about a client" value={scope !== "" && scope !== "general" ? scope : ""} onChange={(e) => setScope(e.target.value)}><option value="">Any client</option>{clients.filter((c) => index.some((n) => n.clientKey === c.Key)).map((c) => <option key={String(c.Key)} value={String(c.Key)}>{String(c.Title)}</option>)}</select>
        <input type="search" className="input" placeholder="Search notes" aria-label="Search notes" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "1 1 200px", maxWidth: 320 }} />
      </div>
      {shown.length === 0 ? <div className="card empty">{index.length ? "No notes match." : "No notes yet. Choose New note to start writing."}</div> : (
        <ul className="plain hnd-list">
          {shown.map((n) => (
            <li key={n.id} className="card pad hnd-card">
              <a className="hnd-card-main" href={`#/practice/notes/${n.id}`}>
                <strong>{noteTitle(n, clientTitle)}</strong>
                <span className="muted">{n.clientKey ? clientTitle(n.clientKey) || "Client" : "General"} · {n.pages} page{n.pages === 1 ? "" : "s"} · {n.updated ? `edited ${fmtDate(n.updated.slice(0, 10))}` : "new"}</span>
              </a>
              <button type="button" className="btn small" onClick={() => void remove(n)} aria-label={`Delete ${noteTitle(n, clientTitle)}`}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- one note: opens it, and saves as you write ---------- */

function NoteHost({ meta, clientTitle, saveIndex, latest }: { meta: NoteMeta; clientTitle: (k: string) => string; saveIndex: (n: NoteMeta[]) => Promise<void>; latest: { current: NoteMeta[] } }) {
  const { store } = useData();
  const [doc, setDoc] = useState<NoteDoc>();
  const [title, setTitle] = useState(meta.title);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState("");
  const pending = useRef<{ doc?: NoteDoc; title?: string }>({}), timer = useRef<number>(0), saving = useRef(false);

  useEffect(() => {
    let live = true;
    store.graph.download(noteItem(meta.id)).then((b) => live && setDoc(parseDoc(new TextDecoder().decode(b))), (e: { status?: number }) => { if (!live) return; if (e?.status === 404) setDoc(emptyDoc()); else setFailed("This note couldn't be opened. Try again."); });
    return () => { live = false; };
  }, [meta.id, store]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (saving.current) { timer.current = window.setTimeout(() => void flush(), 600); return; }
    const p = pending.current; pending.current = {};
    if (!p.doc && p.title === undefined) return;
    saving.current = true; setStatus("Saving…");
    try {
      if (p.doc) await store.graph.put(`${noteItem(meta.id)}:/content`, new TextEncoder().encode(serializeDoc(p.doc)), "application/json");
      const cur = latest.current.find((n) => n.id === meta.id) || meta;
      await saveIndex(latest.current.map((n) => (n.id === meta.id ? { ...cur, title: p.title ?? cur.title, pages: p.doc ? p.doc.pages.length : cur.pages, updated: new Date().toISOString() } : n)));
      setStatus("Saved");
    } catch { pending.current = { doc: pending.current.doc || p.doc, title: pending.current.title ?? p.title }; setStatus("Couldn't save. Trying again…"); timer.current = window.setTimeout(() => void flush(), 4000); } finally { saving.current = false; }
  }, [latest, meta, saveIndex, store]);
  const later = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 1500); setStatus("Unsaved changes"); };
  useEffect(() => () => { window.clearTimeout(timer.current); if (pending.current.doc || pending.current.title !== undefined) void flush(); }, [flush]);
  useEffect(() => { const bye = (e: BeforeUnloadEvent) => { if (pending.current.doc || pending.current.title !== undefined) { void flush(); e.preventDefault(); } }; window.addEventListener("beforeunload", bye); return () => window.removeEventListener("beforeunload", bye); }, [flush]);

  if (failed) return <div className="card empty" role="alert">{failed} <a href="#/practice/notes">Back to the notes</a></div>;
  if (!doc) return <div className="card empty" role="status">Opening the note…</div>;
  return (
    <HandwritingEditor doc={doc} title={title} status={status} subtitle={meta.clientKey ? clientTitle(meta.clientKey) || "Client" : "General note"}
      onDoc={(d) => { pending.current.doc = d; later(); }} onTitle={(t) => { setTitle(t); pending.current.title = t; later(); }}
      onClose={() => { void flush(); window.location.hash = "#/practice/notes"; }} />
  );
}
