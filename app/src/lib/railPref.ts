// "Left rail" menu: the navigation as a slim column down the left instead of the top bar's menu. A choice kept on this device.
import { useSyncExternalStore } from "react";

export const RAIL_KEY = "pp.rail";
const EVENT = "pp-rail-change";

export const readRail = (store: Pick<Storage, "getItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage): boolean => {
  try { return store?.getItem(RAIL_KEY) === "1"; } catch { return false; }
};
export function setRail(on: boolean): void {
  try { if (on) localStorage.setItem(RAIL_KEY, "1"); else localStorage.removeItem(RAIL_KEY); } catch { /* not remembered */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}
export function useRail(): [boolean, (v: boolean) => void] {
  const on = useSyncExternalStore((f) => { window.addEventListener(EVENT, f); window.addEventListener("storage", f); return () => { window.removeEventListener(EVENT, f); window.removeEventListener("storage", f); }; }, () => readRail(), () => false);
  return [on, setRail];
}
