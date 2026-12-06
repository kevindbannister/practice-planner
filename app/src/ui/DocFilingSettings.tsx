// Scan filing settings: document types (with a live filename preview), client aliases, the paired Mac agent and the history.
// Everything is saved through the filing server, which checks it; there is no JSON to edit.
import { useEffect, useState } from "react";
import {
  AUDIT_LABEL, AuditEvent, ClientAlias, DATE_RULE_LABEL, DateRule, DocFilingApi, FLAG_LABEL, FilingOverview, FilingType, Preview, STREAM_LABEL, Stream,
  TEMPLATE_TOKENS, Classifier, newType, when,
} from "../lib/docFiling";
import { sayError } from "./DocFiling";

const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

function useRun(onChanged: () => Promise<void>) {
  const [err, setErr] = useState("");
  const run = async (f: () => Promise<unknown>) => {
    setErr("");
    try { await f(); await onChanged(); return true; } catch (e) { setErr(sayError(e)); return false; }
  };
  return { err, run };
}

export function TypesEditor({ api, types, onChanged }: { api: DocFilingApi; types: FilingType[]; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const { err, run } = useRun(onChanged);
  const move = (i: number, by: number) => {
    const codes = types.map((t) => t.code);
    const [c] = codes.splice(i, 1);
    codes.splice(i + by, 0, c);
    void run(() => api.orderTypes(codes));
  };
  return (
    <section className="card pad stack" aria-label="Document types">
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <p className="muted" style={{ margin: 0, maxWidth: 640 }}>The intake decides where a scan can go; a type only applies to the intakes it allows. Each type says which date leads the filename and which area folder it files into. Higher in the list wins a tie.</p>
        <button type="button" className="btn small primary" onClick={() => setEditing("+new")}>Add a type</button>
      </div>
      {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
      {editing === "+new" && <TypeForm api={api} initial={newType()} isNew onDone={async () => { setEditing(null); await onChanged(); }} onCancel={() => setEditing(null)} />}
      <ul className="df-list">
        {types.map((t, i) => (
          <li key={t.code}>
            {editing === t.code ? <TypeForm api={api} initial={t} isNew={false} onDone={async () => { setEditing(null); await onChanged(); }} onCancel={() => setEditing(null)} /> : (
              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <div className="stack" style={{ gap: 4 }}>
                  <strong style={{ fontSize: 14 }}>{t.label} <span className="muted" style={{ fontWeight: 400 }}>· {t.category}</span></strong>
                  <div className="row-wrap" style={{ gap: 4 }}>
                    {t.allowed_streams.map((s) => <span key={s} className="chip">{STREAM_LABEL[s]}</span>)}
                    <span className="chip blue">{DATE_RULE_LABEL[t.date_rule]}</span>
                    <span className="chip">Folder: {t.destination_area}</span>
                    {!t.enabled && <span className="chip amber">Off</span>}
                  </div>
                </div>
                <div className="row-wrap" style={{ gap: 4 }}>
                  <button type="button" className="btn small" aria-label={`Move ${t.label} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="btn small" aria-label={`Move ${t.label} down`} disabled={i === types.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" className="btn small" onClick={() => void run(() => api.saveType({ ...t, enabled: !t.enabled }))}>{t.enabled ? "Turn off" : "Turn on"}</button>
                  <button type="button" className="btn small" onClick={() => setEditing(t.code)}>Change</button>
                  <button type="button" className="btn small danger" onClick={() => { if (window.confirm(`Delete "${t.label}"? Scans already filed keep their names.`)) void run(() => api.deleteType(t.code)); }}>Delete</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function TypeForm({ api, initial, isNew, onDone, onCancel }: { api: DocFilingApi; initial: FilingType; isNew: boolean; onDone: () => Promise<void>; onCancel: () => void }) {
  const [t, setT] = useState<FilingType>(initial);
  const [aliases, setAliases] = useState(initial.aliases.join(", "));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const stream: Stream = t.allowed_streams[0] || "client";
  useEffect(() => {
    const h = window.setTimeout(() => {
      const sample = { client: "Example Client Ltd", issue_date: "2026-04-15", period_start: "2025-04-01", period_end: "2026-03-31", reference: "Sample reference" };
      api.preview(stream, { ...t, code: t.code || "new_type", label: t.label || "New type", destination_area: t.destination_area || "Area" }, sample)
        .then((p) => { setPreview(p); setErr(""); }).catch((e) => { setPreview(null); setErr(sayError(e)); });
    }, 350);
    return () => window.clearTimeout(h);
  }, [api, t, stream]);
  const toggle = (s: Stream, on: boolean) => setT({ ...t, allowed_streams: on ? [...new Set([...t.allowed_streams, s])] : t.allowed_streams.filter((x) => x !== s) });
  const save = async () => {
    setBusy(true);
    try { const next = { ...t, aliases: split(aliases) }; await (isNew ? api.addType(next) : api.saveType(next)); await onDone(); } catch (e) { setErr(sayError(e)); } finally { setBusy(false); }
  };
  return (
    <div className="df-form df-panel">
      <label className="field"><span>Name</span><input className="input" maxLength={80} value={t.label} onChange={(e) => setT({ ...t, label: e.target.value, code: isNew ? e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "t_$1").slice(0, 48) : t.code })} /></label>
      <label className="field"><span>Group</span><input className="input" maxLength={60} value={t.category} onChange={(e) => setT({ ...t, category: e.target.value })} /></label>
      <label className="field"><span>Area folder</span><input className="input" maxLength={60} placeholder="e.g. VAT" value={t.destination_area} onChange={(e) => setT({ ...t, destination_area: e.target.value })} /><small className="muted">The folder must already exist; none are ever created.</small></label>
      <label className="field"><span>Date that leads the filename</span>
        <select className="input" value={t.date_rule} onChange={(e) => setT({ ...t, date_rule: e.target.value as DateRule })}>{Object.entries(DATE_RULE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <small className="muted">If the letter doesn't show it, the scan date is used and flagged.</small>
      </label>
      <label className="field df-wide"><span>Filename pattern</span><input className="input mono" maxLength={120} value={t.filename_template} onChange={(e) => setT({ ...t, filename_template: e.target.value })} /><small className="muted">Starts with {"{date}"}. Pieces: {TEMPLATE_TOKENS.join(" ")} (client or Practice, type, period or reference).</small></label>
      <fieldset className="df-wide df-streams"><legend>Which intakes it applies to</legend>
        {(Object.keys(STREAM_LABEL) as Stream[]).map((s) => <label key={s} className="row" style={{ gap: 6 }}><input type="checkbox" checked={t.allowed_streams.includes(s)} onChange={(e) => toggle(s, e.target.checked)} /> {STREAM_LABEL[s]}</label>)}
      </fieldset>
      <label className="field df-wide"><span>Words that identify it</span><input className="input" placeholder="e.g. CT603, notice to deliver" value={aliases} onChange={(e) => setAliases(e.target.value)} /></label>
      <label className="row df-wide" style={{ gap: 6 }}><input type="checkbox" checked={t.enabled} onChange={(e) => setT({ ...t, enabled: e.target.checked })} /> On</label>
      <div className="df-wide df-preview">
        <div className="muted" style={{ fontSize: 12 }}>Preview ({STREAM_LABEL[stream].toLowerCase()} intake, sample letter)</div>
        {preview ? <><div className="df-name">{preview.proposedFilename}</div><div className="muted" style={{ fontSize: 12 }}>Folder: {preview.destinationKey ? preview.destinationKey.split("/").join(" › ") : "not worked out"}{preview.flags.length ? ` · ${preview.flags.map((f) => FLAG_LABEL[f] || f).join(", ")}` : ""}</div></> : <div className="muted" style={{ fontSize: 12 }}>Fill in the name, area folder and an intake to see it.</div>}
      </div>
      {err && <p className="error-text df-wide" role="alert" style={{ margin: 0 }}>{err}</p>}
      <div className="row-wrap df-wide">
        <button type="button" className="btn small primary" disabled={busy || !preview} onClick={() => void save()}>{isNew ? "Add type" : "Save"}</button>
        <button type="button" className="btn small" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

export function AliasesEditor({ api, aliases, folders, onChanged }: { api: DocFilingApi; aliases: ClientAlias[]; folders: string[]; onChanged: () => Promise<void> }) {
  const [folder, setFolder] = useState("");
  const [names, setNames] = useState("");
  const [editing, setEditing] = useState<Record<string, string>>({});
  const { err, run } = useRun(onChanged);
  const unused = folders.filter((f) => !aliases.some((a) => a.folder_name === f));
  return (
    <section className="card pad stack" aria-label="Client aliases">
      <p className="muted" style={{ margin: 0 }}>A client's scans file into their folder inside the Clients folder on the Mac, by the folder's own name. Clients whose OneDrive folder is linked on their record are matched by their planner name too. Add other names they go by (trading names, old names) here.</p>
      {!folders.length && <p className="warn-text" style={{ margin: 0 }}>The Mac hasn't reported any client folders yet: set the Clients folder on the agent.</p>}
      {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
      <div className="df-form">
        <label className="field"><span>Client folder</span>
          {unused.length ? <select className="input" value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">Choose…</option>{unused.map((f) => <option key={f} value={f}>{f}</option>)}</select>
            : <input className="input" placeholder="The folder's name, exactly" value={folder} onChange={(e) => setFolder(e.target.value)} />}
        </label>
        <label className="field"><span>Also known as</span><input className="input" placeholder="Separate with commas" value={names} onChange={(e) => setNames(e.target.value)} /></label>
        <div className="row-wrap df-wide"><button type="button" className="btn small primary" disabled={!folder.trim()} onClick={() => void run(async () => { await api.saveAlias({ folder_name: folder.trim(), aliases: split(names), enabled: true }); setFolder(""); setNames(""); })}>Add</button></div>
      </div>
      <ul className="df-list">
        {aliases.map((a) => (
          <li key={a.folder_name} className="row-wrap" style={{ justifyContent: "space-between" }}>
            <div className="stack" style={{ gap: 2, flex: 1, minWidth: 220 }}>
              <strong style={{ fontSize: 14 }}>{a.folder_name}{folders.length && !folders.includes(a.folder_name) ? <span className="warn-text"> · not found on the Mac</span> : null}{!a.enabled && <span className="muted"> · off</span>}</strong>
              {editing[a.folder_name] !== undefined ? <input className="input" aria-label={`Other names for ${a.folder_name}`} value={editing[a.folder_name]} onChange={(e) => setEditing({ ...editing, [a.folder_name]: e.target.value })} />
                : <span className="muted" style={{ fontSize: 13 }}>{a.aliases.join(", ") || "No other names"}</span>}
            </div>
            <div className="row-wrap" style={{ gap: 4 }}>
              {editing[a.folder_name] !== undefined
                ? <button type="button" className="btn small primary" onClick={() => void run(async () => { await api.saveAlias({ ...a, aliases: split(editing[a.folder_name]) }); setEditing(({ [a.folder_name]: _x, ...rest }) => rest); })}>Save</button>
                : <button type="button" className="btn small" onClick={() => setEditing({ ...editing, [a.folder_name]: a.aliases.join(", ") })}>Change</button>}
              <button type="button" className="btn small" onClick={() => void run(() => api.saveAlias({ ...a, enabled: !a.enabled }))}>{a.enabled ? "Turn off" : "Turn on"}</button>
              <button type="button" className="btn small danger" onClick={() => void run(() => api.deleteAlias(a.folder_name))}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AgentPanel({ api, ov, onChanged }: { api: DocFilingApi; ov: FilingOverview; onChanged: () => Promise<void> }) {
  const [name, setName] = useState("Office Mac");
  const [pairing, setPairing] = useState<{ code: string; expires_at: string } | null>(null);
  const [s, setS] = useState(ov.settings);
  const [saved, setSaved] = useState(false);
  const { err, run } = useRun(onChanged);
  const active = ov.devices.filter((d) => d.status === "active");
  const models = [...new Set(active.flatMap((d) => d.ollama_status.models || []))];
  return (
    <section className="card pad stack" aria-label="Agent and settings">
      <p className="muted" style={{ margin: 0 }}>The Mac agent reads the scan folders, reads each letter with OCR on the Mac, and moves files once approved. The letter's text is read by Ollama on the Mac or, if you choose it below, by OpenAI. Folder paths are set on the Mac; this page only shows whether each one is set and reachable.</p>
      {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
      {!active.length && <p className="warn-text" style={{ margin: 0 }}>No Mac is paired, so nothing is connected yet.</p>}
      {active.map((d) => (
        <div key={d.id} className="df-panel stack">
          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <div className="row-wrap" style={{ gap: 6 }}>
              <strong>{d.name}</strong>
              <span className={`chip ${d.online ? "green" : "red"}`}>{d.online ? "Online" : "Offline"}</span>
              <span className="muted" style={{ fontSize: 12 }}>agent {d.agent_version || "?"} · last seen {when(d.last_seen_at)} · paired by {d.paired_by || "?"}</span>
            </div>
            <button type="button" className="btn small danger" onClick={() => { if (window.confirm(`Revoke ${d.name}? It stops working at once and has to be paired again.`)) void run(() => api.revoke(d.id)); }}>Revoke</button>
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            <span className={`chip ${d.ollama_status.reachable ? "green" : "red"}`}>Ollama {d.ollama_status.reachable ? "running on the Mac" : "not reachable on the Mac"}</span>
            <span className={`chip ${d.ollama_status.model_available ? "green" : "amber"}`}>Model {d.ollama_status.model || "not chosen"}: {d.ollama_status.model_available ? "installed" : "not installed"}</span>
            {ov.settings.classifier === "openai" && !d.cloud_allowed && <span className="chip amber">OpenAI blocked on this Mac, so it reads letters locally</span>}
          </div>
          <div className="df-roots">
            {d.roots.map((r) => <div key={r.key} className="kv"><span>{r.label}</span><span className={`chip ${r.configured ? (r.reachable ? "green" : "red") : "amber"}`}>{r.configured ? (r.reachable ? "Set" : "Can't reach") : "Not set"}</span></div>)}
          </div>
          <div className="muted" style={{ fontSize: 12 }}>{d.client_folders.length} client folders found in the Clients folder.</div>
        </div>
      ))}
      <div className="df-panel stack">
        <strong>Pair a Mac</strong>
        <div className="row-wrap">
          <input className="input" style={{ maxWidth: 260 }} aria-label="Name for the Mac" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" className="btn small primary" onClick={() => void run(async () => setPairing(await api.pairingCode(name)))}>Create a pairing code</button>
        </div>
        {pairing && (
          <div className="stack" style={{ gap: 4 }}>
            <div className="df-code">{pairing.code}</div>
            <div className="muted" style={{ fontSize: 12 }}>Works once, until {when(pairing.expires_at)}. On the Mac, run:</div>
            <pre className="df-pre">{`xpf-filing-agent pair --server ${window.location.origin} --code ${pairing.code}`}</pre>
          </div>
        )}
      </div>
      <ReaderPanel api={api} ov={ov} onChanged={onChanged} />
      <div className="df-panel stack">
        <strong>Review and naming</strong>
        <div className="df-form">
          <label className="field"><span>Ask for a check below this confidence</span><input className="input" type="number" min={0.3} max={0.99} step={0.05} value={s.low_confidence_threshold} onChange={(e) => setS({ ...s, low_confidence_threshold: Number(e.target.value) })} /></label>
          <label className="field"><span>Ollama model on the Mac</span><input className="input" list="df-models" placeholder="e.g. llama3.1:8b" value={s.ollama_model || ""} onChange={(e) => setS({ ...s, ollama_model: e.target.value })} /><datalist id="df-models">{models.map((m) => <option key={m} value={m} />)}</datalist><small className="muted">A model set on the Mac itself wins.</small></label>
          <label className="field"><span>Name for practice post in filenames</span><input className="input" value={s.practice_label} onChange={(e) => setS({ ...s, practice_label: e.target.value })} /></label>
          <label className="field"><span>Name for private post in filenames</span><input className="input" value={s.private_label} onChange={(e) => setS({ ...s, private_label: e.target.value })} /></label>
        </div>
        <div className="row-wrap"><button type="button" className="btn small primary" onClick={() => void run(async () => { await api.saveSettings(s); setSaved(true); })}>Save</button>{saved && <span className="muted" role="status">Saved.</span>}</div>
      </div>
    </section>
  );
}

/** Which AI reads the letters' text: Ollama on the Mac (the default; the text stays there) or OpenAI through Xproflow. */
function ReaderPanel({ api, ov, onChanged }: { api: DocFilingApi; ov: FilingOverview; onChanged: () => Promise<void> }) {
  const [choice, setChoice] = useState<Classifier>(ov.settings.classifier || "ollama");
  const [model, setModel] = useState(ov.settings.openai_model || "");
  const [agreed, setAgreed] = useState(false);
  const [saved, setSaved] = useState(false);
  const { err, run } = useRun(onChanged);
  const switchingToCloud = choice === "openai" && ov.settings.classifier !== "openai";
  const options: { value: Classifier; title: string; detail: string }[] = [
    { value: "ollama", title: "Ollama on the Mac", detail: "The letter's text never leaves the Mac. Needs Ollama running there with a model installed." },
    { value: "openai", title: "OpenAI (the same connection as the assistant)", detail: "Up to 6,000 characters of each letter's text go from the Mac to Xproflow's server and on to OpenAI. Xproflow keeps no copy; OpenAI keeps API data according to your organisation's OpenAI settings. Scans and folder paths still stay on the Mac." },
  ];
  return (
    <fieldset className="df-panel stack" style={{ margin: 0 }}>
      <legend className="sr-only">Who reads the letters</legend>
      <strong>Who reads the letters</strong>
      {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
      <div className="stack" style={{ gap: 8 }}>
        {options.map((o) => (
          <label key={o.value} className="df-choice">
            <input type="radio" name="df-reader" value={o.value} checked={choice === o.value} onChange={() => { setChoice(o.value); setSaved(false); setAgreed(false); }} />
            <span><strong>{o.title}</strong><br /><span className="muted">{o.detail}</span></span>
          </label>
        ))}
      </div>
      {choice === "openai" && (
        <div className="stack" style={{ gap: 6 }}>
          {!ov.openai_configured && <p className="warn-text" style={{ margin: 0 }}>OpenAI isn't set up on the server yet (Azure setting OPENAI_API_KEY). Until it is, the Mac reads letters itself.</p>}
          <label className="field" style={{ maxWidth: 320 }}><span>OpenAI model (optional)</span><input className="input" placeholder="the server's default" value={model} onChange={(e) => setModel(e.target.value)} /></label>
          {switchingToCloud && <label className="row"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> I agree to send the text of scanned letters, including client details, to OpenAI.</label>}
        </div>
      )}
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>If the chosen reader isn't available, the Mac falls back to Ollama, then a keyword match, and the confidence shows it. It never switches to OpenAI by itself. Run <code>xpf-filing-agent cloud block</code> on a Mac to stop it ever using OpenAI.</p>
      <div className="row-wrap">
        <button type="button" className="btn small primary" disabled={switchingToCloud && !agreed}
          onClick={() => void run(async () => { await api.saveSettings({ classifier: choice, openai_model: choice === "openai" ? model.trim() || null : ov.settings.openai_model }); setSaved(true); })}>Save</button>
        {saved && <span className="muted" role="status">Saved. The Mac picks it up within a minute.</span>}
      </div>
    </fieldset>
  );
}

export function AuditList({ api }: { api: DocFilingApi }) {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.audit().then(setEvents).catch((e) => { setErr(sayError(e)); setEvents([]); }); }, [api]);
  return (
    <section className="card pad stack" aria-label="Filing history">
      <p className="muted" style={{ margin: 0 }}>Who approved, moved or changed what, and when. No document contents are kept.</p>
      {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
      {events === null ? <p className="muted" style={{ margin: 0 }}>Loading…</p> : !events.length ? <p className="muted" style={{ margin: 0 }}>Nothing yet.</p> : (
        <div className="table-wrap"><table><thead><tr><th>When</th><th>What</th><th>Who</th><th>Filename</th><th>Folder</th><th>Result</th></tr></thead>
          <tbody>{events.map((e) => <tr key={e.id}><td>{when(e.at)}</td><td>{AUDIT_LABEL[e.action] || e.action}</td><td>{e.actor || ""}</td><td>{e.final_filename || e.prior_filename || ""}</td><td>{e.destination_key ? e.destination_key.split("/").join(" › ") : ""}</td><td>{e.outcome || ""}</td></tr>)}</tbody>
        </table></div>
      )}
    </section>
  );
}
