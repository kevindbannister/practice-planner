// Record a meeting or call, then turn it into notes: what was talked about (as the agenda), what was agreed and the
// actions, for the person to check before anything is saved. The recording is cut into short pieces as it goes; each
// piece is written out (transcribed) while the meeting carries on, so the notes are ready soon after you stop. Given a
// `keep`, each piece is also saved as it grows (every few seconds) with its words beside it once written out, so leaving
// the page or losing the connection doesn't lose the meeting; the notes can be made from the saved recording later.
import { useEffect, useRef, useState } from "react";
import { AiApi, AiError, MeetingAction, MeetingRecap, RecapRequest } from "../lib/ai";
import { blobToBase64, clock, micProblem, pickRecordingType } from "../lib/voice";
import { MAX_MEETING_MS, MIN_SEGMENT_BYTES, SEGMENT_MS, checkRecap, joinTranscripts } from "../lib/meetingRecording";
import { Recording, SAVE_EVERY_MS, textName, totalSeconds } from "../lib/meetingAudio";
import { fmtDate } from "../lib/domain";
import { Icon } from "./bits";
import { MicIcon } from "./VoiceTools";

export type RecPhase =
  | { s: "idle" }
  | { s: "consent" }
  | { s: "asking" }
  | { s: "recording"; since: number; before: number }
  | { s: "paused"; before: number }
  | { s: "writing"; step: "transcribe" | "recap"; done: number; total: number }
  | { s: "review"; recap: MeetingRecap }
  | { s: "error"; message: string; retry: boolean; denied?: boolean };

/** Demo checks only: shorter pieces, so cutting a recording into pieces can be seen without waiting minutes. */
const saveEveryMs = () => (typeof window !== "undefined" && (window as unknown as { __ppRecDemo?: { saveMs?: number } }).__ppRecDemo?.saveMs) || SAVE_EVERY_MS;
const pieceMs = () => (typeof window !== "undefined" && (window as unknown as { __ppRecDemo?: { pieceMs?: number } }).__ppRecDemo?.pieceMs) || SEGMENT_MS;

type Piece = { blob: Blob | null; mime: string; text: string | null; failed: boolean };

/** Where a recording is saved as it's made (the meeting page gives one; without it nothing is kept). */
export type RecordingKeeper = {
  /** Before the first piece: make sure there's somewhere to save to. False stops the recording with a message. */
  begin(): Promise<boolean>;
  /** A piece's audio so far (open) or finished. */
  save(i: number, blob: Blob, mime: string, seconds: number, open: boolean): Promise<void>;
  /** A piece's words, once written out. */
  saveText(i: number, text: string): Promise<void>;
};
/** A saved piece, to make the notes from later. */
export type SavedPiece = { mime: string; text?: () => Promise<string>; audio: () => Promise<Blob> };

export function useMeetingRecorder(ai: AiApi, request: () => Omit<RecapRequest["meeting"], "transcript"> & Omit<RecapRequest, "meeting">, keeper?: () => RecordingKeeper | undefined) {
  const [phase, setPhase] = useState<RecPhase>({ s: "idle" });
  const ph = useRef(phase);
  ph.current = phase;
  const req = useRef(request);
  req.current = request;
  const keepRef = useRef(keeper);
  keepRef.current = keeper;
  const keep = () => keepRef.current?.();
  // saves go one at a time; a piece saved again while an earlier save is still going waits for it
  const saving = useRef<Promise<void>>(Promise.resolve());
  const [saveError, setSaveError] = useState("");
  const queueSave = (f: () => Promise<void>) => {
    saving.current = saving.current.then(f).then(() => { if (alive.current) setSaveError(""); }, () => { if (alive.current) setSaveError("The recording couldn't be saved just now. It's still being recorded here; saving will try again."); });
    return saving.current;
  };
  const alive = useRef(true);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<{ recorder: MediaRecorder; timer: number; keep: boolean; index: number; chunks: Blob[]; since: number; tick: number } | null>(null);
  const maxTimer = useRef(0);
  const pieces = useRef<Piece[]>([]);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const abort = useRef<AbortController>(new AbortController());
  const mime = useRef("");
  const elapsed = useRef(0); // recorded time before the current run

  const release = () => {
    window.clearTimeout(maxTimer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  const forget = () => {
    pieces.current = [];
    chain.current = Promise.resolve();
    elapsed.current = 0;
  };
  const go = (p: RecPhase) => { ph.current = p; if (alive.current) setPhase(p); };

  /** Write out one piece (in the background, one at a time). */
  const transcribe = (i: number) => {
    chain.current = chain.current.then(async () => {
      const p = pieces.current[i];
      if (!p || p.text !== null || !p.blob) return;
      try {
        const { text } = await ai.transcribe({ base64: await blobToBase64(p.blob), mime: p.mime }, abort.current.signal);
        p.text = text || ""; p.failed = false; p.blob = null; // the audio goes from memory as soon as its words are back
        const k = keep();
        if (k) void queueSave(() => k.saveText(i, p.text || ""));
      } catch {
        p.failed = true;
      }
      const w = ph.current;
      if (w.s === "writing" && w.step === "transcribe") go({ ...w, done: pieces.current.filter((x) => x.text !== null).length });
    });
  };

  /** Start recording a new piece on the open microphone; it's cut after a few minutes and the next one starts. */
  const startPiece = () => {
    const st = stream.current;
    if (!st) return;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(st, mime.current ? { mimeType: mime.current, audioBitsPerSecond: 32000 } : undefined);
    } catch {
      release();
      go({ s: "error", message: "This browser couldn't start recording. Try Chrome, Edge or Safari.", retry: false });
      return;
    }
    const chunks: Blob[] = [];
    const index = pieces.current.length;
    pieces.current.push({ blob: null, mime: "", text: null, failed: false }); // its place, filled when it stops
    const r = { recorder, timer: 0, keep: true, index, chunks, since: Date.now(), tick: 0 };
    rec.current = r;
    const typeOf = () => (recorder.mimeType || mime.current || "audio/webm").toLowerCase();
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      window.clearTimeout(r.timer);
      window.clearInterval(r.tick);
      if (rec.current === r) rec.current = null;
      if (!r.keep) return;
      const type = typeOf();
      const blob = new Blob(chunks, { type });
      const k = keep();
      if (k && blob.size) void queueSave(() => k.save(index, blob, type, Math.round((Date.now() - r.since) / 1000), false));
      if (!alive.current) return;
      const p = pieces.current[index];
      if (blob.size >= MIN_SEGMENT_BYTES) { p.blob = blob; p.mime = type; transcribe(index); }
      else { p.text = ""; p.mime = type; } // too short to hold any words
      if (ph.current.s === "recording") startPiece(); // the next piece carries straight on
    };
    recorder.start(1000);
    r.timer = window.setTimeout(() => { if (recorder.state !== "inactive") recorder.stop(); }, pieceMs());
    // the piece being recorded is saved again every few seconds, so little is lost if the page goes
    r.tick = window.setInterval(() => {
      const k = keep();
      if (!k || !r.keep || !chunks.length) return;
      const blob = new Blob(chunks, { type: typeOf() });
      void queueSave(() => k.save(index, blob, typeOf(), Math.round((Date.now() - r.since) / 1000), true));
    }, saveEveryMs());
  };

  const stopPiece = () => new Promise<void>((resolve) => {
    const r = rec.current;
    if (!r || r.recorder.state === "inactive") { resolve(); return; }
    const done = r.recorder.onstop;
    r.recorder.onstop = (e) => { (done as ((ev: Event) => void) | null)?.(e); resolve(); };
    r.recorder.stop();
  });

  async function start() {
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia || typeof MediaRecorder === "undefined") {
      go({ s: "error", message: "This browser can't record audio here. Use an up-to-date Chrome, Edge or Safari, on the app's https address.", retry: false });
      return;
    }
    forget();
    abort.current = new AbortController();
    go({ s: "asking" });
    try {
      stream.current = await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const p = micProblem(e);
      go({ s: "error", message: p.message, denied: p.denied, retry: false });
      return;
    }
    if (!alive.current || ph.current.s !== "asking") { release(); return; }
    const k = keep();
    if (k) {
      let ok = false;
      try { ok = await k.begin(); } catch { ok = false; }
      if (!alive.current || ph.current.s !== "asking") { release(); return; }
      if (!ok) { release(); go({ s: "error", message: "The meeting couldn't be saved, so there's nowhere to keep the recording. Check your connection and try again.", retry: false }); return; }
    }
    mime.current = pickRecordingType((t) => MediaRecorder.isTypeSupported(t)) || "";
    go({ s: "recording", since: Date.now(), before: 0 });
    startPiece();
    if ((ph.current as RecPhase).s !== "recording") return;
    maxTimer.current = window.setTimeout(() => void finish(), MAX_MEETING_MS);
  }

  async function pause() {
    const p = ph.current;
    if (p.s !== "recording") return;
    const before = p.before + (Date.now() - p.since);
    elapsed.current = before;
    window.clearTimeout(maxTimer.current);
    go({ s: "paused", before });
    await stopPiece();
  }

  function resume() {
    const p = ph.current;
    if (p.s !== "paused" || !stream.current) return;
    go({ s: "recording", since: Date.now(), before: p.before });
    startPiece();
    maxTimer.current = window.setTimeout(() => void finish(), Math.max(1000, MAX_MEETING_MS - p.before));
  }

  /** Stop, write out what's left, then make the notes. */
  async function finish() {
    const p = ph.current;
    if (p.s !== "recording" && p.s !== "paused" && p.s !== "error") return;
    go({ s: "writing", step: "transcribe", done: pieces.current.filter((x) => x.text !== null).length, total: pieces.current.length });
    await stopPiece();
    release();
    if (!alive.current) return;
    // anything that failed gets one more go
    pieces.current.forEach((x, i) => { if (x.failed && x.text === null) transcribe(i); });
    go({ s: "writing", step: "transcribe", done: pieces.current.filter((x) => x.text !== null).length, total: pieces.current.length });
    await chain.current;
    await saving.current.catch(() => undefined);
    await makeNotes();
  }

  /** The pieces' words are all back: make the notes from them. */
  async function makeNotes() {
    if (!alive.current || ph.current.s !== "writing") return;
    if (pieces.current.some((x) => x.text === null)) {
      go({ s: "error", message: "Part of the recording couldn't be written out. Check your connection and try again; nothing has been lost.", retry: true });
      return;
    }
    const transcript = joinTranscripts(pieces.current.map((x) => x.text));
    if (!transcript.trim()) {
      forget();
      go({ s: "error", message: "Nothing was heard in the recording. Check the right microphone is chosen, and that it isn't muted.", retry: false });
      return;
    }
    go({ s: "writing", step: "recap", done: pieces.current.length, total: pieces.current.length });
    try {
      const { agenda, title, when, kind, attendees, ...rest } = req.current();
      const answer = await ai.recapMeeting({ meeting: { title, when, kind, attendees, agenda, transcript }, ...rest }, abort.current.signal);
      if (!alive.current || ph.current.s !== "writing") return;
      const recap = checkRecap(answer);
      if (!recap) { go({ s: "error", message: "The AI's notes couldn't be read. Try again.", retry: true }); return; }
      go({ s: "review", recap });
    } catch (e) {
      if (!alive.current || abort.current.signal.aborted) return;
      go({ s: "error", message: e instanceof AiError ? e.message : "The notes couldn't be made. Try again.", retry: true });
    }
  }

  /** Make the notes from a recording saved earlier (the page was left, or the notes were never made). */
  async function remake(saved: SavedPiece[]) {
    if (ph.current.s !== "idle" && ph.current.s !== "error") return;
    forget();
    abort.current = new AbortController();
    pieces.current = saved.map((x) => ({ blob: null, mime: x.mime, text: null, failed: false }));
    const done = () => pieces.current.filter((x) => x.text !== null).length;
    go({ s: "writing", step: "transcribe", done: 0, total: saved.length });
    for (let i = 0; i < saved.length; i++) {
      const p = pieces.current[i];
      if (saved[i].text) { try { p.text = await saved[i].text!(); } catch { p.text = null; } }
      if (p.text === null) {
        try { p.blob = await saved[i].audio(); } catch { p.failed = true; continue; }
        if (p.blob.size < MIN_SEGMENT_BYTES) { p.text = ""; p.blob = null; } else transcribe(i);
      }
      if (!alive.current) return;
      go({ s: "writing", step: "transcribe", done: done(), total: saved.length });
    }
    await chain.current;
    await saving.current.catch(() => undefined);
    await makeNotes();
  }

  /** Stop and throw everything away. */
  function discard() {
    const r = rec.current;
    if (r) { r.keep = false; try { if (r.recorder.state !== "inactive") r.recorder.stop(); } catch { /* already stopped */ } }
    rec.current = null;
    release();
    abort.current.abort();
    forget();
    go({ s: "idle" });
  }

  // leaving the page stops the microphone and drops the recording
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const r = rec.current;
      // leaving mid-recording: the piece is finished and saved (when there's a keeper); nothing more is written out here
      if (r) { r.keep = !!keep(); try { if (r.recorder.state !== "inactive") r.recorder.stop(); } catch { /* already stopped */ } }
      release();
      abort.current.abort();
      forget();
    };
  }, []);
  // closing the tab while recording asks first
  const live = phase.s === "recording" || phase.s === "paused" || phase.s === "writing";
  useEffect(() => {
    if (!live) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [live]);

  return {
    phase, live, start, pause, resume, finish, discard, remake, saveError,
    ask: () => go({ s: "consent" }),
    /** Done with the notes (saved or thrown away): forget the words too. */
    close: () => { forget(); go({ s: "idle" }); },
    retry: () => void finish(),
  };
}

export type MeetingRecorderApi = ReturnType<typeof useMeetingRecorder>;

/** The recording bar: start (after everyone agrees), pause, stop and make notes. */
/** onThrowAway: Discard while recording also deletes what's been saved so far. Cancelling or closing after a problem keeps the saved recording. */
export function RecorderBar({ rec, blocked, kindName, onThrowAway }: { rec: MeetingRecorderApi; blocked?: string; kindName: string; onThrowAway?: () => void }) {
  const p = rec.phase;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (p.s !== "recording") return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [p.s]);

  if (p.s === "review") return null;
  if (p.s === "idle") {
    return (
      <section className="mr-bar mr-idle" aria-label="Record">
        <span className="mr-dot" aria-hidden="true"><MicIcon size={17} /></span>
        <div className="mr-text">
          <strong>Record the {kindName}</strong>
          <span>It's saved to the practice's SharePoint as you go, written out and turned into notes, agreed points and actions for you to check. The audio and transcript are deleted after 90 days.</span>
        </div>
        <button type="button" className="btn" disabled={!!blocked} title={blocked} onClick={rec.ask}><MicIcon size={15} />Record</button>
      </section>
    );
  }
  if (p.s === "consent") {
    return (
      <section className="mr-bar mr-idle" aria-label="Record" role="group">
        <span className="mr-dot" aria-hidden="true"><MicIcon size={17} /></span>
        <div className="mr-text">
          <strong>Has everyone agreed to be recorded?</strong>
          <span>Ask first. The recording is saved in the practice's SharePoint for 90 days and sent to OpenAI to be written out.</span>
        </div>
        <div className="row-wrap" style={{ gap: 6 }}>
          <button type="button" className="btn primary" onClick={() => void rec.start()}>Everyone agreed, start</button>
          <button type="button" className="btn" onClick={rec.discard}>Cancel</button>
        </div>
      </section>
    );
  }
  if (p.s === "asking") {
    return <section className="mr-bar mr-idle" aria-label="Record"><span className="mr-dot" aria-hidden="true"><MicIcon size={17} /></span><div className="mr-text" role="status"><strong>Waiting for the microphone…</strong><span>Allow the microphone if the browser asks.</span></div><button type="button" className="btn" onClick={rec.discard}>Cancel</button></section>;
  }
  if (p.s === "recording" || p.s === "paused") {
    const ms = p.s === "recording" ? p.before + (now - p.since) : p.before;
    return (
      <section className={`mr-bar mr-live${p.s === "paused" ? " paused" : ""}`} aria-label="Recording">
        <span className="mr-dot" aria-hidden="true"><MicIcon size={17} /></span>
        <div className="mr-text" role="status">
          <strong>{p.s === "paused" ? "Paused" : "Recording"} · {clock(ms)}</strong>
          <span>Everyone agreed to be recorded · stops on its own after an hour</span>
        </div>
        {p.s === "recording" && <span className="mr-wave" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} />)}</span>}
        <div className="row-wrap" style={{ gap: 6 }}>
          {p.s === "recording"
            ? <button type="button" className="btn" onClick={() => void rec.pause()}>Pause</button>
            : <button type="button" className="btn" onClick={rec.resume}>Resume</button>}
          <button type="button" className="btn mr-stop" onClick={() => void rec.finish()}>Stop and make notes</button>
          <button type="button" className="linkbtn" onClick={() => { if (window.confirm(onThrowAway ? "Stop recording and delete it? What's been saved so far is deleted too." : "Stop recording and throw it away?")) (onThrowAway || rec.discard)(); }}>Discard</button>
        </div>
      </section>
    );
  }
  if (p.s === "writing") {
    return (
      <section className="mr-bar mr-idle" aria-label="Making notes">
        <span className="mr-dot" aria-hidden="true"><Icon name="spark" size={17} /></span>
        <div className="mr-text" role="status">
          <strong>{p.step === "transcribe" ? "Writing out the recording…" : "Making the notes…"}</strong>
          <span>{p.step === "transcribe" ? (p.total > 1 ? `${p.done} of ${p.total} parts done` : "This takes a few seconds.") : "Sorting it into topics, what was agreed and actions."}</span>
        </div>
        <button type="button" className="linkbtn" onClick={rec.discard}>Cancel</button>
      </section>
    );
  }
  return (
    <section className="mr-bar mr-error" aria-label="Record">
      <span className="mr-dot" aria-hidden="true"><Icon name="alert" size={17} /></span>
      <div className="mr-text" role="alert"><strong>{p.denied ? "The microphone isn't allowed" : "That didn't work"}</strong><span>{p.message}{p.retry && onThrowAway ? " The recording is saved, so you can make the notes from it later." : ""}</span></div>
      <div className="row-wrap" style={{ gap: 6 }}>
        {p.retry && <button type="button" className="btn primary" onClick={rec.retry}>Try again</button>}
        <button type="button" className="btn" onClick={rec.discard}>{p.retry && !onThrowAway ? "Throw it away" : "Close"}</button>
      </div>
    </section>
  );
}

/** The notes from a recording, to check and change before anything is saved. */
export function RecapReview({ recap, busy, onSave, onDiscard }: {
  recap: MeetingRecap; busy: boolean;
  onSave: (r: MeetingRecap, ticked: number[]) => void; onDiscard: () => void;
}) {
  const [r, setR] = useState<MeetingRecap>(recap);
  const [ticked, setTicked] = useState<number[]>(() => recap.actions.map((_, i) => i));
  const setTopic = (i: number, patch: Partial<{ item: string; notes: string }>) => setR((x) => ({ ...x, topics: x.topics.map((t, j) => (j === i ? { ...t, ...patch } : t)) }));
  const setAction = (i: number, patch: Partial<MeetingAction>) => setR((x) => ({ ...x, actions: x.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) }));
  const dropAction = (i: number) => { setR((x) => ({ ...x, actions: x.actions.filter((_, j) => j !== i) })); setTicked((t) => t.filter((k) => k !== i).map((k) => (k > i ? k - 1 : k))); };
  const n = ticked.filter((i) => r.actions[i]?.text.trim()).length;
  return (
    <section className="card pad stack mr-review" aria-labelledby="mr-h">
      <div className="mr-review-head">
        <h2 id="mr-h" className="composer-h">Notes from your recording</h2>
        <p className="mr-draft"><Icon name="spark" size={15} /><span><b>A draft from your recording.</b> Read it through and change anything that's wrong. Nothing is saved, and no tasks are made, until you press Save.</span></p>
      </div>
      <div className="stack" style={{ gap: 4 }}>
        <span className="field-label">What you talked about</span>
        <ol className="mr-topics">
          {r.topics.map((t, i) => (
            <li key={i}>
              <span className="agenda-no" aria-hidden="true">{i + 1}</span>
              <div className="stack" style={{ gap: 4 }}>
                <input className="input mr-quiet mr-topic" value={t.item} aria-label={`Topic ${i + 1}`} onChange={(e) => setTopic(i, { item: e.target.value })} />
                <textarea className="input mr-quiet" rows={Math.min(8, Math.max(2, t.notes.split("\n").length))} value={t.notes} aria-label={`Notes on ${t.item || `topic ${i + 1}`}`} onChange={(e) => setTopic(i, { notes: e.target.value })} />
              </div>
              <button type="button" className="iconbtn small" aria-label={`Leave out ${t.item || "this topic"}`} onClick={() => setR((x) => ({ ...x, topics: x.topics.filter((_, j) => j !== i) }))}><Icon name="close" size={14} /></button>
            </li>
          ))}
        </ol>
        {!r.topics.length && <p className="muted" style={{ margin: 0 }}>No topics were picked out.</p>}
      </div>
      <label>
        In short
        <textarea className="input" rows={3} value={r.summary} aria-label="Recorded summary" onChange={(e) => setR((x) => ({ ...x, summary: e.target.value }))} />
      </label>
      {r.decisions.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="field-label">Agreed</span>
          {r.decisions.map((d, i) => (
            <div key={i} className="row-wrap" style={{ gap: 6, flexWrap: "nowrap" }}>
              <input className="input" value={d} aria-label={`Agreed ${i + 1}`} onChange={(e) => setR((x) => ({ ...x, decisions: x.decisions.map((y, j) => (j === i ? e.target.value : y)) }))} />
              <button type="button" className="iconbtn small" aria-label="Leave out" onClick={() => setR((x) => ({ ...x, decisions: x.decisions.filter((_, j) => j !== i) }))}><Icon name="close" size={14} /></button>
            </div>
          ))}
        </div>
      )}
      <div className="stack" style={{ gap: 6 }}>
        <span className="field-label">Actions we heard <span className="muted" style={{ fontWeight: 400 }}>· tick the ones to make into tasks</span></span>
        {r.actions.map((a, i) => (
          <div key={i} className="mr-action">
            <input type="checkbox" checked={ticked.includes(i)} aria-label={`Make a task: ${a.text}`} onChange={(e) => setTicked((t) => (e.target.checked ? [...t, i] : t.filter((k) => k !== i)))} />
            <input className="input" value={a.text} aria-label={`Heard action ${i + 1}`} onChange={(e) => setAction(i, { text: e.target.value })} />
            <input className="input action-who" list="who-list" value={/^me$/i.test(a.who) ? "Me" : /^client$/i.test(a.who) ? "Client" : a.who} aria-label={`Who does ${a.text}`} onChange={(e) => setAction(i, { who: e.target.value })} />
            <input className="input action-due" type="date" value={a.due} aria-label={`When ${a.text} is due`} onChange={(e) => setAction(i, { due: e.target.value })} />
            <button type="button" className="iconbtn small" aria-label={`Leave out ${a.text}`} onClick={() => dropAction(i)}><Icon name="close" size={14} /></button>
          </div>
        ))}
        {!r.actions.length && <p className="muted" style={{ margin: 0 }}>No actions were heard.</p>}
      </div>
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <button type="button" className="linkbtn danger-link" disabled={busy} onClick={() => { if (window.confirm("Throw these notes away? The recording is already gone.")) onDiscard(); }}>Throw away</button>
        <button type="button" className="btn primary" disabled={busy} onClick={() => onSave(r, ticked.filter((i) => r.actions[i]?.text.trim()))}>
          {busy ? "Saving…" : n ? `Save notes and ${n} task${n === 1 ? "" : "s"}` : "Save notes"}
        </button>
      </div>
    </section>
  );
}

/** A recording kept in SharePoint: play it, read what was written out, make the notes from it, or delete it now. */
export function SavedRecording({ r, busy, canNotes, load, onNotes, onDelete }: {
  r: Recording; busy: boolean; canNotes: boolean;
  load: (name: string) => Promise<ArrayBuffer | Uint8Array>;
  onNotes: () => void; onDelete: () => void;
}) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [text, setText] = useState<string | undefined>();
  const [problem, setProblem] = useState("");
  useEffect(() => () => { Object.values(urls).forEach((u) => URL.revokeObjectURL(u)); }, [urls]);

  if (r.deleted) {
    return (
      <section className="mr-bar mr-idle mr-saved" aria-label="Saved recording">
        <div className="mr-text"><strong>Recording deleted</strong><span>The audio and transcript were deleted on {fmtDate(r.deleted)}. The notes stay.</span></div>
      </section>
    );
  }
  if (!r.parts.length) return null;
  const play = async (name: string, mime: string) => {
    setProblem("");
    try {
      const b = await load(name);
      setUrls((u) => ({ ...u, [name]: URL.createObjectURL(new Blob([b as BlobPart], { type: mime || "audio/webm" })) }));
    } catch { setProblem("Couldn't open that part of the recording. Try again."); }
  };
  const showText = async () => {
    if (text !== undefined) { setText(undefined); return; }
    setProblem("");
    try {
      const bits: string[] = [];
      for (const p of r.parts) if (p.text) bits.push(new TextDecoder().decode(await load(textName(p.name))));
      setText(bits.join("\n\n").trim());
    } catch { setProblem("Couldn't open the transcript. Try again."); }
  };
  const written = r.parts.filter((p) => p.text).length;
  const open = r.parts.some((p) => p.open);
  return (
    <section className="mr-bar mr-idle mr-saved" aria-label="Saved recording">
      <span className="mr-dot" aria-hidden="true"><MicIcon size={17} /></span>
      <div className="mr-text">
        <strong>Recording saved{open ? " (stopped early)" : ""} · {clock(totalSeconds(r) * 1000)}</strong>
        <span>{r.parts.length} part{r.parts.length === 1 ? "" : "s"}{written ? `, ${written === r.parts.length ? "all" : written} written out` : ", not written out yet"}. Kept in SharePoint until {fmtDate(r.deleteOn)}, then deleted.{r.notes ? " Notes were made from it." : ""}</span>
        <ul className="mr-parts">
          {r.parts.map((p) => (
            <li key={p.name}>
              {urls[p.name]
                ? <audio controls src={urls[p.name]} aria-label={`${p.name} audio`} />
                : <button type="button" className="btn sm" onClick={() => void play(p.name, p.mime)}>Play {p.name.replace(/\.[a-z0-9]+$/i, "").toLowerCase()}</button>}
              <span className="muted"> {clock((p.seconds || 0) * 1000)}</span>
            </li>
          ))}
        </ul>
        {text !== undefined && <pre className="mr-transcript" aria-label="Transcript">{text || "Nothing has been written out yet."}</pre>}
        {problem && <span className="warn-text" role="alert">{problem}</span>}
      </div>
      <div className="row-wrap" style={{ gap: 6 }}>
        <button type="button" className="btn primary" disabled={busy || !canNotes} title={!canNotes ? "Choose the client first" : undefined} onClick={onNotes}>Make notes from the recording</button>
        {written > 0 && <button type="button" className="btn" onClick={() => void showText()}>{text === undefined ? "Show the transcript" : "Hide the transcript"}</button>}
        <button type="button" className="btn" disabled={busy} onClick={onDelete}>Delete the recording now</button>
      </div>
    </section>
  );
}
