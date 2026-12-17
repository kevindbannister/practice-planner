// Meeting recordings kept in the practice's SharePoint document library: one folder a meeting, the audio in parts (the
// recorder cuts it every few minutes) and each part's words beside it. Saved while the meeting is still going, so closing
// the page, a crash or a dropped connection loses at most the last few seconds. Kept for 90 days, then deleted (the notes
// and tasks made from it stay). What's stored on the meeting itself is only where the files are and their state.

export const RECORDINGS_ROOT = "Meeting recordings";
export const KEEP_DAYS = 90;
/** How often the part being recorded is saved again while it grows. */
export const SAVE_EVERY_MS = 20_000;

export type RecPart = {
  /** file name of the audio, e.g. "Part 01.webm" */
  name: string;
  mime: string;
  bytes: number;
  /** seconds of audio, as recorded */
  seconds: number;
  /** its words are saved beside it ("Part 01.txt") */
  text?: boolean;
  /** still being recorded when last saved */
  open?: boolean;
};
export type Recording = {
  folder: string;
  started: string;
  parts: RecPart[];
  /** the date it's deleted (yyyy-mm-dd) */
  deleteOn: string;
  /** notes were made from it */
  notes?: string;
  /** deleted (by hand or after KEEP_DAYS): only this remains */
  deleted?: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
export const recordingFolder = (meetingKey: string) => `${RECORDINGS_ROOT}/${meetingKey.replace(/[^A-Za-z0-9-]/g, "_")}`;
export const extFor = (mime: string) => (/mp4|m4a|aac/.test(mime) ? "m4a" : /ogg/.test(mime) ? "ogg" : "webm");
export const partName = (i: number, mime: string) => `Part ${pad(i + 1)}.${extFor(mime)}`;
export const textName = (audio: string) => audio.replace(/\.[a-z0-9]+$/i, ".txt");

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}
export function newRecording(meetingKey: string, now: string): Recording {
  return { folder: recordingFolder(meetingKey), started: now, parts: [], deleteOn: addDays(now, KEEP_DAYS) };
}

/** A part saved (or saved again as it grows). */
export function withPart(r: Recording, i: number, p: RecPart): Recording {
  const parts = [...r.parts];
  // a later part saved before an earlier one: the gap is held by the earlier part's name, so the numbers never shift
  for (let j = parts.length; j < i; j++) parts[j] = { name: partName(j, p.mime), mime: p.mime, bytes: 0, seconds: 0, open: true };
  parts[i] = { ...parts[i], ...p };
  return { ...r, parts };
}
export const withText = (r: Recording, i: number): Recording => (r.parts[i] ? withPart(r, i, { ...r.parts[i], text: true }) : r);

export function readRecording(v: unknown): Recording | undefined {
  if (!v) return undefined;
  try {
    const o = typeof v === "string" ? JSON.parse(v) : v;
    if (!o || typeof o !== "object" || typeof o.folder !== "string") return undefined;
    const parts = Array.isArray(o.parts) ? o.parts.filter((p: any) => p && typeof p.name === "string").map((p: any): RecPart => ({
      name: p.name, mime: String(p.mime || ""), bytes: Number(p.bytes) || 0, seconds: Number(p.seconds) || 0, text: !!p.text, open: !!p.open,
    })) : [];
    return { folder: o.folder, started: String(o.started || ""), parts, deleteOn: String(o.deleteOn || ""), notes: o.notes ? String(o.notes) : undefined, deleted: o.deleted ? String(o.deleted) : undefined };
  } catch { return undefined; }
}

export const totalSeconds = (r: Recording) => r.parts.reduce((a, p) => a + (p.seconds || 0), 0);
export const allWritten = (r: Recording) => r.parts.length > 0 && r.parts.every((p) => p.text);
/** Due to go: past its delete date and not gone already. */
export const dueToDelete = (r: Recording | undefined, today: string) => !!r && !r.deleted && !!r.deleteOn && r.deleteOn <= today;
/** What's left on the meeting once the files are gone. */
export const deletedRecording = (r: Recording, today: string): Recording => ({ ...r, parts: [], deleted: today });
