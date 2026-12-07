// Files: OneDrive, seen from inside the app. Files › OneDrive is a file browser over the whole of OneDrive, with the
// planner's own folders (letters, AML files, tax return copies, backups…) a click away; a client's Files tab shows just
// that client's folders. Files open in OneDrive (Word, Excel and PDFs open in the browser) or download. Read-only.
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { APP_FOLDERS, DriveEntry, LinkCheck, ROOT_LABEL, SortKey, checkLink, clientFolders, folderAt, linkedFolderId, crumbs, familyOf, fmtSize, guessClientsRoot, hiddenByDefault, isWorkingFile, itemPath, kindOf, linkedFolder, listFolder, parentPath, rankFolders, readClientsRoot, searchDrive, sortBy } from "../lib/driveFiles";
import { Client } from "../lib/domain";
import { MAX_MB } from "../portal/files";
import { say, usePortal } from "./portalKit";
import { fmtDate } from "../lib/domain";
import { Icon, ItemTabs, href, useRoute } from "./bits";
import { useData } from "./data";

type Load = { state: "loading" } | { state: "ready"; items: DriveEntry[] } | { state: "error"; message: string };

const filesHref = (path: string, q = "") => { const u = new URLSearchParams(); if (path) u.set("path", path); if (q) u.set("q", q); const s = u.toString(); return `#/files/drive${s ? `?${s}` : ""}`; };
const when = (iso: string) => (iso ? fmtDate(iso.slice(0, 10), { year: true }) : "");
const problem = (e: unknown) => {
  const s = (e as { status?: number }).status;
  return s === 401 || s === 403 ? "OneDrive refused access. Sign out and in again so Microsoft can ask for OneDrive permission." : "Couldn't read OneDrive just now. Check your connection and try again.";
};

/** Saves a file's bytes from OneDrive to the computer's downloads. */
function useDownload() {
  const { store } = useData();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const get = useCallback(async (e: DriveEntry) => {
    setBusy(e.path); setError("");
    try {
      const bytes = await store.graph.download(itemPath(e.path));
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: e.mime || "application/octet-stream" }));
      const a = document.createElement("a");
      a.href = url; a.download = e.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setError(`Couldn't download ${e.name}. Open it in OneDrive instead.`);
    } finally { setBusy(""); }
  }, [store]);
  return { get, busy, error };
}

function FileRows({ items, onFolder, showWorking }: { items: DriveEntry[]; onFolder?: (e: DriveEntry) => string; showWorking: boolean }) {
  const dl = useDownload();
  const shown = items.filter((e) => showWorking || !isWorkingFile(e));
  const hidden = items.length - shown.length;
  return (
    <>
      {dl.error && <p className="import-list warn" role="alert" style={{ margin: 0 }}>{dl.error}</p>}
      {shown.length ? (
        <ul className="fl-list">
          {shown.map((e) => (
            <li key={e.id} className="fl-row">
              <span className={`fl-icon${e.isFolder ? " is-folder" : ""}`} aria-hidden="true"><Icon name={e.isFolder ? "folder" : "file"} size={18} /></span>
              {e.isFolder && onFolder
                ? <a className="fl-name" href={onFolder(e)}>{e.name}</a>
                : e.webUrl ? <a className="fl-name" href={e.webUrl} target="_blank" rel="noopener noreferrer" title="Open in OneDrive">{e.name}</a> : <span className="fl-name">{e.name}</span>}
              <span className="fl-meta muted">{e.isFolder ? (e.childCount ? `${e.childCount} item${e.childCount === 1 ? "" : "s"}` : "Folder") : [kindOf(e.name), fmtSize(e.size)].filter(Boolean).join(" · ")}</span>
              <span className="fl-when muted">{when(e.modified)}</span>
              <span className="fl-acts">
                {!e.isFolder && e.webUrl && <a className="btn small" href={e.webUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${e.name} in OneDrive`}>Open</a>}
                {!e.isFolder && <button type="button" className="btn small" onClick={() => void dl.get(e)} disabled={dl.busy === e.path} aria-label={`Download ${e.name}`}><Icon name="download" size={14} /></button>}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="muted" style={{ margin: 0 }}>{hidden ? "Only the planner's own working files are here." : "Nothing saved here yet."}</p>}
      {hidden > 0 && !showWorking && shown.length > 0 && <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>{hidden} of the planner's own working file{hidden === 1 ? "" : "s"} (data, not documents) not shown.</p>}
    </>
  );
}

function useFolder(path: string, filter?: (e: DriveEntry) => boolean) {
  const { store } = useData();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoad({ state: "loading" });
    listFolder(store.graph, path).then(
      (items) => live && setLoad({ state: "ready", items: filter ? items.filter(filter) : items }),
      (e) => live && setLoad({ state: "error", message: problem(e) }),
    );
    return () => { live = false; };
  }, [store, path, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { load, reload: () => setN((x) => x + 1) };
}

/** Files › OneDrive: a file browser over the whole of OneDrive. A folder tree and the planner's folders down the side;
 *  the folder's contents as a list or as tiles, sortable, with search across everything. Read-only. */
export function FilesPage() {
  const { query } = useRoute();
  const path = (query.get("path") || "").replace(/^\/+|\/+$/g, "");
  const q = (query.get("q") || "").trim();
  return (
    <div className="page files-page">
      <ItemTabs />
      <h1 className="sr-only">Files</h1>
      <Explorer path={path} q={q} />
    </div>
  );
}

// a short-lived cache, so the tree and the list share one read of a folder and going back is instant
const cache = new WeakMap<object, Map<string, { at: number; p: Promise<DriveEntry[]> }>>();
function cachedList(graph: Parameters<typeof listFolder>[0], key: string, load: () => Promise<DriveEntry[]>, fresh: boolean): Promise<DriveEntry[]> {
  let m = cache.get(graph);
  if (!m) cache.set(graph, (m = new Map()));
  const hit = m.get(key);
  if (hit && !fresh && Date.now() - hit.at < 60_000) return hit.p;
  const p = load();
  m.set(key, { at: Date.now(), p });
  p.catch(() => m!.delete(key));
  return p;
}

function useListing(path: string, q = "") {
  const { store } = useData();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoad({ state: "loading" });
    const key = q ? `?${q}` : `/${path}`;
    cachedList(store.graph, key, () => (q ? searchDrive(store.graph, q) : listFolder(store.graph, path)), n > 0).then(
      (items) => live && setLoad({ state: "ready", items }),
      (e) => live && setLoad({ state: "error", message: problem(e) }),
    );
    return () => { live = false; };
  }, [store, path, q, n]);
  return { load, reload: () => setN((x) => x + 1) };
}

const pref = (k: string) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const go = (href: string) => { window.location.hash = href; };

function FileIcon({ e, size = 18 }: { e: { name: string; isFolder: boolean }; size?: number }) {
  const fam = familyOf(e);
  return <span className={`fx-fi f-${fam}`} aria-hidden="true"><Icon name={e.isFolder ? "folder" : "file"} size={size} /></span>;
}

function Explorer({ path, q }: { path: string; q: string }) {
  const { load, reload } = useListing(path, q);
  const { data } = useData();
  const owner = path && !q ? data.clients.find((c) => linkedFolder(c) === path) : undefined;
  const [view, setView] = useState<"list" | "tiles">(() => (pref("pp.files.view") === "tiles" ? "tiles" : "list"));
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "name", desc: false });
  const [working, setWorking] = useState(false);
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const pick = (v: "list" | "tiles") => { setView(v); setPref("pp.files.view", v); };
  const items = load.state === "ready" ? load.items : [];
  const shown = sortBy(items.filter((e) => working || !hiddenByDefault(e)), sort.key, sort.desc);
  const hidden = items.length - items.filter((e) => !hiddenByDefault(e)).length;
  const folders = shown.filter((e) => e.isFolder).length;
  const trail = crumbs(path);
  const sortBtn = (key: SortKey, label: string) => (
    <button type="button" className={`fx-sort${sort.key === key ? " is-on" : ""}`} onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== "name" }))} aria-label={`Sort by ${label.toLowerCase()}`}>
      {label}{sort.key === key && <Icon name={sort.desc ? "down" : "up"} size={12} />}
    </button>
  );
  return (
    <div className="fx">
      <aside className="fx-side" aria-label="Folders">
        <div className="fx-side-h">Practice Planner</div>
        <ul className="fx-quick-list">
          {APP_FOLDERS.map((f) => (
            <li key={f.folder}><a className={`fx-node${path === f.folder || path.startsWith(f.folder + "/") ? " is-on" : ""}`} href={filesHref(f.folder)} title={f.hint}><Icon name="folder" size={15} /><span>{f.label}</span></a></li>
          ))}
        </ul>
        <div className="fx-side-h">Folders</div>
        <a className={`fx-node fx-root${!path && !q ? " is-on" : ""}`} href={filesHref("")}><Icon name="home" size={15} /><span>{ROOT_LABEL}</span></a>
        <TreeLevel path="" current={path} depth={1} />
      </aside>
      <section className="fx-main card" aria-label={q ? "Search results" : trail[trail.length - 1]?.name || ROOT_LABEL}>
        <div className="fx-bar">
          <button type="button" className="btn small fx-up" disabled={!path && !q} onClick={() => go(filesHref(q ? path : parentPath(path)))} aria-label={q ? "Back to the folder" : "Up one folder"} title={q ? "Back to the folder" : "Up one folder"}><Icon name={q ? "left" : "up"} size={15} /></button>
          <nav className="fx-crumbs" aria-label="Folder path">
            {q ? <span>Search results for <strong>“{q}”</strong></span> : (
              <>
                {trail.length ? <a href={filesHref("")}>{ROOT_LABEL}</a> : <strong aria-current="page">{ROOT_LABEL}</strong>}
                {trail.map((c, i) => <span key={c.path} className="fx-crumb"><Icon name="right" size={12} />{i === trail.length - 1 ? <strong aria-current="page">{c.name}</strong> : <a href={filesHref(c.path)}>{c.name}</a>}</span>)}
              </>
            )}
          </nav>
          {owner && <a className="fx-chip" href={href("clients", owner.Key, "files")} title="This folder is linked to this client"><Icon name="clients" size={14} />{owner.Title}</a>}
          <form className="fx-search" role="search" onSubmit={(ev) => { ev.preventDefault(); go(filesHref(path, text.trim())); }}>
            <Icon name="search" size={15} />
            <input type="search" value={text} onChange={(ev) => setText(ev.target.value)} placeholder="Search OneDrive" aria-label="Search OneDrive" />
          </form>
          <div className="fx-views" role="group" aria-label="View">
            <button type="button" className="btn small" aria-pressed={view === "list"} onClick={() => pick("list")} title="List"><Icon name="list" size={15} /><span className="sr-only">List</span></button>
            <button type="button" className="btn small" aria-pressed={view === "tiles"} onClick={() => pick("tiles")} title="Tiles"><Icon name="layout" size={15} /><span className="sr-only">Tiles</span></button>
          </div>
          <button type="button" className="btn small" onClick={reload} title="Refresh"><Icon name="refresh" size={15} /><span className="sr-only">Refresh</span></button>
        </div>
        {!path && !q && (
          <div className="fx-quick" aria-label="Practice Planner folders">
            {APP_FOLDERS.filter((f) => !f.internal).map((f) => <a key={f.folder} className="fx-chip" href={filesHref(f.folder)}><Icon name="folder" size={14} />{f.label}</a>)}
          </div>
        )}
        {load.state === "loading" && <p className="muted fx-note">Reading OneDrive…</p>}
        {load.state === "error" && <p className="import-list warn fx-note" role="alert">{load.message}</p>}
        {load.state === "ready" && (shown.length === 0 ? (
          <p className="muted fx-note">{q ? `Nothing in your OneDrive matches “${q}”.` : hidden ? "Only the planner's own working files are here." : "This folder is empty."}</p>
        ) : view === "list" ? (
          <ListView items={shown} search={!!q} sortBtn={sortBtn} />
        ) : (
          <TileView items={shown} />
        ))}
        <div className="fx-status muted">
          <span>{load.state === "ready" ? `${folders} folder${folders === 1 ? "" : "s"} · ${shown.length - folders} file${shown.length - folders === 1 ? "" : "s"}` : ""}</span>
          {hidden > 0 && <label className="tray-check"><input type="checkbox" checked={working} onChange={(ev) => setWorking(ev.target.checked)} /><span>Show the planner's {hidden} working file{hidden === 1 ? "" : "s"}</span></label>}
        </div>
      </section>
    </div>
  );
}

function ListView({ items, search, sortBtn }: { items: DriveEntry[]; search: boolean; sortBtn: (k: SortKey, l: string) => ReactNode }) {
  const dl = useDownload();
  return (
    <>
      {dl.error && <p className="import-list warn fx-note" role="alert">{dl.error}</p>}
      <table className="fx-table">
        <thead><tr><th scope="col">{sortBtn("name", "Name")}</th><th scope="col" className="fx-c-when">{sortBtn("modified", "Modified")}</th><th scope="col" className="fx-c-size">{sortBtn("size", "Size")}</th><th scope="col" className="fx-c-kind"><span className="fx-sort">Type</span></th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.id} className={e.isFolder ? "is-folder" : ""}>
              <td className="fx-c-name">
                <div className="fx-c-name-in">
                <FileIcon e={e} />
                <span className="fx-nm">
                  {e.isFolder ? <a href={filesHref(e.path)}>{e.name}</a> : e.webUrl ? <a href={e.webUrl} target="_blank" rel="noopener noreferrer" title="Open in OneDrive">{e.name}</a> : <span>{e.name}</span>}
                  {search && <a className="fx-where muted" href={filesHref(parentPath(e.path))}>{parentPath(e.path) ? crumbs(parentPath(e.path)).map((c) => c.name).join(" › ") : ROOT_LABEL}</a>}
                </span>
                </div>
              </td>
              <td className="fx-c-when muted">{when(e.modified)}</td>
              <td className="fx-c-size muted">{e.isFolder ? (e.childCount !== undefined ? `${e.childCount} item${e.childCount === 1 ? "" : "s"}` : "") : fmtSize(e.size)}</td>
              <td className="fx-c-kind muted">{e.isFolder ? "Folder" : kindOf(e.name)}</td>
              <td className="fx-c-acts">{!e.isFolder && <button type="button" className="btn small fx-dl" onClick={() => void dl.get(e)} disabled={dl.busy === e.path} aria-label={`Download ${e.name}`} title="Download"><Icon name="download" size={14} /></button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function TileView({ items }: { items: DriveEntry[] }) {
  return (
    <ul className="fx-tiles">
      {items.map((e) => {
        const href = e.isFolder ? filesHref(e.path) : e.webUrl;
        const body = (
          <>
            <FileIcon e={e} size={30} />
            <span className="fx-tile-nm">{e.name}</span>
            <span className="fx-tile-meta muted">{e.isFolder ? (e.childCount !== undefined ? `${e.childCount} item${e.childCount === 1 ? "" : "s"}` : "Folder") : [kindOf(e.name), fmtSize(e.size)].filter(Boolean).join(" · ")}</span>
          </>
        );
        return (
          <li key={e.id}>
            {href ? <a className="fx-tile" href={href} {...(e.isFolder ? {} : { target: "_blank", rel: "noopener noreferrer", title: "Open in OneDrive" })}>{body}</a> : <span className="fx-tile">{body}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** One level of the folder tree: its folders, each of which can open to show its own. */
function TreeLevel({ path, current, depth }: { path: string; current: string; depth: number }) {
  const { load } = useListing(path);
  if (load.state === "loading") return <div className="fx-tree-note muted" style={{ paddingLeft: depth * 14 + 8 }}>…</div>;
  if (load.state === "error") return null;
  const subs = sortBy(load.items.filter((e) => e.isFolder), "name", false);
  if (!subs.length) return null;
  return <ul className="fx-tree" role="group">{subs.map((e) => <TreeNode key={e.id} entry={e} current={current} depth={depth} />)}</ul>;
}

function TreeNode({ entry, current, depth }: { entry: DriveEntry; current: string; depth: number }) {
  const onPath = current === entry.path || current.startsWith(entry.path + "/");
  const [open, setOpen] = useState(onPath && current !== entry.path);
  useEffect(() => { if (current.startsWith(entry.path + "/")) setOpen(true); }, [current, entry.path]);
  const canOpen = entry.childCount === undefined || entry.childCount > 0;
  return (
    <li>
      <div className="fx-node-row" style={{ paddingLeft: depth * 14 }}>
        {canOpen
          ? <button type="button" className="fx-twist" aria-expanded={open} aria-label={`${open ? "Close" : "Open"} ${entry.name}`} onClick={() => setOpen((o) => !o)}><Icon name={open ? "down" : "right"} size={12} /></button>
          : <span className="fx-twist" aria-hidden="true" />}
        <a className={`fx-node${current === entry.path ? " is-on" : ""}`} href={filesHref(entry.path)} aria-current={current === entry.path ? "page" : undefined}><Icon name="folder" size={15} /><span>{entry.name}</span></a>
      </div>
      {open && <TreeLevel path={entry.path} current={current} depth={depth + 1} />}
    </li>
  );
}

/** A client's Files tab: the OneDrive folder linked to this client (browse it, send a file to sign or share it in the
 *  portal), then what the planner itself has saved for them. */
export { filesHref, FileIcon, useListing };

/** The folder that holds a folder per client: the one saved in Settings, or else a guess from the top of OneDrive ("Clients"). */
export function useClientsRoot(): { root: string; saved: boolean; ready: boolean } {
  const { data } = useData();
  const saved = readClientsRoot(data.settings);
  const { load } = useListing("");
  if (saved) return { root: saved, saved: true, ready: true };
  return { root: load.state === "ready" ? guessClientsRoot(load.items) : "", saved: false, ready: load.state !== "loading" };
}

/** Folders in the clients folder that look like this client, best first. */
export function useSuggestions(client?: Client): { root: string; ready: boolean; list: { folder: DriveEntry; score: number }[] } {
  const { root, ready } = useClientsRoot();
  const { load } = useListing(root);
  const list = client && load.state === "ready" ? rankFolders(String(client.Title || ""), load.items).slice(0, 5) : [];
  return { root, ready: ready && load.state !== "loading", list };
}
const pretty = (p: string) => p.split("/").join(" › ");

export function ClientFiles({ client }: { client: Client }) {
  const folders = clientFolders(client);
  return (
    <div className="stack">
      <LinkedFolder client={client} />
      <h2 className="cf-sub">Saved by the planner</h2>
      {folders.map((f) => <ClientFolder key={f.label} label={f.label} path={f.path} nameStarts={f.nameStarts} />)}
    </div>
  );
}

/** Whether a client's linked folder is still where it was linked. Links made before folder ids were kept get their id
 *  stored the first time they're found in place, so a later move can be spotted. */
export function useLinkCheck(client: Client): { check: LinkCheck | null; error: boolean; recheck: () => void } {
  const { store, update } = useData();
  const linked = linkedFolder(client);
  const id = linkedFolderId(client);
  const [check, setCheck] = useState<LinkCheck | null>(null);
  const [error, setError] = useState(false);
  const [n, setN] = useState(0);
  const latest = useRef(client);
  latest.current = client;
  useEffect(() => {
    if (!linked) { setCheck(null); return; }
    let live = true;
    setCheck(null); setError(false);
    checkLink(store.graph, linked, id).then((c) => {
      if (!live) return;
      setCheck(c);
      linkStatus.set(latest.current.Key, c.state);
      if (c.state === "ok" && c.id && c.id !== id) void update("Clients", latest.current, { OneDriveFolderId: c.id }).catch(() => undefined);
    }, () => live && setError(true));
    return () => { live = false; };
  }, [store, linked, id, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { check, error, recheck: () => setN((x) => x + 1) };
}
/** What the last check found for each client this visit, so the client folders list can flag broken links. */
const statusMap = new Map<string, LinkCheck["state"]>();
const statusListeners = new Set<() => void>();
export const linkStatus = {
  get: (key: string) => statusMap.get(key),
  set: (key: string, state: LinkCheck["state"]) => { if (statusMap.get(key) === state) return; statusMap.set(key, state); statusListeners.forEach((f) => f()); },
  delete: (key: string) => { if (statusMap.delete(key)) statusListeners.forEach((f) => f()); },
};
/** Re-renders when any client's link status changes. */
export function useLinkStatusChanges(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const f = () => setTick((t) => t + 1);
    statusListeners.add(f);
    return () => { statusListeners.delete(f); };
  }, []);
}

export function LinkedFolder({ client }: { client: Client }) {
  const { update, store } = useData();
  const linked = linkedFolder(client);
  const [picking, setPicking] = useState(false);
  const [sub, setSub] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const { check, error: checkErr, recheck } = useLinkCheck(client);
  useEffect(() => setSub(""), [linked]);
  const save = async (path: string, knownId?: string) => {
    setBusy(true); setErr("");
    try {
      // keep the folder's id with its path, so a move can be noticed later
      const id = path ? knownId || (await folderAt(store.graph, path).catch(() => null))?.id || "" : "";
      await update("Clients", client, { OneDriveFolder: path, OneDriveFolderId: id });
      if (!path) linkStatus.delete(client.Key);
      setPicking(false);
    } catch { setErr("Couldn't save the link. Try again."); } finally { setBusy(false); }
  };
  if (picking) return <FolderPicker client={client} start={linked ? (check?.state === "moved" ? parentPath(check.path) : parentPath(linked)) : ""} busy={busy} onPick={(p) => void save(p)} onCancel={() => setPicking(false)} />;
  if (!linked) return <Unlinked client={client} busy={busy} err={err} onLink={(p) => void save(p)} onChoose={() => setPicking(true)} />;
  if (check && check.state !== "ok") {
    return (
      <section className="card pad stack cf-link cf-broken" aria-label={`${client.Title}'s OneDrive folder`} role="alert">
        <div className="cf-link-row">
          <FileIcon e={{ name: "", isFolder: true }} size={22} />
          <div className="stack" style={{ gap: 2 }}>
            <strong>{check.state === "moved" ? `${client.Title}'s folder has been moved or renamed in OneDrive` : `${client.Title}'s folder isn't in OneDrive where it was linked`}</strong>
            <span className="muted" style={{ fontSize: 13 }}>Linked to: OneDrive › {pretty(linked)}</span>
            {check.state === "moved"
              ? <span style={{ fontSize: 13 }}>It's now at: <strong>OneDrive › {pretty(check.path)}</strong>. Re-link to keep showing it here.</span>
              : <span className="muted" style={{ fontSize: 13 }}>It may have been moved, renamed or deleted. Choose where it is now, or unlink it.</span>}
          </div>
        </div>
        {err && <p className="import-list warn" role="alert" style={{ margin: 0 }}>{err}</p>}
        <div className="row-wrap" style={{ gap: 8 }}>
          {check.state === "moved" && <button type="button" className="btn small primary" disabled={busy} onClick={() => void save(check.path, check.id)}>{busy ? "Re-linking…" : "Re-link to the new location"}</button>}
          <button type="button" className={`btn small${check.state === "moved" ? "" : " primary"}`} disabled={busy} onClick={() => setPicking(true)}>{check.state === "moved" ? "Choose another folder" : "Choose the folder"}</button>
          <button type="button" className="btn small" disabled={busy} onClick={() => { if (window.confirm(`Unlink this folder from ${client.Title}? Nothing in OneDrive is changed.`)) void save(""); }}>Unlink</button>
          <button type="button" className="btn small" disabled={busy} onClick={recheck}>Check again</button>
        </div>
      </section>
    );
  }
  const here = sub ? `${linked}/${sub}` : linked;
  const top = linked.split("/").pop() || linked;
  const parts = sub.split("/").filter(Boolean);
  return (
    <section className="card stack cf-linked" aria-label={`${client.Title}'s OneDrive folder`}>
      <div className="fx-bar">
        {sub && <button type="button" className="btn small fx-up" onClick={() => setSub(parentPath(sub))} aria-label="Up one folder" title="Up one folder"><Icon name="up" size={15} /></button>}
        <nav className="fx-crumbs" aria-label="Folder path">
          <FileIcon e={{ name: "", isFolder: true }} size={16} />
          {parts.length ? <button type="button" className="linkbtn cf-crumb" onClick={() => setSub("")}>{top}</button> : <strong title={linked}>{top}</strong>}
          {parts.map((p, i) => <span key={i} className="fx-crumb"><Icon name="right" size={12} />{i === parts.length - 1 ? <strong aria-current="page">{p}</strong> : <button type="button" className="linkbtn cf-crumb" onClick={() => setSub(parts.slice(0, i + 1).join("/"))}>{p}</button>}</span>)}
        </nav>
        <a className="btn small" href={filesHref(here)} title="Open in Files">Open in Files</a>
        <button type="button" className="btn small" onClick={() => setPicking(true)}>Change folder</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => { if (window.confirm(`Unlink this folder from ${client.Title}? Nothing in OneDrive is changed.`)) void save(""); }}>Unlink</button>
      </div>
      <div className="cf-where muted">OneDrive › {linked.split("/").join(" › ")}</div>
      {err && <p className="import-list warn fx-note" role="alert">{err}</p>}
      {checkErr && <p className="import-list warn fx-note" role="alert">Couldn't check the folder is still there. <button type="button" className="linkbtn" onClick={recheck}>Try again</button></p>}
      {!check && !checkErr ? <p className="muted fx-note">Checking the folder…</p> : <LinkedListing client={client} path={here} onFolder={(e) => setSub(e.path.slice(linked.length + 1))} />}
    </section>
  );
}

function Unlinked({ client, busy, err, onLink, onChoose }: { client: Client; busy: boolean; err: string; onLink: (path: string) => void; onChoose: () => void }) {
  const { root, ready, list } = useSuggestions(client);
  const best = list[0] && list[0].score >= 80 && !(list[1] && list[1].score === list[0].score) ? list[0] : undefined;
  const others = list.filter((x) => x !== best);
  return (
    <section className="card pad stack cf-link" aria-label="Client's OneDrive folder">
      <div className="cf-link-row">
        <FileIcon e={{ name: "", isFolder: true }} size={22} />
        <div className="stack" style={{ gap: 2 }}>
          <strong>Link {client.Title}'s OneDrive folder</strong>
          <span className="muted" style={{ fontSize: 13 }}>The folder where you keep this client's documents and correspondence. It will show here, and you can send its PDFs to be signed in the client portal.</span>
        </div>
        <button type="button" className={`btn small${best ? "" : " primary"}`} onClick={onChoose}>{best ? "Choose another" : "Choose a folder"}</button>
      </div>
      {!ready && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Looking for {client.Title} in OneDrive…</p>}
      {ready && best && (
        <div className="cf-suggest">
          <FileIcon e={best.folder} size={18} />
          <span className="cf-nm"><span className="cf-lbl">Suggested{root ? ` from ${pretty(root)}` : ""}</span><strong>{best.folder.name}</strong><span className="muted cf-meta">{pretty(best.folder.path)}{best.folder.childCount !== undefined ? ` · ${best.folder.childCount} item${best.folder.childCount === 1 ? "" : "s"}` : ""}</span></span>
          {best.folder.webUrl && <a className="btn small" href={best.folder.webUrl} target="_blank" rel="noopener noreferrer">Look inside</a>}
          <button type="button" className="btn small primary" disabled={busy} onClick={() => onLink(best.folder.path)}>Link this folder</button>
        </div>
      )}
      {ready && others.length > 0 && (
        <div className="cf-hints cf-hints-plain">
          <span className="cf-lbl">{best ? "Or" : "Could be"}</span>
          {others.map((o) => <button key={o.folder.id} type="button" className="fx-chip" disabled={busy} onClick={() => onLink(o.folder.path)} title={`Link ${o.folder.path}`}><Icon name="folder" size={14} />{o.folder.name}</button>)}
        </div>
      )}
      {ready && !list.length && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{root ? `Nothing in ${pretty(root)} looks like ${client.Title}. Choose the folder yourself.` : "No clients folder found at the top of OneDrive. Choose the folder yourself."}</p>}
      {err && <p className="import-list warn" role="alert" style={{ margin: 0 }}>{err}</p>}
    </section>
  );
}

function LinkedListing({ client, path, onFolder }: { client: Client; path: string; onFolder: (e: DriveEntry) => void }) {
  const { load, reload } = useListing(path);
  const portal = usePortal();
  const dl = useDownload();
  const [open, setOpen] = useState<{ id: string; mode: "sign" | "share" } | null>(null);
  const [done, setDone] = useState("");
  const portalOn = !portal.status || portal.status.configured;
  const items = load.state === "ready" ? sortBy(load.items, "name", false) : [];
  return (
    <>
      {load.state === "loading" && <p className="muted fx-note">Reading OneDrive…</p>}
      {load.state === "error" && <p className="import-list warn fx-note" role="alert">{load.message} <button type="button" className="linkbtn" onClick={reload}>Try again</button></p>}
      {load.state === "ready" && !items.length && <p className="muted fx-note">This folder is empty. Anything saved into it in OneDrive will show here.</p>}
      {done && <p className="fx-note cf-done" role="status">{done}</p>}
      {dl.error && <p className="import-list warn fx-note" role="alert">{dl.error}</p>}
      {items.length > 0 && (
        <ul className="cf-list">
          {items.map((e) => {
            const pdf = /\.pdf$/i.test(e.name);
            const tooBig = e.size > MAX_MB * 1048576;
            return (
              <li key={e.id} className="cf-item">
                <div className="cf-row">
                  <FileIcon e={e} />
                  <span className="cf-nm">
                    {e.isFolder ? <button type="button" className="linkbtn cf-open" onClick={() => onFolder(e)}>{e.name}</button> : e.webUrl ? <a href={e.webUrl} target="_blank" rel="noopener noreferrer" title="Open in OneDrive">{e.name}</a> : <span>{e.name}</span>}
                    <span className="muted cf-meta">{e.isFolder ? (e.childCount !== undefined ? `${e.childCount} item${e.childCount === 1 ? "" : "s"}` : "Folder") : [kindOf(e.name), fmtSize(e.size), when(e.modified)].filter(Boolean).join(" · ")}</span>
                  </span>
                  {!e.isFolder && (
                    <span className="cf-acts">
                      {portalOn && pdf && <button type="button" className={`btn small${open?.id === e.id && open.mode === "sign" ? " is-on" : ""}`} disabled={tooBig} title={tooBig ? `Over the portal's ${MAX_MB} MB limit` : "Send to be signed in the client portal"} onClick={() => { setDone(""); setOpen(open?.id === e.id && open.mode === "sign" ? null : { id: e.id, mode: "sign" }); }}>Send to sign</button>}
                      {portalOn && <button type="button" className={`btn small${open?.id === e.id && open.mode === "share" ? " is-on" : ""}`} disabled={tooBig} title={tooBig ? `Over the portal's ${MAX_MB} MB limit` : "Share in the client portal"} onClick={() => { setDone(""); setOpen(open?.id === e.id && open.mode === "share" ? null : { id: e.id, mode: "share" }); }}>Share</button>}
                      <button type="button" className="btn small" onClick={() => void dl.get(e)} disabled={dl.busy === e.path} aria-label={`Download ${e.name}`} title="Download"><Icon name="download" size={14} /></button>
                    </span>
                  )}
                </div>
                {open?.id === e.id && <SendPanel client={client} entry={e} mode={open.mode} onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); setDone(m); }} />}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

const b64 = (bytes: Uint8Array) => { let t = ""; for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(t); };

/** Puts a OneDrive file into the client portal: shared for the client to see, or sent for signing. */
function SendPanel({ client, entry, mode, onClose, onDone }: { client: Client; entry: DriveEntry; mode: "sign" | "share"; onClose: () => void; onDone: (m: string) => void }) {
  const { store } = useData();
  const portal = usePortal();
  const people = portal.forClient(client.Key).filter((r) => r.person.status === "active");
  const [title, setTitle] = useState(entry.name.replace(/\.[^.]+$/, ""));
  const [picked, setPicked] = useState<string[]>([]);
  const [ordered, setOrdered] = useState(false);
  const [message, setMessage] = useState("");
  const [days, setDays] = useState(30);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const send = async () => {
    setBusy(true); setErr("");
    try {
      let bytes: Uint8Array;
      try { bytes = await store.graph.download(itemPath(entry.path)); } catch { throw new Error(`Couldn't read ${entry.name} from OneDrive. It may have been moved or renamed; refresh and try again.`); }
      const cats = (await portal.run((a) => a.documents(client.Key))).categories;
      const category = (mode === "sign" ? cats.find((c) => /engagement|sign/i.test(c)) : undefined) || cats.find((c) => /other|general|correspond/i.test(c)) || cats[0] || "Other";
      const sign = mode === "sign";
      const d = await portal.run((a) => a.addDocument({ clientKey: client.Key, title: title.trim() || entry.name, category, fileName: entry.name, content: b64(bytes), publish: !sign, notify: !sign && notify, assignedTo: sign ? [] : picked, requiresApproval: false, message: sign ? undefined : message.trim() || undefined, internalNote: `From OneDrive: ${entry.path}` }));
      if (sign) {
        const r = await portal.run((a) => a.createSigning({ clientKey: client.Key, docId: d.document.id, title: title.trim() || entry.name, signatoryIds: picked, sequential: ordered, message: message.trim() || undefined, expiresInDays: days }));
        onDone(`Sent to ${r.request.signatories.map((x) => x.name).join(", ")} to sign. Follow it in the Portal tab.`);
      } else onDone(`Shared in ${client.Title}'s portal${notify ? ", and they've been emailed" : ""}.`);
    } catch (e) { setErr(say(e)); } finally { setBusy(false); }
  };
  if (!people.length) {
    return <div className="cf-panel"><p className="muted" style={{ margin: 0 }}>No one has portal access for {client.Title} yet. Invite someone from the client's <a href={href("clients", client.Key, "portal")}>Portal tab</a> first.</p><div><button type="button" className="btn small" onClick={onClose}>Close</button></div></div>;
  }
  const sign = mode === "sign";
  return (
    <div className="cf-panel">
      <label className="stack" style={{ gap: 4 }}><span className="cf-lbl">Title in the portal</span><input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
      <fieldset className="cf-people">
        <legend className="cf-lbl">{sign ? "Who signs" : "Who can see it"}</legend>
        {!sign && <span className="muted" style={{ fontSize: 12.5 }}>{picked.length ? "Only the people ticked, plus administrators." : "Nobody ticked: everyone with access to this business."}</span>}
        {people.map((p) => <label key={p.person.id} className="row-wrap"><input type="checkbox" checked={picked.includes(p.person.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.person.id] : picked.filter((x) => x !== p.person.id))} /> {p.person.name || p.person.email} <span className="muted">({p.levelLabel}){sign && ordered && picked.includes(p.person.id) ? ` · signs ${picked.indexOf(p.person.id) + 1}${["st", "nd", "rd"][picked.indexOf(p.person.id)] || "th"}` : ""}</span></label>)}
      </fieldset>
      {sign && <label className="row-wrap"><input type="checkbox" checked={ordered} onChange={(e) => setOrdered(e.target.checked)} /> One after another, in the order ticked</label>}
      <input className="input" aria-label="Message" placeholder={sign ? "Message the signatories will see (optional)" : "Message the client will see (optional)"} value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} />
      {sign ? <label className="row-wrap">Valid for <input className="input" type="number" min={1} max={365} style={{ width: 80 }} value={days} onChange={(e) => setDays(Number(e.target.value) || 30)} /> days</label>
        : <label className="row-wrap"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Email them to say it's there</label>}
      {err && <p className="import-list warn" role="alert" style={{ margin: 0 }}>{err}</p>}
      <div className="row-wrap">
        <button type="button" className="btn small primary" disabled={busy || (sign && !picked.length)} onClick={() => void send()}>{busy ? "Sending…" : sign ? "Send for signing" : "Share in the portal"}</button>
        <button type="button" className="btn small" onClick={onClose} disabled={busy}>Cancel</button>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>{sign ? "A copy goes into the portal for signing. The signed copy and its certificate are filed with the client's portal documents. The file in OneDrive isn't changed." : "A copy goes into the client's portal documents. The file in OneDrive isn't changed."}</p>
    </div>
  );
}

/** Choosing a client's OneDrive folder: folders that look like the client's name first, then browse. */
export function FolderPicker({ client, start, busy, onPick, onCancel, verb = "Link" }: { client?: Client; start: string; busy: boolean; onPick: (path: string) => void; onCancel: () => void; verb?: string }) {
  const { store } = useData();
  const sug = useSuggestions(client);
  const [path, setPath] = useState(start);
  const moved = useRef(false);
  useEffect(() => { if (!moved.current && !start && sug.root) setPath(sug.root); }, [sug.root, start]);
  const go = (p: string) => { moved.current = true; setPath(p); };
  const { load } = useListing(path);
  const [found, setFound] = useState<DriveEntry[]>([]);
  useEffect(() => {
    let live = true;
    const name = String(client?.Title || "").replace(/\b(ltd|limited|llp|plc)\b\.?/gi, "").trim();
    if (client && sug.ready && !sug.list.length && name.length > 1) searchDrive(store.graph, name).then((r) => live && setFound(r.filter((e) => e.isFolder).slice(0, 6)), () => undefined);
    return () => { live = false; };
  }, [store, client, sug.ready, sug.list.length]);
  const hints = sug.list.length ? sug.list.map((x) => x.folder) : found;
  const folders = load.state === "ready" ? sortBy(load.items.filter((e) => e.isFolder), "name", false) : [];
  const trail = path.split("/").filter(Boolean);
  return (
    <section className="card stack cf-pick" aria-label="Choose a OneDrive folder">
      <div className="fx-bar">
        <button type="button" className="btn small fx-up" disabled={!path} onClick={() => go(parentPath(path))} aria-label="Up one folder" title="Up one folder"><Icon name="up" size={15} /></button>
        <nav className="fx-crumbs" aria-label="Folder path">
          {trail.length ? <button type="button" className="linkbtn cf-crumb" onClick={() => go("")}>{ROOT_LABEL}</button> : <strong>{ROOT_LABEL}</strong>}
          {trail.map((p, i) => <span key={i} className="fx-crumb"><Icon name="right" size={12} />{i === trail.length - 1 ? <strong>{p}</strong> : <button type="button" className="linkbtn cf-crumb" onClick={() => go(trail.slice(0, i + 1).join("/"))}>{p}</button>}</span>)}
        </nav>
        <button type="button" className="btn small primary" disabled={!path || busy} onClick={() => onPick(path)}>{path ? `${verb} “${trail[trail.length - 1]}”` : `Open a folder to ${verb.toLowerCase()} it`}</button>
        <button type="button" className="btn small" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
      {hints.length > 0 && (
        <div className="cf-hints">
          <span className="cf-lbl">Looks like {client?.Title}</span>
          {hints.map((h) => <button key={h.id} type="button" className="fx-chip" onClick={() => go(h.path)} title={h.path}><Icon name="folder" size={14} />{h.path.split("/").slice(-2).join(" › ")}</button>)}
        </div>
      )}
      {load.state === "loading" && <p className="muted fx-note">Reading OneDrive…</p>}
      {load.state === "error" && <p className="import-list warn fx-note" role="alert">{load.message}</p>}
      {load.state === "ready" && !folders.length && <p className="muted fx-note">No folders inside this one. Link it, or go up.</p>}
      {folders.length > 0 && (
        <ul className="cf-list">
          {folders.map((e) => (
            <li key={e.id} className="cf-item"><button type="button" className="cf-row cf-pickrow" onClick={() => go(e.path)}><FileIcon e={e} /><span className="cf-nm"><span>{e.name}</span><span className="muted cf-meta">{e.childCount !== undefined ? `${e.childCount} item${e.childCount === 1 ? "" : "s"}` : "Folder"}</span></span><Icon name="right" size={14} /></button></li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ClientFolder({ label, path, nameStarts }: { label: string; path: string; nameStarts?: string }) {
  const { load } = useFolder(path, nameStarts ? (e) => !e.isFolder && e.name.toLowerCase().startsWith(nameStarts.toLowerCase()) : undefined);
  const count = load.state === "ready" ? load.items.filter((e) => !isWorkingFile(e)).length : 0;
  return (
    <section className="card pad stack" aria-label={label}>
      <div className="co-card-h"><h2 style={{ fontSize: 15 }}>{label}{count ? <span className="muted" style={{ fontWeight: 400 }}> · {count}</span> : null}</h2>{!nameStarts && count > 0 && <a href={filesHref(path)}>Open folder</a>}</div>
      {load.state === "loading" && <p className="muted" style={{ margin: 0 }}>Reading OneDrive…</p>}
      {load.state === "error" && <p className="import-list warn" role="alert" style={{ margin: 0 }}>{load.message}</p>}
      {load.state === "ready" && <FileRows items={load.items} onFolder={(e) => filesHref(e.path)} showWorking={false} />}
    </section>
  );
}
