// Mail: your Outlook folders and messages, with the emails from your clients picked out. Three
// panes (folders, the list, the message); on a phone one at a time. A client's email carries their
// name, found by their address, a contact linked to them, or a company email domain only they use.
// "From clients" sits above the folders: every email from a client, whichever folder it was filed in (not Sent, Drafts,
// Deleted or Junk), newest first, with a filter for one client.
// You can flag emails in Outlook (one, or all the client ones shown), mark them read or unread, and
// turn one into a task. Message bodies are shown in a locked-down frame: no scripts, nothing loaded
// from the internet.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CLIENT_VIEW, Filter, MailFolder, MailItem, Body, WHY, applyFilter, bodyDoc, fetchBody, fetchClientMail, fetchFolders, fetchPage, flagMany, isInboxName, isOutgoing, originOf, setFlag, setRead, skippedFolders } from "../lib/mailbox";
import { useRoute } from "./bits";
import { taskFromSuggestion } from "../lib/emailTasks";
import { todayIso } from "../lib/domain";
import { addDays, newKey, weekday } from "../lib/planning";
import { addScope } from "../lib/auth";
import { CommsTabs, MAIL_SCOPE, mailAllowed } from "./commsKit";
import { useData } from "./data";
import { Icon } from "./bits";
import { useMailPrefs } from "./MailSettings";
import { createPortal } from "react-dom";
import { useMenuExtraSlot } from "./StripSlot";
import { useSideFolded } from "./RailExtras";
import { useMedia } from "./PageMenu";
import { dayLabel, folderIcon, initials, parentIds, startFolder, unfolded, unreadWithin, visibleFolders } from "../lib/mailPrefs";

type Pane = "folders" | "list" | "read";

const when = (iso: string) => {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  return t.toDateString() === new Date().toDateString()
    ? t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : t.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const whenLong = (iso: string) => {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? "" : t.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

export function MailPage() {
  const { data, store, create } = useData();
  const ok = mailAllowed();
  const [folders, setFolders] = useState<MailFolder[] | null>(null);
  const [folderId, setFolderId] = useState<string>();
  const [items, setItems] = useState<MailItem[]>([]);
  const [next, setNext] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [selId, setSelId] = useState<string>();
  const [filter, setFilter] = useState<Filter>("all");
  const [text, setText] = useState("");
  const [pane, setPane] = useState<Pane>("list");
  const [body, setBody] = useState<{ id: string; body?: Body; error?: boolean }>();
  const [note, setNote] = useState<string>();
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [scanned, setScanned] = useState(0);
  const [onlyClient, setOnlyClient] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  // on a computer the folders sit in the second menu, under Mailbox and the rest; in the page when that menu is folded away or on a phone
  const menuSlot = useMenuExtraSlot();
  const menuFolded = useSideFolded();
  const wide = useMedia("(min-width: 721px)");
  const inMenu = !!menuSlot && wide && !menuFolded;
  // sub-folders folded away, and the whole folder list tucked into a strip: remembered on this device
  const [folded, setFolded] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem("pp.mail.folded") || "[]")); } catch { return new Set(); } });
  const [slim, setSlim] = useState(() => { try { return localStorage.getItem("pp.mail.slim") === "1"; } catch { return false; } });
  const toggleFold = (id: string) => setFolded((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id); else next.add(id);
    try { localStorage.setItem("pp.mail.folded", JSON.stringify([...next])); } catch { /* this visit only */ }
    return next;
  });
  const slimNow = slim && !inMenu;
  const toggleSlim = () => setSlim((v) => { try { localStorage.setItem("pp.mail.slim", v ? "0" : "1"); } catch { /* this visit only */ } return !v; });
  const { prefs } = useMailPrefs();
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const run = useRef(0);
  const { query } = useRoute();
  const startClients = query.get("view") === "clients";

  const clientView = folderId === CLIENT_VIEW;
  const folder = folders?.find((f) => f.id === folderId);
  const outgoing = !!folder && isOutgoing(folder.name);
  const origins = useMemo(() => new Map(items.map((m) => [m.id, originOf(m, outgoing, data.clients, data.contacts, [])])), [items, outgoing, data.clients, data.contacts]);
  const filtered = useMemo(() => applyFilter(items, origins, clientView ? "all" : filter, text), [items, origins, filter, text, clientView]);
  const shown = clientView && onlyClient ? filtered.filter((m) => origins.get(m.id)?.clientKey === onlyClient) : filtered;
  const folderName = (id: string) => folders?.find((f) => f.id === id)?.name || "";
  // the clients in the client list, for its filter
  const listedClients = useMemo(() => {
    const keys = new Set(items.map((m) => origins.get(m.id)?.clientKey).filter(Boolean) as string[]);
    return data.clients.filter((c) => keys.has(c.Key)).sort((a, b) => String(a.Title).localeCompare(String(b.Title)));
  }, [items, origins, data.clients]);
  const selected = items.find((m) => m.id === selId);
  const clientName = (k?: string) => data.clients.find((c) => c.Key === k)?.Title || "";
  const clientCount = items.filter((m) => origins.get(m.id)?.clientKey).length;
  const toFlag = shown.filter((m) => origins.get(m.id)?.clientKey && !m.flagged);

  const loadFolders = useCallback(async () => {
    const f = await fetchFolders(store.graph);
    setFolders(f);
    setFolderId((cur) => cur && (cur === CLIENT_VIEW || f.some((x) => x.id === cur)) ? cur : startFolder(f, prefsRef.current, CLIENT_VIEW, startClients));
  }, [store]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadPage = useCallback(async (id: string, more?: string) => {
    const mine = ++run.current;
    setBusy(true);
    setError(undefined);
    try {
      if (id === CLIENT_VIEW) {
        const fromClient = (m: MailItem) => !!originOf(m, false, data.clients, data.contacts, []).clientKey;
        const p = await fetchClientMail(store.graph, skippedFolders(folders || []), fromClient, more);
        if (mine !== run.current) return;
        setItems((cur) => (more ? [...cur, ...p.items] : p.items));
        setScanned((n) => (more ? n : 0) + p.scanned);
        setNext(p.next);
        return;
      }
      const p = await fetchPage(store.graph, id, more);
      if (mine !== run.current) return;
      setItems((cur) => (more ? [...cur, ...p.items] : p.items));
      setNext(p.next);
    } catch {
      if (mine === run.current) setError("Couldn't read that folder. Check your connection and try again.");
    } finally {
      if (mine === run.current) setBusy(false);
    }
  }, [store, folders, data.clients, data.contacts]);

  useEffect(() => {
    if (!ok) return;
    loadFolders().catch(() => setError("Couldn't read your folders. Check your connection and try again."));
  }, [ok, loadFolders]);
  useEffect(() => {
    if (!ok || !folderId) return;
    if (folderId === CLIENT_VIEW && !folders) return; // needs the folders, to leave out Sent, Deleted and Junk
    setItems([]); setNext(undefined); setSelId(undefined); setBody(undefined); setNote(undefined); setOnlyClient(""); setScanned(0);
    void loadPage(folderId);
  }, [ok, folderId, !!folders]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => {
    setNote(undefined);
    void loadFolders().catch(() => undefined);
    if (folderId) void loadPage(folderId);
  };

  const patch = (id: string, p: Partial<MailItem>) => setItems((cur) => cur.map((m) => (m.id === id ? { ...m, ...p } : m)));
  const bumpUnread = (n: number, fid = folderId) => setFolders((cur) => cur && cur.map((f) => (f.id === fid ? { ...f, unread: Math.max(0, f.unread + n) } : f)));

  const open = async (m: MailItem) => {
    setSelId(m.id); setPane("read"); setNote(undefined); setBody({ id: m.id });
    if (!m.isRead) {
      patch(m.id, { isRead: true }); bumpUnread(-1, m.folderId);
      setRead(store.graph, m.id, true).catch(() => { patch(m.id, { isRead: false }); bumpUnread(1, m.folderId); });
    }
    try {
      const b = await fetchBody(store.graph, m.id);
      setBody((cur) => (cur?.id === m.id ? { id: m.id, body: b } : cur));
    } catch {
      setBody((cur) => (cur?.id === m.id ? { id: m.id, error: true } : cur));
    }
  };

  const toggleFlag = async (m: MailItem) => {
    patch(m.id, { flagged: !m.flagged });
    try { await setFlag(store.graph, m.id, !m.flagged); } catch { patch(m.id, { flagged: m.flagged }); setNote("Couldn't change the flag in Outlook. Nothing was changed."); }
  };
  const toggleRead = async (m: MailItem) => {
    patch(m.id, { isRead: !m.isRead }); bumpUnread(m.isRead ? 1 : -1, m.folderId);
    try { await setRead(store.graph, m.id, !m.isRead); } catch { patch(m.id, { isRead: m.isRead }); bumpUnread(m.isRead ? -1 : 1, m.folderId); setNote("Couldn't change that in Outlook. Nothing was changed."); }
  };
  const flagClients = async () => {
    const ids = toFlag.map((m) => m.id);
    setNote(undefined);
    ids.forEach((id) => patch(id, { flagged: true }));
    const failed = await flagMany(store.graph, ids);
    failed.forEach((id) => patch(id, { flagged: false }));
    setNote(failed.length ? `Flagged ${ids.length - failed.length} in Outlook; ${failed.length} couldn't be flagged.` : `Flagged ${ids.length} client email${ids.length === 1 ? "" : "s"} in Outlook.`);
  };
  const addTask = async (m: MailItem) => {
    const o = origins.get(m.id);
    const who = (o?.clientKey && clientName(o.clientKey)) || m.from;
    let d = todayIso();
    while (weekday(d) > 5) d = addDays(d, 1);
    try {
      await create("Tasks", taskFromSuggestion({ mail: m, kind: o?.clientKey ? "client" : "other", clientKey: o?.clientKey, title: `Reply to ${who || "email"}: ${m.subject}`.slice(0, 120), why: "", score: 0 }, data.clients, d, newKey("T"), { area: "inbox" }));
      setAdded((s) => new Set(s).add(m.id));
      setNote("Task added for today. Find it on the plan.");
    } catch {
      setNote("Couldn't add that task. Nothing was changed; try again.");
    }
  };

  if (!ok) {
    return (
      <div className="page">
        <CommsTabs current="mail" />
        <div className="page-head"><h1>Email</h1></div>
        <section className="card pad stack" style={{ maxWidth: 640 }}>
          <strong>Mail needs permission to use your Outlook</strong>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            It lets the planner show your folders and messages, mark them read and flag them. It never sends or deletes anything.
            It's the same Outlook permission used for drafting letters.
          </p>
          <div><button type="button" className="btn primary" onClick={() => void addScope(MAIL_SCOPE, true)}>Allow Outlook</button></div>
        </section>
      </div>
    );
  }


  const bodyFor = body && selected && body.id === selected.id ? body : undefined;
  const so = selected ? origins.get(selected.id) : undefined;
  const person = (m: MailItem) => (outgoing ? `To: ${m.toNames.join(", ") || m.to.join(", ") || "no recipient"}` : m.from || m.address);
  const visible = folders ? visibleFolders(folders, prefs) : [];
  const hiddenCount = folders ? folders.length - visible.length : 0;
  const listed = showHidden && folders ? folders : visible;
  const parents = parentIds(listed);
  const shownFolders = unfolded(listed, folded);
  const hiddenIds = new Set(showHidden && folders ? folders.filter((f) => !visible.includes(f)).map((f) => f.id) : []);
  const title = clientView ? "From clients" : folder?.name || "Mail";
  const unreadShown = shown.filter((m) => !m.isRead).length;
  const pick = (id: string) => { setFolderId(id); setPane("list"); setText(""); };
  let lastDay = "";
  const tools = (
    <span className="row-wrap mail-head-tools" style={{ gap: 2 }}>
      <button type="button" className="mail-ib" onClick={refresh} disabled={busy} aria-label="Refresh" title="Refresh"><Icon name="refresh" size={15} /></button>
      <a className="mail-ib" href="#/comms/settings" aria-label="Email settings" title="Choose which folders show"><Icon name="cog" size={15} /></a>
    </span>
  );
  const tree = (
    <>
          <ul>
            {prefs.clientsView && (
              <li className="mail-clients-view mail-frow">
                <span className="mail-twisty-gap" aria-hidden="true" />
                <button type="button" className="mail-fbtn" aria-current={clientView ? "page" : undefined} disabled={!folders} title={slimNow ? "From clients" : undefined} onClick={() => pick(CLIENT_VIEW)}>
                  <span className="mail-fname"><span className="mail-fico client"><Icon name="user" size={14} /></span><span className="ellipsis">From clients</span></span>
                </button>
              </li>
            )}
            {!folders && !error && <li className="muted mail-folders-note">Loading your folders…</li>}
            {shownFolders.map((f) => {
              const kids = parents.has(f.id);
              const shut = kids && folded.has(f.id);
              const unread = shut ? unreadWithin(listed, f.id) : f.unread;
              return (
                <li key={f.id} className={`mail-frow${hiddenIds.has(f.id) ? " mail-hidden-folder" : ""}`} style={{ paddingLeft: f.depth * 14 }}>
                  {kids ? (
                    <button type="button" className="mail-twisty" aria-expanded={!shut} aria-label={`${shut ? "Show" : "Hide"} the folders in ${f.name}`} title={shut ? "Show sub-folders" : "Hide sub-folders"} onClick={() => toggleFold(f.id)}><Icon name={shut ? "right" : "down"} size={12} /></button>
                  ) : <span className="mail-twisty-gap" aria-hidden="true" />}
                  <button type="button" className="mail-fbtn" aria-current={f.id === folderId ? "page" : undefined} title={slimNow ? `${f.name}${unread ? ` (${unread} unread)` : ""}` : undefined} onClick={() => pick(f.id)}>
                    <span className="mail-fname"><span className="mail-fico"><Icon name={folderIcon(f.name)} size={14} />{slimNow && unread > 0 && <span className="mail-dot" aria-hidden="true" />}</span><span className="ellipsis">{f.name}</span></span>
                    {prefs.counts && unread > 0 && <span className={`mail-count${shut ? " within" : ""}`} title={shut ? "Unread here and in the folders inside" : undefined}>{unread}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {hiddenCount > 0 && (
            <button type="button" className="mail-more" aria-expanded={showHidden} onClick={() => setShowHidden((v) => !v)}>
              <Icon name={showHidden ? "up" : "down"} size={13} /> {showHidden ? "Hide" : "Show"} {hiddenCount} hidden folder{hiddenCount === 1 ? "" : "s"}
            </button>
          )}
    </>
  );

  return (
    <div className="page mail-page">
      <CommsTabs current="mail" />
      <h1 className="sr-only">Email</h1>

      <div className="mail" data-pane={pane} data-preview={prefs.preview ? undefined : "off"} data-slim={slim && !inMenu ? "" : undefined} data-folders={inMenu ? "menu" : undefined}>
        {!inMenu && (
        <nav className="mail-folders card" aria-label="Mail folders">
          <div className="mail-pane-head">
            <button type="button" className="mail-ib mail-slim-btn" onClick={toggleSlim} aria-expanded={!slim} aria-label={slim ? "Show the folder list" : "Fold the folder list away"} title={slim ? "Show folders" : "Fold folders away"}><Icon name={slim ? "right" : "left"} size={15} /></button>
            <strong>Folders</strong>
            {tools}
          </div>
          {tree}
        </nav>
        )}
        {inMenu && menuSlot && createPortal(
          <nav className="mail-folders mail-in-menu" aria-label="Mail folders">
            <div className="mail-menu-head"><span>Folders</span>{tools}</div>
            {tree}
          </nav>, menuSlot)}

        <section className="mail-list card" aria-label="Messages">
          <div className="mail-tools">
            <div className="mail-list-head">
              <button type="button" className="mail-ib only-phone" onClick={() => setPane("folders")} aria-label="Folders"><Icon name="left" size={16} /></button>
              <div className="mail-list-title">
                <h2 className="ellipsis">{title}</h2>
                <span className="muted">
                  {clientView
                    ? `${items.length} in every folder except Sent, Drafts, Deleted and Junk${scanned ? ` · newest ${scanned} checked${next ? "; load older for more" : ""}` : ""}`
                    : folder ? `${folder.total} message${folder.total === 1 ? "" : "s"}${folder.unread ? ` · ${folder.unread} unread` : ""}${items.length && clientCount ? ` · ${clientCount} from clients${next ? " so far" : ""}` : ""}` : ""}
                </span>
              </div>
              <button type="button" className="mail-ib only-phone" onClick={refresh} disabled={busy} aria-label="Refresh"><Icon name="refresh" size={15} /></button>
            </div>
            <div className="mail-search">
              <Icon name="search" size={14} />
              <input type="search" placeholder={clientView ? "Search client emails" : `Search ${folder?.name || "this folder"}`} aria-label={clientView ? "Search client emails" : "Search this folder"} value={text} onChange={(e) => setText(e.target.value)} />
            </div>
            {clientView ? (
              <select className="input mail-client-pick" aria-label="Which client" value={onlyClient} onChange={(e) => setOnlyClient(e.target.value)}>
                <option value="">All {listedClients.length || ""} clients</option>
                {listedClients.map((c) => <option key={c.Key} value={c.Key}>{c.Title} ({items.filter((m) => origins.get(m.id)?.clientKey === c.Key).length})</option>)}
              </select>
            ) : (
              <div className="mail-filters" role="group" aria-label="Show">
                {([["all", "All"], ["clients", `Clients${items.length ? ` ${clientCount}` : ""}`], ["unread", "Unread"], ["flagged", "Flagged"]] as [Filter, string][]).map(([k, label]) => (
                  <button key={k} type="button" className="mail-filter" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
                ))}
              </div>
            )}
            {toFlag.length > 0 && (
              <button type="button" className="btn small mail-flag-all" onClick={() => void flagClients()}>
                <Icon name="flag" size={14} /> Flag {toFlag.length} client email{toFlag.length === 1 ? "" : "s"} in Outlook
              </button>
            )}
          </div>
          {error && <p className="error-text" role="alert" style={{ margin: "8px 14px" }}>{error}</p>}
          {note && !selected && <p className="muted" role="status" style={{ margin: "8px 14px", fontSize: 13 }}>{note}</p>}
          <ul className="mail-rows">
            {shown.map((m) => {
              const o = origins.get(m.id);
              const day = dayLabel(m.received);
              const head = day !== lastDay;
              lastDay = day;
              const who = person(m);
              return [
                head && <li key={`d-${day}-${m.id}`} className="mail-day" aria-hidden="true">{day}</li>,
                <li key={m.id}>
                  <button type="button" className={`mail-row${m.isRead ? "" : " unread"}${o?.clientKey ? " client" : ""}`} aria-current={m.id === selId ? "true" : undefined} onClick={() => void open(m)}>
                    <span className={`mail-av${o?.clientKey ? " client" : ""}`} aria-hidden="true">{initials(outgoing ? m.toNames[0] || m.to[0] || "" : m.from || m.address)}</span>
                    <span className="mail-main">
                      <span className="mail-top">
                        <span className="mail-from ellipsis">{who}</span>
                        <span className="mail-marks">
                          {m.hasAttachments && <span className="mail-clip" title="Attachment" aria-label="Attachment"><Icon name="file" size={12} /></span>}
                          {m.flagged && <span className="mail-flag" title="Flagged" aria-label="Flagged"><Icon name="flag" size={12} /></span>}
                          <span className="mail-when mono">{when(m.received)}</span>
                        </span>
                      </span>
                      <span className="mail-subject ellipsis">{m.subject}</span>
                      {prefs.preview && m.preview && <span className="mail-preview">{m.preview}</span>}
                      {(o?.clientKey || (clientView && folderName(m.folderId) && !isInboxName(folderName(m.folderId)))) && (
                        <span className="mail-tags">
                          {o?.clientKey && <span className="chip blue">{clientName(o.clientKey)}</span>}
                          {clientView && folderName(m.folderId) && !isInboxName(folderName(m.folderId)) && <span className="chip">In {folderName(m.folderId)}</span>}
                        </span>
                      )}
                    </span>
                  </button>
                </li>,
              ];
            })}
          </ul>
          {!error && !busy && !shown.length && (
            <div className="mail-empty">
              <Icon name="mail" size={28} />
              <p>{items.length ? "No messages match." : clientView ? `No emails from clients in the newest ${scanned || "few hundred"} emails.` : "This folder is empty."}</p>
              {items.length > 0 && (text || filter !== "all") && <button type="button" className="btn small" onClick={() => { setText(""); setFilter("all"); }}>Clear search and filter</button>}
            </div>
          )}
          {busy && !items.length && <div className="mail-skel" aria-label="Loading">{[0, 1, 2, 3, 4].map((i) => <span key={i} />)}</div>}
          {next && <div className="mail-older"><button type="button" className="btn small" disabled={busy} onClick={() => folderId && void loadPage(folderId, next)}>{busy ? "Loading…" : "Load older messages"}</button></div>}
          {shown.length > 0 && <p className="mail-foot muted">{shown.length} shown{unreadShown ? ` · ${unreadShown} unread` : ""}</p>}
        </section>

        <section className="mail-read card" aria-label="Message">
          {!selected ? (
            <div className="mail-empty mail-empty-read">
              <Icon name="letter" size={34} />
              <p>Choose a message to read it.</p>
              <span className="muted">Client emails have a blue edge. Flag them in Outlook or turn one into a task from here.</span>
            </div>
          ) : (
            <>
              <div className="mail-read-head">
                <div className="mail-read-bar">
                  <button type="button" className="mail-ib only-phone" onClick={() => setPane("list")} aria-label="Back to the list"><Icon name="left" size={16} /></button>
                  <div className="mail-actions" role="toolbar" aria-label="Message actions">
                    <button type="button" className="btn small" aria-pressed={selected.flagged} onClick={() => void toggleFlag(selected)}><Icon name="flag" size={14} /> {selected.flagged ? "Remove flag" : "Flag"}</button>
                    <button type="button" className="btn small" onClick={() => void toggleRead(selected)}><Icon name="mail" size={14} /> {selected.isRead ? "Mark unread" : "Mark read"}</button>
                    <button type="button" className="btn small" disabled={added.has(selected.id)} onClick={() => void addTask(selected)}><Icon name={added.has(selected.id) ? "check" : "plus"} size={14} /> {added.has(selected.id) ? "Task added" : "Add as a task"}</button>
                    {selected.link && <a className="btn small" href={selected.link} target="_blank" rel="noreferrer">Open in Outlook</a>}
                  </div>
                </div>
                <h2>{selected.subject}</h2>
                <div className="mail-sender">
                  <span className={`mail-av big${so?.clientKey ? " client" : ""}`} aria-hidden="true">{initials(outgoing ? selected.toNames[0] || selected.to[0] || "" : selected.from || selected.address)}</span>
                  <div className="mail-sender-text">
                    {outgoing
                      ? <strong>To {selected.toNames.join(", ") || selected.to.join(", ") || "nobody yet"}</strong>
                      : <><strong>{selected.from || selected.address}</strong>{selected.from !== selected.address && selected.address ? <span className="muted"> &lt;{selected.address}&gt;</span> : null}</>}
                    <span className="muted">{whenLong(selected.received)}{bodyFor?.body?.cc.length ? ` · Cc ${bodyFor.body.cc.join(", ")}` : ""}</span>
                  </div>
                </div>
                {so?.clientKey && (
                  <div className="mail-client-line">
                    <a className="chip blue" href={`#/clients/${so.clientKey}`}><Icon name="user" size={12} /> {clientName(so.clientKey)}</a>
                    <span className="muted">Matched by {WHY[so.by || "address"]}</span>
                  </div>
                )}
                {note && <p className="muted" role="status" style={{ margin: 0, fontSize: 13 }}>{note}</p>}
              </div>
              {!bodyFor ? null : bodyFor.error ? (
                <p className="error-text" role="alert" style={{ margin: 16 }}>Couldn't load the message. Use Open in Outlook.</p>
              ) : !bodyFor.body ? (
                <div className="mail-skel" aria-label="Loading">{[0, 1, 2].map((i) => <span key={i} />)}</div>
              ) : (
                <iframe className="mail-frame" title={`Message: ${selected.subject}`} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={bodyDoc(bodyFor.body)} />
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
