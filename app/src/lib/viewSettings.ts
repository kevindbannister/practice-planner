// The parts of a view that aren't about one page: which saved view opens the page (the default), which are pinned to the menu, and a link that
// carries a view's arrangement so someone else sees exactly the same thing. Pure; the Jobs and Tasks pages share it.

/** What every saved view has. Pages add their own fields (view, prefs...). */
export type SavedFlags = { name: string; pin?: boolean; def?: boolean };

/** Read the flags of a stored saved view (anything that isn't `true` is off). */
export const readFlags = (o: Record<string, unknown>): { pin?: true; def?: true } => ({ ...(o.pin === true ? { pin: true as const } : {}), ...(o.def === true ? { def: true as const } : {}) });

/** Pin or unpin a saved view. */
export function togglePin<T extends SavedFlags>(list: T[], name: string): T[] {
  return list.map((s) => (s.name === name ? withFlag(s, "pin", !s.pin) : s));
}

/** Make a saved view the one the page opens with, or stop it being so. Only one can be the default. */
export function toggleDefault<T extends SavedFlags>(list: T[], name: string): T[] {
  const on = !list.find((s) => s.name === name)?.def;
  return list.map((s) => withFlag(s, "def", on && s.name === name));
}

function withFlag<T extends SavedFlags>(s: T, flag: "pin" | "def", on: boolean): T {
  const { [flag]: _old, ...rest } = s;
  return (on ? { ...rest, [flag]: true } : rest) as T;
}

/** Saving a view under a name keeps that name's pin and default. */
export function saveAs<T extends SavedFlags>(list: T[], view: T): T[] {
  const old = list.find((s) => s.name === view.name);
  const kept = { ...view, ...(old?.pin ? { pin: true } : {}), ...(old?.def ? { def: true } : {}) };
  return [...list.filter((s) => s.name !== view.name), kept];
}

export const defaultOf = <T extends SavedFlags>(list: T[]): T | undefined => list.find((s) => s.def);

// ---- links

const MAX_LINK = 6000;

/** A view's arrangement as text for a link (base64url of JSON). */
export function encodeView(v: unknown): string {
  const json = JSON.stringify(v);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The arrangement from a link, or undefined when it's missing, too long or damaged. The page still checks every field (readPrefs). */
export function decodeView(text: string | null | undefined): Record<string, unknown> | undefined {
  if (!text || text.length > MAX_LINK || !/^[A-Za-z0-9_-]+$/.test(text)) return undefined;
  try {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(escape(atob(b64)));
    const o = JSON.parse(json);
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : undefined;
  } catch { return undefined; }
}

/** The full address of a view: the page's own address with the arrangement in `?view=`. */
export const viewLink = (origin: string, hashPath: string, v: unknown) => `${origin}#/${hashPath.replace(/^#?\/?/, "")}?view=${encodeView(v)}`;
