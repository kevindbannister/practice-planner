// Extras for the second menu (the list beside the left rail): favourite pages at the top, the Clients menu's saved views,
// a small button on a section's heading to choose which page that section opens on and to manage favourites, and dropping
// a page from the Recent bar onto the menu to make it a favourite.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, useRoute } from "./bits";
import { readSetting, useData } from "./data";
import { VIEWS_KEY, readViews } from "../lib/clientFilter";
import { navItem } from "../lib/navItems";
import { recentLabel } from "../lib/recentTabs";
import { addFavourite, favouritesIn, moveFavourite, removeFavourite, sectionOf, updateMenuPrefs, useMenuPrefs, withDefault, type Favourite } from "../lib/menuPrefs";
import { useStripSlot } from "./StripSlot";

/** The sections whose heading has the button. */
export const MENU_PREF_ITEMS = ["clients", "tasks", "plan", "sales", "reports"];
const PAGE_TYPE = "application/x-pp-page";

/** The address of the page you're on, as a menu link would write it. */
function useHere(): string {
  useRoute();
  return typeof window === "undefined" ? "" : window.location.hash || "#/";
}

/** The favourites for the section you're in: a client's page shows under Clients, a sales view under Sales, and so on. */
export function SideFavourites() {
  const { favourites } = useMenuPrefs();
  const here = useHere();
  const mine = favouritesIn(favourites, sectionOf(here));
  if (!mine.length) return null;
  return (
    <div className="sx-section sx-favs">
      <div className="sx-label"><Icon name="star" size={12} />Favourites</div>
      {mine.map((f) => (
        <div key={f.to} className="sx-fav">
          <a className="rail-link sx-link" href={f.to} aria-current={f.to === here ? "page" : undefined} title={f.label}><span className="rail-name">{f.label}</span></a>
          <button type="button" className="sx-fav-x" aria-label={`Remove ${f.label} from favourites`} title="Remove from favourites" onClick={() => updateMenuPrefs((p) => ({ ...p, favourites: removeFavourite(p.favourites, f.to) }))}><Icon name="close" size={11} /></button>
        </div>
      ))}
    </div>
  );
}

const viewHref = (name: string) => `#/clients/all?view=${encodeURIComponent(name)}`;

export function ClientViewsSection() {
  const { data } = useData();
  const views = readViews(readSetting<unknown>(data.settings, VIEWS_KEY));
  const here = useHere();
  return (
    <div className="sx-section">
      <div className="sx-label">Saved views</div>
      {views.length
        ? views.map((v) => <a key={v.name} className="rail-link sx-link" href={viewHref(v.name)} aria-current={viewHref(v.name) === here ? "page" : undefined}><span className="rail-name">{v.name}</span></a>)
        : <p className="sx-empty">No saved views yet.</p>}
    </div>
  );
}

/** The small button on a section's heading, and its pop-up. */
export function MenuPrefsButton({ itemKey }: { itemKey: string }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const it = navItem(itemKey);
  if (!it) return null;
  return (
    <>
      <button ref={btn} type="button" className="sx-head-btn" aria-label={`${it.label} menu options`} title="Menu options" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
        <Icon name="sliders" size={14} />
      </button>
      {open && <MenuPrefsPopup itemKey={itemKey} anchor={btn.current} onClose={() => setOpen(false)} />}
    </>
  );
}

function MenuPrefsPopup({ itemKey, anchor, onClose }: { itemKey: string; anchor: HTMLElement | null; onClose: () => void }) {
  const it = navItem(itemKey)!;
  const { defaults, favourites } = useMenuPrefs();
  const { data } = useData();
  const { parts, query } = useRoute();
  const here = useHere();
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const r = anchor?.getBoundingClientRect();
    if (!r) return;
    const w = 300;
    setPos({ left: Math.max(8, Math.min(window.innerWidth - w - 8, r.left - 8)), top: Math.min(r.bottom + 6, window.innerHeight - 120) });
  }, [anchor]);
  useEffect(() => {
    const f = (e: MouseEvent) => { const t = e.target as Node; if (!box.current?.contains(t) && !anchor?.contains(t)) onClose(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", f); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", f); window.removeEventListener("keydown", k); };
  }, [anchor, onClose]);
  const options: { to: string; label: string }[] = it.views.flatMap((g) => g.items.map((o) => ({ to: o.to, label: g.items.length > 1 && g.label !== o.label ? `${g.label} · ${o.label}` : o.label })));
  if (itemKey === "clients") for (const v of readViews(readSetting<unknown>(data.settings, VIEWS_KEY))) options.push({ to: viewHref(v.name), label: `Saved view · ${v.name}` });
  const chosen = defaults[itemKey] && options.some((o) => o.to === defaults[itemKey]) ? defaults[itemKey] : it.to;
  const setDefault = (to: string) => updateMenuPrefs((p) => ({ ...p, defaults: withDefault(p.defaults, itemKey, to, it.to) }));
  const setFavs = (f: (l: Favourite[]) => Favourite[]) => updateMenuPrefs((p) => ({ ...p, favourites: f(p.favourites) }));
  const clientName = (k: string) => { const c = data.clients.find((x) => x.Key === k); return c ? String(c.Title) : undefined; };
  const hereLabel = parts[0] === "clients" && query.get("view") ? `Clients · ${query.get("view")}` : recentLabel(parts, clientName);
  const hereSaved = favourites.some((f) => f.to === here);
  const mine = favouritesIn(favourites, itemKey);
  const hereElsewhere = sectionOf(here) !== itemKey ? navItem(sectionOf(here))?.label || "its own section" : "";
  return createPortal(
    <div ref={box} className="sx-pop" role="dialog" aria-label={`${it.label} menu options`} style={{ left: pos.left, top: pos.top }}>
      <h3>When I click {it.label}, open</h3>
      <div className="sx-opts" role="radiogroup">
        {options.map((o) => (
          <label key={o.to} className={chosen === o.to ? "on" : ""}>
            <input type="radio" name={`sx-default-${itemKey}`} checked={chosen === o.to} onChange={() => setDefault(o.to)} />
            <span>{o.label}</span>{o.to === it.to && <small>standard</small>}
          </label>
        ))}
      </div>
      <h3>{it.label} favourites</h3>
      {mine.length ? (
        <ul className="sx-favlist">
          {mine.map((f, i) => (
            <li key={f.to}>
              <a href={f.to} title={f.label}>{f.label}</a>
              <button type="button" aria-label={`Move ${f.label} up`} disabled={i === 0} onClick={() => setFavs((l) => moveFavourite(l, f.to, -1))}><Icon name="up" size={12} /></button>
              <button type="button" aria-label={`Move ${f.label} down`} disabled={i === mine.length - 1} onClick={() => setFavs((l) => moveFavourite(l, f.to, 1))}><Icon name="down" size={12} /></button>
              <button type="button" aria-label={`Remove ${f.label}`} onClick={() => setFavs((l) => removeFavourite(l, f.to))}><Icon name="close" size={12} /></button>
            </li>
          ))}
        </ul>
      ) : <p className="sx-empty">No favourites yet.</p>}
      <button type="button" className="btn small" disabled={hereSaved} onClick={() => setFavs((l) => addFavourite(l, { to: here, label: hereLabel }))}>
        <Icon name="star" size={13} />{hereSaved ? "This page is a favourite" : `Add “${hereLabel}”`}
      </button>
      {hereElsewhere && !hereSaved && <p className="sx-hint">This page belongs to {hereElsewhere}, so it will show in that menu.</p>}
      <p className="sx-hint">Or drag a page from the Recent bar at the bottom onto this menu. Each favourite shows in the menu of the section its page is in. Kept on this device.</p>
    </div>,
    document.body,
  );
}

/** Starts dragging a page (a Recent bar tab) that can be dropped on the second menu. */
export function startPageDrag(e: React.DragEvent, fav: Favourite) {
  e.dataTransfer.setData(PAGE_TYPE, JSON.stringify(fav));
  e.dataTransfer.setData("text/uri-list", new URL(fav.to, window.location.href).href);
  e.dataTransfer.effectAllowed = "copyLink";
  document.documentElement.setAttribute("data-page-drag", "");
}
export const endPageDrag = () => document.documentElement.removeAttribute("data-page-drag");

/** Lets the second menu take a dropped page as a favourite. */
export function SideDrop() {
  const slot = useStripSlot();
  useEffect(() => {
    if (!slot) return;
    const ok = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes(PAGE_TYPE);
    const over = (e: DragEvent) => { if (!ok(e)) return; e.preventDefault(); e.dataTransfer!.dropEffect = "copy"; slot.classList.add("sx-drop-over"); };
    const leave = (e: DragEvent) => { if (!slot.contains(e.relatedTarget as Node)) slot.classList.remove("sx-drop-over"); };
    const drop = (e: DragEvent) => {
      if (!ok(e)) return;
      e.preventDefault();
      slot.classList.remove("sx-drop-over");
      endPageDrag();
      try { const f = JSON.parse(e.dataTransfer!.getData(PAGE_TYPE)) as Favourite; updateMenuPrefs((p) => ({ ...p, favourites: addFavourite(p.favourites, f) })); } catch { /* not a page */ }
    };
    slot.addEventListener("dragover", over); slot.addEventListener("dragleave", leave); slot.addEventListener("drop", drop);
    return () => { slot.removeEventListener("dragover", over); slot.removeEventListener("dragleave", leave); slot.removeEventListener("drop", drop); };
  }, [slot]);
  return null;
}
