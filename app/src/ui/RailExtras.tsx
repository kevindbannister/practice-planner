// With the left rail: the handle that widens or narrows the page list beside it (dragged right down, the list folds
// away until a menu item is clicked again), and the strip of recently opened pages along the bottom.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon, useRoute } from "./bits";
import { useData } from "./data";
import { endPageDrag, startPageDrag } from "./SideMenuExtras";
import { locate } from "../lib/navItems";
import { RECENT_EVENT, dropRecent, pushRecent, readRecent, recentLabel, writeRecent, type RecentTab } from "../lib/recentTabs";

export const SIDE_W = 218;
const SIDE_MIN = 160;
const SIDE_MAX = 420;
const SIDE_FOLD = 120;
const SIDE_KEY = "pp.sidew";
const RAIL_RIGHT = 72; // where the page list starts: 6px gap + 60px rail + 6px gap

function readWidth(): number {
  try { const n = Number(localStorage.getItem(SIDE_KEY)); return n >= SIDE_MIN && n <= SIDE_MAX ? n : SIDE_W; } catch { return SIDE_W; }
}

// Whether the page list is folded away. Shared, so the main menu can offer an arrow to bring it back.
let foldedNow = false;
const foldSubs = new Set<() => void>();
const setFolded = (v: boolean) => { if (foldedNow === v) return; foldedNow = v; foldSubs.forEach((f) => f()); };
export const unfoldSide = () => setFolded(false);
export const useSideFolded = () => useSyncExternalStore((f) => { foldSubs.add(f); return () => { foldSubs.delete(f); }; }, () => foldedNow, () => false);

/** The arrow on the main menu that brings the folded page list back. Shows only while it's folded and there's a list. */
export function UnfoldSide({ where }: { where: "rail" | "bar" }) {
  const folded = useSideFolded();
  if (!folded) return null;
  return (
    <button type="button" className={`side-unfold side-unfold-${where}`} onClick={unfoldSide} aria-label="Show the page list again" title="Show the page list again">
      <Icon name="right" size={where === "rail" ? 18 : 16} />
    </button>
  );
}

export function SideResizer() {
  const { parts } = useRoute();
  const [width, setWidth] = useState(readWidth);
  const folded = useSideFolded();
  const drag = useRef(false);
  const item = locate(parts)?.item || parts[0] || "home";
  // a different page, or any click on the left menu, brings the list back
  useEffect(() => { setFolded(false); }, [item]);
  useEffect(() => {
    const f = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.(".lrail-item")) setFolded(false); };
    document.addEventListener("click", f, true);
    return () => document.removeEventListener("click", f, true);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--side-w", `${width}px`);
    root.toggleAttribute("data-side-folded", folded);
  }, [width, folded]);
  useEffect(() => () => { document.documentElement.style.removeProperty("--side-w"); document.documentElement.removeAttribute("data-side-folded"); setFolded(false); }, []);
  const save = (w: number) => { try { localStorage.setItem(SIDE_KEY, String(w)); } catch { /* fine */ } };
  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    drag.current = true;
    (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
    document.documentElement.setAttribute("data-side-drag", "");
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const w = e.clientX - RAIL_RIGHT;
    if (w < SIDE_FOLD) { drag.current = false; document.documentElement.removeAttribute("data-side-drag"); setFolded(true); setWidth(SIDE_W); save(SIDE_W); return; }
    setWidth(Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.round(w))));
  };
  const end = () => { if (!drag.current) return; drag.current = false; document.documentElement.removeAttribute("data-side-drag"); setWidth((w) => { save(w); return w; }); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); const w = width - 16; if (w < SIDE_MIN) setFolded(true); else { setWidth(w); save(w); } }
    if (e.key === "ArrowRight") { e.preventDefault(); const w = Math.min(SIDE_MAX, width + 16); setWidth(w); save(w); }
  };
  return (
    <div className="side-resizer" role="separator" aria-orientation="vertical" aria-label="Resize the page list" aria-valuenow={width} aria-valuemin={SIDE_MIN} aria-valuemax={SIDE_MAX}
      tabIndex={0} title="Drag to resize; drag all the way left to hide" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={key} onDoubleClick={() => { setWidth(SIDE_W); save(SIDE_W); }} />
  );
}

export function RecentBar() {
  const { parts } = useRoute();
  const { data } = useData();
  const [list, setList] = useState<RecentTab[]>(readRecent);
  const path = parts.filter(Boolean).join("/") || "home";
  const clientName = (k: string) => { const c = data.clients.find((x) => x.Key === k); return c ? String(c.Title) : undefined; };
  const label = recentLabel(parts, clientName);
  useEffect(() => { const next = pushRecent(readRecent(), { path, label }); setList(next); writeRecent(next); }, [path, label]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = () => setList(readRecent()); window.addEventListener(RECENT_EVENT, f); window.addEventListener("storage", f); return () => { window.removeEventListener(RECENT_EVENT, f); window.removeEventListener("storage", f); }; }, []);
  const close = (p: string) => { const next = dropRecent(list, p); setList(next); writeRecent(next); };
  return (
    <nav className="recent-bar" aria-label="Recently opened">
      <span className="recent-title"><Icon name="clock" size={14} />Recent</span>
      <div className="recent-tabs">
        {list.map((t) => (
          <span key={t.path} className={`recent-tab${t.path === path ? " on" : ""}`} draggable title="Drag onto the menu on the left to make it a favourite"
            onDragStart={(e) => startPageDrag(e, { to: `#/${t.path}`, label: t.label })} onDragEnd={endPageDrag}>
            <a href={`#/${t.path === "home" ? "home" : t.path}`} aria-current={t.path === path ? "page" : undefined} title={t.label}>{t.label}</a>
            {t.path !== path && <button type="button" aria-label={`Close ${t.label}`} onClick={() => close(t.path)}><Icon name="close" size={12} /></button>}
          </span>
        ))}
      </div>
    </nav>
  );
}
