// Phones get the mobile layout whatever their width (a big phone, a folded-out phone or one held sideways can be wider than the mobile breakpoint).
// A browser set to "Request desktop site" stops announcing itself as a phone, so it is left alone and shows the desktop layout. Tablets are left alone too.
export const MOBILE_MAX = 720;
const FIT = "viewport-fit=cover";

export const isPhoneUA = (ua: string): boolean => /iPhone|iPod|Windows Phone|Android[^)]*Mobile|Mobile[^)]*Firefox|\bMobile\b.*Safari/i.test(ua) && !/iPad|Tablet/i.test(ua);

/** The viewport tag content: on a phone wider than the mobile breakpoint, lay the page out at the breakpoint width (no initial scale, so the browser zooms to fit; with one it would never go narrower than the screen). */
export const viewportContent = (phone: boolean, deviceWidth: number): string => (phone && deviceWidth > MOBILE_MAX ? `width=${MOBILE_MAX}, ${FIT}` : `width=device-width, initial-scale=1, ${FIT}`);

export function applyPhoneLayout(win: Window = window): void {
  if (!isPhoneUA(win.navigator.userAgent)) return;
  const meta = win.document.querySelector('meta[name="viewport"]');
  if (!meta) return;
  const set = () => {
    const landscape = win.matchMedia("(orientation: landscape)").matches, a = win.screen.width, b = win.screen.height;
    meta.setAttribute("content", viewportContent(true, landscape ? Math.max(a, b) : Math.min(a, b)));
  };
  set();
  win.matchMedia("(orientation: landscape)").addEventListener?.("change", set);
}
