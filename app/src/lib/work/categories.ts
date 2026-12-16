// Task categories: where a task belongs when it isn't for a client (Admin, Marketing, Sales...). The practice keeps its own list in
// Settings > Task categories. A task stores the category's name (column Category) with Area "practice" and no client.
export const CATEGORIES_KEY = "tasks.categories";
export const DEFAULT_CATEGORIES = ["Admin", "Marketing", "Sales"];
export const MAX_CATEGORIES = 40;
const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

/** The saved list, tidied: names trimmed, blanks and repeats (any case) dropped. Never saved yet gives the starting list. */
export function readCategories(v: unknown): string[] {
  if (v == null) return [...DEFAULT_CATEGORIES];
  if (!Array.isArray(v)) return [...DEFAULT_CATEGORIES];
  const seen = new Set<string>(), out: string[] = [];
  for (const x of v) { const n = clean(x); if (n && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); out.push(n); } }
  return out.slice(0, MAX_CATEGORIES);
}
/** Why a new or renamed category can't be saved ("" when it can). */
export function categoryProblem(name: string, list: string[], was = ""): string {
  const n = clean(name);
  if (!n) return "Give the category a name.";
  if (list.some((x) => x.toLowerCase() === n.toLowerCase() && x.toLowerCase() !== was.toLowerCase())) return `There's already a category called ${n}.`;
  if (!was && list.length >= MAX_CATEGORIES) return `You can have up to ${MAX_CATEGORIES} categories.`;
  return "";
}
export const tidyCategory = clean;

/** Who a task is for, as one value: "c:<client key>" or "cat:<category name>" ("" for neither yet). */
export type Who = { clientKey?: string; category?: string };
export const whoValue = (w: Who) => (w.clientKey ? `c:${w.clientKey}` : w.category ? `cat:${w.category}` : "");
export const whoOfValue = (v: string): Who => (v.startsWith("c:") ? { clientKey: v.slice(2) } : v.startsWith("cat:") ? { category: v.slice(4) } : {});
export const CAT_PREFIX = "cat:";

/** Search: names that start with what's typed first, then names with a word starting with it, then anywhere in the name. */
export function rankMatches<T>(list: T[], q: string, name: (x: T) => string, limit = 8): T[] {
  const s = q.trim().toLowerCase();
  if (!s) return list.slice(0, limit);
  const score = (x: T) => { const n = name(x).toLowerCase(); return n.startsWith(s) ? 0 : n.split(/[\s&().,'-]+/).some((w) => w.startsWith(s)) ? 1 : n.includes(s) ? 2 : 9; };
  return list.map((x) => [score(x), x] as const).filter(([sc]) => sc < 9).sort((a, b) => a[0] - b[0] || name(a[1]).localeCompare(name(b[1]))).slice(0, limit).map(([, x]) => x);
}
