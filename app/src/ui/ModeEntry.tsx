// Arriving in Work or Advisory asks who you are working on: pick a client (their pages open), or review the overview (every page shows all clients).
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Mode } from "../lib/navAreas";
import { useData } from "./data";
import { Icon } from "./bits";
import { chooseWorkClient, clearWorkClient, clientHref, readRecent } from "./WorkClientBar";

const KEY = "pp.askclient";
const asked = (): string => { try { return sessionStorage.getItem(KEY) || ""; } catch { return ""; } };
const done = () => { try { sessionStorage.removeItem(KEY); } catch { /* fine */ } };

export function ModeEntry({ mode }: { mode: Mode }) {
  const [on, setOn] = useState(() => asked() === mode);
  useEffect(() => {
    const f = () => setOn(asked() === mode);
    window.addEventListener("pp-ask-client", f);
    f();
    return () => window.removeEventListener("pp-ask-client", f);
  }, [mode]);
  if (!on || (mode !== "work" && mode !== "advisory")) return null;
  return createPortal(<Ask mode={mode} onClose={() => { done(); setOn(false); }} />, document.body);
}

function Ask({ mode, onClose }: { mode: "work" | "advisory"; onClose: () => void }) {
  const { data } = useData();
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const live = useMemo(() => data.clients.filter((c) => String(c.Status || "") !== "Archived" && String(c.Status || "") !== "Former"), [data.clients]);
  const recent = useMemo(() => readRecent().map((k) => live.find((c) => c.Key === k)).filter(Boolean) as typeof live, [live]);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? live.filter((c) => words.every((w) => `${c.Title} ${c.CompanyNumber || ""}`.toLowerCase().includes(w))).slice(0, 8) : recent.length ? recent : [...live].sort((a, b) => String(a.Title).localeCompare(String(b.Title))).slice(0, 6);
  const name = mode === "work" ? "Work" : "Advisory";
  const pick = (key: string) => {
    chooseWorkClient(key);
    done(); onClose();
    window.location.hash = clientHref(mode === "work" ? "papers" : "advisory", key, data.payrollSchemes as never);
  };
  const overview = () => {
    clearWorkClient();
    done(); onClose();
    window.location.hash = mode === "work" ? "#/work" : "#/advisory-overview";
  };
  return (
    <div className="search-wrap" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="search-dialog me-dialog" role="dialog" aria-modal="true" aria-labelledby="me-h">
        <div className="me-body">
          <h2 id="me-h">{name}: who are you working on?</h2>
          <p className="muted" style={{ margin: "4px 0 12px" }}>Choose a client to open their {mode === "work" ? "working papers, tax and payroll" : "reports and advice"}, or review the overview of all clients.</p>
          <label className="search me-search" style={{ maxWidth: "none" }}>
            <Icon name="search" />
            <span className="sr-only">Find a client</span>
            <input ref={input} type="search" placeholder="Type a client's name" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && found[0]) pick(found[0].Key); }} />
          </label>
          <div className="me-list" role="list" aria-label={words.length ? "Clients found" : recent.length ? "Recent clients" : "Clients"}>
            {!words.length && recent.length > 0 && <div className="me-sub muted">Recent</div>}
            {found.map((c) => <button key={c.Key} type="button" role="listitem" className="me-client" onClick={() => pick(c.Key)}><strong>{c.Title}</strong>{c.CompanyNumber ? <span className="muted mono">{c.CompanyNumber}</span> : null}</button>)}
            {words.length > 0 && !found.length && <p className="muted" style={{ margin: 0 }}>No client matches "{q}".</p>}
          </div>
          <div className="me-actions">
            <button type="button" className="btn primary" onClick={overview}><Icon name="layout" size={16} /> Review the overview</button>
            <button type="button" className="btn" onClick={onClose}>Not now</button>
          </div>
        </div>
      </div>
    </div>
  );
}
