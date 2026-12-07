// Files, in the main menu: every client's OneDrive folder in one place (Client folders), and the whole of OneDrive
// as a file browser (OneDrive). A client's folder is the one linked on their record; folders can be linked one at a
// time or many at once by matching the subfolders of a folder such as "Clients" to client names. Scan filing files scanned
// post from the practice Mac into those folders, after approval (DocFiling.tsx).
import { useEffect, useMemo, useRef, useState } from "react";
import { DriveEntry, FILES_SETTING, LinkCheck, checkLink, linkedFolder, linkedFolderId, listFolder, matchFolders, rankFolders } from "../lib/driveFiles";
import { Client } from "../lib/domain";
import { DocFilingPage } from "./DocFiling";
import { FileIcon, FilesPage, FolderPicker, LinkedFolder, linkStatus, useClientsRoot, useLinkStatusChanges, useListing } from "./FilesPage";
import { Icon, ItemTabs, href, useRoute } from "./bits";
import { useData } from "./data";

export function FilesHub() {
  const { parts } = useRoute();
  if (parts[1] === "drive") return <FilesPage />;
  if (parts[1] === "filing") return <DocFilingPage />;
  return <ClientFolders />;
}

const isArchived = (c: Client) => /^(archived|ceased)$/i.test(String(c.Status || ""));
const pageHref = (key = "") => `#/files${key ? `?client=${encodeURIComponent(key)}` : ""}`;
const lastTwo = (p: string) => p.split("/").slice(-2).join(" › ");

// the links are checked once a visit, in the background, a few at a time
let checkedThisVisit = false;
const results = new Map<string, LinkCheck>();

/** Checks every linked client's folder is still where it was linked, and keeps the folder ids of links that are fine. */
function useLinkChecks(clients: Client[]) {
  const { store, updateMany } = useData();
  const [, setTick] = useState(0);
  useLinkStatusChanges();
  const [running, setRunning] = useState<{ done: number; of: number } | null>(null);
  const [error, setError] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const run = async () => {
    const todo = clients.filter((c) => linkedFolder(c));
    setRunning({ done: 0, of: todo.length }); setError(false);
    const ids: { row: Client; patch: Record<string, string> }[] = [];
    let i = 0, done = 0, failed = 0;
    const worker = async () => {
      while (i < todo.length) {
        const c = todo[i++];
        try {
          const r = await checkLink(store.graph, linkedFolder(c), linkedFolderId(c));
          results.set(c.Key, r); linkStatus.set(c.Key, r.state);
          if (r.state === "ok" && r.id && r.id !== linkedFolderId(c)) ids.push({ row: c, patch: { OneDriveFolderId: r.id } });
        } catch { failed++; }
        done++;
        if (live.current) setRunning({ done, of: todo.length });
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    checkedThisVisit = true;
    if (ids.length) await updateMany("Clients", ids).catch(() => undefined);
    if (live.current) { setRunning(null); setError(failed > 0); setTick((t) => t + 1); }
  };
  useEffect(() => {
    if (!checkedThisVisit && clients.some((c) => linkedFolder(c))) void run();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // what a client's own panel found since, or what the bulk check found (forgotten if the link has changed since)
  const statusOf = (c: Client): LinkCheck["state"] | undefined => {
    if (!linkedFolder(c)) return undefined;
    const own = linkStatus.get(c.Key);
    return own || results.get(c.Key)?.state;
  };
  const moved = clients.filter((c) => statusOf(c) === "moved" && results.get(c.Key)?.state === "moved");
  const relinkMoved = async () => {
    const rows = moved.map((c) => { const r = results.get(c.Key) as Extract<LinkCheck, { state: "moved" }>; return { row: c, patch: { OneDriveFolder: r.path, OneDriveFolderId: r.id } }; });
    await updateMany("Clients", rows);
    for (const { row, patch } of rows) { results.set(row.Key, { state: "ok", id: patch.OneDriveFolderId }); linkStatus.delete(row.Key); }
    setTick((t) => t + 1);
  };
  return { running, error, statusOf, moved, run, relinkMoved, newPath: (c: Client) => { const r = results.get(c.Key); return r && r.state === "moved" ? r.path : ""; } };
}

function ClientFolders() {
  const { data } = useData();
  const { query } = useRoute();
  const sel = query.get("client") || "";
  const [text, setText] = useState("");
  const [show, setShow] = useState<"all" | "linked" | "unlinked" | "broken">("all");
  const [archived, setArchived] = useState(false);
  const [matching, setMatching] = useState(false);
  const all = useMemo(() => data.clients.filter((c) => archived || !isArchived(c)).sort((a, b) => String(a.Title || "").localeCompare(String(b.Title || ""))), [data.clients, archived]);
  const linked = all.filter((c) => linkedFolder(c)).length;
  const checks = useLinkChecks(all);
  const broken = all.filter((c) => { const s = checks.statusOf(c); return s === "moved" || s === "missing"; });
  const [relinking, setRelinking] = useState<"" | "busy" | "error">("");
  const words = text.trim().toLowerCase();
  const shown = all.filter((c) => (show === "all" || (show === "broken" ? broken.includes(c) : (show === "linked") === !!linkedFolder(c))) && (!words || String(c.Title || "").toLowerCase().includes(words) || linkedFolder(c).toLowerCase().includes(words)));
  const client = sel ? data.clients.find((c) => c.Key === sel) : undefined;
  const { root, saved } = useClientsRoot();
  const rootList = useListing(root).load;
  // a clear best folder only: when two folders fit equally well, the client's own page shows both to choose from
  const suggested = (c: Client) => {
    if (rootList.state !== "ready") return undefined;
    const r = rankFolders(String(c.Title || ""), rootList.items, 80);
    return r[0] && !(r[1] && r[1].score === r[0].score) ? r[0].folder : undefined;
  };
  return (
    <div className="page files-hub">
      <ItemTabs />
      <h1 className="sr-only">Client folders</h1>
      <div className={`fh${client ? " has-sel" : ""}`}>
        <aside className="card fh-list" aria-label="Clients">
          <div className="fh-list-head">
            <div className="fh-count"><strong>{linked}</strong> of {all.length} clients linked</div>
            <button type="button" className="btn small" onClick={() => setMatching(true)}>Match folders</button>
          </div>
          <div className="fx-search fh-search"><Icon name="search" size={15} /><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Find a client" aria-label="Find a client" /></div>
          <div className="fx-views fh-filter" role="group" aria-label="Show">
            {([["all", "All"], ["linked", "Linked"], ["unlinked", "Not linked"], ...(broken.length ? [["broken", `Re-link (${broken.length})`]] : [])] as [typeof show, string][]).map(([k, l]) => <button key={k} type="button" className={`btn small${k === "broken" ? " fh-broken-btn" : ""}`} aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>)}
          </div>
          <div className="fh-check muted" role="status">
            {checks.running ? `Checking folders are where they were linked… ${checks.running.done} of ${checks.running.of}` : checks.error ? <>Some folders couldn't be checked. <button type="button" className="linkbtn" onClick={() => void checks.run()}>Check again</button></> : linked ? <>{broken.length ? `${broken.length} folder${broken.length === 1 ? " has" : "s have"} moved or gone` : "All linked folders are where they were linked"} · <button type="button" className="linkbtn" onClick={() => void checks.run()}>Check again</button></> : null}
          </div>
          <ul className="fh-clients">
            {shown.map((c) => {
              const f = linkedFolder(c);
              const st = checks.statusOf(c);
              const bad = st === "moved" || st === "missing";
              return (
                <li key={c.Key}>
                  <a className={`fh-client${c.Key === sel ? " is-on" : ""}${f ? "" : " is-unlinked"}${bad ? " is-broken" : ""}`} href={pageHref(c.Key)} aria-current={c.Key === sel ? "page" : undefined}>
                    <FileIcon e={{ name: "", isFolder: true }} size={16} />
                    <span className="fh-client-tx"><span className="fh-client-nm">{c.Title}</span><span className="fh-client-f">{bad ? <span className="fh-warn">{st === "moved" ? "Moved in OneDrive · re-link" : "Folder not found · re-link"}</span> : f ? lastTwo(f) : suggested(c) ? <>Not linked · <span className="fh-sug">suggested {suggested(c)!.name}</span></> : "Not linked"}</span></span>
                  </a>
                </li>
              );
            })}
            {!shown.length && <li className="muted fh-none">{words ? "No client matches." : show === "linked" ? "No clients linked yet." : "Every client is linked."}</li>}
          </ul>
          <div className="fh-root muted">{root ? <>Client folders are in <strong title={root}>{root.split("/").join(" › ")}</strong>{saved ? "" : " (found)"}</> : "No clients folder chosen yet"} · <button type="button" className="linkbtn" onClick={() => setMatching(true)}>{root ? "Change" : "Choose"}</button></div>
          <label className="tray-check fh-arch"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /><span>Include archived clients</span></label>
        </aside>
        <section className="fh-main" aria-label={client ? `${client.Title}'s folder` : "Client folders"}>
          {matching ? <MatchFolders clients={all} root={root} onDone={() => setMatching(false)} /> : client ? (
            <>
              <div className="fh-sel-head">
                <a className="fh-back" href={pageHref()}><Icon name="left" size={14} /> All client folders</a>
                <h2><a href={href("clients", client.Key)}>{client.Title}</a></h2>
                <a className="btn small" href={href("clients", client.Key, "files")}>Client's Files tab</a>
              </div>
              <LinkedFolder client={client} />
            </>
          ) : (
            <div className="card pad stack fh-intro">
              <FileIcon e={{ name: "", isFolder: true }} size={26} />
              <h2 style={{ margin: 0 }}>Client folders</h2>
              <p className="muted" style={{ margin: 0 }}>Each client's OneDrive folder, in one place. Pick a client to see their documents and correspondence, send a PDF to be signed in the portal, or share a file with them.</p>
              {broken.length > 0 && (
                <div className="fh-broken stack" role="alert">
                  <strong>{broken.length} client folder{broken.length === 1 ? " has" : "s have"} been moved, renamed or deleted in OneDrive</strong>
                  <ul className="fh-broken-list">
                    {broken.slice(0, 8).map((c) => <li key={c.Key}><a href={pageHref(c.Key)}>{c.Title}</a>: {checks.newPath(c) ? <>now at {checks.newPath(c).split("/").join(" › ")}</> : "not found"}</li>)}
                    {broken.length > 8 && <li className="muted">and {broken.length - 8} more (the Re-link filter shows them all)</li>}
                  </ul>
                  <div className="row-wrap" style={{ gap: 8 }}>
                    {checks.moved.length > 0 && <button type="button" className="btn small primary" disabled={relinking === "busy"} onClick={() => { if (window.confirm(`Re-link ${checks.moved.length} client${checks.moved.length === 1 ? "" : "s"} to where their folders are now?`)) { setRelinking("busy"); checks.relinkMoved().then(() => setRelinking(""), () => setRelinking("error")); } }}>{relinking === "busy" ? "Re-linking…" : `Re-link ${checks.moved.length} moved folder${checks.moved.length === 1 ? "" : "s"}`}</button>}
                    <button type="button" className="btn small" onClick={() => setShow("broken")}>Show them</button>
                  </div>
                  {relinking === "error" && <p className="import-list warn" style={{ margin: 0 }}>Couldn't save the links. Try again.</p>}
                  {broken.length > checks.moved.length && <span className="muted" style={{ fontSize: 13 }}>Folders that can't be found need choosing again on the client's own page.</span>}
                </div>
              )}
              <p className="muted" style={{ margin: 0 }}>{all.length - linked ? `${all.length - linked} client${all.length - linked === 1 ? " isn't" : "s aren't"} linked to a folder yet. If you keep one folder per client inside a folder such as “Clients”, Match folders links them all at once.` : "Every client is linked to a folder."}</p>
              <div className="row-wrap"><button type="button" className="btn small primary" onClick={() => setMatching(true)}>Match folders</button><a className="btn small" href="#/files/drive">Browse OneDrive</a></div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** Links many clients at once: choose the folder that holds a folder per client, then tick the matches to keep. */
function MatchFolders({ clients, root, onDone }: { clients: Client[]; root: string; onDone: () => void }) {
  const { store, updateMany, saveSetting, data } = useData();
  const [parent, setParent] = useState("");
  const [found, setFound] = useState<{ clientKey: string; folder: DriveEntry }[] | null>(null);
  const [left, setLeft] = useState<DriveEntry[]>([]);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [relink, setRelink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const look = async (path: string) => {
    setBusy(true); setErr(""); setParent(path);
    try {
      const subs = (await listFolder(store.graph, path)).filter((e) => e.isFolder);
      // remember where the client folders are, so linking a client can suggest its folder
      const row = data.settings.find((x) => x.Key === FILES_SETTING);
      let prev: Record<string, unknown> = {};
      try { prev = JSON.parse(String(row?.Value || "{}")); } catch { /* start afresh */ }
      if (prev.clientsRoot !== path) await saveSetting(FILES_SETTING, { ...prev, clientsRoot: path });
      const m = matchFolders(clients, subs);
      setFound(m); setKeep(new Set(m.map((x) => x.clientKey)));
      const used = new Set(m.map((x) => x.folder.path));
      setLeft(subs.filter((s) => !used.has(s.path)));
    } catch { setErr("Couldn't read that folder from OneDrive."); } finally { setBusy(false); }
  };
  const started = useRef(false);
  useEffect(() => { if (!started.current && root) { started.current = true; void look(root); } }, [root]); // eslint-disable-line react-hooks/exhaustive-deps
  const byKey = new Map(clients.map((c) => [c.Key, c]));
  const rows = (found || []).filter((m) => relink || !linkedFolder(byKey.get(m.clientKey)!) || linkedFolder(byKey.get(m.clientKey)!) === m.folder.path);
  const todo = rows.filter((m) => keep.has(m.clientKey) && linkedFolder(byKey.get(m.clientKey)!) !== m.folder.path);
  const save = async () => {
    setBusy(true); setErr("");
    try {
      await updateMany("Clients", todo.map((m) => ({ row: byKey.get(m.clientKey)!, patch: { OneDriveFolder: m.folder.path, OneDriveFolderId: m.folder.id } })));
      setNote(`Linked ${todo.length} client${todo.length === 1 ? "" : "s"}.`);
      setFound(null);
    } catch { setErr("Couldn't save the links. Try again."); } finally { setBusy(false); }
  };
  if (note) return <div className="card pad stack"><p role="status" className="cf-done" style={{ margin: 0 }}>{note}</p><div><button type="button" className="btn small" onClick={onDone}>Done</button></div></div>;
  if (!found) {
    return (
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>Open the folder that holds a folder for each client (for example “Clients”), then choose it. Folders are matched to clients by name, and the planner remembers this folder so it can suggest each client's folder when you link one.</p>
        {busy && !parent ? <p className="muted">Reading OneDrive…</p> : <FolderPicker start={parent || root} busy={busy} verb="Use" onPick={(p) => void look(p)} onCancel={onDone} />}
        {err && <p className="import-list warn" role="alert">{err}</p>}
      </div>
    );
  }
  const already = (found || []).length - rows.length;
  return (
    <section className="card stack cf-linked" aria-label="Matches">
      <div className="fx-bar">
        <strong className="fx-crumbs">Matches in {parent.split("/").join(" › ")}</strong>
        <button type="button" className="btn small" onClick={() => setFound(null)}>Use another folder</button>
        <button type="button" className="btn small" onClick={onDone}>Cancel</button>
      </div>
      {!rows.length && <p className="muted fx-note">No new matches. {already ? `${already} client${already === 1 ? " is" : "s are"} already linked elsewhere.` : "No folder names here match a client's name."}</p>}
      {rows.length > 0 && (
        <ul className="cf-list">
          {rows.map((m) => {
            const c = byKey.get(m.clientKey)!;
            const same = linkedFolder(c) === m.folder.path;
            return (
              <li key={m.clientKey} className="cf-item">
                <label className="cf-row fh-match">
                  <input type="checkbox" checked={same || keep.has(m.clientKey)} disabled={same} onChange={(e) => { const n = new Set(keep); if (e.target.checked) n.add(m.clientKey); else n.delete(m.clientKey); setKeep(n); }} />
                  <span className="cf-nm"><span>{c.Title}</span><span className="muted cf-meta">{same ? "Already linked to this folder" : linkedFolder(c) ? `Now ${lastTwo(linkedFolder(c))}` : "Not linked yet"}</span></span>
                  <Icon name="right" size={14} />
                  <span className="cf-nm"><span>{m.folder.name}</span><span className="muted cf-meta">{m.folder.childCount !== undefined ? `${m.folder.childCount} item${m.folder.childCount === 1 ? "" : "s"}` : "Folder"}</span></span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {left.length > 0 && <p className="muted fx-note" style={{ fontSize: 12.5 }}>Not matched: {left.slice(0, 12).map((l) => l.name).join(", ")}{left.length > 12 ? ` and ${left.length - 12} more` : ""}. Link those from the client's own page.</p>}
      {err && <p className="import-list warn fx-note" role="alert">{err}</p>}
      <div className="fx-status">
        {already > 0 ? <label className="tray-check"><input type="checkbox" checked={relink} onChange={(e) => setRelink(e.target.checked)} /><span>Also move {already} client{already === 1 ? "" : "s"} already linked elsewhere</span></label> : <span />}
        <button type="button" className="btn small primary" disabled={busy || !todo.length} onClick={() => void save()}>{busy ? "Linking…" : `Link ${todo.length} client${todo.length === 1 ? "" : "s"}`}</button>
      </div>
    </section>
  );
}
