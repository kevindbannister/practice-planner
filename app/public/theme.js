// Applies the saved light or dark choice before the page draws (see src/ui/theme.ts).
(function () {
  try {
    var t = localStorage.getItem("pp.theme");
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
    if (t === "white") document.documentElement.setAttribute("data-theme", "light");
    // the background (a plain colour, or the practice's own) and the second menu's colour
    var bg = localStorage.getItem("pp.palette") || (t === "white" ? "white" : "");
    if (/^(white|grey|blue|warm|mint)$/.test(bg)) { document.documentElement.setAttribute("data-white", ""); document.documentElement.setAttribute("data-bg", bg); }
    var side = localStorage.getItem("pp.sidemenu");
    if (/^(white|light|grey|blue|warm)$/.test(side || "")) document.documentElement.setAttribute("data-side-bg", side);
  } catch (e) {}
})();
