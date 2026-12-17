// Recording a meeting or call in the browser, then writing it up. The pieces that don't touch the microphone, so they
// can be tested. The recording is cut into short pieces as it goes (each one is written out while the meeting carries
// on); the audio and the words heard stay in memory only and are dropped once the write-up is saved or thrown away.
import type { MeetingAction, MeetingRecap } from "./ai";
import type { Action, AgendaItem } from "./meetings";

/** Each piece is a complete file, short enough to be written out within the server's time limit. */
export const SEGMENT_MS = 4 * 60 * 1000;
/** Recording stops on its own after an hour. */
export const MAX_MEETING_MS = 60 * 60 * 1000;
/** Pieces quieter than this are left out rather than sent. */
export const MIN_SEGMENT_BYTES = 2048;

/** The words from each piece, in order, as one transcript. */
export const joinTranscripts = (parts: (string | null | undefined)[]) => parts.map((p) => (p || "").trim()).filter(Boolean).join("\n");

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The write-up, checked and tidied before anything reaches the meeting. */
export function checkRecap(r: Partial<MeetingRecap> | null | undefined): MeetingRecap | null {
  if (!r || typeof r !== "object") return null;
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const topics = (Array.isArray(r.topics) ? r.topics : []).map((t) => ({ item: str(t?.item, 200), notes: str(t?.notes, 4000) })).filter((t) => t.item);
  const actions = (Array.isArray(r.actions) ? r.actions : []).map((a) => ({ text: str(a?.text, 300), who: str(a?.who, 80) || "me", due: /^\d{4}-\d{2}-\d{2}$/.test(String(a?.due || "")) ? String(a!.due) : "" })).filter((a) => a.text);
  const decisions = (Array.isArray(r.decisions) ? r.decisions : []).map((d) => str(d, 300)).filter(Boolean);
  const summary = str(r.summary, 4000);
  if (!topics.length && !actions.length && !decisions.length && !summary) return null;
  return { topics, actions, decisions, summary, ...(r.insights ? { insights: r.insights } : {}) };
}

/**
 * Topics go into the agenda: a topic with the same title as an agenda item adds its notes under that item (after any
 * already typed); other topics become new items at the end. Nothing typed is replaced.
 */
export function mergeTopics(agenda: AgendaItem[], topics: { item: string; notes: string }[]): AgendaItem[] {
  const out = agenda.map((a) => ({ ...a }));
  for (const t of topics) {
    const hit = out.find((a) => a.item.trim() && norm(a.item) === norm(t.item));
    if (hit) hit.notes = [hit.notes.trim(), t.notes.trim()].filter(Boolean).join("\n\n");
    else {
      const blank = out.find((a) => !a.item.trim() && !a.notes.trim());
      if (blank) { blank.item = t.item; blank.notes = t.notes; } else out.push({ item: t.item, notes: t.notes });
    }
  }
  return out;
}

const whoName = (w: string) => (/^me$/i.test(w) || !w ? "Me" : /^client$/i.test(w) ? "Client" : w);

/** The actions picked in the review join the meeting's own, without repeating one that's already there. */
export function mergeActions(current: Action[], picked: MeetingAction[]): Action[] {
  const seen = new Set(current.map((a) => norm(a.text)));
  const add = picked.filter((a) => a.text.trim() && !seen.has(norm(a.text))).map((a) => ({ text: a.text.trim(), who: whoName(a.who), due: a.due || "" }));
  return [...current, ...add];
}

export function mergeDecisions(current: string[], add: string[]): string[] {
  const seen = new Set(current.map(norm));
  return [...current, ...add.filter((d) => d.trim() && !seen.has(norm(d)))];
}

