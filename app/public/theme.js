// Applies the saved light or dark choice before the page draws (see src/ui/theme.ts).
(function () {
  try {
    var t = localStorage.getItem("pp.theme");
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
    if (t === "white") document.documentElement.setAttribute("data-theme", "light");
    // the colour scheme: White (plain backgrounds), in light or dark
    if (t === "white" || localStorage.getItem("pp.palette") === "white") document.documentElement.setAttribute("data-white", "");
  } catch (e) {}
})();
