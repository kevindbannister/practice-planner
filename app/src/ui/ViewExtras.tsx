// Shared bits of the Jobs and Tasks menus: pinned saved views as buttons, the pin and default buttons on each saved view, copying a link to the
// view, and opening the page with its default view (once a visit) or with a view from a link.
import { useEffect, useRef, useState } from "react";
import { SavedFlags, decodeView, defaultOf } from "../lib/viewSettings";
import { Icon } from "./bits";

export function PinnedViews<T extends SavedFlags>({ saved, isOn, onApply }: { saved: T[]; isOn: (s: T) => boolean; onApply: (s: T) => void }) {
  const pins = saved.filter((s) => s.pin);
  if (!pins.length) return null;
  return (
    <div className="vx-pins" role="group" aria-label="Pinned views">
      {pins.map((s) => <button key={s.name} type="button" className="vx-pin" aria-pressed={isOn(s)} onClick={() => onApply(s)}><Icon name="pin" size={13} /><span>{s.name}</span></button>)}
    </div>
  );
}

/** The pin and "opens with" buttons beside a saved view. */
export function SavedViewFlags<T extends SavedFlags>({ s, onPin, onDefault }: { s: T; onPin: () => void; onDefault: () => void }) {
  return (
    <>
      <button type="button" className={`vx-flag${s.pin ? " on" : ""}`} aria-pressed={!!s.pin} aria-label={`${s.pin ? "Unpin" : "Pin"} ${s.name} ${s.pin ? "from" : "to"} the menu`} title={s.pin ? "Pinned to the menu" : "Pin to the menu"} onClick={onPin}><Icon name="pin" size={12} /></button>
      <button type="button" className={`vx-flag${s.def ? " on" : ""}`} aria-pressed={!!s.def} aria-label={`${s.def ? "Stop opening with" : "Open the page with"} ${s.name}`} title={s.def ? "The page opens with this view" : "Open the page with this view"} onClick={onDefault}><Icon name="home" size={12} /></button>
    </>
  );
}

export function CopyViewLink({ link }: { link: () => string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    const value = link();
    try { await navigator.clipboard.writeText(value); } catch {
      const t = document.createElement("textarea"); t.value = value; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch { /* nothing more to try */ } t.remove();
    }
    setDone(true); window.setTimeout(() => setDone(false), 2500);
  };
  return <button type="button" className="btn small vx-link" onClick={() => void copy()}><Icon name={done ? "check" : "link"} size={13} />{done ? "Link copied" : "Copy link to this view"}</button>;
}

/**
 * On opening the page: a `?view=` link wins (its arrangement is applied and the address tidied); otherwise the default saved view is applied
 * once per visit, so moving around the page afterwards isn't undone.
 */
export function useOpeningView<T extends SavedFlags>(page: string, query: URLSearchParams, saved: T[], fromLink: (o: Record<string, unknown>) => void, apply: (s: T) => void, cleanHash: string) {
  const done = useRef(false);
  const linkText = query.get("view");
  useEffect(() => {
    if (linkText) {
      const o = decodeView(linkText);
      if (o) fromLink(o);
      window.history.replaceState(null, "", cleanHash);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      try { sessionStorage.setItem(`pp.${page}.opened`, "1"); } catch { /* fine */ }
      done.current = true;
      return;
    }
    if (done.current) return;
    let opened = false;
    try { opened = sessionStorage.getItem(`pp.${page}.opened`) === "1"; } catch { /* treat as not yet */ }
    const d = defaultOf(saved);
    if (!opened && d) { apply(d); }
    if (!opened && (d || saved.length)) { try { sessionStorage.setItem(`pp.${page}.opened`, "1"); } catch { /* fine */ } done.current = true; }
  }, [linkText, saved]); // eslint-disable-line react-hooks/exhaustive-deps
}
