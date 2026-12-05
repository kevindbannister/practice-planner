// The strip along the bottom: the pages you opened most recently, newest first, one chip per page.
import { MODULE_LABELS } from "./navAreas";
import { PRACTICE_ITEMS, locate } from "./navItems";

export interface RecentTab { path: string; label: string }
export const RECENT_KEY = "pp.recent";
export const RECENT_MAX = 8;
const EVENT = "pp-recent-change";

const title = (s: string) => s.replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** A short name for a page: "Plan · Month", "Sales · Leads", "Clients · Acme Ltd". */
export function recentLabel(parts: string[], clientName?: (key: string) => string | undefined): string {
  const p = parts.filter(Boolean);
  if (!p.length || p[0] === "home") return "Home";
  const at = locate(p);
  const it = at && PRACTICE_ITEMS.find((i) => i.key === at.item);
  if (it) {
    const opt = at!.key ? it.views.flatMap((v) => v.items).find((o) => o.key === at!.key) : undefined;
    if (opt) return opt.label === it.label ? it.label : `${it.label} · ${opt.label}`;
    if (p[0] === "clients" && p[1]) return clientName?.(p[1]) || "Client";
    return p[1] ? `${it.label} · ${title(p[1])}` : it.label;
  }
  const base = MODULE_LABELS[p[0]] || title(p[0]);
  return p[1] ? `${base} · ${clientName?.(p[p.length - 1]) || title(p[1])}` : base;
}

/** Adds a page to the front of the list (once), keeping the newest few. Two routes to the same page
 *  ("#/plan" and "#/plan/week") show the same name, so a name appears once too: the latest visit wins. */
export function pushRecent(list: RecentTab[], tab: RecentTab, max = RECENT_MAX): RecentTab[] {
  return [tab, ...list.filter((t) => t.path !== tab.path && t.label !== tab.label)].slice(0, max);
}
export function dropRecent(list: RecentTab[], path: string): RecentTab[] { return list.filter((t) => t.path !== path); }

export function readRecent(): RecentTab[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    if (!Array.isArray(v)) return [];
    const seen = new Set<string>();
    return v.filter((t) => t && typeof t.path === "string" && typeof t.label === "string" && !seen.has(t.label) && (seen.add(t.label), true));
  } catch { return []; }
}
export function writeRecent(list: RecentTab[]): void {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* fine */ }
  try { window.dispatchEvent(new Event(EVENT)); } catch { /* fine */ }
}
export const RECENT_EVENT = EVENT;
