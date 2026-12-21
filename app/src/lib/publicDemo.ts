// The public demo site: the same app as live, built with --public-demo, holding a made-up practice in the
// visitor's own browser. Nothing here talks to SharePoint, Outlook or any server; the data lives in localStorage.
import type { Bundle } from "./importer";

export const DEMO_STORE_KEY = "pp.demo";
export const DEMO_META_KEY = "pp.demo.meta";
/** How long a visitor's changes are kept before the demo goes back to the made-up practice. */
export const DEMO_KEEP_MS = 24 * 60 * 60 * 1000;

export type DemoMeta = { version: string; seededAt: number };

/** True when the demo should start again: never set up, a new version has gone up, or it's more than a day old. */
export function demoNeedsReset(meta: DemoMeta | undefined, version: string, now: number): boolean {
  if (!meta || typeof meta.seededAt !== "number") return true;
  if (meta.version !== version) return true;
  return now - meta.seededAt > DEMO_KEEP_MS || now < meta.seededAt;
}

export function readDemoMeta(raw: string | null): DemoMeta | undefined {
  if (!raw) return undefined;
  try {
    const m = JSON.parse(raw);
    return m && typeof m.version === "string" && typeof m.seededAt === "number" ? m : undefined;
  } catch {
    return undefined;
  }
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const shiftDay = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Moves every date in the sample practice so it sits the same distance from today as it did from the day the
 *  sample was made: deadlines stay "due soon" whenever someone opens the demo. */
export function shiftBundleDates(bundle: Bundle, today: Date): Bundle {
  if (!ISO_DAY.test(bundle.created)) return bundle;
  const made = Date.parse(`${bundle.created}T00:00:00Z`);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((now - made) / DAY_MS);
  if (!days) return bundle;
  const lists: Bundle["lists"] = {};
  for (const [list, rows] of Object.entries(bundle.lists)) {
    lists[list as keyof Bundle["lists"]] = (rows || []).map((row) => {
      const out: typeof row = {};
      for (const [k, v] of Object.entries(row)) out[k] = typeof v === "string" && ISO_DAY.test(v) ? shiftDay(v, days) : v;
      return out;
    });
  }
  return { ...bundle, created: shiftDay(bundle.created, days), lists };
}
