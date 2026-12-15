// Custom fields: where they are defined (Settings), and where their values are entered (a client's Details card, the job panel and the task panel).
import { useMemo, useState } from "react";
import { APPLIES_LABEL, AUTO_TYPES, AppliesTo, CUSTOM_FIELDS_KEY, CustomDef, FIELD_TYPES, FIELD_TYPE_LABEL, FieldType, LABEL_SEP, addDef, hasOptions, labelsOf, readDefs, removeDef, saveValues, valuesOf } from "../lib/customFields";
import { useStaff } from "./staffKit";
import { newKey } from "../lib/planning";
import { Row } from "../lib/schema";
import { readSetting, useData } from "./data";

export const useCustomDefs = (): CustomDef[] => {
  const { data } = useData();
  return useMemo(() => readDefs(readSetting<unknown>(data.settings, CUSTOM_FIELDS_KEY)), [data.settings]);
};

// ------------------------------------------------------------------ Settings

export function CustomFieldSettings() {
  const { saveSetting, store } = useData();
  const defs = useCustomDefs();
  const [label, setLabel] = useState("");
  const [type, setType] = useState<FieldType>("number");
  const [applies, setApplies] = useState<AppliesTo>("client");
  const [options, setOptions] = useState("");
  const [help, setHelp] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ready = store.hasList("CustomValues");
  const save = async (next: CustomDef[]) => { setBusy(true); setErr(""); try { await saveSetting(CUSTOM_FIELDS_KEY, next); return true; } catch { setErr("That didn't save. Try again."); return false; } finally { setBusy(false); } };
  const add = async () => {
    const r = addDef(defs, { label, type, appliesTo: applies, options: options.split(/[,\n]/), help });
    if (r.problem) return setErr(r.problem);
    if (await save(r.defs)) { setLabel(""); setOptions(""); setHelp(""); }
  };
  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <section className="card pad stack" aria-labelledby="cf-h">
        <h2 id="cf-h" style={{ margin: 0 }}>Your own fields</h2>
        <p className="muted" style={{ margin: 0 }}>Record what matters to your pricing and planning that the planner doesn't ask for, such as monthly bank transactions, employees or bookkeeping standard. Fill them in on each client's overview, a job or a task. Show them on the Jobs and Tasks cards, and use the ones with set answers as board columns or rows (Arrange on each page). Filter the Clients list by them, export them, and use them in emails as merge fields like <code>{"{{client.custom.transactions}}"}</code>.</p>
        {!ready && <p className="import-list warn" role="alert">The custom values list isn't set up yet. It is added automatically when the planner starts.</p>}
        {defs.length === 0 ? <p className="muted" style={{ margin: 0 }}>No fields yet.</p> : (
          <div className="table-wrap"><table className="grid" style={{ minWidth: 520 }}>
            <thead><tr><th scope="col">Name</th><th scope="col">On</th><th scope="col">Type</th><th scope="col">Merge field</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>{defs.map((d) => (
              <tr key={`${d.appliesTo}.${d.key}`}>
                <td><strong>{d.label}</strong>{hasOptions(d.type) && <span className="muted" style={{ display: "block", fontSize: 13 }}>{d.options.join(" · ")}</span>}</td>
                <td>{APPLIES_LABEL[d.appliesTo]}</td><td>{FIELD_TYPE_LABEL[d.type]}</td>
                <td className="mono" style={{ fontSize: 13 }}>{d.appliesTo === "task" || AUTO_TYPES.includes(d.type) ? <span className="muted">None</span> : `{{${d.appliesTo}.custom.${d.key}}}`}</td>
                <td><button type="button" className="linkbtn danger-link" disabled={busy} onClick={() => { if (window.confirm(`Remove "${d.label}"? What was entered is kept, and comes back if you add a field with the same name.`)) void save(removeDef(defs, d.appliesTo, d.key)); }}>Remove</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <div className="cf-grid" aria-label="Add a field">
          <label className="field"><span>Name</span><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Monthly transactions" /></label>
          <label className="field"><span>Type</span><select className="input" value={type} onChange={(e) => { const t = e.target.value as FieldType; setType(t); if (t === "progress" && applies === "client") setApplies("job"); }}>{FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}</option>)}</select></label>
          <label className="field"><span>On</span><select className="input" value={applies} onChange={(e) => setApplies(e.target.value as AppliesTo)}>{(Object.keys(APPLIES_LABEL) as AppliesTo[]).filter((k) => !(type === "progress" && k === "client")).map((k) => <option key={k} value={k}>{APPLIES_LABEL[k]}</option>)}</select></label>
          {hasOptions(type) && <label className="field"><span>Choices, separated by commas</span><input className="input" value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Good, Patchy, Poor" /></label>}
          <label className="field"><span>Hint (optional)</span><input className="input" value={help} onChange={(e) => setHelp(e.target.value)} /></label>
        </div>
        {type === "progress" && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Nobody types this in: on a job it is how far through its stages the job is, and on a task the share of its subtasks that are done.</p>}
        {type === "labels" && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Any number of labels can be ticked. Labels can be shown on cards but not used as board columns or rows, because a job with two labels would have to be in two places at once.</p>}
        {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
        <div><button type="button" className="btn primary" disabled={busy || !ready || !label.trim()} onClick={() => void add()}>Add the field</button></div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ entering values

/** Inputs for the custom fields on one client or job, saved when you leave each box. */
export function CustomValuesEditor({ kind, entityKey, clientKey }: { kind: AppliesTo; entityKey: string; clientKey: string }) {
  const { data, create, update, store } = useData();
  const all = useCustomDefs();
  const defs = all.filter((d) => d.appliesTo === kind);
  const stored = useMemo(() => valuesOf(data.customValues, kind, entityKey), [data.customValues, kind, entityKey]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");
  const staff = useStaff();
  if (!defs.length || !store.hasList("CustomValues")) return null;
  const shown = (k: string) => (k in draft ? draft[k] : stored[k] ?? "");
  const commit = async (key: string, value: string) => {
    if ((stored[key] ?? "") === value.trim() && !(key in draft)) return;
    const live = data.customValues.find((r) => r.Kind === kind && r.EntityKey === entityKey) as Row | undefined;
    const r = saveValues(all, kind, entityKey, clientKey, valuesOf(data.customValues, kind, entityKey), { [key]: value }, live, newKey, new Date().toISOString());
    if (r.problem) { setErr(r.problem); return; }
    setErr("");
    try {
      if (r.isNew) await create("CustomValues", r.row); else await update("CustomValues", live!, r.row);
      setDraft((d) => { const { [key]: _drop, ...rest } = d; return rest; });
      setSaved(key);
    } catch { setErr("That didn't save. Try again."); }
  };
  return (
    <div className="stack" style={{ gap: 8 }} aria-label="Your own fields">
      {defs.map((d) => {
        const head = <span>{d.label}{saved === d.key && !(d.key in draft) ? <span className="muted" style={{ fontWeight: 400 }}> · saved</span> : null}</span>;
        const help = d.help && <span className="muted" style={{ fontSize: 13 }}>{d.help}</span>;
        if (d.type === "progress") return <div key={d.key} className="field">{head}<span className="muted" style={{ fontSize: 13 }}>Worked out for you from {kind === "job" ? "the job's stages" : "the task's subtasks"}.</span></div>;
        if (d.type === "labels") {
          const on = labelsOf(shown(d.key));
          const flip = (o: string) => void commit(d.key, (on.includes(o) ? on.filter((x) => x !== o) : [...on, o]).join(LABEL_SEP));
          return (
            <fieldset key={d.key} className="field cf-labels">
              <legend>{head}</legend>
              <div className="row-wrap" style={{ gap: 10 }}>{d.options.map((o) => <label key={o} className="row-wrap" style={{ gap: 4 }}><input type="checkbox" checked={on.includes(o)} onChange={() => flip(o)} />{o}</label>)}</div>
              {help}
            </fieldset>
          );
        }
        // the staff list, plus you and whoever is already chosen (so a name that has left the list still shows)
        const people = d.type === "person" ? [...new Set([...staff.names, staff.user, shown(d.key)].map((n) => n.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)) : [];
        const inputType = d.type === "date" ? "date" : d.type === "email" ? "email" : d.type === "phone" ? "tel" : d.type === "url" ? "url" : "text";
        return (
          <label key={d.key} className="field">
            {head}
            {d.type === "yesno" || d.type === "choice" || d.type === "person" ? (
              <select className="input" value={shown(d.key)} onChange={(e) => void commit(d.key, e.target.value)}>
                <option value="">Not set</option>
                {d.type === "yesno" ? <><option value="yes">Yes</option><option value="no">No</option></> : (d.type === "person" ? people : d.options).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : d.type === "longtext" ? (
              <textarea className="input" rows={4} maxLength={2000} value={shown(d.key)} onChange={(e) => setDraft({ ...draft, [d.key]: e.target.value })} onBlur={(e) => void commit(d.key, e.target.value)} />
            ) : (
              <span className={d.type === "money" ? "cf-money" : undefined}>
                <input className="input" type={inputType} inputMode={d.type === "number" || d.type === "money" ? "decimal" : undefined} value={shown(d.key)} onChange={(e) => setDraft({ ...draft, [d.key]: e.target.value })} onBlur={(e) => void commit(d.key, e.target.value)} />
              </span>
            )}
            {help}
          </label>
        );
      })}
      {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}

/** The client overview card. */
export function CustomDetailsCard({ clientKey }: { clientKey: string }) {
  const defs = useCustomDefs().filter((d) => d.appliesTo === "client");
  if (!defs.length) return <div className="stack" style={{ gap: 6 }}><p className="muted" style={{ margin: 0, fontSize: 13 }}>Your own fields for clients (such as transactions or employees) go here. <a href="#/settings/fields">Add some in Settings</a>.</p></div>;
  return <CustomValuesEditor kind="client" entityKey={clientKey} clientKey={clientKey} />;
}
