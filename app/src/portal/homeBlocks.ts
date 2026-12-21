// The client home page's own content, written by the practice in a deliberately small markup:
//   "## Heading", "- bullet", "News YYYY-MM-DD: text" and plain paragraphs (blank line between).
// It is parsed into plain blocks and shown as text by React, so nothing in it can run as HTML.
// Links are only made from https:// addresses.

export type Inline = { text: string; href?: string };
export type HomeBlock =
  | { kind: "heading"; text: string }
  | { kind: "para"; parts: Inline[] }
  | { kind: "list"; items: Inline[][] }
  | { kind: "news"; items: { date: string; parts: Inline[] }[] };

const URL = /https:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g;

/** Split text into plain runs and https links. */
export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of text.matchAll(URL)) {
    if (m.index! > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: m[0], href: m[0] });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

const NEWS = /^news\s+(\d{4}-\d{2}-\d{2})\s*[:\-–]\s*(.+)$/i;

export function parseHome(src: string): HomeBlock[] {
  const blocks: HomeBlock[] = [];
  const news: { date: string; parts: Inline[] }[] = [];
  let para: string[] = [];
  let list: Inline[][] | null = null;
  const flush = () => {
    if (para.length) blocks.push({ kind: "para", parts: inline(para.join(" ")) });
    if (list) blocks.push({ kind: "list", items: list });
    para = []; list = null;
  };
  for (const raw of String(src || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const n = NEWS.exec(line);
    if (n) { flush(); news.push({ date: n[1], parts: inline(n[2].trim()) }); continue; }
    if (line.startsWith("## ") || line.startsWith("# ")) { flush(); blocks.push({ kind: "heading", text: line.replace(/^#+\s*/, "") }); continue; }
    if (/^[-*•]\s+/.test(line)) { if (para.length) { blocks.push({ kind: "para", parts: inline(para.join(" ")) }); para = []; } (list ||= []).push(inline(line.replace(/^[-*•]\s+/, ""))); continue; }
    if (list) { blocks.push({ kind: "list", items: list }); list = null; }
    para.push(line);
  }
  flush();
  if (news.length) blocks.push({ kind: "news", items: news.sort((a, b) => b.date.localeCompare(a.date)) });
  return blocks;
}
