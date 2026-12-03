// Light and dark mode ("system" follows the device setting), and the colour scheme on top of it: Standard, or White (the
// top bar, rail and backgrounds plain, the second menu a light grey), which follows light and dark like everything else. The choice is remembered on
// this device only; public/theme.js applies it before the page draws, so there's no flash.
import { useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";
export type PaletteChoice = "standard" | "white";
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

/* ---------- the colour scheme ---------- */

// The White colours are no longer offered (the theme is just light, dark or the computer's), so the standard colours always show.
export function storedPalette(): PaletteChoice {
  try {
    localStorage.removeItem(PALETTE_KEY);
  } catch {
    /* nothing to clear */
  }
  return "standard";
}
const paletteListeners = new Set<() => void>();
export function setPalette(choice: PaletteChoice) {
  try {
    if (choice === "white") localStorage.setItem(PALETTE_KEY, "white"); else localStorage.removeItem(PALETTE_KEY);
    if (localStorage.getItem(KEY) === "white") localStorage.setItem(KEY, "light");
  } catch {
    /* still applies for this visit */
  }
  document.documentElement.toggleAttribute("data-white", choice === "white");
  paletteListeners.forEach((l) => l());
}
export function usePalette(): [PaletteChoice, (c: PaletteChoice) => void] {
  const [v, setV] = useState<PaletteChoice>(() => (document.documentElement.hasAttribute("data-white") ? "white" : storedPalette()));
  useEffect(() => { const f = () => setV(storedPalette()); paletteListeners.add(f); return () => { paletteListeners.delete(f); }; }, []);
  return [v, setPalette];
}
