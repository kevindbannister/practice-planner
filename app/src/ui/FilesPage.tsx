// Files: OneDrive, seen from inside the app. Email › Files is a file browser over the whole of OneDrive, with the
// planner's own folders (letters, AML files, tax return copies, backups…) a click away; a client's Files tab shows just
// that client's folders. Files open in OneDrive (Word, Excel and PDFs open in the browser) or download. Read-only.
import { ReactNode, useCallback, useEffect, useState } from "react";
import { APP_FOLDERS, DriveEntry, ROOT_LABEL, SortKey, clientFolders, crumbs, familyOf, fmtSize, hiddenByDefault, isWorkingFile, itemPath, kindOf, listFolder, parentPath, searchDrive, sortBy } from "../lib/driveFiles";
import { fmtDate } from "../lib/domain";
import { CommsTabs } from "./commsKit";
import { Icon, useRoute } from "./bits";
import { useData } from "./data";

type Load = { state: "loading" } | { state: "ready"; items: DriveEntry[] } | { state: "error"; message: string };

const filesHref = (path: string, q = "") => { const u = new URLSearchParams(); if (path) u.set("path", path); if (q) u.set("q", q); const s = u.toString(); return `#/comms/files${s ? `?${s}` : ""}`; };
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

/** Email › Files: a file browser over the whole of OneDrive. A folder tree and the planner's folders down the side;
 *  the folder's contents as a list or as tiles, sortable, with search across everything. Read-only. */
export function FilesPage() {
  const { query } = useRoute();
  const path = (query.get("path") || "").replace(/^\/+|\/+$/g, "");
  const q = (query.get("q") || "").trim();
  return (
    <div className="page files-page">
      <CommsTabs current="files" />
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

/** A client's Files tab: each of the client's folders, with what's in it. */
export function ClientFiles({ client }: { client: { Key: string; Title?: string } }) {
  const folders = clientFolders(client);
  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>What the planner has saved to OneDrive for {client.Title}. <a href={filesHref("")}>All files</a></p>
      {folders.map((f) => <ClientFolder key={f.label} label={f.label} path={f.path} nameStarts={f.nameStarts} />)}
    </div>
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
