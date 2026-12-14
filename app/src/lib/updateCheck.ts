// Spotting that a newer version of the app has been published, so an open tab can offer to reload instead of
// quietly showing yesterday's version. Each build writes version.json with its version number and a build id;
// the running app carries the same build id and compares it with the published one.

export type Published = { version: string; build: string };

/** The published version, read safely: anything odd reads as "can't tell" (null). */
export function readPublished(v: unknown): Published | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const version = typeof o.version === "string" ? o.version.trim().slice(0, 20) : "";
  const build = typeof o.build === "string" ? o.build.trim().slice(0, 80) : "";
  return build ? { version, build } : null;
}

/** True when the published build isn't the one running (and isn't one the person already said "later" to). */
export function hasUpdate(running: string, published: Published | null, dismissed = ""): boolean {
  if (!published || !running) return false;
  return published.build !== running && published.build !== dismissed;
}

/** Reloading by itself is only safe when the tab is out of sight, nothing is open, and nothing has been typed. */
export function canReloadQuietly(s: { hidden: boolean; typed: boolean; panelOpen: boolean }): boolean {
  return s.hidden && !s.typed && !s.panelOpen;
}
