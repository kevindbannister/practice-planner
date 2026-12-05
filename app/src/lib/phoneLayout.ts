// Phones get the mobile layout whatever their width (a big phone, a folded-out phone or one held sideways can be wider than the mobile breakpoint).
// A browser set to "Request desktop site" stops announcing itself as a phone, so it is left alone and shows the desktop layout. Tablets are left alone too.
export const MOBILE_MAX = 720;
const FIT = "viewport-fit=cover";

export const isPhoneUA = (ua: string): boolean => /iPhone|iPod|Windows Phone|Android[^)]*Mobile|Mobile[^)]*Firefox|\bMobile\b.*Safari/i.test(ua) && !/iPad|Tablet/i.test(ua);

/** The viewport tag content. To lay the page out at a set width (the mobile breakpoint on a wide phone, or the desktop
 *  width on a phone set to Desktop), it also says how far to zoom so that width exactly fills the screen. Left to
 *  "zoom to fit", an installed app on an unfolded phone didn't zoom out, and the page ran off the side and the bottom.
 *  A screen already as wide as the set width just uses its own width. */
export type ViewMode = "mobile" | "desktop";
export const DESKTOP_WIDTH = 1100;
export const MODE_KEY = "pp.viewmode";
const DEVICE = `width=device-width, initial-scale=1, ${FIT}`;
export const fixedWidth = (width: number, deviceWidth: number): string => {
  if (!(deviceWidth > 0) || deviceWidth === width) return deviceWidth === width ? DEVICE : `width=${width}, ${FIT}`;
  const scale = Math.floor((deviceWidth / width) * 10000) / 10000; // rounded down, so the page never ends up a pixel too wide
  return `width=${width}, initial-scale=${scale}, minimum-scale=${scale}, ${FIT}`;
};
export const viewportContent = (phone: boolean, deviceWidth: number, mode?: ViewMode | null): string => {
  if (mode === "desktop") return deviceWidth >= DESKTOP_WIDTH ? DEVICE : fixedWidth(DESKTOP_WIDTH, deviceWidth);
  if (mode === "mobile" || phone) return deviceWidth > MOBILE_MAX ? fixedWidth(MOBILE_MAX, deviceWidth) : DEVICE;
  return DEVICE;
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
  // folding or unfolding the phone changes the screen width without turning it
  let last = `${win.screen.width}x${win.screen.height}`;
  win.addEventListener("resize", () => { const now = `${win.screen.width}x${win.screen.height}`; if (now !== last) { last = now; set(); } });
}
