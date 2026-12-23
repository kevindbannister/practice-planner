import { useEffect, useState } from "react";

/** The new look (every box built on the Jobs card), tried one section at a time. The sections it is on for are kept on this
 *  browser; while a section's page is open the whole page takes the look (the html element carries data-look3). */
const KEY = "pp.look3";
const EVENT = "pp-look3";
const read = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };

export function newLookOn(item: string): boolean { return read().includes(item); }

export function setNewLook(item: string, on: boolean) {
  const now = read().filter((x) => x !== item);
  try { localStorage.setItem(KEY, JSON.stringify(on ? [...now, item] : now)); } catch { /* this visit only */ }
  window.dispatchEvent(new Event(EVENT));
}

/** Whether the new look is on for a section, kept up to date when it is switched. */
export function useNewLookFor(item: string): boolean {
  const [on, setOn] = useState(() => newLookOn(item));
  useEffect(() => {
    const f = () => setOn(newLookOn(item));
    f();
    window.addEventListener(EVENT, f); window.addEventListener("storage", f);
    return () => { window.removeEventListener(EVENT, f); window.removeEventListener("storage", f); };
  }, [item]);
  return on;
}

/** Marks the page while a section with the new look is open. */
export function useNewLookPage(item: string) {
  const on = useNewLookFor(item);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-look3", on);
    return () => document.documentElement.removeAttribute("data-look3");
  }, [on]);
  return on;
}

/** The switch in a section's menu: "New look" on or off for that section. */
export function NewLookSwitch({ item, label }: { item: string; label: string }) {
  const on = useNewLookFor(item);
  return (
    <button type="button" className={`look3-sw${on ? " on" : ""}`} aria-pressed={on} onClick={() => setNewLook(item, !on)}
      title={on ? `Go back to the current look for ${label}` : `Try the new look for ${label}: every box built on the job card`}>
      <span className="look3-dot" aria-hidden="true" />New look{on ? " on" : ""}
    </button>
  );
}
