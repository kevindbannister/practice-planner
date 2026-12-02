// Handwritten notes: the pen tools, how a note is stored, the list of notes, and the rubbing-out rule. Nothing here touches the screen, so each rule can be tested alone.
// A note is a few pages. Each page is a list of strokes drawn on a page that is always PAGE_W units wide (so it looks the same on any screen), each stroke being
// a tool, a colour, a width and the points [x, y, pressure, x, y, pressure, ...].

export const PAGE_W = 1000, PAGE_H = 1414; // an A4 page
export const MAX_PAGES = 100;
export type PenTool = "pen" | "fountain" | "pencil" | "marker" | "highlighter";
export type Tool = PenTool | "eraser";
export type Paper = "plain" | "lined" | "grid" | "dots";
export const PAPERS: [Paper, string][] = [["plain", "Plain"], ["lined", "Lined"], ["grid", "Squared"], ["dots", "Dotted"]];

export type Stroke = { t: PenTool; c: string; w: number; p: number[] };
export type NotePage = { strokes: Stroke[] };
export type NoteDoc = { v: 1; paper: Paper; pages: NotePage[] };

export type ToolInfo = { tool: Tool; label: string; width: number; min: number; max: number; alpha: number; pressure: boolean; cap: "round" | "butt" };
export const TOOLS: ToolInfo[] = [
  { tool: "pen", label: "Pen", width: 2.4, min: 1, max: 10, alpha: 1, pressure: true, cap: "round" },
  { tool: "fountain", label: "Fountain pen", width: 3.6, min: 1.5, max: 12, alpha: 1, pressure: true, cap: "round" },
  { tool: "pencil", label: "Pencil", width: 2.6, min: 1, max: 10, alpha: 0.78, pressure: true, cap: "round" },
  { tool: "marker", label: "Marker", width: 8, min: 3, max: 24, alpha: 1, pressure: false, cap: "round" },
  { tool: "highlighter", label: "Highlighter", width: 24, min: 10, max: 50, alpha: 0.35, pressure: false, cap: "butt" },
  { tool: "eraser", label: "Eraser", width: 16, min: 6, max: 50, alpha: 1, pressure: false, cap: "round" },
];
export const toolInfo = (t: Tool): ToolInfo => TOOLS.find((x) => x.tool === t) || TOOLS[0];
export const COLOURS = ["#1b1f27", "#1B3049", "#2F6FD6", "#1BA8A0", "#2EB67D", "#F2A33A", "#D64545", "#E86AAE", "#7B68EE", "#8B5E3C", "#8a8f99"];
export const DEFAULT_COLOUR = COLOURS[0];

export const emptyDoc = (paper: Paper = "lined"): NoteDoc => ({ v: 1, paper, pages: [{ strokes: [] }] });
const isColour = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c);
const isPaper = (p: unknown): p is Paper => PAPERS.some(([k]) => k === p);
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);

/** Read a saved note; anything wrong with it is dropped rather than breaking the page. */
export function parseDoc(raw: unknown): NoteDoc {
  let o: unknown = raw;
  if (typeof raw === "string") { try { o = JSON.parse(raw); } catch { return emptyDoc(); } }
  if (!o || typeof o !== "object") return emptyDoc();
  const d = o as Record<string, unknown>;
  const pages: NotePage[] = (Array.isArray(d.pages) ? d.pages : []).slice(0, MAX_PAGES).map((pg) => {
    const list = pg && typeof pg === "object" && Array.isArray((pg as Record<string, unknown>).strokes) ? ((pg as Record<string, unknown>).strokes as unknown[]) : [];
    const strokes: Stroke[] = [];
    for (const s of list) {
      if (!s || typeof s !== "object") continue;
      const x = s as Record<string, unknown>;
      const t = TOOLS.some((i) => i.tool === x.t && i.tool !== "eraser") ? (x.t as PenTool) : "pen";
      const p = Array.isArray(x.p) ? (x.p as unknown[]).map((n) => num(n, 0)) : [];
      const len = p.length - (p.length % 3);
      if (len >= 3) strokes.push({ t, c: isColour(x.c) ? x.c : DEFAULT_COLOUR, w: Math.min(80, Math.max(0.5, num(x.w, 2.4))), p: p.slice(0, len) });
    }
    return { strokes };
  });
  return { v: 1, paper: isPaper(d.paper) ? d.paper : "lined", pages: pages.length ? pages : [{ strokes: [] }] };
}
export const serializeDoc = (d: NoteDoc): string => JSON.stringify(d);

/** How wide a stroke is where the pen is pressed with this force (0 to 1). A pen with no pressure (mouse, finger) reports 0.5 and gives the plain width. */
export function widthAt(tool: PenTool, w: number, pressure: number): number {
  const info = toolInfo(tool);
  if (!info.pressure) return w;
  const p = Math.min(1, Math.max(0, pressure));
  return w * (tool === "fountain" ? 0.45 + p * 1.1 : 0.55 + p * 0.9);
}

/* ---------- rubbing out ---------- */

const distToSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
/** Does the eraser (a circle at x, y) touch this stroke? */
export function touches(s: Stroke, x: number, y: number, r: number): boolean {
  const reach = r + s.w / 2;
  if (s.p.length === 3) return Math.hypot(x - s.p[0], y - s.p[1]) <= reach;
  for (let i = 0; i + 5 < s.p.length; i += 3) if (distToSegment(x, y, s.p[i], s.p[i + 1], s.p[i + 3], s.p[i + 4]) <= reach) return true;
  return false;
}
/** The indexes of the strokes the eraser touches, from the last drawn to the first. */
export const hits = (strokes: Stroke[], x: number, y: number, r: number): number[] => strokes.map((s, i) => (touches(s, x, y, r) ? i : -1)).filter((i) => i >= 0).reverse();

/* ---------- the list of notes ---------- */

export type NoteMeta = { id: string; title: string; clientKey: string; created: string; updated: string; pages: number };
export const INDEX_KEY = "notes.index";
export const NOTES_FOLDER = "Practice Planner Notes";
export const noteItem = (id: string) => `/me/drive/root:/${encodeURIComponent(NOTES_FOLDER)}/${encodeURIComponent(id)}.json`;
export const newNoteId = (now = Date.now()) => `n${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function readIndex(raw: unknown): NoteMeta[] {
  if (!Array.isArray(raw)) return [];
  const out: NoteMeta[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== "string" || !o.id) continue;
    out.push({ id: o.id, title: typeof o.title === "string" ? o.title : "", clientKey: typeof o.clientKey === "string" ? o.clientKey : "", created: typeof o.created === "string" ? o.created : "", updated: typeof o.updated === "string" ? o.updated : "", pages: Math.max(1, Math.floor(num(o.pages, 1))) });
  }
  return out;
}
export const sortNotes = (l: NoteMeta[]): NoteMeta[] => [...l].sort((a, b) => (b.updated || b.created).localeCompare(a.updated || a.created) || a.id.localeCompare(b.id));
/** `scope`: "" for all, "general" for notes not about a client, or a client's key. */
export function filterNotes(l: NoteMeta[], scope: string, q: string, clientTitle: (k: string) => string): NoteMeta[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return l.filter((n) => (scope === "" || (scope === "general" ? !n.clientKey : n.clientKey === scope)) && words.every((w) => `${n.title} ${clientTitle(n.clientKey)}`.toLowerCase().includes(w)));
}
export const noteTitle = (n: NoteMeta, clientTitle: (k: string) => string) => n.title.trim() || (n.clientKey ? `${clientTitle(n.clientKey) || "Client"} note` : "Untitled note");
