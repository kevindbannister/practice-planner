// Comms › Everything: one list of letters, emails, meetings, calls, documents and notes, with a row of type buttons, a
// filter bar (client, job, status, date), "start something" tiles and a strip of what's waiting on you. Starting
// something new is one menu; each item opens on its own page as before.
import { useRecordingSweep } from "./Meetings";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  FEED_KINDS, FeedFilter, FeedGroupBy, FeedItem, FeedKind, FeedNeed, KIND_LABEL, KIND_PLURAL, NO_FILTER, buildFeed, filterCount, filterFeed, groupFeed, needsYou,
} from "../lib/commsFeed";
import { fmtDate } from "../lib/domain";
import { Icon, IconName, ItemTabs, useRoute } from "./bits";
import { useData, useIndex } from "./data";
import { useMenuExtraSlot } from "./StripSlot";
import { useSideFolded } from "./RailExtras";
import { useMedia } from "./PageMenu";
import { WhoSearch } from "./WhoSearch";

export const KIND_ICON: Record<FeedKind, IconName> = { letter: "letter", email: "mail", meeting: "calendar", call: "phone", document: "file", note: "note" };

type Start = { key: string; label: string; hint: string; icon: IconName; tone: string; to: (client: string) => string };
const withClient = (base: string, client: string) => (client ? `${base}${base.includes("?") ? "&" : "?"}client=${encodeURIComponent(client)}` : base);
export const STARTS: Start[] = [
  { key: "letter", label: "Letter", hint: "On your letterhead, ready to print or save", icon: "letter", tone: "blue", to: (c) => withClient("#/comms/new?kind=letter", c) },
  { key: "email", label: "Email", hint: "Goes into your Outlook drafts to send", icon: "mail", tone: "blue", to: (c) => withClient("#/comms/new?kind=email", c) },
  { key: "meeting", label: "Meeting", hint: "Agenda, notes and actions, or record it", icon: "calendar", tone: "purple", to: (c) => withClient("#/comms/meetings/new?kind=meeting&template=", c) },
  { key: "call", label: "Log a call", hint: "A few lines, kept on the client", icon: "phone", tone: "purple", to: (c) => withClient("#/comms/meetings/new?kind=call&template=call", c) },
  { key: "document", label: "Document", hint: "Engagement letters and more, from templates", icon: "file", tone: "green", to: () => "#/comms/documents" },
  { key: "note", label: "Note or photo", hint: "Paper notes, photos or OneNote pages", icon: "note", tone: "amber", to: () => "#/comms/notes" },
];

const STATE_NAMES: [FeedFilter["state"], string][] = [["", "Any status"], ["draft", "Drafts"], ["upcoming", "Coming up"], ["open", "Still open"], ["done", "Done"]];
const RANGES: [FeedFilter["range"], string][] = [["all", "Any time"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 3 months"]];
const NEED_VIEW: { need: Exclude<FeedNeed, "">; label: string }[] = [
  { need: "draft", label: "Drafts to finish" }, { need: "writeup", label: "Meetings to write up" }, { need: "file", label: "Notes to file" },
];

/** "today 10:30", "Tue", "3 Dec" */
function whenText(iso: string, nowIso: string): string {
  if (!iso) return "";
  const d = iso.slice(0, 10), today = nowIso.slice(0, 10);
  const time = /T\d\d:\d\d/.test(iso) && !iso.endsWith("Z") ? iso.slice(11, 16) : "";
  if (d === today) {
    if (time) return time;
    const t = new Date(iso);
    return Number.isNaN(t.getTime()) ? "Today" : t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }
  return fmtDate(d);
}

export function CommsHome() {
  const { data } = useData();
  useRecordingSweep();
  const idx = useIndex();
  const { query } = useRoute();
  const nowIso = useMemo(() => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }, []);
  const [f, setF] = useState<FeedFilter>(() => ({ ...NO_FILTER, clientKey: query.get("client") || "", need: (["draft", "writeup", "file"].includes(query.get("need") || "") ? query.get("need") : "") as FeedNeed }));
  const [by, setBy] = useState<FeedGroupBy>("date");
  const [clientBox, setClientBox] = useState(0); // remounts the client search when the filter is cleared
  const [newOpen, setNewOpen] = useState(false);
  const newRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!newOpen) return;
    const away = (e: MouseEvent) => { if (!newRef.current?.contains(e.target as Node)) setNewOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setNewOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [newOpen]);
  const menuSlot = useMenuExtraSlot();
  const folded = useSideFolded();
  const wide = useMedia("(min-width: 901px)");
  const inMenu = !!menuSlot && wide && !folded;

  const name = (k: string) => String(idx.clientByKey.get(k)?.Title || "");
  const all = useMemo(() => buildFeed(data, nowIso), [data.comms, data.meetings, data.documents, data.meetingNotes, nowIso]);
  const shown = filterFeed(all, f, nowIso, name);
  const groups = groupFeed(shown, by, nowIso, name);
  const needs = needsYou(all);
  const jobs = f.clientKey ? (idx.jobsByClient.get(f.clientKey) || []) : [];
  const set = (patch: Partial<FeedFilter>) => setF((x) => ({ ...x, ...patch }));
  const toggleKind = (k: FeedKind) => set({ kinds: f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k] });
  const clear = () => { setF({ ...NO_FILTER, kinds: f.kinds }); setClientBox((n) => n + 1); };
  const count = (k: FeedKind) => all.filter((i) => i.kind === k).length;
  const on = filterCount(f);

  const newMenu = (
    <div className="ch-new" ref={newRef}>
      <button type="button" className="btn primary ch-new-btn" aria-expanded={newOpen} onClick={() => setNewOpen((o) => !o)}><Icon name="plus" />New</button>
      {newOpen && (
        <ul className="ch-new-list" aria-label="Start something new">
          {STARTS.map((s) => (
            <li key={s.key}><a href={s.to(f.clientKey)} className={`ch-new-opt t-${s.tone}`}><span className="ch-ic"><Icon name={s.icon} /></span>{s.label}</a></li>
          ))}
          <li><a href={withClient("#/comms/receipts", f.clientKey)} className="ch-new-opt t-grey"><span className="ch-ic"><Icon name="form" /></span>Request receipts</a></li>
        </ul>
      )}
    </div>
  );
  const views = (
    <div className="jb-sec">
      <h3 className="jb-sec-t">Waiting on you</h3>
      <ul className="jb-saved">
        <li><button type="button" className={!f.need && !on ? "on" : ""} onClick={clear}><span>Everything</span><small>{all.length}</small></button></li>
        {NEED_VIEW.map((v) => (
          <li key={v.need}><button type="button" className={f.need === v.need ? "on" : ""} onClick={() => set({ need: f.need === v.need ? "" : v.need })}>
            <span>{v.label}</span><small>{all.filter((i) => i.need === v.need).length}</small>
          </button></li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="page ch-page">
      <ItemTabs />
      {inMenu && menuSlot ? createPortal(<div className="jb-menu jb-ctl">{newMenu}{views}</div>, menuSlot) : null}
      <div className="jb-head">
        <div>
          <h1>Everything</h1>
          <p className="muted jb-sub">Letters, emails, meetings, calls, documents and notes in one list.</p>
        </div>
        <div className="ch-actions">
          {!inMenu && newMenu}
          <label className="search ch-search">
            <Icon name="search" />
            <span className="sr-only">Search comms</span>
            <input type="search" placeholder="Search subjects, clients and notes" value={f.search} onChange={(e) => set({ search: e.target.value })} />
          </label>
        </div>
      </div>

      <section className="ch-starts" aria-label="Start something">
        {STARTS.map((s) => (
          <a key={s.key} href={s.to(f.clientKey)} className={`ch-start t-${s.tone}`}>
            <span className="ch-ic"><Icon name={s.icon} size={18} /></span>
            <strong>{s.label}</strong>
            <span className="muted">{s.hint}</span>
          </a>
        ))}
      </section>

      {needs.length > 0 && (
        <section className="ch-needs" aria-label="Needs you">
          <strong>Needs you</strong>
          {needs.map((n) => (
            <button key={n.need} type="button" className={`ch-need n-${n.need}`} aria-pressed={f.need === n.need} onClick={() => set({ need: f.need === n.need ? "" : n.need })}>
              <b>{n.count}</b> {n.label}
            </button>
          ))}
        </section>
      )}

      <section className="ch-list" aria-label="Comms">
        <div className="ch-bar">
          <div className="ch-kinds" role="group" aria-label="Show">
            <button type="button" className="ch-kind" aria-pressed={!f.kinds.length} onClick={() => set({ kinds: [] })}>All</button>
            {FEED_KINDS.map((k) => (
              <button key={k} type="button" className="ch-kind" aria-pressed={f.kinds.includes(k)} onClick={() => toggleKind(k)}>
                {KIND_PLURAL[k]}{count(k) ? <span className="ch-n">{count(k)}</span> : null}
              </button>
            ))}
          </div>
          <label className="ch-group">
            <span className="sr-only">Group by</span>
            <select className="input" value={by} onChange={(e) => setBy(e.target.value as FeedGroupBy)} aria-label="Group by">
              <option value="date">Group by date</option><option value="client">Group by client</option><option value="kind">Group by type</option>
            </select>
          </label>
        </div>
        <div className="ch-filters" role="group" aria-label="Filters">
          <span className="ch-f-label"><Icon name="sliders" size={14} />Filter</span>
          <div className="ch-client">
            <WhoSearch key={clientBox} value={f.clientKey ? `c:${f.clientKey}` : ""} categories={false} label="Filter by client"
              onChange={(v) => set({ clientKey: v.startsWith("c:") ? v.slice(2) : "", jobKey: "" })} />
          </div>
          <select className="input ch-sel" aria-label="Job" value={f.jobKey} disabled={!f.clientKey} onChange={(e) => set({ jobKey: e.target.value })}>
            <option value="">{f.clientKey ? "Any job" : "Job (pick a client)"}</option>
            {jobs.map((j) => <option key={j.Key} value={j.Key}>{idx.serviceName.get(j.ServiceKey || "") || j.Title}{j.PeriodEnd ? ` · to ${fmtDate(j.PeriodEnd)}` : ""}</option>)}
          </select>
          <select className="input ch-sel" aria-label="Status" value={f.state} onChange={(e) => set({ state: e.target.value as FeedFilter["state"] })}>
            {STATE_NAMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className="input ch-sel" aria-label="Date" value={f.range} onChange={(e) => set({ range: e.target.value as FeedFilter["range"] })}>
            {RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <span className="ch-count" role="status">{shown.length} of {all.length}</span>
          {(on > 0 || f.kinds.length > 0) && <button type="button" className="linkbtn" onClick={() => { clear(); set({ kinds: [] }); }}>Clear filters</button>}
        </div>

        {groups.length ? (
          <div className="ch-rows">
            <div className="ch-row ch-head" aria-hidden="true"><span /><span>Name</span><span>Client</span><span>Status</span><span>When</span></div>
            {groups.map((g) => (
              <div key={g.key} role="group" aria-label={g.label}>
                <h3 className="ch-gh">{g.label}<span>{g.items.length}</span></h3>
                {g.items.map((i) => <FeedRow key={i.key} i={i} client={name(i.clientKey)} nowIso={nowIso} />)}
              </div>
            ))}
          </div>
        ) : (
          <div className="ch-empty">
            {all.length ? (
              <><strong>Nothing matches these filters.</strong><button type="button" className="linkbtn" onClick={() => { clear(); set({ kinds: [] }); }}>Clear filters</button></>
            ) : (
              <><strong>Nothing here yet.</strong><span className="muted">Start a letter, email or meeting above. Everything you write, record or file shows up here.</span></>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function FeedRow({ i, client, nowIso }: { i: FeedItem; client: string; nowIso: string }) {
  return (
    <a className="ch-row" href={i.href} {...(i.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      <span className={`ch-ic k-${i.kind}`} aria-hidden="true"><Icon name={KIND_ICON[i.kind]} /></span>
      <span className="ch-name"><strong>{i.title}</strong><span className="muted"> · {KIND_LABEL[i.kind]}</span>{i.snippet ? <span className="ch-snip">{i.snippet}</span> : null}</span>
      <span className="ch-client-cell">{client || <span className="muted">No client</span>}</span>
      <span><span className={`ch-pill p-${i.tone}`}>{i.status}</span></span>
      <span className="muted ch-when">{whenText(i.when, nowIso)}</span>
    </a>
  );
}
