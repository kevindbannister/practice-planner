// The widgets a person has added to Home, kept for them on this browser. Work by type's widget list and the Home page both read
// it, so adding a widget in one shows it in the other at once.
import { useEffect, useState } from "react";
import { HomeWidgets, readWidgets } from "../lib/stageView";

const STORE = "pp.home.widgets";
const EVENT = "pp-home-widgets";
const readMine = (user: string): HomeWidgets => { try { return readWidgets(JSON.parse(localStorage.getItem(`${STORE}:${user}`) || "null")); } catch { return readWidgets(null); } };

export function useHomeWidgets(user: string): [HomeWidgets, (next: HomeWidgets) => void] {
  const [w, setW] = useState<HomeWidgets>(() => readMine(user));
  useEffect(() => {
    setW(readMine(user));
    const again = () => setW(readMine(user));
    window.addEventListener(EVENT, again);
    return () => window.removeEventListener(EVENT, again);
  }, [user]);
  const save = (next: HomeWidgets) => {
    try { localStorage.setItem(`${STORE}:${user}`, JSON.stringify(next)); } catch { /* this visit only */ }
    setW(next);
    window.dispatchEvent(new Event(EVENT));
  };
  return [w, save];
}
