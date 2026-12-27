// Files on a task (uploaded into the client's folder, or a link), and Settings > Task statuses (lib/work/customStatuses.ts).
// A file's contents only go to the practice's own OneDrive; nothing is sent anywhere else, and nothing about it is logged.
import { useMemo, useRef, useState } from "react";
import { Row } from "../lib/schema";
import { fmtSize, kindOf } from "../lib/driveFiles";
import { CLIENT_WORK, CUSTOM_STATUSES_KEY, CustomStatus, MAX_FILE_BYTES, MEANS, Means, addFile, readCustomStatuses, readTaskFiles, statusProblem, taskFilePath, tidyStatus } from "../lib/work/customStatuses";
import { readSetting, useData } from "./data";
import { useCategories } from "./WhoSearch";

export function useCustomStatuses(): CustomStatus[] {
  const { data } = useData();
  return useMemo(() => readCustomStatuses(readSetting(data.settings, CUSTOM_STATUSES_KEY)), [data.settings]);
}

const say = (e: unknown) => (e instanceof Error && e.message ? e.message : "That didn't save. Try again.");

export function TaskFiles({ task, save }: { task: Row; save: (patch: Row) => Promise<unknown> }) {
  const { data, store, user } = useData();
  const files = readTaskFiles(task.Files);
  const client = task.ClientKey ? (data.clients as Row[]).find((c) => c.Key === task.ClientKey) : undefined;
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState(""), [name, setName] = useState("");
  const [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const pickRef = useRef<HTMLInputElement>(null);
  const put = async (next: ReturnType<typeof addFile>) => {
    if ("error" in next) { setErr(next.error); return false; }
    await save({ Files: JSON.stringify(next), Version: (Number(task.Version) || 0) + 1, Updated: new Date().toISOString() });
    return true;
  };
  const upload = async (f: File) => {
    setErr("");
    if (f.size > MAX_FILE_BYTES) return setErr("That file is over 4 MB. Save it in the client's folder in OneDrive, then add a link to it here.");
    setBusy("Uploading…");
    try {
      const path = taskFilePath(String(client?.Title || ""), f.name);
      const item = await store.graph.put<{ webUrl?: string; size?: number }>(`/me/drive/root:/${path.split("/").map(encodeURIComponent).join("/")}:/content`, new Uint8Array(await f.arrayBuffer()), f.type || "application/octet-stream");
      if (!item?.webUrl) throw new Error("OneDrive didn't say where it saved the file. Look in the client's folder, then add a link.");
      await put(addFile(files.filter((x) => x.path !== path), { name: path.split("/").pop()!, url: item.webUrl, path, size: item.size || f.size, added: new Date().toISOString(), by: user || "" }));
    } catch (e) { setErr(say(e)); } finally { setBusy(""); if (pickRef.current) pickRef.current.value = ""; }
  };
  const addLink = async () => {
    setErr("");
    let nm = name.trim();
    if (!nm) { try { nm = decodeURIComponent(new URL(link.trim()).pathname.split("/").filter(Boolean).pop() || "") || "Link"; } catch { nm = "Link"; } }
    setBusy("Saving…");
    try { if (await put(addFile(files, { name: nm, url: link.trim(), added: new Date().toISOString(), by: user || "" }))) { setLink(""); setName(""); setAdding(false); } } catch (e) { setErr(say(e)); } finally { setBusy(""); }
  };
  const take = async (url: string) => { setErr(""); try { await save({ Files: JSON.stringify(files.filter((f) => f.url !== url)), Version: (Number(task.Version) || 0) + 1, Updated: new Date().toISOString() }); } catch (e) { setErr(say(e)); } };

  return (
    <section className="tfiles" aria-label="Files">
      <div className="tfiles-head">
        <h3>Files{files.length ? <span className="cmt-n">{files.length}</span> : null}</h3>
        <span className="tfiles-acts">
          <button type="button" className="cmt-btn main" disabled={!!busy} onClick={() => pickRef.current?.click()}>{busy || "Upload"}</button>
          <button type="button" className="cmt-btn" aria-pressed={adding} onClick={() => setAdding(!adding)}>Add a link</button>
          <input ref={pickRef} type="file" hidden aria-label="Choose a file to upload" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
        </span>
      </div>
      <p className="tfiles-where muted">Uploads go to {client ? <>{String(client.Title)}'s folder</> : "the Practice folder"} in Letters and documents, in Task files. Up to 4 MB each.</p>
      {files.length > 0 && (
        <ul className="tfiles-list">
          {files.map((f) => (
            <li key={f.url}>
              <span className="tfiles-kind">{f.path ? kindOf(f.name) : "Link"}</span>
              <a href={f.url} target="_blank" rel="noopener noreferrer">{f.name}</a>
              <span className="muted">{[f.size ? fmtSize(f.size) : "", f.by].filter(Boolean).join(" · ")}</span>
              <button type="button" className="tfiles-x" aria-label={`Take ${f.name} off this task`} title="Take it off this task (the file itself stays in OneDrive)" onClick={() => void take(f.url)}>×</button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <div className="tfiles-link">
          <input className="input" type="url" placeholder="https://…" aria-label="Link" value={link} onChange={(e) => setLink(e.target.value)} />
          <input className="input" placeholder="Name (optional)" aria-label="Link name" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" className="btn small primary" disabled={!link.trim() || !!busy} onClick={() => void addLink()}>Add</button>
        </div>
      )}
      {err && <p className="cmt-err" role="alert">{err}</p>}
    </section>
  );
}

/** Settings > Task statuses: the practice's own statuses, what each one means, and where it's offered. */
export function CustomStatusSettings() {
  const { saveSetting } = useData();
  const list = useCustomStatuses();
  const cats = useCategories();
  const places = [CLIENT_WORK, ...cats];
  const [name, setName] = useState(""), [means, setMeans] = useState<Means>("In progress");
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const store = async (next: CustomStatus[], done: string) => {
    setBusy(true); setErr(""); setNote("");
    try { await saveSetting(CUSTOM_STATUSES_KEY, next); setNote(done); return true; } catch { setErr("That didn't save. Try again."); return false; } finally { setBusy(false); }
  };
  const add = async () => { const p = statusProblem(name, list); if (p) return setErr(p); const n = tidyStatus(name); if (await store([...list, { name: n, means, for: [] }], `${n} added.`)) setName(""); };
  const change = (i: number, patch: Partial<CustomStatus>) => void store(list.map((x, j) => (j === i ? { ...x, ...patch } : x)), "Saved.");
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= list.length) return; const next = [...list]; [next[i], next[j]] = [next[j], next[i]]; void store(next, ""); };
  return (
    <div className="stack cstat">
      <p className="muted">Your own steps for tasks, such as "With the partner" or "Ready to file". Each one counts as one of the built-in statuses, so lists, filters and counts keep working. A task shows your name for it. Client actions (things the client has to do) keep their own steps.</p>
      {list.length > 0 && (
        <table className="cstat-table">
          <thead><tr><th>Status</th><th>Counts as</th><th>Offered for</th><th /></tr></thead>
          <tbody>
            {list.map((x, i) => (
              <tr key={x.name}>
                <td><strong>{x.name}</strong></td>
                <td><select className="input" aria-label={`What ${x.name} counts as`} value={x.means} disabled={busy} onChange={(e) => change(i, { means: e.target.value as Means })}>{MEANS.map((m) => <option key={m}>{m}</option>)}</select></td>
                <td>
                  <select className="input" aria-label={`Where ${x.name} is offered`} value={x.for[0] || ""} disabled={busy} onChange={(e) => change(i, { for: e.target.value ? [e.target.value] : [] })}>
                    <option value="">Every task</option>{places.map((p) => <option key={p} value={p}>{p === CLIENT_WORK ? "Client work only" : `${p} only`}</option>)}
                  </select>
                </td>
                <td className="cstat-acts">
                  <button type="button" className="cmt-btn" aria-label={`Move ${x.name} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="cmt-btn" aria-label={`Move ${x.name} down`} disabled={busy || i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" className="cmt-btn" aria-label={`Remove ${x.name}`} disabled={busy} onClick={() => void store(list.filter((_, j) => j !== i), `${x.name} removed. Tasks that had it show the built-in status.`)}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row-wrap" style={{ gap: 8, alignItems: "flex-end" }}>
        <label className="field"><span>New status</span><input className="input" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void add()} placeholder="With the partner" /></label>
        <label className="field"><span>Counts as</span><select className="input" value={means} onChange={(e) => setMeans(e.target.value as Means)}>{MEANS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <button type="button" className="btn primary" disabled={busy || !name.trim()} onClick={() => void add()}>Add</button>
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}
      {note && <p className="muted" role="status">{note}</p>}
    </div>
  );
}
