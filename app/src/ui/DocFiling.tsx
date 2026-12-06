// Files > Scan filing. Post is scanned into three intake folders on the practice Mac (Client, Practice, Private). Check folders
// asks the paired Mac agent to read them; it suggests a client, type, date, folder and a date-first filename for each scan, and
// nothing moves until it is approved here. The settings tabs hold the document types, client aliases and the agent.
import { useCallback, useEffect, useMemo, useState } from "react";
import { getAccessToken } from "../lib/auth";
import {
  DATE_SOURCE_LABEL, DocFilingApi, FLAG_LABEL, FilingError, FilingItem, FilingOverview, FilingType, OUTCOME_LABEL, STATUS_LABEL, STREAM_LABEL, readBy, when,
} from "../lib/docFiling";
import { ItemTabs } from "./bits";
import { isDemo } from "./commsKit";
import { AgentPanel, AliasesEditor, AuditList, TypesEditor } from "./DocFilingSettings";

const TABS = [["review", "Review"], ["types", "Document types"], ["clients", "Client aliases"], ["agent", "Agent & settings"], ["audit", "History"]] as const;
type Tab = (typeof TABS)[number][0];
export const sayError = (e: unknown) => (e instanceof FilingError ? e.message : "That didn't work. Try again.");

export function DocFilingPage() {
  const api = useMemo(() => new DocFilingApi(async () => (isDemo() ? "demo" : getAccessToken())), []);
  const [tab, setTab] = useState<Tab>("review");
  const [ov, setOv] = useState<FilingOverview | null>(null);
  const [err, setErr] = useState("");
  const refresh = useCallback(async () => {
    try { setOv(await api.overview()); setErr(""); } catch (e) { setErr(isDemo() ? "Scan filing works with the app's server and a paired Mac, so it isn't available in the demo." : sayError(e)); }
  }, [api]);
  useEffect(() => { void refresh(); }, [refresh]);
  const folders = ov?.devices.find((d) => d.status === "active")?.client_folders || [];
  const waiting = ov?.counts.needs_review || 0;

  return (
    <div className="page stack">
      <ItemTabs />
      <section className="card pad stack df">
        <div>
          <h2 className="sec-h" style={{ margin: 0 }}>Scan filing</h2>
          <p className="muted" style={{ margin: "4px 0 0" }}>Check the scan folders on the Mac, look over each suggestion, then approve it to file it. Scans and their text stay on the Mac.</p>
        </div>
        <div className="row-wrap df-tabs" role="tablist" aria-label="Scan filing">
          {TABS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip-btn${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>
              {l}{k === "review" && waiting ? ` (${waiting})` : ""}
            </button>
          ))}
        </div>
        {err && <p className="warn-text" role="status" style={{ margin: 0 }}>{err}</p>}
        {!ov && !err && <p className="muted" style={{ margin: 0 }}>Loading…</p>}
      </section>
      {ov && tab === "review" && <ReviewQueue api={api} ov={ov} folders={folders} onRefresh={refresh} />}
      {ov && tab === "types" && <TypesEditor api={api} types={ov.types} onChanged={refresh} />}
      {ov && tab === "clients" && <AliasesEditor api={api} aliases={ov.aliases} folders={folders} onChanged={refresh} />}
      {ov && tab === "agent" && <AgentPanel api={api} ov={ov} onChanged={refresh} />}
      {ov && tab === "audit" && <AuditList api={api} />}
    </div>
  );
}

const FILTERS = [["open", "Waiting (review, approved, failed)"], ["needs_review", "Needs review"], ["moved", "Moved"], ["skipped", "Skipped"], ["all", "All recent"]] as const;

function ReviewQueue({ api, ov, folders, onRefresh }: { api: DocFilingApi; ov: FilingOverview; folders: string[]; onRefresh: () => Promise<void> }) {
  const [filter, setFilter] = useState("open");
  const [items, setItems] = useState<FilingItem[] | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    try { setItems(await api.items(filter)); } catch (e) { setMsg(sayError(e)); setItems([]); }
  }, [api, filter]);
  useEffect(() => { void load(); }, [load]);
  const dev = ov.devices.find((d) => d.status === "active" && d.online) || ov.devices.find((d) => d.status === "active");
  const job = ov.lastJob;
  const check = async () => {
    setMsg("");
    try {
      const r = await api.check();
      setMsg(r.reused ? "A check is already running on the Mac." : "Check asked for. The Mac reads the folders itself; press Refresh in a moment.");
      await onRefresh();
    } catch (e) { setMsg(sayError(e)); }
  };
  return (
    <section className="card pad stack" aria-label="Review queue">
      <div className="row-wrap" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div className="muted" style={{ fontSize: 13 }}>
          Mac agent: {dev ? `${dev.name}, ${dev.online ? "online" : "offline"}` : "not paired yet (Agent & settings)"}
          {job ? `. Last check ${when(job.created_at)}: ${job.status}${job.found_count != null ? `, ${job.found_count} new` : ""}${job.error_code ? ` (${job.error_code})` : ""}.` : "."}
        </div>
        <div className="row-wrap">
          <select className="input" style={{ width: "auto" }} aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button type="button" className="btn small" onClick={() => { void load(); void onRefresh(); }}>Refresh</button>
          <button type="button" className="btn small primary" disabled={!dev} onClick={() => void check()}>Check folders</button>
        </div>
      </div>
      {msg && <p className="muted" role="status" style={{ margin: 0 }}>{msg}</p>}
      {items === null ? <p className="muted" style={{ margin: 0 }}>Loading…</p>
        : !items.length ? <p className="muted" style={{ margin: 0 }}>Nothing here. Scan post into an intake folder on the Mac, then choose Check folders.</p>
        : items.map((it) => <ReviewItem key={it.id} api={api} item={it} types={ov.types} folders={folders} onChange={(n) => setItems((l) => (l || []).map((x) => (x.id === n.id ? n : x)))} />)}
    </section>
  );
}

const tone: Record<FilingItem["status"], string> = { needs_review: "amber", approved: "blue", moved: "green", synced: "green", skipped: "", failed: "red" };

function ReviewItem({ api, item, types, folders, onChange }: { api: DocFilingApi; item: FilingItem; types: FilingType[]; folders: string[]; onChange: (i: FilingItem) => void }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  // one approval id per decision, so a double click or a retry after a dropped connection is the same approval
  const [approvalId, setApprovalId] = useState(() => crypto.randomUUID());
  const blank = { document_type_code: item.document_type_code || "", client_folder: item.client_folder || "", doc_date: item.doc_date || "", doc_date_end: item.doc_date_end || "", reference: item.reference || "", final_filename: item.final_filename || "" };
  const [d, setD] = useState(blank);
  const reviewable = item.status === "needs_review" || item.status === "failed";
  const low = item.flags.includes("low_confidence");
  const typeLabel = types.find((t) => t.code === item.document_type_code)?.label || "Not recognised";
  const id = (k: string) => `df-${item.id}-${k}`;
  const act = async (f: () => Promise<FilingItem | unknown>) => {
    setBusy(true); setErr(""); setNote("");
    try { const r = await f(); if (r && typeof r === "object" && "id" in r) onChange(r as FilingItem); return true; } catch (e) { setErr(sayError(e)); return false; } finally { setBusy(false); }
  };
  const save = async () => {
    const edit: Record<string, string | null> = {};
    (Object.keys(blank) as (keyof typeof blank)[]).forEach((k) => { if (d[k] !== blank[k]) edit[k] = d[k] || null; });
    if ("doc_date_end" in edit && !("doc_date" in edit)) edit.doc_date = d.doc_date || null;
    if ("doc_date" in edit && !("doc_date_end" in edit)) edit.doc_date_end = d.doc_date_end || null;
    if (await act(() => api.edit(item.id, edit))) setEditing(false);
  };
  const date = item.doc_date ? (item.doc_date_end && item.doc_date_end !== item.doc_date ? `${item.doc_date} to ${item.doc_date_end}` : item.doc_date) : "No date";
  const rows: [string, string][] = [
    ["Scan", item.source_name],
    ["Client", item.stream === "client" ? item.client_folder || "Not matched" : item.linked_client ? `${item.linked_client} (noted only; stays ${item.stream})` : "None"],
    ["Type", typeLabel],
    ["Date", `${date} (${DATE_SOURCE_LABEL[item.date_source || "none"] || item.date_source})`],
    ["Read by", readBy(item.read_by)],
    ["Folder", item.destination_key ? item.destination_key.split("/").join(" › ") : "Not worked out yet"],
    ...(item.outcome_code ? [["Result", OUTCOME_LABEL[item.outcome_code] || item.outcome_code] as [string, string]] : []),
  ];
  const streamTypes = types.filter((t) => t.enabled && t.allowed_streams.includes(item.stream));
  return (
    <article className="df-item stack" aria-label={`Scan ${item.source_name}`}>
      <div className="row-wrap" style={{ gap: 6 }}>
        <span className={`chip ${tone[item.status]}`}>{STATUS_LABEL[item.status]}</span>
        <span className="chip">{STREAM_LABEL[item.stream]} intake</span>
        <span className={`chip ${low ? "amber" : ""}`}>{Math.round(item.confidence * 100)}% sure</span>
        {item.flags.filter((f) => f !== "low_confidence").map((f) => <span key={f} className="chip amber">{FLAG_LABEL[f] || f}</span>)}
      </div>
      <div className="df-name">{item.final_filename || item.proposed_filename || item.source_name}</div>
      <div className="df-grid">{rows.map(([k, val]) => <div className="kv" key={k}><span>{k}</span><span>{val}</span></div>)}</div>
      {editing && (
        <div className="df-form">
          <label className="field"><span>Type</span>
            <select id={id("type")} className="input" value={d.document_type_code} onChange={(e) => setD({ ...d, document_type_code: e.target.value })}>
              {streamTypes.map((t) => <option key={t.code} value={t.code}>{t.category}: {t.label}</option>)}
            </select>
          </label>
          {item.stream === "client" && (
            <label className="field"><span>Client folder</span>
              <select className="input" value={d.client_folder} onChange={(e) => setD({ ...d, client_folder: e.target.value })}>
                <option value="">Choose a client folder</option>
                {folders.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
          )}
          <label className="field"><span>Date</span><input className="input" type="date" value={d.doc_date} onChange={(e) => setD({ ...d, doc_date: e.target.value })} /></label>
          <label className="field"><span>Period end (if a period)</span><input className="input" type="date" value={d.doc_date_end} onChange={(e) => setD({ ...d, doc_date_end: e.target.value })} /></label>
          <label className="field"><span>Period or reference</span><input className="input" maxLength={60} value={d.reference} onChange={(e) => setD({ ...d, reference: e.target.value })} /></label>
          <label className="field"><span>Filename (starts with the date)</span><input className="input" value={d.final_filename} onChange={(e) => setD({ ...d, final_filename: e.target.value })} /></label>
          <div className="row-wrap">
            <button type="button" className="btn small primary" disabled={busy} onClick={() => void save()}>Save</button>
            <button type="button" className="btn small" disabled={busy} onClick={() => { setD(blank); setEditing(false); }}>Cancel</button>
          </div>
        </div>
      )}
      {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
      {note && <p className="muted" role="status" style={{ margin: 0, fontSize: 13 }}>{note}</p>}
      {reviewable && !editing && (
        <div className="row-wrap">
          {low && <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> I have checked this</label>}
          <button type="button" className="btn small primary" disabled={busy || (low && !checked)} onClick={() => void act(() => api.approve(item.id, approvalId, checked))}>Approve and file</button>
          <button type="button" className="btn small" disabled={busy} onClick={() => setEditing(true)}>Change</button>
          <button type="button" className="btn small" disabled={busy} onClick={() => void act(async () => { await api.openSource(item.id); setNote("Asked the Mac to open the scan."); })}>Open on the Mac</button>
          <button type="button" className="btn small" disabled={busy} onClick={() => void act(() => api.retry(item.id)).then((ok) => ok && setApprovalId(crypto.randomUUID()))}>Suggest again</button>
          <button type="button" className="btn small" disabled={busy} onClick={() => void act(() => api.skip(item.id))}>Skip</button>
        </div>
      )}
      {item.status === "approved" && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Approved{item.approved_by ? ` by ${item.approved_by}` : ""}. The Mac moves it on its next check-in.</p>}
    </article>
  );
}
