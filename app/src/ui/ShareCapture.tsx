// What opens when you share something to XProFlow from your phone (Samsung Notes, Photos, Files, a browser): a preview, a
// suggested client and meeting, and three places it can go. The service worker (public/sw.js) holds what was shared on the phone
// until it is saved here; nothing is uploaded until you choose.
import { useEffect, useMemo, useState } from "react";
import { hasExtraScope } from "../lib/auth";
import { CAL_SCOPE, CalEvent, fetchEvents } from "../lib/calendar";
import { todayIso } from "../lib/domain";
import { INBOX_FOLDER, SharedMeta, Suggestion, readShared, sharedText, suggestFor, titleFrom, toNoteRow } from "../lib/meetingNotes";
import { Icon, go } from "./bits";
import { isDemo } from "./commsKit";
import { useData, useIndex } from "./data";
import { ClientMeetingPicker, Pick, useMeetingTarget } from "./MeetingNotes";
import { Incoming, buildNote } from "./meetingNotesKit";
import { useQuickAdd } from "./QuickAdd";

export const SHARE_CACHE = "xproflow-share";

/** Shares waiting on this device, newest first. */
export async function pendingShares(): Promise<SharedMeta[]> {
  if (typeof caches === "undefined") return [];
  try {
    const c = await caches.open(SHARE_CACHE);
    const metas = (await c.keys()).filter((r) => new URL(r.url).pathname.endsWith("/meta"));
    const out = await Promise.all(metas.map(async (r) => readShared(await (await c.match(r))?.json().catch(() => null))));
    return out.filter((x): x is SharedMeta => !!x).sort((a, b) => b.at.localeCompare(a.at));
  } catch { return []; }
}
async function loadShare(id: string): Promise<{ meta: SharedMeta; files: Incoming[] } | null> {
  if (typeof caches === "undefined") return null;
  const c = await caches.open(SHARE_CACHE);
  const meta = readShared(await (await c.match(`/share/${id}/meta`))?.json().catch(() => null));
  if (!meta) return null;
  const files: Incoming[] = [];
  for (let i = 0; i < meta.files.length; i++) {
    const r = await c.match(`/share/${id}/file/${i}`);
    if (r) files.push({ name: meta.files[i].name, type: meta.files[i].type, bytes: new Uint8Array(await r.arrayBuffer()) });
  }
  return { meta, files };
}
export async function dropShare(id: string): Promise<void> {
  if (typeof caches === "undefined") return;
  const c = await caches.open(SHARE_CACHE);
  for (const r of await c.keys()) if (new URL(r.url).pathname.startsWith(`/share/${id}/`)) await c.delete(r);
}

type Where = "meeting" | "inbox" | "task";

export function ShareCapture({ id }: { id: string }) {
  const { data, store, create, user } = useData();
  const idx = useIndex();
  const quick = useQuickAdd();
  const target = useMeetingTarget();
  const [loaded, setLoaded] = useState<{ meta: SharedMeta; files: Incoming[] } | null | undefined>(undefined);
  const [title, setTitle] = useState(""), [text, setText] = useState(""), [where, setWhere] = useState<Where>("meeting");
  const [pick, setPick] = useState<Pick>({ clientKey: "", meetingKey: "" }), [hint, setHint] = useState<Suggestion | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState<{ meetingKey?: string; inbox?: boolean } | null>(null);

  useEffect(() => {
    if (id === "failed") { setLoaded(null); return; }
    void loadShare(id).then((x) => {
      setLoaded(x);
      if (x) { setText(sharedText(x.meta)); setTitle(titleFrom(x.meta.title || x.meta.text, x.files[0]?.name)); }
    }).catch(() => setLoaded(null));
  }, [id]);

  // a suggestion from today's meetings and, when the calendar is connected, today's appointments
  useEffect(() => {
    let off = false;
    (async () => {
      let events: CalEvent[] = [];
      if (isDemo() || hasExtraScope(CAL_SCOPE)) { try { events = await fetchEvents(store.graph, todayIso(), todayIso()); } catch { /* no calendar: suggest from meetings only */ } }
      const s = suggestFor(new Date(), { meetings: data.meetings, clients: data.clients, events });
      if (off || !s) return;
      setHint(s);
      setPick((p) => (p.clientKey ? p : { clientKey: s.clientKey, meetingKey: s.meetingKey || "" }));
    })();
    return () => { off = true; };
  }, [data.meetings.length, data.clients.length]);

  const thumbs = useMemo(() => (loaded?.files || []).map((f) => ({ name: f.name, url: f.type.startsWith("image/") ? URL.createObjectURL(new Blob([f.bytes as unknown as BlobPart], { type: f.type })) : "" })), [loaded]);
  useEffect(() => () => thumbs.forEach((t) => t.url && URL.revokeObjectURL(t.url)), [thumbs]);

  if (loaded === undefined) return <div className="page"><p className="muted" role="status">Opening what you shared…</p></div>;
  if (!loaded) {
    return (
      <div className="page"><div className="card pad stack">
        <h1 style={{ margin: 0 }}>Nothing to save</h1>
        <p className="muted" style={{ margin: 0 }}>What was shared couldn't be read on this device, or it has already been saved. Try sharing it again, or add it in <a href="#/comms/notes">Notes inbox</a>.</p>
      </div></div>
    );
  }
  const { meta, files } = loaded;

  const save = async () => {
    setBusy(true); setError("");
    try {
      if (where === "task") {
        await dropShare(meta.id);
        quick.open({ title: title || "Shared note", notes: text, clientKey: pick.clientKey || undefined });
        go("/plan/inbox");
        return;
      }
      if (where === "inbox") {
        await create("MeetingNotes", toNoteRow(await buildNote(store, { files, text, title, folder: INBOX_FOLDER, source: "share", user: user || "", clientKey: pick.clientKey })));
        await dropShare(meta.id);
        setDone({ inbox: true });
        return;
      }
      if (!pick.clientKey) { setError("Choose the client."); return; }
      const t = await target(pick.clientKey, pick.meetingKey, meta.at);
      await create("MeetingNotes", toNoteRow(await buildNote(store, { files, text, title, folder: t.folder, source: "share", user: user || "", meetingKey: t.meetingKey, clientKey: pick.clientKey })));
      await dropShare(meta.id);
      setDone({ meetingKey: t.meetingKey });
    } catch { setError("It couldn't be saved. Check your connection: what you shared is still kept on this phone, so you can try again."); } finally { setBusy(false); }
  };

  if (done) {
    const client = idx.clientByKey.get(pick.clientKey);
    return (
      <div className="page"><div className="card pad stack share-done" role="status">
        <h1 style={{ margin: 0 }}><Icon name="check" size={20} /> Saved</h1>
        <p style={{ margin: 0 }}>{done.inbox ? "It's in the Notes inbox, ready to file later." : `It's on the meeting with ${client?.Title || "the client"}.`}</p>
        <div className="row-wrap">
          {done.meetingKey && <a className="btn primary" href={`#/comms/meetings/${encodeURIComponent(done.meetingKey)}`}>Open the meeting</a>}
          {done.inbox && <a className="btn primary" href="#/comms/notes">Open the inbox</a>}
          <a className="btn" href="#/home">Done</a>
        </div>
      </div></div>
    );
  }

  return (
    <div className="page share-page">
      <div className="page-head"><h1>Save what you shared</h1></div>
      <section className="card pad stack" aria-label="What was shared">
        <label>Title<input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        {files.length > 0 && (
          <ul className="share-files" aria-label="Files">
            {files.map((f, i) => (
              <li key={i}>
                {thumbs[i]?.url ? <img src={thumbs[i].url} alt={f.name} /> : <span className="share-file-icon" aria-hidden="true"><Icon name="file" size={22} /></span>}
                <span className="share-file-name">{f.name}</span>
              </li>
            ))}
          </ul>
        )}
        {meta.skipped.length > 0 && <p className="muted" style={{ margin: 0 }}>Not kept (too large, empty, or more than 10): {meta.skipped.join(", ")}</p>}
        <label>Text<textarea className="input" rows={files.length ? 3 : 6} value={text} placeholder={files.length ? "Add a few words (optional)" : ""} onChange={(e) => setText(e.target.value)} /></label>
      </section>

      <section className="card pad stack" aria-label="Where it goes">
        <div className="seg share-where" role="group" aria-label="Where it goes">
          <button type="button" aria-pressed={where === "meeting"} onClick={() => setWhere("meeting")}>Meeting</button>
          <button type="button" aria-pressed={where === "inbox"} onClick={() => setWhere("inbox")}>Inbox</button>
          <button type="button" aria-pressed={where === "task"} onClick={() => setWhere("task")}>Task</button>
        </div>
        {where === "meeting" && (
          <>
            {hint && <p className="share-hint" role="note"><Icon name="spark" size={14} /> {hint.why} Check it's right.</p>}
            <div className="share-pick"><ClientMeetingPicker value={pick} onChange={setPick} /></div>
          </>
        )}
        {where === "inbox" && <p className="muted" style={{ margin: 0 }}>It waits in Comms › Notes inbox until you choose the client and meeting.</p>}
        {where === "task" && <p className="muted" style={{ margin: 0 }}>{files.length ? "A task keeps the title and text only: the files aren't saved. Use a meeting or the inbox to keep them." : "Opens a new task with this title and text, for you to check and save."}</p>}
        {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
        <div className="row-wrap share-actions">
          <button type="button" className="btn primary" disabled={busy || (where === "meeting" && !pick.clientKey)} onClick={save}>
            {busy ? "Saving…" : where === "meeting" ? "Save to the meeting" : where === "inbox" ? "Save to the inbox" : "Make a task"}
          </button>
          <button type="button" className="linkbtn danger-link" disabled={busy} onClick={async () => { if (!window.confirm("Throw away what was shared? Nothing has been saved.")) return; await dropShare(meta.id); go("/home"); }}>Throw away</button>
        </div>
      </section>
    </div>
  );
}

/** A note on the inbox page when shares are still waiting on this device (for example, shared while offline). */
export function WaitingShares() {
  const [list, setList] = useState<SharedMeta[]>([]);
  useEffect(() => { void pendingShares().then(setList); }, []);
  if (!list.length) return null;
  return (
    <div className="alert" role="status">
      {list.length === 1 ? "Something you shared hasn't been saved yet." : `${list.length} things you shared haven't been saved yet.`}{" "}
      {list.map((m) => <a key={m.id} href={`#/comms/share/${m.id}`} style={{ marginRight: 8 }}>{titleFrom(m.title || m.text, m.files[0]?.name)}</a>)}
    </div>
  );
}
