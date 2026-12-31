// Formatted text in a report: drawn from the kept text (see lib/reportText), and edited in place with a small toolbar, as Fathom does.
// Type @ (or use the toolbar's @) to put in a figure such as Revenue: it is worked out each time the report is drawn, so a report run for
// next month, or for another client, says the right number without being rewritten.
import { CSSProperties, ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MEASURES, measureById } from "../lib/analysis";
import { RLine, RNode, parseRich, toMarkup } from "../lib/reportText";
import { measureValue, periodMonthsFor, fmtValue } from "../lib/reportComponents";
import { periodWords } from "../lib/reportBuilder";
import type { When } from "../lib/reportBuilder";
import type { Ctx } from "./ReportingComponents";

const WHEN_WORDS: Record<When, string> = { this: "", prior: ", last period", lastYear: ", a year earlier" };

/** What a figure is called: "Revenue", "Gross Profit, last period", "Client name". */
export function figureName(id: string): string {
  if (id === "client") return "Client name";
  if (id === "period") return "Period";
  const [m, w] = id.split(":") as [string, When | undefined];
  const label = measureById(m)?.label;
  return label ? label + (WHEN_WORDS[w || "this"] ?? "") : id;
}

/** A figure as the report shows it, for the report's period. */
export function figureText(id: string, c?: Ctx): string {
  if (!c) return `[${figureName(id)}]`;
  if (id === "client") return c.client || "the client";
  if (id === "period") return periodWords(c.kind, c.anchor);
  const [m, w] = id.split(":") as [string, When | undefined];
  const ms = measureById(m);
  if (!ms) return `[${id}]`;
  return fmtValue(ms.unit, measureValue(c.d, m, periodMonthsFor(c.kind, c.anchor, c.endMonth, w && w in WHEN_WORDS ? w : "this")));
}

const S = {
  p: { margin: 0, fontSize: 10.7, lineHeight: 1.5, whiteSpace: "pre-wrap", minHeight: "1.5em" } as CSSProperties,
  title: { margin: "8px 0 4px", fontSize: 15, fontWeight: 600, lineHeight: 1.3, color: "#111" } as CSSProperties,
  sub: { margin: "6px 0 2px", fontSize: 12.5, fontWeight: 600, lineHeight: 1.35, color: "#333" } as CSSProperties,
  list: { margin: "2px 0", paddingLeft: 20, fontSize: 10.7, lineHeight: 1.5 } as CSSProperties,
  ph: { background: "#eaf2fd", color: "#0b4f8a", borderRadius: 3, padding: "0 3px" } as CSSProperties,
};

function inline(nodes: RNode[], c: Ctx | undefined, edit: boolean): ReactNode[] {
  return nodes.map((n, k) => {
    if (typeof n === "string") return n;
    if (n.k === "ph") return edit
      ? <span key={k} data-ph={n.id} contentEditable={false} title={figureName(n.id)} style={S.ph}>{figureText(n.id, c)}</span>
      : <span key={k}>{figureText(n.id, c)}</span>;
    const inner = inline(n.c, c, edit);
    if (n.k === "a") return <a key={k} href={n.href} target="_blank" rel="noopener noreferrer" style={{ color: "#0b62b4" }}>{inner}</a>;
    return n.k === "b" ? <b key={k}>{inner}</b> : n.k === "i" ? <i key={k}>{inner}</i> : <u key={k}>{inner}</u>;
  });
}

/** The lines as page elements: lists grouped, an empty line kept as a blank line. */
function body(lines: RLine[], c: Ctx | undefined, edit: boolean): ReactNode[] {
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.k === "bullet" || l.k === "num") {
      const items: RLine[] = [];
      while (i < lines.length && lines[i].k === l.k) items.push(lines[i++]);
      i--;
      const lis = items.map((x, k) => <li key={k}>{inline(x.c, c, edit)}</li>);
      out.push(l.k === "bullet" ? <ul key={i} style={S.list}>{lis}</ul> : <ol key={i} style={S.list}>{lis}</ol>);
    } else if (l.k === "title") out.push(<h3 key={i} style={S.title}>{inline(l.c, c, edit)}</h3>);
    else if (l.k === "sub") out.push(<h4 key={i} style={S.sub}>{inline(l.c, c, edit)}</h4>);
    else out.push(<div key={i} style={S.p}>{l.c.length ? inline(l.c, c, edit) : <br />}</div>);
  }
  return out;
}

/** The text as the finished report shows it. */
export function RichBody({ text, c }: { text: string; c?: Ctx }) {
  return <div className="rt">{body(parseRich(text), c, false)}</div>;
}

type Range = globalThis.Range;
const keepFocus = (e: React.MouseEvent) => e.preventDefault();
const cmd = (name: string, arg?: string) => document.execCommand(name, false, arg);

/** The text, editable where it sits on the page, with a toolbar while it has the cursor. */
export function RichEdit({ value, onChange, c, label, placeholder = "Write here…" }: { value: string; onChange: (v: string) => void; c?: Ctx; label: string; placeholder?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const sent = useRef<string | null>(null);
  const saved = useRef<Range | null>(null);
  const [menu, setMenu] = useState<"" | "figure" | "link">("");
  const [q, setQ] = useState(""), [when, setWhen] = useState<When>("this"), [url, setUrl] = useState("https://");
  const html = () => (value ? renderToStaticMarkup(<>{body(parseRich(value), c, true)}</>) : "");
  // the box is left to the browser while it is being typed in; it is drawn again only when the text changes from outside (undo, another tab)
  useLayoutEffect(() => {
    const el = box.current;
    if (el && value !== sent.current) { el.innerHTML = html(); sent.current = value; }
  });
  // figures follow the period: redraw them when the report's month changes
  const period = c ? `${c.kind}|${c.anchor}` : "";
  useEffect(() => { const el = box.current; if (el && document.activeElement !== el) el.innerHTML = html(); }, [period]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = () => { const el = box.current; if (!el) return; const v = toMarkup(el); sent.current = v; if (v !== value) onChange(v); };
  const remember = () => { const s = window.getSelection(); if (s && s.rangeCount && box.current?.contains(s.anchorNode)) saved.current = s.getRangeAt(0).cloneRange(); };
  const restore = () => { box.current?.focus(); const s = window.getSelection(); if (s && saved.current) { s.removeAllRanges(); s.addRange(saved.current); } };
  const run = (name: string, arg?: string) => { box.current?.focus(); cmd(name, arg); changed(); };
  const heading = (t: "h3" | "h4") => { const cur = document.queryCommandValue("formatBlock").toLowerCase(); run("formatBlock", cur === t ? "div" : t); };
  // put the figure where the cursor was, inside the line it was in (the browser's own insert can push it onto a line of its own)
  const addFigure = (id: string) => {
    const el = box.current; if (!el) return;
    el.focus();
    let r = saved.current && el.contains(saved.current.startContainer) ? saved.current : null;
    if (!r) { r = document.createRange(); r.selectNodeContents(el.lastElementChild || el); r.collapse(false); }
    // at the edge of a line (the box itself, between lines): go inside the line before
    if (r.startContainer === el && r.startOffset > 0) { const prev = el.childNodes[r.startOffset - 1]; if (prev && prev.nodeType === 1) { r = document.createRange(); r.selectNodeContents(prev); r.collapse(false); } }
    r.deleteContents();
    const span = document.createElement("span");
    span.dataset.ph = id; span.contentEditable = "false"; span.title = figureName(id); span.textContent = figureText(id, c);
    Object.assign(span.style, { background: "#eaf2fd", color: "#0b4f8a", borderRadius: "3px", padding: "0 3px" });
    const gap = document.createTextNode("\u00a0");
    r.insertNode(gap); r.insertNode(span);
    const after = document.createRange(); after.setStart(gap, 1); after.collapse(true);
    const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(after); saved.current = after.cloneRange();
    setMenu(""); setQ(""); changed();
  };
  const addLink = () => { restore(); if (/^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(url)) cmd("createLink", url); setMenu(""); changed(); };
  const open = (m: "figure" | "link") => { remember(); setMenu(menu === m ? "" : m); setQ(""); };
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const figs = [{ id: "client", label: "Client name" }, { id: "period", label: "Period" }, ...MEASURES.map((m) => ({ id: m.id, label: m.label }))]
    .filter((f) => words.every((w) => f.label.toLowerCase().includes(w))).slice(0, 30);
  const B = ({ t, l, on, children }: { t: string; l: string; on: () => void; children: ReactNode }) => <button type="button" className="rt-b" title={t} aria-label={l} onMouseDown={keepFocus} onClick={on}>{children}</button>;
  return (
    <div className={`rt-edit${menu ? " open" : ""}`}>
      <div className="rt-bar" role="toolbar" aria-label={`Format ${label.toLowerCase()}`}>
        <B t="Title" l="Title" on={() => heading("h3")}>Title</B>
        <B t="Subtitle" l="Subtitle" on={() => heading("h4")}>Subtitle</B>
        <i className="rt-sep" />
        <B t="Bold (Ctrl+B)" l="Bold" on={() => run("bold")}><b>B</b></B>
        <B t="Italic (Ctrl+I)" l="Italic" on={() => run("italic")}><i>I</i></B>
        <B t="Underline (Ctrl+U)" l="Underline" on={() => run("underline")}><u>U</u></B>
        <i className="rt-sep" />
        <B t="Bullet list" l="Bullet list" on={() => run("insertUnorderedList")}>• List</B>
        <B t="Numbered list" l="Numbered list" on={() => run("insertOrderedList")}>1. List</B>
        <B t="Link" l="Link" on={() => open("link")}>Link</B>
        <B t="Put in a figure (or type @)" l="Put in a figure" on={() => open("figure")}>@ Figure</B>
      </div>
      {menu === "link" && (
        <div className="rt-pop" onMouseDown={(e) => e.stopPropagation()}>
          <input autoFocus aria-label="Link address" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } if (e.key === "Escape") { setMenu(""); restore(); } }} />
          <button type="button" className="btn small" onClick={addLink}>Add link</button>
        </div>
      )}
      {menu === "figure" && (
        <div className="rt-pop rt-figs" onMouseDown={(e) => e.stopPropagation()}>
          <input autoFocus aria-label="Find a figure" placeholder="Find a figure…" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setMenu(""); restore(); } if (e.key === "Enter" && figs[0]) { e.preventDefault(); addFigure(figs[0].id === "client" || figs[0].id === "period" || when === "this" ? figs[0].id : `${figs[0].id}:${when}`); } }} />
          <select aria-label="Which period" value={when} onChange={(e) => setWhen(e.target.value as When)}><option value="this">This period</option><option value="prior">Last period</option><option value="lastYear">Same period last year</option></select>
          <div className="rt-figlist" role="listbox" aria-label="Figures">
            {figs.map((f) => { const id = f.id === "client" || f.id === "period" || when === "this" ? f.id : `${f.id}:${when}`; return <button key={f.id} type="button" role="option" aria-selected={false} onClick={() => addFigure(id)}><span>{f.label}</span><em>{figureText(id, c)}</em></button>; })}
          </div>
        </div>
      )}
      <div ref={box} className="rt-box" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label} data-placeholder={placeholder}
        onInput={changed} onBlur={() => { remember(); changed(); }} onKeyUp={remember} onMouseUp={remember}
        onKeyDown={(e) => { if (e.key === "@") { e.preventDefault(); remember(); setMenu("figure"); setQ(""); } }}
        onPaste={(e) => { e.preventDefault(); cmd("insertText", e.clipboardData.getData("text/plain")); changed(); }}
        onDrop={(e) => { if (e.dataTransfer.types.includes("text/html") || e.dataTransfer.files.length) e.preventDefault(); }} />
    </div>
  );
}
