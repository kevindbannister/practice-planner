// "Second menu bar": the strip under the top bar. A choice kept on this device. When it is hidden the page's own tabs (where a section has them) sit on the page instead.
import { useSyncExternalStore } from "react";

export const BAND_KEY = "pp.hideband";
const EVENT = "pp-band-change";

export const readBandHidden = (store: Pick<Storage, "getItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage): boolean => {
  try { return store?.getItem(BAND_KEY) === "1"; } catch { return false; }
};
export function setBandHidden(hidden: boolean): void {
  try { if (hidden) localStorage.setItem(BAND_KEY, "1"); else localStorage.removeItem(BAND_KEY); } catch { /* not remembered */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}
export function useBandHidden(): [boolean, (v: boolean) => void] {
  const hidden = useSyncExternalStore((f) => { window.addEventListener(EVENT, f); window.addEventListener("storage", f); return () => { window.removeEventListener(EVENT, f); window.removeEventListener("storage", f); }; }, () => readBandHidden(), () => false);
  return [hidden, setBandHidden];
}
