// Phones get the mobile layout whatever their width (a big phone, a folded-out phone or one held sideways can be wider than the mobile breakpoint).
// A browser set to "Request desktop site" stops announcing itself as a phone, so it is left alone and shows the desktop layout. Tablets are left alone too.
export const MOBILE_MAX = 720;
const FIT = "viewport-fit=cover";

export const isPhoneUA = (ua: string): boolean => /iPhone|iPod|Windows Phone|Android[^)]*Mobile|Mobile[^)]*Firefox|\bMobile\b.*Safari/i.test(ua) && !/iPad|Tablet/i.test(ua);

/** The viewport tag content: on a phone wider than the mobile breakpoint, lay the page out at the breakpoint width (no initial scale, so the browser zooms to fit; with one it would never go narrower than the screen). */
export type ViewMode = "mobile" | "desktop";
export const DESKTOP_WIDTH = 1100;
export const MODE_KEY = "pp.viewmode";
export const viewportContent = (phone: boolean, deviceWidth: number, mode?: ViewMode | null): string => {
  if (mode === "desktop") return `width=${DESKTOP_WIDTH}, ${FIT}`;
  if (mode === "mobile" || phone) return deviceWidth > MOBILE_MAX ? `width=${MOBILE_MAX}, ${FIT}` : `width=device-width, initial-scale=1, ${FIT}`;
  return `width=device-width, initial-scale=1, ${FIT}`;
};

/** The person's own choice from the profile menu (kept on this device); none means "follow the device". */
export const readMode = (store: Pick<Storage, "getItem"> | undefined = typeof localStorage === "undefined" ? undefined : localStorage): ViewMode | null => {
  try { const v = store?.getItem(MODE_KEY); return v === "mobile" || v === "desktop" ? v : null; } catch { return null; }
};
export const saveMode = (mode: ViewMode | null): void => { try { if (mode) localStorage.setItem(MODE_KEY, mode); else localStorage.removeItem(MODE_KEY); } catch { /* the choice just isn't remembered */ } };

export function applyPhoneLayout(win: Window = window): void {
  const mode = readMode();
  if (!mode && !isPhoneUA(win.navigator.userAgent)) return;
  const meta = win.document.querySelector('meta[name="viewport"]');
  if (!meta) return;
  const set = () => {
    const landscape = win.matchMedia("(orientation: landscape)").matches, a = win.screen.width, b = win.screen.height;
    meta.setAttribute("content", viewportContent(true, landscape ? Math.max(a, b) : Math.min(a, b), mode));
  };
  set();
  win.matchMedia("(orientation: landscape)").addEventListener?.("change", set);
}
