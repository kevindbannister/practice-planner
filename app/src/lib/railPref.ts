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

// Where the rail's workspace switch sits: at the top (the default) or at the bottom. Kept on this device.
export const RAIL_MODES_KEY = "pp.railmodes";
export type RailModesAt = "top" | "bottom";
export const readRailModesAt = (store: Pick<Storage, "getItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage): RailModesAt => {
  try { return store?.getItem(RAIL_MODES_KEY) === "bottom" ? "bottom" : "top"; } catch { return "top"; }
};
export function setRailModesAt(at: RailModesAt): void {
  try { if (at === "bottom") localStorage.setItem(RAIL_MODES_KEY, "bottom"); else localStorage.removeItem(RAIL_MODES_KEY); } catch { /* not remembered */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}
export function useRailModesAt(): [RailModesAt, (v: RailModesAt) => void] {
  const at = useSyncExternalStore((f) => { window.addEventListener(EVENT, f); window.addEventListener("storage", f); return () => { window.removeEventListener(EVENT, f); window.removeEventListener("storage", f); }; }, () => readRailModesAt(), () => "top" as RailModesAt);
  return [at, setRailModesAt];
}

// How the rail shows the page you are on: a rounded square round the icon (the default), a circle round the icon, or the
// whole item (icon and label) filled. Kept on this device.
export const RAIL_LOOK_KEY = "pp.raillook";
export type RailLook = "square" | "circle" | "fill";
export const readRailLook = (store: Pick<Storage, "getItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage): RailLook => {
  try { const v = store?.getItem(RAIL_LOOK_KEY); return v === "circle" || v === "fill" ? v : "square"; } catch { return "square"; }
};
export function setRailLook(v: RailLook): void {
  try { if (v === "square") localStorage.removeItem(RAIL_LOOK_KEY); else localStorage.setItem(RAIL_LOOK_KEY, v); } catch { /* not remembered */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}
export function useRailLook(): [RailLook, (v: RailLook) => void] {
  const v = useSyncExternalStore((f) => { window.addEventListener(EVENT, f); window.addEventListener("storage", f); return () => { window.removeEventListener(EVENT, f); window.removeEventListener("storage", f); }; }, () => readRailLook(), () => "square" as RailLook);
  return [v, setRailLook];
}

// The menu on a phone: the bar along the bottom, or a side menu opened from ☰ at the top left (the left rail's items, with the
// page's views under the one you're on). "auto" follows the larger-screen choice: the side menu when the left rail is on.
export const PHONE_MENU_KEY = "pp.phonemenu";
export type PhoneMenu = "auto" | "bar" | "side";
export const readPhoneMenu = (store: Pick<Storage, "getItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage): PhoneMenu => {
  try { const v = store?.getItem(PHONE_MENU_KEY); return v === "bar" || v === "side" ? v : "auto"; } catch { return "auto"; }
};
export function setPhoneMenu(v: PhoneMenu): void {
  try { if (v === "auto") localStorage.removeItem(PHONE_MENU_KEY); else localStorage.setItem(PHONE_MENU_KEY, v); } catch { /* not remembered */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}
export function usePhoneMenu(): [PhoneMenu, (v: PhoneMenu) => void] {
  const v = useSyncExternalStore((f) => { window.addEventListener(EVENT, f); window.addEventListener("storage", f); return () => { window.removeEventListener(EVENT, f); window.removeEventListener("storage", f); }; }, () => readPhoneMenu(), () => "auto" as PhoneMenu);
  return [v, setPhoneMenu];
}
/** Which phone menu actually shows. */
export const phoneMenuShown = (pref: PhoneMenu, rail: boolean): "bar" | "side" => (pref === "auto" ? (rail ? "side" : "bar") : pref);
