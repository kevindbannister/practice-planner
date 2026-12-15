// A note's pages as images the AI can read: photos made into JPEGs no larger than they need to be, and the pages of a PDF
// (for example a handwritten Samsung Notes export) drawn as pictures. Done in the browser, from the originals in SharePoint.
import { fileKind, MeetingNote, siteItem } from "../lib/meetingNotes";
import type { SharePointStore } from "../lib/sharepoint";

export const MAX_PAGES = 6;
const MAX_SIDE = 2000;

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function canvasJpeg(canvas: HTMLCanvasElement): Promise<{ type: string; data: string }> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  if (!blob) throw new Error("The page couldn't be turned into a picture.");
  return { type: "image/jpeg", data: base64(new Uint8Array(await blob.arrayBuffer())) };
}

async function photoPage(bytes: Uint8Array, type: string, name: string): Promise<{ type: string; data: string }> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(new Blob([bytes as unknown as BlobPart], { type: type || "image/jpeg" })); }
  catch { throw new Error(`${name} is in a format this browser can't open (an iPhone HEIC photo, perhaps). Share it as a JPEG instead.`); }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); // transparent PNGs read better on white
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return canvasJpeg(c);
}

type PdfPage = { getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> } };
async function pdfPages(bytes: Uint8Array, room: number): Promise<{ type: string; data: string }[]> {
  const { loadPdfJs } = await import("../lib/pdfText");
  const lib = (await loadPdfJs()) as unknown as { getDocument(src: { data: Uint8Array; isEvalSupported?: boolean }): { promise: Promise<{ numPages: number; getPage(n: number): Promise<PdfPage> }> } };
  const doc = await lib.getDocument({ data: bytes, isEvalSupported: false }).promise;
  const out: { type: string; data: string }[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, room); p++) {
    const page = await doc.getPage(p);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2.5, MAX_SIDE / Math.max(base.width, base.height)) });
    const c = document.createElement("canvas");
    c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport }).promise;
    out.push(await canvasJpeg(c));
  }
  return out;
}

/** True when the AI could read something in this note: it has a photo or a PDF. */
export const hasPages = (n: MeetingNote) => n.files.some((f) => ["image", "pdf"].includes(fileKind(f.name, f.type)));

/** Up to six pages from a note's photos and PDFs, in order. */
export async function notePages(store: SharePointStore, n: MeetingNote): Promise<{ type: string; data: string }[]> {
  const out: { type: string; data: string }[] = [];
  for (const f of n.files) {
    if (out.length >= MAX_PAGES) break;
    const kind = fileKind(f.name, f.type);
    if (kind !== "image" && kind !== "pdf") continue;
    const bytes = await store.graph.download(siteItem(store.siteId, f.path));
    if (kind === "image") out.push(await photoPage(bytes, f.type, f.name));
    else out.push(...(await pdfPages(bytes, MAX_PAGES - out.length)));
  }
  if (!out.length) throw new Error("There's no photo or PDF in this note to read.");
  return out;
}
