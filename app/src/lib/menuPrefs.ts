// Each person's own menu choices, kept on this device: which page a menu item opens on (Clients could open on Active clients
// or a saved view rather than Groups), and their favourite pages, listed at the top of the second menu. Each favourite belongs
// to the menu section its page is in (a client's page to Clients, a sales view to Sales), worked out from its address, and
// shows only in that section's menu.
import { useSyncExternalStore } from "react";
import { locate } from "./navItems";

export type Favourite = { to: string; label: string };
export type MenuPrefs = { defaults: Record<string, string>; favourites: Favourite[] };
export const MENU_PREFS_KEY = "pp.menuprefs";
export const FAVOURITES_MAX = 40; // across all sections
const EVENT = "pp-menuprefs-change";
const EMPTY: MenuPrefs = { defaults: {}, favourites: [] };

const isHash = (v: unknown): v is string => typeof v === "string" && /^#\/[^\s]*$/.test(v) && v.length < 400;

/** Reads saved choices, dropping anything damaged. */
export function readMenuPrefs(raw: string | null | undefined): MenuPrefs {
  try {
    const o = JSON.parse(raw || "{}") as Record<string, unknown>;
    const defaults: Record<string, string> = {};
    if (o.defaults && typeof o.defaults === "object") for (const [k, v] of Object.entries(o.defaults as Record<string, unknown>)) if (/^[a-z]+$/.test(k) && isHash(v)) defaults[k] = v;
    const favourites = (Array.isArray(o.favourites) ? o.favourites : [])
      .filter((f): f is Favourite => !!f && typeof f === "object" && isHash((f as Favourite).to) && typeof (f as Favourite).label === "string" && !!(f as Favourite).label.trim())
      .map((f) => ({ to: f.to, label: f.label.trim().slice(0, 80) }))
      .slice(0, FAVOURITES_MAX);
    return { defaults, favourites };
  } catch { return EMPTY; }
}

/** The menu section a page belongs to: its menu item (clients, plan, tasks, sales...), or else the first part of its address. */
export function sectionOf(to: string): string {
  const parts = String(to || "").replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean);
  return locate(parts)?.item || parts[0] || "home";
}
/** The favourites that show in a section's menu, in their saved order. */
export const favouritesIn = (list: Favourite[], section: string): Favourite[] => list.filter((f) => sectionOf(f.to) === section);

/** Adds a page to the end of the favourites (a page already there keeps its place); false when the list is full. */
export function addFavourite(list: Favourite[], fav: Favourite): Favourite[] {
  if (!isHash(fav.to) || list.some((f) => f.to === fav.to) || list.length >= FAVOURITES_MAX) return list;
  return [...list, { to: fav.to, label: fav.label.trim().slice(0, 80) || fav.to }];
}
export const removeFavourite = (list: Favourite[], to: string): Favourite[] => list.filter((f) => f.to !== to);
/** Moves a favourite one place up (-1) or down (+1) among the favourites of its own section (others keep their places). */
export function moveFavourite(list: Favourite[], to: string, by: -1 | 1): Favourite[] {
  const i = list.findIndex((f) => f.to === to);
  if (i < 0) return list;
  const sec = sectionOf(to);
  let j = i + by;
  while (j >= 0 && j < list.length && sectionOf(list[j].to) !== sec) j += by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
/** Sets (or, with "" or the standard page, clears) the page a menu item opens on. */
export function withDefault(d: Record<string, string>, item: string, to: string, standard: string): Record<string, string> {
  const next = { ...d };
  if (!to || to === standard) delete next[item]; else next[item] = to;
  return next;
}

let cache: { raw: string | null; prefs: MenuPrefs } = { raw: null, prefs: EMPTY };
export function loadMenuPrefs(): MenuPrefs {
  let raw: string | null = null;
  try { raw = localStorage.getItem(MENU_PREFS_KEY); } catch { /* not kept */ }
  if (raw !== cache.raw) cache = { raw, prefs: readMenuPrefs(raw) };
  return cache.prefs;
}
export function saveMenuPrefs(p: MenuPrefs): void {
  try { localStorage.setItem(MENU_PREFS_KEY, JSON.stringify(p)); } catch { /* this visit only */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}
export function useMenuPrefs(): MenuPrefs {
  return useSyncExternalStore((f) => { window.addEventListener(EVENT, f); window.addEventListener("storage", f); return () => { window.removeEventListener(EVENT, f); window.removeEventListener("storage", f); }; }, loadMenuPrefs, () => EMPTY);
}
export const updateMenuPrefs = (f: (p: MenuPrefs) => MenuPrefs) => saveMenuPrefs(f(loadMenuPrefs()));

/** Where a menu item goes when clicked: the page chosen for it, or its standard page. */
export const menuHref = (p: MenuPrefs, item: string, standard: string): string => p.defaults[item] || standard;
