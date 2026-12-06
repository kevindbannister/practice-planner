// The microphone in the letter and email composer: record in the browser, transcribe on the server, then either tidy
// the dictation or write a draft. The recording and transcript stay in memory here and are dropped when the answer is
// used, cancelled or the composer closes; the microphone is released as soon as recording stops.
import { useEffect, useRef, useState } from "react";
import { AiApi, AiError, VoiceAnswer, VoiceMode, VoiceRequest } from "../lib/ai";
import { MAX_RECORDING_BYTES, MAX_RECORDING_MS, VoiceJob, blobToBase64, clock, micProblem, pickRecordingType } from "../lib/voice";

type Phase =
  | { s: "idle" }
  | { s: "asking"; mode: VoiceMode }
  | { s: "recording"; mode: VoiceMode; since: number }
  | { s: "transcribing"; mode: VoiceMode }
  | { s: "writing"; mode: VoiceMode }
  | { s: "error"; mode: VoiceMode; message: string; denied?: boolean; retry?: boolean };

type Extras = Omit<VoiceRequest, "mode" | "kind" | "transcript">;

export function useVoice(ai: AiApi, handlers: { request: (job: VoiceJob) => Extras; onAnswer: (job: VoiceJob, answer: VoiceAnswer) => void }) {
  const [phase, setPhase] = useState<Phase>({ s: "idle" });
  const h = useRef(handlers);
  h.current = handlers;
  const alive = useRef(true);
  const job = useRef<VoiceJob | null>(null);
  const rec = useRef<{ recorder: MediaRecorder; stream: MediaStream; chunks: Blob[]; timer: number; cancelled: boolean } | null>(null);
  const audio = useRef<{ blob: Blob; mime: string } | null>(null); // kept only so "Try again" needn't re-record
  const said = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const release = () => {
    const r = rec.current;
    if (!r) return;
    window.clearTimeout(r.timer);
    r.stream.getTracks().forEach((t) => t.stop());
    rec.current = null;
  };
  const forget = () => {
    job.current = null;
    audio.current = null;
    said.current = null;
  };

  // the composer closing (or moving to another client) stops everything and drops what was recorded
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (rec.current) {
        rec.current.cancelled = true;
        try { rec.current.recorder.stop(); } catch { /* already stopped */ }
      }
      release();
      abort.current?.abort();
      forget();
    };
  }, []);

  async function process(j: VoiceJob) {
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      if (said.current === null) {
        const a = audio.current;
        if (!a) return;
        if (a.blob.size > MAX_RECORDING_BYTES) throw new AiError("too-long", "That recording is too long. Keep it under five minutes.");
        setPhase({ s: "transcribing", mode: j.mode });
        const { text } = await ai.transcribe({ base64: await blobToBase64(a.blob), mime: a.mime }, ctl.signal);
        if (ctl.signal.aborted || !alive.current || job.current !== j) return;
        said.current = text;
        audio.current = null;
      }
      setPhase({ s: "writing", mode: j.mode });
      const answer = await ai.voice({ mode: j.mode, kind: j.kind, transcript: said.current, ...h.current.request(j) }, ctl.signal);
      if (ctl.signal.aborted || !alive.current || job.current !== j) return;
      forget();
      setPhase({ s: "idle" });
      h.current.onAnswer(j, answer);
    } catch (e) {
      if (ctl.signal.aborted || !alive.current || job.current !== j) return;
      const message = e instanceof AiError ? e.message : "Something went wrong. Try again.";
      const retry = !!(audio.current || said.current) && !(e instanceof AiError && ["too-long", "bad-audio", "too-short", "no-client"].includes(e.code));
      setPhase({ s: "error", mode: j.mode, message, retry });
    } finally {
      if (abort.current === ctl) abort.current = null;
    }
  }

  async function start(j: VoiceJob) {
    if (phase.s !== "idle" && phase.s !== "error") return;
    forget();
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia || typeof MediaRecorder === "undefined") {
      setPhase({ s: "error", mode: j.mode, message: "This browser can't record audio here. Use an up-to-date Chrome, Edge or Safari, on the app's https address." });
      return;
    }
    job.current = j;
    setPhase({ s: "asking", mode: j.mode });
    let stream: MediaStream;
    try {
      stream = await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      if (job.current !== j || !alive.current) return;
      const p = micProblem(e);
      job.current = null;
      setPhase({ s: "error", mode: j.mode, message: p.message, denied: p.denied });
      return;
    }
    if (job.current !== j || !alive.current) {
      stream.getTracks().forEach((t) => t.stop()); // cancelled while the browser was asking
      return;
    }
    const type = pickRecordingType((t) => MediaRecorder.isTypeSupported(t));
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      job.current = null;
      setPhase({ s: "error", mode: j.mode, message: "This browser couldn't start recording. Try Chrome, Edge or Safari." });
      return;
    }
    const r = { recorder, stream, chunks: [] as Blob[], timer: 0, cancelled: false };
    rec.current = r;
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) r.chunks.push(e.data); };
    recorder.onstop = () => {
      if (rec.current === r) release();
      else r.stream.getTracks().forEach((t) => t.stop());
      if (r.cancelled || !alive.current || job.current !== j) return;
      const mime = (recorder.mimeType || type || "audio/webm").toLowerCase();
      audio.current = { blob: new Blob(r.chunks, { type: mime }), mime };
      r.chunks = [];
      void process(j);
    };
    recorder.start(1000);
    r.timer = window.setTimeout(() => stop(), MAX_RECORDING_MS);
    setPhase({ s: "recording", mode: j.mode, since: Date.now() });
  }

  function stop() {
    const r = rec.current;
    if (r && r.recorder.state !== "inactive") r.recorder.stop();
  }

  /** Stop listening or processing and leave the draft exactly as it is. */
  function cancel() {
    const r = rec.current;
    if (r) {
      r.cancelled = true;
      try { if (r.recorder.state !== "inactive") r.recorder.stop(); } catch { /* already stopped */ }
      release();
    }
    abort.current?.abort();
    forget();
    setPhase({ s: "idle" });
  }

  function retry() {
    const j = job.current;
    if (j && (audio.current || said.current !== null)) void process(j);
  }

  return { phase, start, stop, cancel, retry, busy: phase.s !== "idle" && phase.s !== "error" };
}

export const MicIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);

const MODE_NAME: Record<VoiceMode, string> = { dictate: "Dictate", draft: "Draft from voice" };

/** The two microphone buttons that sit with the editor's other tools. */
export function VoiceButtons({ voice, onStart, blocked, draftBlocked }: {
  voice: ReturnType<typeof useVoice>; onStart: (mode: VoiceMode) => void; blocked?: string; draftBlocked?: string;
}) {
  const p = voice.phase;
  const on = (m: VoiceMode) => (p.s === "recording" || p.s === "asking") && p.mode === m;
  const btn = (m: VoiceMode, title: string, why?: string) => (
    <button type="button" className={`btn small voice-btn${on(m) ? " on" : ""}`} aria-pressed={on(m)} disabled={!!why || (voice.busy && !on(m))}
      title={why || title} onClick={() => (on(m) ? voice.stop() : onStart(m))}>
      <MicIcon size={14} />{on(m) ? "Stop" : MODE_NAME[m]}
    </button>
  );
  return (
    <span className="row-wrap voice-tools" style={{ gap: 4 }} role="group" aria-label="Voice">
      {btn("dictate", "Speak and it's typed in where your cursor is (or over what you've selected), tidied up", blocked)}
      {btn("draft", "Say what you want written, and get a draft to check", blocked || draftBlocked)}
    </span>
  );
}

/** What the microphone is doing, with Stop, Cancel and Try again. */
export function VoiceStatus({ voice }: { voice: ReturnType<typeof useVoice> }) {
  const p = voice.phase;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (p.s !== "recording") return;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [p.s]);
  if (p.s === "idle") return null;
  const what = MODE_NAME[p.mode];
  if (p.s === "error") {
    return (
      <div className="voice-status error" role="alert">
        <span><strong>{what}:</strong> {p.message}{p.denied ? "" : " Your draft hasn't been changed."}</span>
        <span className="row-wrap" style={{ gap: 6 }}>
          {p.retry && <button type="button" className="btn small primary" onClick={voice.retry}>Try again</button>}
          <button type="button" className="btn small" onClick={voice.cancel}>{p.retry ? "Discard recording" : "Close"}</button>
        </span>
      </div>
    );
  }
  const label = p.s === "asking" ? "Waiting for the microphone… (allow it if the browser asks)"
    : p.s === "recording" ? `Listening ${clock(now - p.since)}${p.mode === "draft" ? ": say what to write" : ""}`
    : p.s === "transcribing" ? "Transcribing…" : p.mode === "draft" ? "Writing the draft…" : "Tidying the text…";
  return (
    <div className="voice-status" role="status" aria-live="polite">
      <span className="row-wrap" style={{ gap: 8 }}>
        {p.s === "recording" ? <span className="voice-dot" aria-hidden="true" /> : <span className="voice-spin" aria-hidden="true" />}
        <span><strong>{what}:</strong> {label}</span>
      </span>
      <span className="row-wrap" style={{ gap: 6 }}>
        {p.s === "recording" && <button type="button" className="btn small primary" onClick={voice.stop}>Stop</button>}
        <button type="button" className="btn small" onClick={voice.cancel}>Cancel</button>
      </span>
    </div>
  );
}
