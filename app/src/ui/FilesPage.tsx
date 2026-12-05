// Files: what the planner has saved to OneDrive, seen from inside the app. Email › Files lists the planner's folders
// (letters, AML files, tax return copies, backups…) and lets you go into them; a client's Files tab shows just that
// client's folders. Files open in OneDrive (Word, Excel and PDFs open in the browser) or download. Read-only.
import { useCallback, useEffect, useState } from "react";
import { APP_FOLDERS, DriveEntry, clientFolders, crumbs, fmtSize, insideAppFolders, isWorkingFile, itemPath, kindOf, listFolder } from "../lib/driveFiles";
import { fmtDate } from "../lib/domain";
import { CommsTabs } from "./commsKit";
import { Icon, useRoute } from "./bits";
import { useData } from "./data";

type Load = { state: "loading" } | { state: "ready"; items: DriveEntry[] } | { state: "error"; message: string };

const filesHref = (path: string) => `#/comms/files${path ? `?path=${encodeURIComponent(path)}` : ""}`;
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

/** Email › Files: the planner's folders, or what's inside one of them. */
export function FilesPage() {
  const { query } = useRoute();
  const asked = query.get("path") || "";
  const path = insideAppFolders(asked) ? asked : "";
  const [working, setWorking] = useState(false);
  return (
    <div className="page files-page">
      <CommsTabs current="files" />
      <div className="page-head">
        <div>
          <h1 className="sr-only">Files</h1>
          <p className="muted tip" style={{ margin: 0 }}>Everything the planner has saved to your OneDrive. Files open in OneDrive, where Word, Excel and PDFs open in the browser.</p>
        </div>
      </div>
      {path ? <FolderView path={path} working={working} setWorking={setWorking} /> : <FolderCards />}
    </div>
  );
}

function FolderCards() {
  const { load } = useFolder("");
  const there = load.state === "ready" ? new Map(load.items.filter((e) => e.isFolder).map((e) => [e.name, e])) : undefined;
  return (
    <>
      {load.state === "error" && <p className="import-list warn" role="alert">{load.message}</p>}
      <div className="fl-folders">
        {APP_FOLDERS.map((f) => {
          const e = there?.get(f.folder);
          return (
            <a key={f.folder} className={`card fl-folder${there && !e ? " is-empty" : ""}`} href={filesHref(f.folder)}>
              <span className="fl-icon is-folder" aria-hidden="true"><Icon name="folder" size={20} /></span>
              <span className="fl-folder-tx">
                <strong>{f.label}</strong>
                <span className="muted">{f.hint}</span>
                <span className="muted fl-folder-n">{load.state === "loading" ? "…" : e ? `${e.childCount ?? ""}${e.childCount !== undefined ? ` item${e.childCount === 1 ? "" : "s"} · ` : ""}updated ${when(e.modified)}` : "Nothing saved yet"}</span>
              </span>
            </a>
          );
        })}
      </div>
    </>
  );
}

function FolderView({ path, working, setWorking }: { path: string; working: boolean; setWorking: (v: boolean) => void }) {
  const { load, reload } = useFolder(path);
  const trail = crumbs(path);
  return (
    <section className="card pad stack" aria-label={trail[trail.length - 1]?.name || "Files"}>
      <div className="fl-head">
        <nav className="fl-crumbs" aria-label="Folder">
          <a href={filesHref("")}>Files</a>
          {trail.map((c, i) => <span key={c.path}><span aria-hidden="true"> › </span>{i === trail.length - 1 ? <strong aria-current="page">{c.name}</strong> : <a href={filesHref(c.path)}>{c.name}</a>}</span>)}
        </nav>
        <span className="row-wrap" style={{ gap: 8 }}>
          <label className="tray-check"><input type="checkbox" checked={working} onChange={(e) => setWorking(e.target.checked)} /><span>Show the planner's working files</span></label>
          <button type="button" className="btn small" onClick={reload}><Icon name="refresh" size={14} /> Refresh</button>
        </span>
      </div>
      {load.state === "loading" && <p className="muted" style={{ margin: 0 }}>Reading OneDrive…</p>}
      {load.state === "error" && <p className="import-list warn" role="alert" style={{ margin: 0 }}>{load.message}</p>}
      {load.state === "ready" && <FileRows items={load.items} onFolder={(e) => filesHref(e.path)} showWorking={working} />}
    </section>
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
