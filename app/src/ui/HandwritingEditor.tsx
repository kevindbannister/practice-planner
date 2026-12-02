// The handwriting editor: a page to write on with a pen (or finger, or mouse), several pens and colours, an eraser, pages, paper styles and full screen.
// It keeps the note in its own state and tells its parent about every change (the parent saves). The rules for the strokes are in lib/handwriting.ts.
import { PointerEvent as RPointerEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  COLOURS, DEFAULT_COLOUR, MAX_PAGES, NoteDoc, PAGE_H, PAGE_W, PAPERS, Paper, PenTool, Stroke, TOOLS, Tool, hits, toolInfo, widthAt,
} from "../lib/handwriting";

type Action =
  | { k: "add"; page: number; s: Stroke }
  | { k: "erase"; page: number; items: { i: number; s: Stroke }[] }
  | { k: "clear"; page: number; strokes: Stroke[] };

/* ---------- drawing ---------- */

function drawPaper(ctx: CanvasRenderingContext2D, paper: Paper) {
  ctx.save();
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.strokeStyle = "#d9e2ee"; ctx.fillStyle = "#c3cedd"; ctx.lineWidth = 1.2;
  if (paper === "lined") { ctx.beginPath(); for (let y = 130; y < PAGE_H; y += 46) { ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); } ctx.stroke(); ctx.strokeStyle = "#f2b8b8"; ctx.beginPath(); ctx.moveTo(110, 0); ctx.lineTo(110, PAGE_H); ctx.stroke(); }
  if (paper === "grid") { ctx.beginPath(); for (let x = 0; x <= PAGE_W; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, PAGE_H); } for (let y = 0; y <= PAGE_H; y += 40) { ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); } ctx.stroke(); }
  if (paper === "dots") { for (let x = 40; x < PAGE_W; x += 40) for (let y = 40; y < PAGE_H; y += 40) { ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill(); } }
  ctx.restore();
}

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
  const info = toolInfo(s.t), p = s.p, n = p.length / 3;
  ctx.save();
  ctx.globalAlpha = info.alpha; ctx.strokeStyle = s.c; ctx.fillStyle = s.c; ctx.lineCap = info.cap; ctx.lineJoin = "round";
  if (n === 1) { ctx.beginPath(); ctx.arc(p[0], p[1], widthAt(s.t, s.w, p[2]) / 2, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
  const mid = (i: number): [number, number] => [(p[i * 3] + p[i * 3 + 3]) / 2, (p[i * 3 + 1] + p[i * 3 + 4]) / 2];
  if (!info.pressure) {
    ctx.lineWidth = s.w; ctx.beginPath(); ctx.moveTo(p[0], p[1]);
    for (let i = 1; i < n - 1; i++) { const [mx, my] = mid(i); ctx.quadraticCurveTo(p[i * 3], p[i * 3 + 1], mx, my); }
    ctx.lineTo(p[(n - 1) * 3], p[(n - 1) * 3 + 1]); ctx.stroke(); ctx.restore(); return;
  }
  // a pen that answers to pressure: each little piece has its own width
  let [sx, sy] = [p[0], p[1]];
  for (let i = 1; i < n; i++) {
    const [ex, ey] = i === n - 1 ? [p[i * 3], p[i * 3 + 1]] : mid(i);
    ctx.lineWidth = widthAt(s.t, s.w, (p[(i - 1) * 3 + 2] + p[i * 3 + 2]) / 2);
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(p[i * 3], p[i * 3 + 1], ex, ey); ctx.stroke();
    [sx, sy] = [ex, ey];
  }
  ctx.restore();
}

function paint(canvas: HTMLCanvasElement, cssW: number, dpr: number, paper: Paper | null, strokes: Stroke[]) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const k = (cssW / PAGE_W) * dpr;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.clearRect(0, 0, PAGE_W, PAGE_H);
  if (paper) drawPaper(ctx, paper);
  for (const s of strokes) drawStroke(ctx, s);
}

/* ---------- the editor ---------- */

export type EditorProps = { doc: NoteDoc; title: string; subtitle: string; status: string; onDoc: (d: NoteDoc) => void; onTitle: (t: string) => void; onClose: () => void };

export function HandwritingEditor({ doc: initial, title, subtitle, status, onDoc, onTitle, onClose }: EditorProps) {
  const [doc, setDoc] = useState<NoteDoc>(initial);
  const [pageNo, setPageNo] = useState(0);
  const [tool, setTool] = useState<Tool>("pen");
  const [colour, setColour] = useState(DEFAULT_COLOUR);
  const [sizes, setSizes] = useState<Record<string, number>>(() => Object.fromEntries(TOOLS.map((t) => [t.tool, t.width])));
  const [penOnly, setPenOnly] = useState<boolean | null>(null); // null: switches on by itself the first time a pen is used
  const [sawPen, setSawPen] = useState(false);
  const [full, setFull] = useState(false);
  const [cssW, setCssW] = useState(700);
  const [undo, setUndo] = useState<Action[]>([]), [redo, setRedo] = useState<Action[]>([]);
  const shell = useRef<HTMLDivElement>(null), area = useRef<HTMLDivElement>(null), base = useRef<HTMLCanvasElement>(null), live = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ id: number; tool: Tool; stroke?: Stroke; removed: { i: number; s: Stroke }[]; orig: Stroke[] } | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>()); // fingers on the page: two together scroll it
  const panFrom = useRef<{ x: number; y: number } | null>(null);
  const docRef = useRef(doc); docRef.current = doc;
  const dpr = typeof window !== "undefined" ? Math.min(3, window.devicePixelRatio || 1) : 1;
  const page = doc.pages[Math.min(pageNo, doc.pages.length - 1)];
  const info = toolInfo(tool);
  const effectivePenOnly = penOnly ?? sawPen;

  const commit = useCallback((next: NoteDoc) => { docRef.current = next; setDoc(next); onDoc(next); }, [onDoc]);
  const setStrokes = (pg: number, strokes: Stroke[]) => commit({ ...docRef.current, pages: docRef.current.pages.map((p, i) => (i === pg ? { strokes } : p)) });

  // the page is as wide as the room allows, and scales with it
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const fit = () => setCssW(Math.max(280, Math.min(1100, el.clientWidth - (full ? 0 : 4))));
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, [full]);
  useLayoutEffect(() => {
    const pg = docRef.current.pages[Math.min(pageNo, docRef.current.pages.length - 1)];
    if (base.current) paint(base.current, cssW, dpr, doc.paper, pg.strokes);
    if (live.current) paint(live.current, cssW, dpr, null, []);
  }, [doc, pageNo, cssW, dpr]);

  /* full screen: the page covers the whole window, and the browser's own full screen is used where it has one */
  const goFull = (on: boolean) => {
    setFull(on);
    try { if (on) void shell.current?.requestFullscreen?.(); else if (document.fullscreenElement) void document.exitFullscreen(); } catch { /* the page still covers the window */ }
  };
  useEffect(() => {
    const sync = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  useEffect(() => { document.documentElement.classList.toggle("hnd-lock", full); return () => document.documentElement.classList.remove("hnd-lock"); }, [full]);

  /* undo and redo */
  const apply = (a: Action, back: boolean) => {
    const d = docRef.current, strokes = d.pages[a.page]?.strokes;
    if (!strokes) return;
    if (a.k === "add") setStrokes(a.page, back ? strokes.filter((s) => s !== a.s) : [...strokes, a.s]);
    else if (a.k === "clear") setStrokes(a.page, back ? a.strokes : []);
    else if (back) { const out = [...strokes]; for (const it of [...a.items].sort((x, y) => x.i - y.i)) out.splice(Math.min(it.i, out.length), 0, it.s); setStrokes(a.page, out); }
    else setStrokes(a.page, strokes.filter((s) => !a.items.some((it) => it.s === s)));
    setPageNo(a.page);
  };
  const doUndo = () => { const a = undo[undo.length - 1]; if (!a) return; apply(a, true); setUndo(undo.slice(0, -1)); setRedo([...redo, a]); };
  const doRedo = () => { const a = redo[redo.length - 1]; if (!a) return; apply(a, false); setRedo(redo.slice(0, -1)); setUndo([...undo, a]); };
  const record = (a: Action) => { setUndo((u) => [...u.slice(-59), a]); setRedo([]); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); doUndo(); } else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); doRedo(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => { if (!full) return; const esc = (e: KeyboardEvent) => { if (e.key === "Escape") goFull(false); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }, [full]);

  /* writing */
  const at = (e: { clientX: number; clientY: number }) => {
    const r = (live.current || base.current)!.getBoundingClientRect(), k = r.width / PAGE_W;
    return [(e.clientX - r.left) / k, (e.clientY - r.top) / k] as const;
  };
  const eraserR = () => sizes.eraser / 2;
  const erase = (x: number, y: number) => {
    const d = drawing.current; if (!d) return;
    const pg = Math.min(pageNo, docRef.current.pages.length - 1), cur = docRef.current.pages[pg].strokes;
    const gone = hits(cur, x, y, eraserR());
    if (!gone.length) return;
    for (const i of gone) d.removed.push({ i: d.orig.indexOf(cur[i]), s: cur[i] });
    setStrokes(pg, cur.filter((_, i) => !gone.includes(i)));
  };
  const centre = () => { const all = [...fingers.current.values()]; return { x: all.reduce((a, f) => a + f.x, 0) / all.length, y: all.reduce((a, f) => a + f.y, 0) / all.length }; };
  const down = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "pen") setSawPen(true);
    if (e.pointerType === "touch") {
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); e.currentTarget.setPointerCapture(e.pointerId);
      if (fingers.current.size >= 2) { // a second finger: whatever the first was drawing is dropped, and the two scroll the page
        const d = drawing.current;
        if (d) { drawing.current = null; if (d.tool === "eraser") setStrokes(Math.min(pageNo, docRef.current.pages.length - 1), d.orig); if (live.current) paint(live.current, cssW, dpr, null, []); }
        panFrom.current = centre(); return;
      }
      if (effectivePenOnly) return; // with only a pen allowed to write, one finger does nothing
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    const t: Tool = e.pointerType === "pen" && (e.buttons & 32) ? "eraser" : tool; // the pen's own eraser end or button
    const [x, y] = at(e), pr = e.pointerType === "pen" && e.pressure > 0 ? e.pressure : 0.5;
    const pg = Math.min(pageNo, docRef.current.pages.length - 1);
    drawing.current = { id: e.pointerId, tool: t, removed: [], orig: docRef.current.pages[pg].strokes };
    if (t === "eraser") erase(x, y);
    else { drawing.current.stroke = { t: t as PenTool, c: colour, w: sizes[t], p: [x, y, pr] }; paint(live.current!, cssW, dpr, null, [drawing.current.stroke]); }
  };
  const move = (e: RPointerEvent<HTMLCanvasElement>) => {
    const f = fingers.current.get(e.pointerId);
    if (f) {
      f.x = e.clientX; f.y = e.clientY;
      if (fingers.current.size >= 2) { const c = centre(), from = panFrom.current; if (from) area.current?.scrollBy(from.x - c.x, from.y - c.y); panFrom.current = c; return; }
    }
    const d = drawing.current;
    if (!d || d.id !== e.pointerId) return;
    const evs = (e.nativeEvent as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents?.() || [e.nativeEvent];
    for (const ev of evs.length ? evs : [e.nativeEvent]) {
      const [x, y] = at(ev);
      if (d.tool === "eraser") erase(x, y);
      else if (d.stroke) {
        const p = d.stroke.p, lx = p[p.length - 3], ly = p[p.length - 2];
        if (Math.hypot(x - lx, y - ly) < 0.8) continue;
        p.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, e.pointerType === "pen" && ev.pressure > 0 ? Math.round(ev.pressure * 100) / 100 : 0.5);
      }
    }
    if (d.stroke) paint(live.current!, cssW, dpr, null, [d.stroke]);
  };
  const up = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (fingers.current.delete(e.pointerId) && fingers.current.size < 2) panFrom.current = null;
    const d = drawing.current;
    if (!d || d.id !== e.pointerId) return;
    drawing.current = null;
    const pg = Math.min(pageNo, docRef.current.pages.length - 1);
    if (d.tool === "eraser") { if (d.removed.length) record({ k: "erase", page: pg, items: d.removed }); return; }
    if (d.stroke) { record({ k: "add", page: pg, s: d.stroke }); setStrokes(pg, [...docRef.current.pages[pg].strokes, d.stroke]); }
    if (live.current) paint(live.current, cssW, dpr, null, []);
  };

  /* pages */
  const addPage = () => { if (doc.pages.length >= MAX_PAGES) return; commit({ ...doc, pages: [...doc.pages, { strokes: [] }] }); setPageNo(doc.pages.length); setUndo([]); setRedo([]); };
  const deletePage = () => {
    if (doc.pages.length < 2) return;
    if (page.strokes.length && !window.confirm(`Delete page ${pageNo + 1}? Everything written on it will be lost.`)) return;
    commit({ ...doc, pages: doc.pages.filter((_, i) => i !== pageNo) }); setPageNo(Math.max(0, pageNo - 1)); setUndo([]); setRedo([]);
  };
  const clearPage = () => {
    if (!page.strokes.length) return;
    if (!window.confirm("Clear this page? You can still undo it.")) return;
    record({ k: "clear", page: pageNo, strokes: page.strokes }); setStrokes(pageNo, []);
  };
  const png = () => {
    const c = document.createElement("canvas"); c.width = PAGE_W * 2; c.height = PAGE_H * 2;
    paint(c, PAGE_W, 2, doc.paper, page.strokes);
    c.toBlob((b) => { if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `${(title || "note").replace(/[^\w -]+/g, "").trim() || "note"} - page ${pageNo + 1}.png`; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, "image/png");
  };

  const sampleOf = useMemo(() => (t: Tool) => { const i = toolInfo(t); return { width: Math.min(12, Math.max(2, (t === "eraser" ? 12 : sizes[t]) / (t === "highlighter" ? 3 : 1.4))), opacity: i.alpha }; }, [sizes]);

  return (
    <div ref={shell} className={`hnd${full ? " full" : ""}`}>
      <div className="hnd-bar">
        <button type="button" className="btn small" onClick={onClose}>← Notes</button>
        <input className="input hnd-title" aria-label="Note title" placeholder="Untitled note" value={title} onChange={(e) => onTitle(e.target.value)} />
        <span className="muted hnd-sub">{subtitle}</span>
        <span className={`chip hnd-status${status === "Saved" ? " green" : status.startsWith("Couldn") ? " red" : ""}`} role="status">{status}</span>
        <span className="hnd-spacer" />
        <button type="button" className="btn small" onClick={doUndo} disabled={!undo.length} aria-label="Undo">Undo</button>
        <button type="button" className="btn small" onClick={doRedo} disabled={!redo.length} aria-label="Redo">Redo</button>
        <button type="button" className="btn small primary" onClick={() => goFull(!full)} aria-pressed={full}>{full ? "Exit full screen" : "Full screen"}</button>
      </div>
      <div className="hnd-bar hnd-tools" role="toolbar" aria-label="Pens and colours">
        <div className="hnd-group" role="group" aria-label="Pen">
          {TOOLS.map((t) => (
            <button key={t.tool} type="button" className={`hnd-tool${tool === t.tool ? " on" : ""}`} aria-pressed={tool === t.tool} onClick={() => setTool(t.tool)} title={t.label}>
              <span className="hnd-sample" style={{ height: sampleOf(t.tool).width, background: t.tool === "eraser" ? "#b6bcc8" : colour, opacity: sampleOf(t.tool).opacity }} aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
        <div className="hnd-group" role="group" aria-label="Colour">
          {COLOURS.map((c) => <button key={c} type="button" className={`hnd-swatch${colour === c && tool !== "eraser" ? " on" : ""}`} style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={colour === c} onClick={() => { setColour(c); if (tool === "eraser") setTool("pen"); }} />)}
          <label className="hnd-swatch hnd-custom" title="Any colour"><input type="color" aria-label="Choose any colour" value={/^#[0-9a-f]{6}$/i.test(colour) ? colour : "#000000"} onChange={(e) => { setColour(e.target.value); if (tool === "eraser") setTool("pen"); }} /></label>
        </div>
        <label className="hnd-group hnd-size"><span className="muted">{tool === "eraser" ? "Eraser size" : "Thickness"}</span>
          <input type="range" min={info.min} max={info.max} step="0.5" value={sizes[tool]} onChange={(e) => setSizes({ ...sizes, [tool]: Number(e.target.value) })} aria-label="Thickness" /></label>
      </div>
      <div className="hnd-bar hnd-tools">
        <div className="hnd-group" role="group" aria-label="Pages">
          <button type="button" className="btn small" onClick={() => setPageNo(Math.max(0, pageNo - 1))} disabled={pageNo === 0} aria-label="Previous page">‹</button>
          <span className="hnd-pageno" aria-live="polite">Page {pageNo + 1} of {doc.pages.length}</span>
          <button type="button" className="btn small" onClick={() => setPageNo(Math.min(doc.pages.length - 1, pageNo + 1))} disabled={pageNo >= doc.pages.length - 1} aria-label="Next page">›</button>
          <button type="button" className="btn small" onClick={addPage}>Add page</button>
          <button type="button" className="btn small" onClick={deletePage} disabled={doc.pages.length < 2}>Delete page</button>
        </div>
        <label className="hnd-group"><span className="muted">Paper</span>
          <select className="input" value={doc.paper} onChange={(e) => commit({ ...doc, paper: e.target.value as Paper })} aria-label="Paper">{PAPERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="hnd-group" title="When on, only the pen writes, so a resting hand does no harm. Two fingers scroll the page either way"><input type="checkbox" checked={effectivePenOnly} onChange={(e) => setPenOnly(e.target.checked)} /><span>Pen only (two fingers scroll)</span></label>
        <span className="hnd-spacer" />
        <button type="button" className="btn small" onClick={clearPage} disabled={!page.strokes.length}>Clear page</button>
        <button type="button" className="btn small" onClick={png}>Download page (PNG)</button>
      </div>
      <div className="hnd-area" ref={area}>
        <div className="hnd-sheet" style={{ width: cssW, height: (cssW * PAGE_H) / PAGE_W }}>
          <canvas ref={base} className="hnd-canvas" width={Math.round(cssW * dpr)} height={Math.round(((cssW * PAGE_H) / PAGE_W) * dpr)} style={{ width: cssW, height: (cssW * PAGE_H) / PAGE_W }} aria-hidden="true" />
          <canvas ref={live} className={`hnd-canvas hnd-live${tool === "eraser" ? " eraser" : ""}`} width={Math.round(cssW * dpr)} height={Math.round(((cssW * PAGE_H) / PAGE_W) * dpr)} style={{ width: cssW, height: (cssW * PAGE_H) / PAGE_W }}
            role="img" aria-label={`Page ${pageNo + 1} of the note: draw here with a pen, finger or mouse`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} />
        </div>
      </div>
    </div>
  );
}
