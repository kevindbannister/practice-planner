// A section's pages in one menu: a panel under the button on a computer, a sheet up from the bottom on a phone.
// It replaces the second row of tabs (see the Plan menu in the top bar).
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./bits";
import type { MenuGroup } from "../lib/planMenu";

export function useMedia(query: string): boolean {
  const get = () => typeof matchMedia === "function" && matchMedia(query).matches;
  const [on, setOn] = useState(get);
  useEffect(() => { const m = matchMedia(query); const f = () => setOn(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, [query]);
  return on;
}

export function PageMenu({ groups, current, label, className = "", children, title, side, here }: { groups: MenuGroup[]; current: string; label: string; className?: string; children: ReactNode; title?: string; side?: boolean; here?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 8 });
  const phone = useMedia("(max-width: 720px)");
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || phone || !btn.current) return;
    const r = btn.current.getBoundingClientRect(), w = Math.min(panel.current?.offsetWidth || 640, window.innerWidth - 16);
    setPos(side ? { top: Math.max(8, Math.min(r.top, window.innerHeight - (panel.current?.offsetHeight || 300) - 8)), left: r.right + 8 } : { top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) });
  }, [open, phone, side]);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const away = (e: Event) => { const t = e.target as Node; if (!panel.current?.contains(t) && !btn.current?.contains(t)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { close(); btn.current?.focus(); } };
    document.addEventListener("mousedown", away); document.addEventListener("touchstart", away);
    window.addEventListener("keydown", key); window.addEventListener("hashchange", close); window.addEventListener("resize", close);
    panel.current?.querySelector<HTMLElement>("a[aria-current], a")?.focus();
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("touchstart", away); window.removeEventListener("keydown", key); window.removeEventListener("hashchange", close); window.removeEventListener("resize", close); };
  }, [open]);
  return (
    <>
      <button ref={btn} type="button" className={`pm-btn ${className}${open ? " open" : ""}`} aria-haspopup="menu" aria-expanded={open} aria-current={here ? "page" : undefined} aria-label={`${label}: choose a page`} title={title} onClick={() => setOpen((o) => !o)}>
        {children}
        {!side && <svg className="nv-caret" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </button>
      {open && createPortal(
        <>
          {phone && <div className="pm-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}
          <div ref={panel} className={`pm-panel${phone ? " sheet" : ""}`} role="menu" aria-label={`${label} pages`} style={phone ? undefined : { top: pos.top, left: pos.left }}>
            {phone && <div className="pm-grab" aria-hidden="true" />}
            <div className="pm-cols">
              {groups.map((g) => (
                <div key={g.label} className="pm-group">
                  {g.label && <div className="pm-head">{g.label}</div>}
                  {g.items.map((i) => (
                    <a key={i.key} role="menuitem" href={i.to} aria-current={current === i.key ? "page" : undefined} onClick={() => setOpen(false)}>
                      {i.label}{i.badge ? <span className="chip amber">{i.badge}</span> : null}
                      {current === i.key && <Icon name="check" size={14} />}
                    </a>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </>, document.body)}
    </>
  );
}
