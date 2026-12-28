// Search everything: clients, jobs, tasks, letters and emails, meetings. Opens from the top bar
// or with Ctrl+K (⌘K on a Mac). Arrow keys to move, Enter to open, Esc to close.
import { Fragment, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Client, fmtDate, todayIso } from "../lib/domain";
import { ownerOf } from "../lib/jobBands";
import { Filter, FILTERS, Found, Kind, RECENT_KEY, Recent, SearchStyle, arrange, dueChip, highlight, nextFilter, pushRecent, readRecent, readSearchStyle, searchStyleKeyFor, snippet } from "../lib/searchModel";
import type { Row as Row_ } from "../lib/schema";
import { templateFor } from "../lib/meetings";
import { plainText } from "../lib/richText";
import { Icon, IconName, go } from "./bits";
import { readSetting, useData, useIndex } from "./data";
import { useEditor } from "./Editors";
import { matchScore } from "./searchScore";
import { SHORTCUT_HELP, ShortcutAction, ignoreKey, keyAction, matchCommands } from "../lib/shortcuts";

/** Carry out a shortcut or command: go to a page, start a task, open search or the list of shortcuts. */
export function runShortcut(a: ShortcutAction, open: ReturnType<typeof useEditor>["open"]) {
  if ("go" in a) { window.location.hash = a.go.slice(1); return; }
  if (a.do === "newTask") open({ kind: "task" });
  else if (a.do === "search") window.dispatchEvent(new Event("pp-search"));
  else if (a.do === "help") window.dispatchEvent(new Event("pp-shortcuts"));
}

const norm = (s: unknown) => String(s ?? "").toLowerCase();
const ICON: Record<Kind, IconName> = { client: "clients", job: "list", task: "check", comm: "mail", meeting: "groups", command: "right" };

/** Which search box this person uses (Settings, Appearance). With a preview unless they chose Spotlight. */
export function useSearchStyle(): [SearchStyle, (s: SearchStyle) => Promise<void>] {
  const { data, user, saveSetting } = useData();
  const me = user || "";
  const style = readSearchStyle(readSetting(data.settings, searchStyleKeyFor(me)));
  return [style, async (s) => { await saveSetting(searchStyleKeyFor(me), s); }];
}

export function SearchButton() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onAsk = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pp-search", onAsk);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pp-search", onAsk); };
  }, []);
  return (
    <>
      <button type="button" className="iconbtn search-btn" aria-label="Search" title="Search (Ctrl+K)" onClick={() => setOpen(true)}>
        <Icon name="search" />
        <span className="search-btn-text">Search</span>
        <kbd className="search-kbd">Ctrl K</kbd>
      </button>
      {open && createPortal(<SearchDialog onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

const QUICK: { key: string; title: string; icon: IconName; kbd?: string; action: ShortcutAction }[] = [
  { key: "q-task", title: "New task", icon: "plus", kbd: "N", action: { do: "newTask" } },
  { key: "q-inbox", title: "Inbox", icon: "mail", kbd: "G I", action: { go: "#/plan/inbox" } },
  { key: "q-today", title: "Today's plan", icon: "plan", action: { go: "#/plan/today" } },
  { key: "q-notify", title: "Notification settings", icon: "settings", action: { go: "#/actions?tab=notify" } },
];

type Row =
  | { type: "hit"; id: string; found: Found; child?: boolean }
  | { type: "more"; id: string; clientKey: string; count: number }
  | { type: "quick"; id: string; q: (typeof QUICK)[number] };

function SearchDialog({ onClose }: { onClose: () => void }) {
  const { data, user } = useData();
  const idx = useIndex();
  const { open } = useEditor();
  const [style] = useSearchStyle();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [at, setAt] = useState(0);
  const [recent, setRecent] = useState<Recent[]>(() => { try { return readRecent(localStorage.getItem(RECENT_KEY)); } catch { return []; } });
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => input.current?.focus(), []);
  const today = todayIso();
  const client = (k?: unknown) => idx.clientByKey.get(String(k || ""))?.Title || "";

  const jobFound = (j: (typeof idx.allOpenJobs)[number], score = 0): Found => {
    const name = client(j.ClientKey) || String(j.ClientName || "");
    return { kind: "job", key: String(j.Key), clientKey: String(j.ClientKey || ""), due: String(j.Deadline || "") || undefined, score,
      title: `${name}: ${idx.serviceName.get(String(j.ServiceKey || "")) || j.Title}`,
      short: `${idx.serviceName.get(String(j.ServiceKey || "")) || j.Title}${j.PeriodEnd ? ` · ${fmtDate(String(j.PeriodEnd))}` : ""}`,
      sub: [j.PeriodEnd ? `period to ${fmtDate(String(j.PeriodEnd))}` : "", j.StageName].filter(Boolean).join(" · ") };
  };
  const clientFound = (c: Client, score = 0): Found => ({ kind: "client", key: c.Key, clientKey: c.Key, score, title: c.Title,
    sub: [c.Kind, c.CompanyNumber, [c.ContactFirst, c.ContactLast].filter(Boolean).join(" "), c.Partner || c.Manager].filter(Boolean).join(" · ") });
  const taskFound = (t: (typeof idx.allOpenTasks)[number], score = 0): Found => ({ kind: "task", key: String(t.Key), clientKey: String(t.ClientKey || ""), due: String(t.DueDate || "") || undefined, score,
    title: String(t.Title || ""), sub: [client(t.ClientKey), t.AssignedUser].filter(Boolean).join(" · ") });
  const commFound = (m: Row_, score = 0): Found => ({ kind: "comm", key: String(m.Key), clientKey: String(m.ClientKey || ""), score, title: String(m.Subject || "(no subject)"),
    sub: [client(m.ClientKey), m.Kind === "email" ? "Email" : "Letter", fmtDate(String(m.Updated || m.Created || "").slice(0, 10))].filter(Boolean).join(" · ") });
  const meetingFound = (m: Row_, score = 0): Found => {
    const name = client(m.ClientKey);
    return { kind: "meeting", key: String(m.Key), clientKey: String(m.ClientKey || ""), score, title: `${templateFor(String(m.Template)).name}${name ? `: ${name}` : ""}`,
      sub: fmtDate(String(m.When || "").slice(0, 10), { weekday: true }) };
  };

  const words = useMemo(() => norm(q).replace(/^>\s*/, "").split(/\s+/).filter(Boolean), [q]);
  const commands = q.trim().startsWith(">");

  const found = useMemo((): Found[] => {
    const cmds: Found[] = matchCommands(q).map((c, i) => ({ kind: "command", key: c.key, title: c.title, sub: c.sub, score: 1000 - i }));
    if (commands || !words.length) return cmds;
    const out: Found[] = [...cmds];
    const add = (f: Found, other: string) => { const score = matchScore(words, f.title, other); if (score) out.push({ ...f, score }); };
    for (const c of data.clients) add(clientFound(c), `${c.CompanyNumber || ""} ${c.ContactFirst || ""} ${c.ContactPreferred || ""} ${c.ContactLast || ""} ${c.Email || ""} ${c.Phone || ""} ${c.Mobile || ""}`);
    for (const j of idx.allOpenJobs) add(jobFound(j), `${j.Title} ${j.CardNote || ""} ${j.Notes || ""}`);
    for (const t of idx.allOpenTasks) add(taskFound(t), `${client(t.ClientKey)} ${t.Notes || ""}`);
    for (const m of data.comms) add(commFound(m), `${client(m.ClientKey)} ${plainText(String(m.Body || ""))}`);
    for (const m of data.meetings) add(meetingFound(m), `${client(m.ClientKey)} ${m.Summary || ""} ${m.Notes || ""} ${m.Agenda || ""} ${m.Decisions || ""} ${m.Actions || ""}`);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, words, commands, data, idx]);

  const jobsByClient = useMemo(() => {
    const m = new Map<string, Found[]>();
    for (const j of idx.allOpenJobs) { const k = String(j.ClientKey || ""); if (!m.has(k)) m.set(k, []); m.get(k)!.push(jobFound(j)); }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx]);
  const typed = q.trim().length > 0;
  const { sections, counts } = useMemo(() => arrange(found, commands ? "commands" : filter, (k) => jobsByClient.get(k) || []), [found, filter, commands, jobsByClient]);

  // before anything is typed: recent things, quick actions and (with the preview) what's late
  const empty = useMemo(() => {
    const out: { title: string; rows: Row[] }[] = [];
    const rec: Row[] = [];
    for (const r of recent) {
      let f: Found | undefined;
      if (r.kind === "client") { const c = idx.clientByKey.get(r.key); if (c) f = clientFound(c); }
      else if (r.kind === "job") { const j = idx.allOpenJobs.find((x) => x.Key === r.key); if (j) f = jobFound(j); }
      else if (r.kind === "task") { const t = idx.allOpenTasks.find((x) => x.Key === r.key); if (t) f = taskFound(t); }
      else if (r.kind === "comm") { const m = data.comms.find((x) => x.Key === r.key); if (m) f = commFound(m); }
      else if (r.kind === "meeting") { const m = data.meetings.find((x) => x.Key === r.key); if (m) f = meetingFound(m); }
      if (f && rec.length < 5) rec.push({ type: "hit", id: `r-${r.kind}:${r.key}`, found: f });
    }
    if (rec.length) out.push({ title: "Recent", rows: rec });
    if (style === "preview") {
      const late = idx.allOpenJobs.filter((j) => j.Deadline && String(j.Deadline).slice(0, 10) < today);
      const me = norm(user);
      const mine = late.filter((j) => me && norm(ownerOf(j, idx.clientByKey.get(String(j.ClientKey || "")))) === me);
      const list = (mine.length ? mine : late).map((j) => jobFound(j)).sort((a, b) => String(a.due).localeCompare(String(b.due))).slice(0, 4);
      if (list.length) out.push({ title: mine.length ? "Late and yours" : "Late across the practice", rows: list.map((f) => ({ type: "hit", id: `l-job:${f.key}`, found: f })) });
    }
    out.push({ title: "Quick actions", rows: QUICK.map((x) => ({ type: "quick", id: x.key, q: x })) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recent, idx, data, style, user, today]);

  const rows: Row[] = typed ? sections.flatMap((s) => s.lines as Row[]) : empty.flatMap((g) => g.rows);
  const sel = rows[Math.min(at, rows.length - 1)];
  useEffect(() => setAt(0), [q, filter]);
  useEffect(() => { listRef.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" }); }, [at]);

  const remember = (f: Found) => {
    const next = pushRecent(recent, { kind: f.kind, key: f.key });
    setRecent(next);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private window: just not remembered */ }
  };
  const openFound = (f: Found) => {
    onClose();
    remember(f);
    if (f.kind === "client") go(`/clients/${encodeURIComponent(f.key)}`);
    else if (f.kind === "job") open({ kind: "job", key: f.key });
    else if (f.kind === "task") open({ kind: "task", key: f.key });
    else if (f.kind === "comm") go(`/comms/${encodeURIComponent(f.key)}`);
    else if (f.kind === "meeting") go(`/comms/meetings/${encodeURIComponent(f.key)}`);
    else { const c = matchCommands(">").find((x) => x.key === f.key); if (c) runShortcut(c.action, open); }
  };
  const act = (r?: Row) => {
    if (!r) return;
    if (r.type === "hit") openFound(r.found);
    else if (r.type === "more") { onClose(); go(`/clients/${encodeURIComponent(r.clientKey)}`); }
    else { onClose(); runShortcut(r.q.action, open); }
  };
  /** the buttons for a client, job or task: they only open things or start a draft; nothing is sent from here */
  const actions = (f: Found): { label: string; run: () => void }[] => {
    const ck = f.clientKey;
    const out: { label: string; run: () => void }[] = [{ label: f.kind === "client" ? "Open client" : "Open", run: () => openFound(f) }];
    if (ck && f.kind !== "client" && f.kind !== "command") out.push({ label: "Open client", run: () => { onClose(); go(`/clients/${encodeURIComponent(ck)}`); } });
    if (ck && (f.kind === "client" || f.kind === "job")) out.push({ label: "New task", run: () => { onClose(); remember(f); open({ kind: "task", clientKey: ck }); } });
    if (ck && f.kind === "client") out.push({ label: "New job", run: () => { onClose(); remember(f); open({ kind: "newJob", clientKey: ck }); } });
    if (ck && f.kind === "client") out.push({ label: "Draft email", run: () => { onClose(); remember(f); window.location.hash = `/comms/new?kind=email&client=${encodeURIComponent(ck)}`; } });
    return out;
  };

  let i = -1;
  const hitRow = (r: Row) => {
    i += 1;
    const n = i;
    const on = sel === r;
    if (r.type === "more") {
      return <div key={r.id} id={`sr-${n}`} data-i={n} role="option" aria-selected={on} className={`qs-more${on ? " on" : ""}`} onMouseEnter={() => setAt(n)} onClick={() => act(r)}>Show all {r.count} jobs ›</div>;
    }
    if (r.type === "quick") {
      return (
        <div key={r.id} id={`sr-${n}`} data-i={n} role="option" aria-selected={on} className={`qs-quick${on ? " on" : ""}`} onMouseEnter={() => setAt(n)} onClick={() => act(r)}>
          <Icon name={r.q.icon} size={15} />{r.q.title}{r.q.kbd && <kbd>{r.q.kbd}</kbd>}
        </div>
      );
    }
    const f = r.found;
    const chip = f.kind === "client" ? null : dueChip(f.due, today);
    const lateJobs = f.kind === "client" ? (jobsByClient.get(f.key) || []).filter((j) => j.due && j.due.slice(0, 10) < today).length : 0;
    return (
      <div key={r.id} id={`sr-${n}`} data-i={n} role="option" aria-selected={on} className={`qs-hit${r.child ? " child" : ""}${on ? " on" : ""}`} onMouseEnter={() => setAt(n)} onClick={() => act(r)}>
        <span className="qs-icon" aria-hidden="true"><Icon name={ICON[f.kind]} size={r.child ? 13 : 15} /></span>
        <span className="qs-main">
          <span className="qs-title">{highlight(r.child ? f.short || f.title : f.title, words).map((p, k) => p.hit ? <b key={k}>{p.text}</b> : <span key={k}>{p.text}</span>)}</span>
          {f.sub && !r.child && <span className="qs-sub">{f.sub}</span>}
        </span>
        {lateJobs > 0 && <span className="qs-tag late">{lateJobs} late</span>}
        {chip && <span className={`qs-tag ${chip.tone}`}>{chip.text}</span>}
        {style === "spotlight" && on && !r.child && f.kind !== "command" && (
          <span className="qs-acts">
            {actions(f).slice(0, 3).map((a, k) => <button key={a.label} type="button" className={`qs-ab${k === 0 ? " main" : ""}`} onClick={(e) => { e.stopPropagation(); a.run(); }}>{a.label === "Open client" && k === 0 ? "Open" : a.label}</button>)}
          </span>
        )}
      </div>
    );
  };

  const list = (
    <div className="qs-list" id="search-results" role="listbox" aria-label="Results" ref={listRef}>
      {typed ? (
        <>
          {sections.map((s) => (
            <div key={s.filter} className="qs-group" role="presentation">
              <div className="qs-gh" role="presentation"><span>{s.title}</span>{s.seeAll && <button type="button" className="linkbtn" onClick={() => setFilter(s.filter)}>See all {s.total}</button>}</div>
              {s.lines.map((l) => hitRow(l as Row))}
            </div>
          ))}
          {!rows.length && <p className="qs-none">Nothing {filter === "all" ? "" : `in ${FILTERS.find(([k]) => k === filter)?.[1]} `}matches “{q}”.</p>}
        </>
      ) : (
        <>
          {empty.map((g) => (
            <div key={g.title} className={`qs-group${g.title === "Quick actions" ? " qs-quicks" : ""}`} role="presentation">
              <div className="qs-gh" role="presentation"><span>{g.title}</span></div>
              {g.title === "Quick actions" ? <div className="qs-quick-grid">{g.rows.map(hitRow)}</div> : g.rows.map(hitRow)}
            </div>
          ))}
          <p className="qs-hint">Type a name, a company number, a contact, or words from a letter or meeting notes. Type <kbd>&gt;</kbd> for commands.</p>
        </>
      )}
    </div>
  );

  return (
    <div className="search-wrap qs-wrap" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`search-dialog qs qs-${style}`} role="dialog" aria-modal="true" aria-label="Search" data-style={style}>
        <label className="qs-field">
          <Icon name="search" />
          <span className="sr-only">Search clients, jobs, tasks, emails, letters and meetings</span>
          <input
            ref={input}
            type="search"
            placeholder="Search clients, jobs, tasks, emails, meetings"
            value={q}
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls="search-results"
            aria-activedescendant={sel ? `sr-${Math.min(at, rows.length - 1)}` : undefined}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(rows.length - 1, a + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
              else if (e.key === "Enter") act(sel);
              else if (e.key === "Tab" && typed && !commands) { e.preventDefault(); setFilter((f) => { let n = nextFilter(f, e.shiftKey); while (n !== "all" && !counts[n]) n = nextFilter(n, e.shiftKey); return n; }); }
            }}
          />
          {q && <button type="button" className="qs-clear" aria-label="Clear" onClick={() => { setQ(""); input.current?.focus(); }}><Icon name="close" size={15} /></button>}
          <button type="button" className="qs-esc" onClick={onClose} aria-label="Close"><kbd>Esc</kbd><span className="qs-cancel">Cancel</span></button>
        </label>
        {typed && !commands && (
          <div className="qs-chips" role="group" aria-label="Show">
            {FILTERS.filter(([k]) => k === "all" || k === filter || counts[k] > 0).map(([k, label]) => (
              <button key={k} type="button" className="qs-chip" aria-pressed={filter === k} onClick={() => { setFilter(k); input.current?.focus(); }}>
                {label}<span>{counts[k]}</span>
              </button>
            ))}
          </div>
        )}
        {style === "preview" ? (
          <div className="qs-split">
            {list}
            <div className="qs-pane" aria-live="polite">
              {sel && sel.type === "hit" ? <SearchPreview f={sel.found} actions={actions(sel.found)} today={today} />
                : sel && sel.type === "more" ? <SearchPreview f={clientFound(idx.clientByKey.get(sel.clientKey) as Client)} actions={actions(clientFound(idx.clientByKey.get(sel.clientKey) as Client))} today={today} />
                : <p className="muted qs-pv-empty">{sel?.type === "quick" ? sel.q.title : "Pick a result to see it here."}</p>}
            </div>
          </div>
        ) : list}
        <div className="qs-foot" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span>{typed && <span><kbd>Tab</kbd> filter</span>}<span><kbd>&gt;</kbd> commands</span>
          <a className="qs-set" href="#/settings/appearance" onClick={onClose}>{style === "preview" ? "Preview on" : "Spotlight"} · change</a>
        </div>
      </div>
    </div>
  );
}

/** The right side of the search box: the selected client, job, task, email or meeting, with buttons. Text from records is shown as plain text. */
function SearchPreview({ f, actions, today }: { f: Found; actions: { label: string; run: () => void }[]; today: string }) {
  const { data } = useData();
  const idx = useIndex();
  const clientRow = f.clientKey ? idx.clientByKey.get(f.clientKey) : undefined;
  const kv = (pairs: [string, unknown][]) => (
    <dl className="qs-kv">{pairs.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "").map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{String(v)}</dd></Fragment>)}</dl>
  );
  const chipFor = (d?: string) => { const c = dueChip(d, today); return c ? <span className={`qs-tag ${c.tone}`}>{c.text}</span> : null; };
  let body: ReactNode = null;
  if (f.kind === "client" && clientRow) {
    const c = clientRow;
    const jobs = idx.allOpenJobs.filter((j) => j.ClientKey === c.Key).sort((a, b) => String(a.Deadline || "9999").localeCompare(String(b.Deadline || "9999")));
    const tasks = idx.allOpenTasks.filter((t) => t.ClientKey === c.Key);
    body = (<>
      <p className="qs-pv-sub">{[c.Kind, c.CompanyNumber, c.YearEnd ? `year end ${c.YearEnd}` : ""].filter(Boolean).join(" · ")}</p>
      {kv([["Partner", c.Partner], ["Manager", c.Manager], ["Contact", [c.ContactFirst, c.ContactLast].filter(Boolean).join(" ")], ["Email", c.Email], ["Phone", c.Phone || c.Mobile], ["Open tasks", tasks.length || ""]])}
      <h4>Next deadlines</h4>
      {jobs.length ? <ul className="qs-dl">{jobs.slice(0, 5).map((j) => <li key={String(j.Key)}><span>{idx.serviceName.get(String(j.ServiceKey || "")) || String(j.Title)}{j.PeriodEnd ? ` · ${fmtDate(String(j.PeriodEnd))}` : ""}</span>{chipFor(String(j.Deadline || ""))}</li>)}</ul> : <p className="muted">No open jobs.</p>}
      {jobs.length > 5 && <p className="muted qs-pv-more">and {jobs.length - 5} more</p>}
    </>);
  } else if (f.kind === "job") {
    const j = idx.allOpenJobs.find((x) => x.Key === f.key);
    if (j) body = (<>
      <p className="qs-pv-sub">{clientRow?.Title}</p>
      {kv([["Period to", j.PeriodEnd ? fmtDate(String(j.PeriodEnd)) : ""], ["Deadline", j.Deadline ? fmtDate(String(j.Deadline)) : ""], ["Stage", j.StageName], ["Who has it", ownerOf(j, clientRow)]])}
      {chipFor(String(j.Deadline || ""))}
      {j.CardNote ? <><h4>Note</h4><p className="qs-pv-text">{snippet(String(j.CardNote))}</p></> : null}
    </>);
  } else if (f.kind === "task") {
    const t = idx.allOpenTasks.find((x) => x.Key === f.key);
    if (t) body = (<>
      <p className="qs-pv-sub">{clientRow?.Title || "Practice task"}</p>
      {kv([["Due", t.DueDate ? fmtDate(String(t.DueDate)) : "No date"], ["Who has it", t.AssignedUser], ["Status", t.Status]])}
      {chipFor(String(t.DueDate || ""))}
      {t.Notes ? <><h4>Notes</h4><p className="qs-pv-text">{snippet(plainText(String(t.Notes)))}</p></> : null}
    </>);
  } else if (f.kind === "comm") {
    const m = data.comms.find((x) => x.Key === f.key);
    if (m) body = (<>
      <p className="qs-pv-sub">{f.sub}</p>
      {kv([["Status", m.Status]])}
      {m.Body ? <p className="qs-pv-text">{snippet(plainText(String(m.Body)))}</p> : null}
    </>);
  } else if (f.kind === "meeting") {
    const m = data.meetings.find((x) => x.Key === f.key);
    if (m) body = (<>
      <p className="qs-pv-sub">{f.sub}</p>
      {m.Summary ? <p className="qs-pv-text">{snippet(String(m.Summary))}</p> : <p className="muted">No summary yet.</p>}
    </>);
  } else if (f.kind === "command") {
    body = <p className="qs-pv-sub">{f.sub}</p>;
  }
  return (
    <div className="qs-pv">
      <h3>{f.title}</h3>
      {body}
      {f.kind !== "command" && <div className="qs-pv-acts">{actions.map((a, k) => <button key={a.label} type="button" className={`qs-ab big${k === 0 ? " main" : ""}`} onClick={a.run}>{a.label}</button>)}</div>}
    </div>
  );
}

/** Single-key shortcuts anywhere in the app (not while typing): N new task, / search, G then a letter to go to a page, ? for the list. */
export function KeyboardShortcuts() {
  const { open } = useEditor();
  const [help, setHelp] = useState(false);
  const pending = useRef({ key: "", at: 0 });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || ignoreKey(e)) return;
      if (document.querySelector(".search-wrap, .kb-wrap")) return; // a dialog is open: its own keys apply
      const was = Date.now() - pending.current.at < 1500 ? pending.current.key : "";
      const r = keyAction(was, e.key);
      pending.current = { key: r.pending, at: Date.now() };
      if (!r.action) { if (r.pending) e.preventDefault(); return; }
      e.preventDefault();
      if ("do" in r.action && r.action.do === "help") setHelp(true); else runShortcut(r.action, open);
    };
    const onAsk = () => setHelp(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pp-shortcuts", onAsk);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pp-shortcuts", onAsk); };
  }, [open]);
  useEffect(() => {
    if (!help) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setHelp(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [help]);
  if (!help) return null;
  return createPortal(
    <div className="search-wrap kb-wrap" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setHelp(false)}>
      <div className="search-dialog kb-dialog" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <div className="kb-head"><h2>Keyboard shortcuts</h2><button type="button" className="linkbtn" onClick={() => setHelp(false)}>Close</button></div>
        <p className="muted">Single keys work when you're not typing in a box.</p>
        <table className="kb-table"><tbody>{SHORTCUT_HELP.map(([k, what]) => <tr key={k}><td>{k.split(/( then | or )/).map((p, i) => (p === " then " || p === " or " ? <span key={i} className="muted">{p}</span> : <kbd key={i}>{p}</kbd>))}</td><td>{what}</td></tr>)}</tbody></table>
      </div>
    </div>,
    document.body,
  );
}
