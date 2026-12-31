// Formatted text in reports, kept as plain characters in the block's own text so older reports read as they did:
//   "# " a title line, "## " a subtitle line, "- " a bullet, "1. " a numbered line, anything else a paragraph;
//   **bold**, _italic_, ++underlined++, [words](https://link) and {{revenue}} for a figure that is worked out each time the report is drawn.
// A backslash before a character keeps it as it is. Nothing here is HTML: the text is drawn as React elements, so it can't carry markup or scripts.

export type RNode = string | { k: "b" | "i" | "u"; c: RNode[] } | { k: "a"; href: string; c: RNode[] } | { k: "ph"; id: string };
export type RLine = { k: "title" | "sub" | "bullet" | "num" | "p"; c: RNode[] };

/** Links may only go to web pages or email addresses. */
export const safeHref = (h: string): string => (/^(https?:\/\/|mailto:)[^\s"'<>]+$/i.test(h) ? h : "");

const MARKS: [string, "b" | "i" | "u"][] = [["**", "b"], ["++", "u"], ["_", "i"]];

function closeOf(s: string, from: number, mark: string): number {
  for (let i = from; i < s.length; i++) {
    if (s[i] === "\\") { i++; continue; }
    if (s.startsWith(mark, i)) return i;
  }
  return -1;
}

export function parseInline(s: string): RNode[] {
  const out: RNode[] = [];
  let buf = "";
  const flush = () => { if (buf) { out.push(buf); buf = ""; } };
  outer: for (let i = 0; i < s.length;) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < s.length) { buf += s[i + 1]; i += 2; continue; }
    if (ch === "{" && s[i + 1] === "{") {
      const m = /^\{\{([a-z][a-z0-9_.:-]{0,40})\}\}/i.exec(s.slice(i));
      if (m) { flush(); out.push({ k: "ph", id: m[1] }); i += m[0].length; continue; }
    }
    if (ch === "[") {
      const m = /^\[((?:\\.|[^\]\\])+)\]\(([^)\s]+)\)/.exec(s.slice(i));
      if (m && safeHref(m[2])) { flush(); out.push({ k: "a", href: m[2], c: parseInline(m[1]) }); i += m[0].length; continue; }
    }
    for (const [mark, k] of MARKS) {
      if (!s.startsWith(mark, i)) continue;
      const end = closeOf(s, i + mark.length, mark);
      if (end > i + mark.length) { flush(); out.push({ k, c: parseInline(s.slice(i + mark.length, end)) }); i = end + mark.length; continue outer; }
    }
    buf += ch; i++;
  }
  flush();
  return out;
}

export function parseRich(text: string): RLine[] {
  return (text || "").split("\n").map((line): RLine => {
    if (line.startsWith("## ")) return { k: "sub", c: parseInline(line.slice(3)) };
    if (line.startsWith("# ")) return { k: "title", c: parseInline(line.slice(2)) };
    if (line.startsWith("- ")) return { k: "bullet", c: parseInline(line.slice(2)) };
    const n = /^\d+\. /.exec(line);
    if (n) return { k: "num", c: parseInline(line.slice(n[0].length)) };
    return { k: "p", c: parseInline(line) };
  });
}

/** The words alone, without the marks, with each figure shown as its name: for searching, and for anything that wants plain text. */
export function plainText(text: string, fig: (id: string) => string = (id) => `{{${id}}}`): string {
  const flat = (n: RNode[]): string => n.map((x) => (typeof x === "string" ? x : x.k === "ph" ? fig(x.id) : flat(x.c))).join("");
  return parseRich(text).map((l) => flat(l.c)).join("\n");
}

// ---------------------------------------------------------------- back from what the editor shows (the browser's editable page) to the text kept

/** The little of a page element this needs, so it can be tested without a browser. */
export type DomLike = { nodeType: number; nodeName: string; childNodes: ArrayLike<DomLike>; textContent: string | null; getAttribute?: (n: string) => string | null };

const esc = (t: string) => t.replace(/\u00a0/g, " ").replace(/[\\*_+[\]{}]/g, "\\$&");
const kids = (n: DomLike) => Array.from(n.childNodes);
const tag = (n: DomLike) => n.nodeName.toUpperCase();
const BLOCKS = new Set(["DIV", "P", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "BLOCKQUOTE"]);

function inlineOf(n: DomLike): string {
  if (n.nodeType === 3) return esc(n.textContent || "");
  if (n.nodeType !== 1) return "";
  const t = tag(n), inner = () => kids(n).map(inlineOf).join("");
  const ph = n.getAttribute?.("data-ph");
  if (ph && /^[a-z][a-z0-9_.:-]{0,40}$/i.test(ph)) return `{{${ph}}}`;
  if (t === "BR") return "\n";
  const wrap = (m: string) => { const s = inner(); return s.trim() ? `${m}${s}${m}` : s; };
  if (t === "B" || t === "STRONG") return wrap("**");
  if (t === "I" || t === "EM") return wrap("_");
  if (t === "U") return wrap("++");
  if (t === "A") { const h = safeHref(n.getAttribute?.("href") || ""), s = inner(); return h && s ? `[${s}](${h})` : s; }
  if (BLOCKS.has(t)) return `\n${inner()}\n`;
  return inner();
}

/** The text to keep for what is in the editable box. */
export function toMarkup(root: DomLike): string {
  const lines: string[] = [];
  let para: string | null = null;
  const line = (prefix: string, s: string) => {
    const parts = s.replace(/\n+$/, "").replace(/^\n+/, "").split("\n");
    parts.forEach((p, k) => {
      const pre = k === 0 ? prefix : prefix === "- " || /^\d/.test(prefix) ? prefix : "";
      lines.push(pre ? pre + p : /^(#|- |\d+\. )/.test(p) ? `\\${p}` : p);
    });
  };
  const flush = () => { if (para !== null) { line("", para); para = null; } };
  const block = (n: DomLike) => {
    const t = tag(n);
    if (t === "UL" || t === "OL") { let k = 0; for (const li of kids(n)) if (li.nodeType === 1) { k++; line(t === "UL" ? "- " : `${k}. `, kids(li).map(inlineOf).join("").replace(/\n+/g, " ").trim()); } return; }
    if (/^H[1-3]$/.test(t)) { line("# ", kids(n).map(inlineOf).join("").replace(/\n+/g, " ")); return; }
    if (/^H[4-6]$/.test(t)) { line("## ", kids(n).map(inlineOf).join("").replace(/\n+/g, " ")); return; }
    // a plain line, which may hold lines of its own
    if (kids(n).some((x) => x.nodeType === 1 && BLOCKS.has(tag(x)))) { walk(n); return; }
    const s = kids(n).map(inlineOf).join("");
    line("", s === "\n" ? "" : s);
  };
  const walk = (n: DomLike) => {
    for (const x of kids(n)) {
      if (x.nodeType === 1 && BLOCKS.has(tag(x))) { flush(); block(x); }
      else if (x.nodeType === 1 && tag(x) === "BR") { if (para === null) lines.push(""); else flush(); }
      else para = (para ?? "") + inlineOf(x);
    }
    flush();
  };
  walk(root);
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}
