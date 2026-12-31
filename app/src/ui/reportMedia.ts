// Pictures and files in reports. A report is kept as one setting, which holds only about 60,000 characters, so pictures and files are kept as
// files of their own on OneDrive (one shared folder, so a template's pictures work for every client) and the report keeps only where they are.
// The editor reads them back to show them, and the published page carries the pictures within it, so it opens anywhere.
import { REPORT_FOLDER } from "../lib/reportData";
import { safeImage, uid } from "../lib/reportBuilder";
import type { ReportDoc } from "../lib/reportBuilder";

type Graph = { put: (path: string, data: Uint8Array, type: string) => Promise<unknown>; download: (path: string) => Promise<Uint8Array> };

export const MEDIA_FOLDER = "report-media";
/** Where a picture or file is kept: always under the reports folder, never anywhere a name could steer it. */
export const mediaPath = (file: string) => `/me/drive/root:/${encodeURIComponent(REPORT_FOLDER)}/${MEDIA_FOLDER}/${encodeURIComponent(file.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/\.{2,}/g, ".").slice(0, 120))}`;
export const isMediaPath = (p: unknown): p is string => typeof p === "string" && p.startsWith(`/me/drive/root:/${encodeURIComponent(REPORT_FOLDER)}/${MEDIA_FOLDER}/`) && !p.includes("..");
export const FILE_MAX = 10 * 1024 * 1024, REPORT_MEDIA_MAX = 50 * 1024 * 1024;

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

export function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function dataBytes(url: string): { type: string; bytes: Uint8Array } {
  const m = /^data:([a-z/+.-]+);base64,(.*)$/i.exec(url);
  if (!m) throw new Error("not data");
  const bin = atob(m[2]), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return { type: m[1], bytes: out };
}

/** Keep a picture (already made small) on OneDrive; gives where it is kept and its size. */
export async function keepImage(graph: Graph, dataUrl: string): Promise<{ path: string; bytes: number }> {
  const { type, bytes } = dataBytes(dataUrl);
  const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
  const path = mediaPath(`${uid("img")}.${ext}`);
  await graph.put(`${path}:/content`, bytes, type);
  return { path, bytes: bytes.length };
}

/** Read a kept picture back as data a page can show. */
export async function readImage(graph: Graph, path: string): Promise<string> {
  if (!isMediaPath(path)) return "";
  const ext = (/\.([a-z]+)$/i.exec(decodeURIComponent(path))?.[1] || "").toLowerCase();
  const type = TYPES[ext]; if (!type) return "";
  return safeImage(`data:${type};base64,${base64(await graph.download(path))}`);
}

/** Every kept picture a report uses: its images and its cover. */
export function imagePaths(doc: ReportDoc): string[] {
  const out = doc.sections.flatMap((s) => s.blocks).flatMap((b) => (b.type === "image" && b.path ? [b.path] : []));
  if (doc.cover?.clientLogo) out.push(doc.cover.clientLogo);
  if (doc.cover?.bandImage) out.push(doc.cover.bandImage);
  return [...new Set(out.filter(isMediaPath))];
}

/** How much the report's pictures and files take up. */
export const mediaBytes = (doc: ReportDoc): number => doc.sections.flatMap((s) => s.blocks).reduce((a, b) => a + (b.type === "file" ? b.size : b.type === "image" ? b.bytes || 0 : 0), 0);

export const sizeWords = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Keep an attached file (PDF or Excel) on OneDrive. */
export async function keepFile(graph: Graph, file: File): Promise<{ path: string; kind: "pdf" | "xlsx" }> {
  const kind = /\.pdf$/i.test(file.name) ? "pdf" : "xlsx";
  const type = kind === "pdf" ? "application/pdf" : /\.xls$/i.test(file.name) ? "application/vnd.ms-excel" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const path = mediaPath(`${uid("file")}-${file.name}`);
  await graph.put(`${path}:/content`, new Uint8Array(await file.arrayBuffer()), type);
  return { path, kind };
}

/** "1-3, 5" as page numbers, within the document; blank means every page. */
export function pageList(text: string, count: number, max = 20): number[] {
  const t = text.trim();
  if (!t) return Array.from({ length: Math.min(count, max) }, (_, i) => i + 1);
  const out: number[] = [];
  for (const part of t.split(/[,\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) continue;
    const a = Number(m[1]), z = Number(m[2] || m[1]);
    for (let p = Math.min(a, z); p <= Math.max(a, z); p++) if (p >= 1 && p <= count && !out.includes(p)) out.push(p);
  }
  return out.slice(0, max);
}

type PdfPage = { getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> } };
type PdfDoc = { numPages: number; getPage(n: number): Promise<PdfPage> };
export async function openPdf(bytes: Uint8Array): Promise<PdfDoc> {
  const { loadPdfJs } = await import("../lib/pdfText");
  const lib = (await loadPdfJs()) as unknown as { getDocument(src: { data: Uint8Array; isEvalSupported?: boolean }): { promise: Promise<PdfDoc> } };
  return lib.getDocument({ data: bytes, isEvalSupported: false }).promise;
}

/** One page of a PDF as a JPEG picture, small enough for a report. */
export async function pdfPageImage(doc: PdfDoc, n: number): Promise<string> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  for (const [side, q] of [[1600, 0.82], [1200, 0.72], [900, 0.62]] as [number, number][]) {
    const viewport = page.getViewport({ scale: side / Math.max(base.width, base.height) });
    const cv = document.createElement("canvas");
    cv.width = Math.round(viewport.width); cv.height = Math.round(viewport.height);
    const g = cv.getContext("2d"); if (!g) break;
    g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: g, viewport }).promise;
    const out = cv.toDataURL("image/jpeg", q);
    if (safeImage(out)) return out;
  }
  throw new Error("That page is too detailed to add as a picture.");
}

/** The report's PDF with each attached PDF's pages added at the end, in the order they appear in the report. */
export async function withAttachedPdfs(pdf: Uint8Array, doc: ReportDoc, graph: Graph): Promise<Uint8Array> {
  const files = doc.sections.flatMap((s) => s.blocks).filter((b): b is Extract<typeof b, { type: "file" }> => b.type === "file" && b.kind === "pdf" && isMediaPath(b.path));
  if (!files.length) return pdf;
  const { PDFDocument } = await import("pdf-lib");
  const out = await PDFDocument.load(pdf);
  for (const f of files) {
    const src = await PDFDocument.load(await graph.download(f.path), { ignoreEncryption: true });
    for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
  }
  return out.save();
}

/** The Excel files attached to a report, to go on the portal beside its PDF. */
export async function attachedExcel(doc: ReportDoc, graph: Graph): Promise<{ name: string; content: string }[]> {
  const files = doc.sections.flatMap((s) => s.blocks).filter((b): b is Extract<typeof b, { type: "file" }> => b.type === "file" && b.kind === "xlsx" && isMediaPath(b.path));
  const out: { name: string; content: string }[] = [];
  for (const f of files) out.push({ name: f.name, content: base64(await graph.download(f.path)) });
  return out;
}
