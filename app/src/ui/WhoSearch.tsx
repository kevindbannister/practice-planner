// "Who is this task for?" as a search box: click it and start typing a client's name. The practice's task categories (Admin,
// Marketing, Sales...) are offered underneath under "Not for a client". The value is "c:<client key>" or "cat:<category>".
import { Fragment, useId, useMemo, useRef, useState } from "react";
import { Row } from "../lib/schema";
import { CATEGORIES_KEY, rankMatches, readCategories } from "../lib/work/categories";
import { readSetting, useData } from "./data";

type Opt = { value: string; name: string; group: "client" | "category" };

export function useCategories(): string[] {
  const { data } = useData();
  return useMemo(() => readCategories(readSetting(data.settings, CATEGORIES_KEY)), [data.settings]);
}

export function WhoSearch({ value, onChange, label, autoFocus, categories = true }: { value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean; categories?: boolean }) {
  const { data } = useData();
  const cats = useCategories();
  const clients = useMemo(() => (data.clients as Row[]).filter((c) => c.Status !== "Archived" && c.Archived !== true)
    .map((c): Opt => ({ value: `c:${String(c.Key)}`, name: String(c.Title || ""), group: "client" })).sort((a, b) => a.name.localeCompare(b.name)), [data.clients]);
  const catOpts = useMemo(() => (categories ? cats.map((n): Opt => ({ value: `cat:${n}`, name: n, group: "category" })) : []), [cats, categories]);
  const chosen = [...clients, ...catOpts].find((o) => o.value === value);
  const [text, setText] = useState(chosen?.name || "");
  const [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const id = useId(), input = useRef<HTMLInputElement>(null);
  const typing = !chosen || text !== chosen.name;
  const q = typing ? text : "";
  const shown = [...rankMatches(clients, q, (o) => o.name, 8), ...rankMatches(catOpts, q, (o) => o.name, 12)];
  const pick = (o: Opt) => { onChange(o.value); setText(o.name); setOpen(false); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, shown.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { if (open && shown[active]) { e.preventDefault(); e.stopPropagation(); pick(shown[active]); } }
    else if (e.key === "Escape") { if (open) { e.stopPropagation(); setOpen(false); setText(chosen?.name || ""); } }
  };
  return (
    <div className="who-search">
      <input ref={input} className="input" role="combobox" aria-label={label} aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined} autoFocus={autoFocus} autoComplete="off"
        placeholder={categories ? "Type a client or category…" : "Type a client's name…"} value={text}
        onFocus={(e) => { e.target.select(); setOpen(true); setActive(0); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); if (value) onChange(""); }}
        onBlur={() => setTimeout(() => { setOpen(false); setText((t) => (chosen && t !== chosen.name ? chosen.name : t)); }, 150)}
        onKeyDown={key} />
      {open && (
        <ul id={`${id}-list`} role="listbox" className="who-list" aria-label={label}>
          {shown.length === 0 && <li className="who-none">No client or category called “{text.trim()}”.</li>}
          {shown.map((o, i) => (
            <Fragment key={o.value}>
              {o.group === "category" && (i === 0 || shown[i - 1].group !== "category") && <li role="presentation" className="who-head">Not for a client</li>}
              <li id={`${id}-${i}`} role="option" aria-selected={i === active} className={`who-opt${i === active ? " on" : ""}${o.value === value ? " chosen" : ""}`}
                onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setActive(i)}>{o.name}</li>
            </Fragment>
          ))}
        </ul>
      )}
    </div>
  );
}
