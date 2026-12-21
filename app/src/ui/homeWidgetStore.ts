// The widgets a person has added to Home, kept for them on this browser. Work by type's widget list and the Home page both read
// it, so adding a widget in one shows it in the other at once.
import { useEffect, useState } from "react";
import { HomeWidgets, readWidgets } from "../lib/stageView";
import { OwedSummary, readOwed } from "../lib/homeMoney";

const STORE = "pp.home.widgets";
const EVENT = "pp-home-widgets";
// Today and Needs a decision are on the Today tab, so Overview starts with no widgets until someone adds one
const FIRST: HomeWidgets = { bars: { on: false, services: [] }, cards: [], sections: [] };
const readMine = (user: string): HomeWidgets => {
  try { const v = localStorage.getItem(`${STORE}:${user}`); return v === null ? FIRST : readWidgets(JSON.parse(v)); } catch { return FIRST; }
};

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

/* the last "owed over 60 days" read from Xero on the Billing page: totals only, for Home's tile */
const OWED = "pp.home.owed";
export const keepOwed = (o: OwedSummary) => { try { localStorage.setItem(OWED, JSON.stringify(o)); } catch { /* this visit only */ } };
export const lastOwed = (): OwedSummary | undefined => { try { return readOwed(JSON.parse(localStorage.getItem(OWED) || "null")); } catch { return undefined; } };
