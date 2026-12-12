// A space down the left of the screen for the views of the section you are in. A section's tabs put themselves there
// when Practice pages are set to "List down the left"; otherwise they sit along the top of the page.
import { ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

let slot: HTMLElement | null = null;
const subs = new Set<() => void>();

/** Called by the strip with its tab space (and with null when the strip goes). */
export function setStripSlot(el: HTMLElement | null) {
  if (slot === el) return;
  slot = el;
  subs.forEach((f) => f());
}

/** The strip's tab space, or null when there is no strip. */
export function useStripSlot(): HTMLElement | null {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => slot, () => null);
}

// The white band under the full-width Practice bar. It is part of the menu, so it never moves with the page:
// pages put their views into it, and only those contents change.
let band: HTMLElement | null = null;
const bandSubs = new Set<() => void>();

/** Called by the menu with the band's space (and with null when the band goes). */
export function setBandSlot(el: HTMLElement | null) {
  if (band === el) return;
  band = el;
  bandSubs.forEach((f) => f());
}

/** The band's space under the full-width bar, or null when there is no band. */
export function useBandSlot(): HTMLElement | null {
  return useSyncExternalStore((f) => { bandSubs.add(f); return () => { bandSubs.delete(f); }; }, () => band, () => null);
}

/** Shows its contents in the strip when there is one, otherwise where it is. */
export function InStrip({ children }: { children: ReactNode }) {
  const el = useStripSlot();
  return el ? createPortal(children, el) : <>{children}</>;
}

/** How Practice pages show a section's views: along the top of the page, or listed down the left. Remembered on this device. */
export type PracticeLayout = "top" | "side";
const LAYOUT_KEY = "pp.practice.layout";
// both menu layouts (Vertical and Horizontal) list the views down the left, so this is always "side" now
const readLayout = (): PracticeLayout => "side";
export function usePracticeLayout(): [PracticeLayout, (v: PracticeLayout) => void] {
  const [v, setV] = useState<PracticeLayout>(readLayout);
  useEffect(() => {
    const f = () => setV(readLayout());
    window.addEventListener("pp-layout", f);
    return () => window.removeEventListener("pp-layout", f);
  }, []);
  return [v, (n) => { try { localStorage.setItem(LAYOUT_KEY, n); } catch { /* this visit only */ } setV(n); window.dispatchEvent(new Event("pp-layout")); }];
}

// A space at the foot of the second menu (under the section's pages) that the page you're on can fill: Email puts your
// Outlook folders there. Empty, it takes no room.
let extra: HTMLElement | null = null;
const extraSubs = new Set<() => void>();
export function setMenuExtraSlot(el: HTMLElement | null) {
  if (extra === el) return;
  extra = el;
  extraSubs.forEach((f) => f());
}
export function useMenuExtraSlot(): HTMLElement | null {
  return useSyncExternalStore((f) => { extraSubs.add(f); return () => { extraSubs.delete(f); }; }, () => extra, () => null);
}
