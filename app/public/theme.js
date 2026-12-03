// Applies the saved light or dark choice before the page draws (see src/ui/theme.ts).
(function () {
  try {
    var t = localStorage.getItem("pp.theme");
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
    if (t === "white") document.documentElement.setAttribute("data-theme", "light");
    // the background (a plain colour, or the practice's own) and the second menu's colour
    var bg = localStorage.getItem("pp.palette") || "";
    document.documentElement.setAttribute("data-white", "");
    document.documentElement.setAttribute("data-bg", /^(grey|blue|warm|mint)$/.test(bg) ? bg : "white");
    var rc = localStorage.getItem("pp.railcolour") || "";
    document.documentElement.setAttribute("data-rail-c", /^(midnight|ocean|indigo|forest|charcoal|plum)$/.test(rc) ? rc : "navy");
    var side = localStorage.getItem("pp.sidemenu");
    if (/^(white|grey|blue|warm)$/.test(side || "")) document.documentElement.setAttribute("data-side-bg", side);
  } catch (e) {}
})();
