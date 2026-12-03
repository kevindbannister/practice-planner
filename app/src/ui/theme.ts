// Light and dark mode ("system" follows the device setting), and on top of it the background and the second menu's colour,
// which follow light and dark like everything else. public/theme.js applies them before the page draws, so there's no flash.
import { useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";
export type { PaletteChoice, SideChoice } from "../lib/appearance";
import type { PaletteChoice, SideChoice } from "../lib/appearance";
const PALETTE_KEY = "pp.palette";
const KEY = "pp.theme";
const media = () => (typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null);

export function storedTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    // "white" was briefly a theme of its own: it was light with the White colours
    return v === "light" || v === "dark" ? v : v === "white" ? "light" : "system";
  } catch {
    return "system";
  }
}

function apply(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
}

const listeners = new Set<() => void>();

export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    /* still applies for this visit */
  }
  apply(choice);
  listeners.forEach((l) => l());
}

/** The current choice and whether the page is dark right now. */
export function useTheme(): { choice: ThemeChoice; dark: boolean; set: (c: ThemeChoice) => void } {
  const read = () => {
    const choice = (document.documentElement.getAttribute("data-theme") as ThemeChoice | null) || storedTheme();
    return { choice, dark: choice === "dark" || (choice === "system" && !!media()?.matches) };
  };
  const [state, setState] = useState(read);
  useEffect(() => {
    const update = () => setState(read());
    listeners.add(update);
    const m = media();
    m?.addEventListener("change", update);
    return () => {
      listeners.delete(update);
      m?.removeEventListener("change", update);
    };
  }, []);
  return { ...state, set: setTheme };
}

/* ---------- the background and the second menu's colour ---------- */
// Both are remembered on this device (and with the person's view on their account); public/theme.js applies them before the
// page draws. A plain background turns on the plain-colour rules (html[data-white]) with its shade in html[data-bg]; the
// second menu's colour is html[data-side-bg] (none: automatic).

const SIDE_KEY = "pp.sidemenu";
const PALETTES: PaletteChoice[] = ["standard", "white", "grey", "blue", "warm", "mint"];
const SIDES: SideChoice[] = ["auto", "white", "light", "grey", "blue", "warm"];
export function storedPalette(): PaletteChoice {
  try {
    const v = localStorage.getItem(PALETTE_KEY) as PaletteChoice | null;
    return v && PALETTES.includes(v) ? v : localStorage.getItem(KEY) === "white" ? "white" : "standard";
  } catch {
    return "standard";
  }
}
const paletteListeners = new Set<() => void>();
export function setPalette(choice: PaletteChoice) {
  try {
    if (choice !== "standard") localStorage.setItem(PALETTE_KEY, choice); else localStorage.removeItem(PALETTE_KEY);
    if (localStorage.getItem(KEY) === "white") localStorage.setItem(KEY, "light");
  } catch {
    /* still applies for this visit */
  }
  const root = document.documentElement;
  root.toggleAttribute("data-white", choice !== "standard");
  if (choice === "standard") root.removeAttribute("data-bg"); else root.setAttribute("data-bg", choice);
  paletteListeners.forEach((l) => l());
}
export function usePalette(): [PaletteChoice, (c: PaletteChoice) => void] {
  const [v, setV] = useState<PaletteChoice>(storedPalette);
  useEffect(() => { const f = () => setV(storedPalette()); paletteListeners.add(f); return () => { paletteListeners.delete(f); }; }, []);
  return [v, setPalette];
}
export function storedSide(): SideChoice {
  try {
    const v = localStorage.getItem(SIDE_KEY) as SideChoice | null;
    return v && SIDES.includes(v) ? v : "auto";
  } catch {
    return "auto";
  }
}
export function setSide(choice: SideChoice) {
  try {
    if (choice !== "auto") localStorage.setItem(SIDE_KEY, choice); else localStorage.removeItem(SIDE_KEY);
  } catch {
    /* still applies for this visit */
  }
  if (choice === "auto") document.documentElement.removeAttribute("data-side-bg"); else document.documentElement.setAttribute("data-side-bg", choice);
  paletteListeners.forEach((l) => l());
}
