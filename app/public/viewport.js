// Runs before the first paint, from its own file because the site's security policy (script-src 'self') blocks inline scripts.
// Phones wider than the mobile layout (big phones, foldables, held sideways) get the mobile layout: lay the page out at 720px. A browser on "Request desktop site" isn't announced as a phone, so it is left alone. Same rule as src/lib/phoneLayout.ts.
// A set width also gets the zoom that makes it exactly fill the screen: without it an installed app on an unfolded phone didn't zoom out, and scrolled sideways and down.
(function () {
  var ua = navigator.userAgent, mode = null;
  try { mode = localStorage.getItem("pp.viewmode"); } catch (e) {}
  if (mode !== "mobile" && mode !== "desktop") mode = null;
  if (!mode && !(/iPhone|iPod|Windows Phone|Android[^)]*Mobile|Mobile[^)]*Firefox|\bMobile\b.*Safari/i.test(ua)) || /iPad|Tablet/i.test(ua)) return;
  var m = document.querySelector('meta[name="viewport"]');
  function fixed(px, w) { var s = Math.floor((w / px) * 10000) / 10000; return "width=" + px + ", initial-scale=" + s + ", minimum-scale=" + s; }
  function set() { var l = matchMedia("(orientation: landscape)").matches, a = screen.width, b = screen.height, w = l ? Math.max(a, b) : Math.min(a, b); m.setAttribute("content", (mode === "desktop" ? (w >= 1100 ? "width=device-width, initial-scale=1" : fixed(1100, w)) : w > 720 ? fixed(720, w) : "width=device-width, initial-scale=1") + ", viewport-fit=cover"); }
  set();
  try { matchMedia("(orientation: landscape)").addEventListener("change", set); } catch (e) {}
  var last = screen.width + "x" + screen.height;
  addEventListener("resize", function () { var now = screen.width + "x" + screen.height; if (now !== last) { last = now; set(); } });
})();
