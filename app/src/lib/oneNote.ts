// OneNote, through Microsoft Graph, for client meeting notes. One shared notebook, "Client Meetings", is kept on the practice's
// SharePoint site, with two sections: Meetings (pages XProFlow starts for a meeting, so each page already knows its client and
// meeting) and Inbox (pages you start yourself, which wait in the notes inbox for a client). XProFlow keeps its own copy of each
// page's text and pictures, so everyone using the app can read them; it never changes or deletes a page after creating it.
//
// Graph's OneNote API has no change notifications or delta for pages, so pages are listed by section and compared by their
// last-modified time (when the app opens, every 15 minutes while it's open, and with Sync now).
// Nothing here touches the network: the sync in ui/oneNoteSync.ts calls these rules.
import { MeetingNote } from "./meetingNotes";

/** The delegated permission needed to read and create pages in a notebook on the practice site. */
export const NOTES_SCOPE = "Notes.ReadWrite.All";
export const CONFIG_KEY = "onenote.config";
export const NOTEBOOK_NAME = "Client Meetings";
export const MEETINGS_SECTION = "Meetings";
export const INBOX_SECTION = "Inbox";
export const SYNC_EVERY_MS = 15 * 60 * 1000;

export type OneNoteConfig = { notebookId: string; notebookName: string; notebookUrl: string; meetingsSectionId: string; inboxSectionId: string; setupBy: string; setupAt: string };
export function readConfig(v: unknown): OneNoteConfig | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
  if (!s("notebookId") || !s("meetingsSectionId") || !s("inboxSectionId")) return null;
  return { notebookId: s("notebookId"), notebookName: s("notebookName") || NOTEBOOK_NAME, notebookUrl: s("notebookUrl"), meetingsSectionId: s("meetingsSectionId"), inboxSectionId: s("inboxSectionId"), setupBy: s("setupBy"), setupAt: s("setupAt") };
}

/** Graph's address for OneNote on the practice site. */
export const oneNoteBase = (siteId: string) => `/sites/${siteId}/onenote`;
export const PAGE_SELECT = "$select=id,title,createdDateTime,lastModifiedDateTime,links&$top=100";

const esc = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "2026-12-15 · Acme Ltd · Year-end accounts review" */
export function pageTitle(when: string, clientName: string, meetingName: string): string {
  return [when.slice(0, 10), clientName, meetingName].filter(Boolean).join(" · ").slice(0, 200);
}

/** The page XProFlow starts for a meeting: its details, then each agenda item with room for notes. */
export function meetingPageHtml(m: { title: string; when: string; kind: string; location: string; attendees: string; agenda: string[] }): string {
  const created = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(m.when) ? `${m.when.slice(0, 16)}:00` : "";
  const facts = [`${esc(m.kind)}${m.when ? `, ${esc(m.when.slice(0, 10))} ${esc(m.when.slice(11, 16))}` : ""}`, m.location && `Where: ${esc(m.location)}`, m.attendees && `Who's there: ${esc(m.attendees)}`].filter(Boolean);
  const agenda = m.agenda.filter((a) => a.trim()).map((a) => `<h2>${esc(a)}</h2>\n<p></p>`).join("\n");
  return [
    "<!DOCTYPE html>", "<html>", "<head>", `<title>${esc(m.title)}</title>`, created ? `<meta name="created" content="${created}" />` : "", "</head>", "<body>",
    `<p style="color:#636366">${facts.join(" · ")}</p>`,
    agenda || "<h2>Notes</h2>\n<p></p>",
    "<h2>Agreed and actions</h2>", "<p>Start a line with Agreed: or Action: to help the tidy-up.</p>",
    "</body>", "</html>",
  ].filter(Boolean).join("\n");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", pound: "£", euro: "€", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** A OneNote page's words as plain text: headings, paragraphs, list items and table rows on their own lines. The HTML itself is
 *  never shown in the app (it could carry anything), only this text. */
export function htmlToText(html: string): string {
  const body = (html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [, html])[1] || "";
  return decodeEntities(
    body
      .replace(/<(script|style|head|title)[\s\S]*?<\/\1>/gi, "")
      .replace(/<li[^>]*>/gi, "\n• ")
      .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, "\t")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|h[1-6]|li|tr|table|ul|ol)>/gi, "\n")
      .replace(/<(p|div|h[1-6]|tr|table|ul|ol)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t ]+\n/g, "\n").replace(/\n[ \t ]+/g, (m) => (m.includes("\t") ? m : "\n")).replace(/\n{2,}/g, "\n").trim();
}

/** The pictures on a page (photos and scans pasted in), as Graph addresses to fetch with your sign-in. Only OneNote resources on
 *  graph.microsoft.com are taken; any other address in a page is ignored. */
export function pageImages(html: string): { url: string; type: string }[] {
  const out: { url: string; type: string }[] = [];
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    const attr = (n: string) => (tag.match(new RegExp(`\\b${n}\\s*=\\s*"([^"]*)"`, "i")) || [])[1] || "";
    const url = decodeEntities(attr("data-fullres-src") || attr("src"));
    if (!/^https:\/\/graph\.microsoft\.com\/v1\.0\/[^\s"]*\/onenote\/resources\/[^/\s"]+\/\$value$/i.test(url)) continue;
    const type = attr("data-fullres-src-type") || attr("data-src-type") || "image/png";
    if (!out.some((x) => x.url === url)) out.push({ url, type: /^image\/(png|jpeg|gif|webp)$/i.test(type) ? type.toLowerCase() : "image/png" });
  }
  return out.slice(0, 10);
}

/** A multipart answer (a page asked for with its ink) split into its parts. */
export function splitMultipart(contentType: string, body: string): { type: string; body: string }[] {
  const boundary = (contentType.match(/boundary="?([^";]+)"?/i) || [])[1];
  if (!boundary) return [{ type: contentType.split(";")[0].trim(), body }];
  return body.split(`--${boundary}`).slice(1).filter((p) => !p.startsWith("--")).map((p) => {
    const i = p.search(/\r?\n\r?\n/);
    const head = i >= 0 ? p.slice(0, i) : "";
    const rest = i >= 0 ? p.slice(i).replace(/^\r?\n\r?\n/, "") : p;
    return { type: ((head.match(/content-type:\s*([^;\r\n]+)/i) || [])[1] || "").trim().toLowerCase(), body: rest.replace(/\r?\n$/, "") };
  });
}

/** The pen strokes in OneNote's ink (InkML), as lists of x, y points. Each trace's points are comma-separated; a value may be
 *  explicit, or (InkML's compact form) a first difference (') or second difference (") from the points before it; ! resets to
 *  explicit. Only the first two channels (X and Y) are kept. */
export function inkStrokes(inkml: string): number[][] {
  const strokes: number[][] = [];
  for (const m of inkml.matchAll(/<(?:inkml:)?trace\b[^>]*>([\s\S]*?)<\/(?:inkml:)?trace>/gi)) {
    const pts: number[] = [];
    let prev: number[] = [];
    const vel: number[] = [], mode: string[] = [];
    for (const raw of m[1].split(",")) {
      const tokens = raw.trim().match(/[!'"]|-?\d*\.?\d+(?:[eE][-+]?\d+)?/g);
      if (!tokens) continue;
      const vals: number[] = [];
      let k = 0;
      for (const t of tokens) {
        if (t === "!" || t === "'" || t === '"') { mode[k] = t; continue; }
        const v = Number(t), md = mode[k] || "!";
        let x: number;
        if (md === "'") { x = (prev[k] ?? 0) + v; vel[k] = v; }
        else if (md === '"') { vel[k] = (vel[k] ?? 0) + v; x = (prev[k] ?? 0) + vel[k]; }
        else { x = v; vel[k] = prev[k] === undefined ? 0 : v - prev[k]; }
        vals.push(x); k++;
      }
      if (vals.length >= 2) { pts.push(vals[0], vals[1]); prev = vals; }
    }
    if (pts.length >= 2) strokes.push(pts);
  }
  return strokes;
}

export type PageInfo = { id: string; title: string; lastModifiedDateTime: string; createdDateTime: string; webUrl: string; section: "meetings" | "inbox" };
export function readPages(raw: unknown[], section: PageInfo["section"]): PageInfo[] {
  return raw.filter((p): p is Record<string, any> => !!p && typeof (p as { id?: unknown }).id === "string").map((p) => ({
    id: p.id, title: String(p.title || ""), lastModifiedDateTime: String(p.lastModifiedDateTime || ""), createdDateTime: String(p.createdDateTime || ""),
    webUrl: String(p.links?.oneNoteWebUrl?.href || ""), section,
  }));
}

export type SyncPlan = {
  /** pages not seen before: a new note in the inbox */
  add: PageInfo[];
  /** pages changed since XProFlow last copied them */
  refresh: { note: MeetingNote; page: PageInfo }[];
  /** notes whose page has gone (deleted or moved out of the notebook): flagged, never deleted */
  gone: MeetingNote[];
  /** notes whose page has come back */
  back: { note: MeetingNote; page: PageInfo }[];
};

/** What a sync has to do, from the pages now in the notebook's two sections and the notes already copied from OneNote. */
export function planSync(pages: PageInfo[], notes: MeetingNote[]): SyncPlan {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const linked = notes.filter((n) => n.Source === "onenote" && n.SourceId);
  const known = new Set(linked.map((n) => n.SourceId));
  const plan: SyncPlan = { add: pages.filter((p) => !known.has(p.id)), refresh: [], gone: [], back: [] };
  for (const n of linked) {
    const p = byId.get(n.SourceId);
    if (!p) { if (n.SourceState !== "gone") plan.gone.push(n); continue; }
    if (n.SourceState === "gone") { plan.back.push({ note: n, page: p }); continue; }
    if (!n.SourceModified || p.lastModifiedDateTime > n.SourceModified) plan.refresh.push({ note: n, page: p });
  }
  return plan;
}

/** Whether a newer copy of the page may replace the note's text: yes unless someone corrected the text in XProFlow, which is kept
 *  (the note is then marked "Changed in OneNote" for them to choose). */
export const mayReplaceText = (n: MeetingNote) => !n.Text.trim() || n.TextFrom === "onenote" || n.TextFrom === "ai" || n.TextFrom === "";
