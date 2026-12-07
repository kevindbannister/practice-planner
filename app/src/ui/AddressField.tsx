// An address box with a postcode finder above it: type the postcode, press Find (or Enter), pick the address from the list
// and it's written into the box, where it can still be changed (a flat number added, say). Typing it by hand always works.
import { KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { AddressError, FoundAddress, addressApi, normalisePostcode, postcodeIn, withPostcode } from "../lib/address";
import { Icon } from "./bits";

export function AddressField({ value, onChange, label, rows = 2, autoFocus, firstMark, onEscape }: {
  value: string; onChange: (v: string) => void;
  /** what the address is, for screen readers: "Registered office" */
  label: string;
  rows?: number; autoFocus?: boolean;
  /** marks the postcode box as the first box in its row (Client details moves focus with it) */
  firstMark?: boolean;
  onEscape?: () => void;
}) {
  const [pc, setPc] = useState(() => postcodeIn(value));
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ postcode: string; list: FoundAddress[] } | null>(null);
  const [note, setNote] = useState<{ text: string; postcode?: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const pick = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => () => abort.current?.abort(), []);
  // the list takes the keyboard as soon as it appears, so the arrow keys and Enter pick an address
  useEffect(() => { if (found) pick.current?.querySelector<HTMLButtonElement>("button")?.focus(); }, [found]);

  const find = async () => {
    const p = normalisePostcode(pc);
    if (!p) { setNote({ text: "That doesn't look like a UK postcode, e.g. AB1 2CD." }); setFound(null); return; }
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setPc(p); setBusy(true); setNote(null); setFound(null);
    try {
      const r = await addressApi().find(p, ctl.signal);
      if (ctl.signal.aborted) return;
      if (!r.addresses.length) setNote({ text: `No addresses found for ${p}. Check the postcode, or type the address in.` });
      else setFound({ postcode: r.postcode, list: r.addresses });
    } catch (e) {
      if (ctl.signal.aborted) return;
      const err = e instanceof AddressError ? e : new AddressError("error", "The address lookup didn't work. Type the address in.", p);
      setNote({ text: err.message, postcode: err.postcode || p });
    } finally {
      if (abort.current === ctl) { abort.current = null; setBusy(false); }
    }
  };
  const choose = (aid: string) => {
    if (aid === "") return;
    if (aid === "type") {
      setFound(null);
      if (found) onChange(withPostcode(value, found.postcode));
      window.setTimeout(() => { const t = box.current; if (t) { t.focus(); t.setSelectionRange(0, 0); } }, 0);
      return;
    }
    const a = found?.list.find((x) => x.id === aid);
    if (!a) return;
    onChange(a.address);
    setFound(null); setNote(null);
    window.setTimeout(() => box.current?.focus(), 0);
  };
  // up and down move through the list; Enter or a click picks; Escape closes it
  const listKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...(pick.current?.querySelectorAll<HTMLButtonElement>("button") || [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); all[Math.max(0, Math.min(all.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus(); }
    else if (e.key === "Enter") e.stopPropagation();
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setFound(null); window.setTimeout(() => box.current?.focus(), 0); }
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); void find(); }
    else if (e.key === "Escape" && onEscape) { e.preventDefault(); onEscape(); }
  };

  return (
    <div className="addr" role="group" aria-label={label}>
      <div className="addr-find">
        <input className="input addr-pc" aria-label={`${label}: postcode`} placeholder="Postcode" autoComplete="postal-code" autoFocus={autoFocus}
          data-first={firstMark ? "" : undefined} value={pc} onChange={(e) => setPc(e.target.value.toUpperCase())} onKeyDown={keys} maxLength={10} />
        <button type="button" className="btn small" disabled={busy || !pc.trim()} onClick={() => void find()}>
          <Icon name="search" size={14} />{busy ? "Finding…" : "Find address"}
        </button>
      </div>
      {found && (
        <div className="addr-pick" ref={pick} role="group" aria-label={`Addresses at ${found.postcode}`} onKeyDown={listKeys}>
          <p className="addr-pick-head">{found.list.length} address{found.list.length === 1 ? "" : "es"} at {found.postcode}. Choose one:</p>
          <ul>
            {found.list.map((a) => <li key={a.id}><button type="button" onClick={() => choose(a.id)}>{[...a.lines, a.town].join(", ")}</button></li>)}
            <li><button type="button" className="addr-other" onClick={() => choose("type")}>It isn't listed: I'll type it</button></li>
          </ul>
        </div>
      )}
      {note && (
        <p className="addr-note" role="status">
          {note.text}
          {note.postcode && postcodeIn(value) !== note.postcode && (
            <> <button type="button" className="linklike" onClick={() => { onChange(withPostcode(value, note.postcode!)); setNote(null); box.current?.focus(); }}>Add {note.postcode} to the address</button></>
          )}
        </p>
      )}
      <textarea ref={box} id={id} className="input addr-box" rows={rows} aria-label={label} placeholder="Or type the address: 10 High Street, Town, AB1 2CD" value={value}
        onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && onEscape) { e.preventDefault(); onEscape(); } }} />
    </div>
  );
}
