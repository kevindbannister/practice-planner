// Voice in the letter and email composer: the pieces that don't touch the browser's microphone, so they can be tested.
// The recording, the transcript and the AI's answer live only in memory; text reaches the draft only through the editor.

import type { AiKind, VoiceAnswer, VoiceMode } from "./ai";

/** Recording formats to try, best first: Chrome/Edge/Firefox record WebM or Ogg Opus; Safari records MP4 (AAC). All are accepted for transcription. */
export const RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/mpeg"];
export const MAX_RECORDING_MS = 5 * 60 * 1000;
export const MAX_RECORDING_BYTES = 10 * 1024 * 1024;

export function pickRecordingType(supported: (t: string) => boolean): string | null {
  return RECORDING_TYPES.find((t) => { try { return supported(t); } catch { return false; } }) ?? null;
}

/** What a recording was started for, so a late answer can be checked against what's on screen when it arrives. */
export type VoiceJob = {
  id: number; mode: VoiceMode; kind: AiKind; draftKey: string; clientKey: string;
  /** the body when recording started, and the cursor or selection in it */
  bodyAtStart: string; start: number; end: number;
};

/** Why an answer can't be used any more, or null if it still belongs to the draft on screen. */
export function staleReason(job: VoiceJob, now: { draftKey: string; clientKey: string; kind: AiKind }): string | null {
  if (now.draftKey !== job.draftKey) return "You moved to another letter or email while it was processing, so nothing was added.";
  if (now.clientKey !== job.clientKey) return "The client changed while it was processing, so nothing was added. The recipient is as you left it.";
  if (now.kind !== job.kind) return "It was switched between letter and email while processing, so nothing was added.";
  return null;
}

/**
 * Where dictated text goes: over the selection, or at the cursor, as it was when recording started. If the text was
 * edited while it was being processed, those positions may no longer be right, so it goes at the end instead.
 */
export function dictationRange(job: VoiceJob, bodyNow: string): { start: number; end: number; moved: boolean } {
  if (bodyNow === job.bodyAtStart) return { start: job.start, end: job.end, moved: false };
  return { start: bodyNow.length, end: bodyNow.length, moved: true };
}

/** The text to put in, with a space or paragraph break so it doesn't run into the words either side. */
export function spaced(body: string, start: number, end: number, text: string): string {
  const before = body.slice(0, start);
  const after = body.slice(end);
  let t = text.trim();
  if (!t) return "";
  const multi = /\n\s*\n/.test(t);
  if (before && !/\s$/.test(before)) t = (multi ? "\n\n" : " ") + t;
  else if (before && multi && !/\n\s*\n$/.test(before) && /\n$/.test(before)) t = `\n${t}`;
  if (after && !/^\s/.test(after)) t += multi ? "\n\n" : " ";
  return t;
}

/** The answer checked before it goes anywhere near the editor. */
export function checkAnswer(mode: VoiceMode, kind: AiKind, a: VoiceAnswer | null | undefined):
  | { ok: true; text: string } | { ok: true; subject: string; body: string; review: string[]; mismatch?: string } | { ok: false } {
  if (!a || typeof a !== "object") return { ok: false };
  if (mode === "dictate") {
    const text = typeof a.text === "string" ? a.text.trim() : "";
    return text ? { ok: true, text: text.slice(0, 20000) } : { ok: false };
  }
  const body = typeof a.body === "string" ? a.body.trim() : "";
  const subject = typeof a.subject === "string" ? a.subject.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!body || (kind === "email" && !subject)) return { ok: false };
  const review = Array.isArray(a.review) ? a.review.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, 6) : [];
  return { ok: true, subject, body: body.slice(0, 20000), review, ...(typeof a.mismatch === "string" && a.mismatch ? { mismatch: a.mismatch } : {}) };
}

/** Plain words for what went wrong with the microphone. */
export function micProblem(e: unknown): { message: string; denied: boolean } {
  const name = e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError")
    return { denied: true, message: "The browser isn't allowing the microphone. Click the lock or microphone icon in the address bar, allow the microphone for this site, then try again. On a Mac, also check System Settings › Privacy & Security › Microphone." };
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError")
    return { denied: false, message: "No microphone was found. Plug one in or choose one in your computer's sound settings, then try again." };
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError")
    return { denied: false, message: "The microphone is being used by another app, or couldn't start. Close the other app and try again." };
  return { denied: false, message: "The microphone couldn't be started. Try again." };
}

export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A Blob as base64 (without the data: prefix). */
export function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}
