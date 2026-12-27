// Settings > Automations: "when a task …, then …" (lib/automations.ts). Internal steps only, and each run is written to the task's history.
import { useState } from "react";
import { newKey } from "../lib/planning";
import { AUTOMATIONS_KEY, CLIENT_WORK, MAX_RULES, MAX_STEPS, Rule, STEP_NAMES, Step, Trigger, describeStep, describeTrigger, readRules, ruleProblem } from "../lib/automations";
import { CORE_STATUSES } from "../lib/work/model";
import { readSetting, useData } from "./data";
import { usePeople } from "./Comments";
import { useCustomStatuses } from "./TaskFiles";
import { useCategories } from "./WhoSearch";

const blankStep = (d: Step["do"], people: string[]): Step => {
  switch (d) {
    case "assign": case "person": case "watch": return { do: d, who: people[0] || "" };
    case "priority": return { do: "priority", value: "high" };
    case "tag": return { do: "tag", value: "" };
    case "due": return { do: "due", days: 7 };
    case "checklist": return { do: "checklist", text: "" };
    case "comment": return { do: "comment", text: "" };
    case "followUp": return { do: "followUp", title: "", days: 7, who: "" };
  }
};
const newRule = (): Rule => ({ id: newKey("AU"), name: "", on: true, when: { on: "created" }, filter: { place: "", tag: "" }, steps: [] });

export function AutomationSettings() {
  const { data, saveSetting } = useData();
  const rules = readRules(readSetting(data.settings, AUTOMATIONS_KEY));
  const [edit, setEdit] = useState<Rule>();
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const store = async (next: Rule[], done: string) => {
    setBusy(true); setErr(""); setNote("");
    try { await saveSetting(AUTOMATIONS_KEY, next); setNote(done); return true; } catch { setErr("That didn't save. Try again."); return false; } finally { setBusy(false); }
  };
  const save = async (r: Rule) => {
    if (!r.name.trim()) return setErr("Give the automation a name.");
    const clean = readRules([r])[0];
    const p = clean ? ruleProblem(clean) : "Something in that automation isn't right."; if (p || !clean) return setErr(p);
    const has = rules.some((x) => x.id === clean.id);
    if (await store(has ? rules.map((x) => (x.id === clean.id ? clean : x)) : [...rules, clean], `${clean.name} saved.`)) setEdit(undefined);
  };
  return (
    <div className="stack auto">
      <p className="muted">Let the planner do the routine steps for you. Automations only change things inside Practice Planner, such as who a task is for, its date, its checklist or a follow-up task. They never email anyone, share through the client portal, change a client's record or a job, or touch Xero. Each time one runs, it's written in the task's history.</p>
      {rules.length > 0 && (
        <ul className="auto-list">
          {rules.map((r) => (
            <li key={r.id} className={r.on ? "" : "off"}>
              <label className="auto-switch"><input type="checkbox" checked={r.on} disabled={busy} aria-label={`${r.name} on`} onChange={(e) => void store(rules.map((x) => (x.id === r.id ? { ...x, on: e.target.checked } : x)), e.target.checked ? `${r.name} is on.` : `${r.name} is off.`)} /></label>
              <div className="auto-text">
                <strong>{r.name}</strong>
                <span>When {describeTrigger(r.when)}{r.filter.place ? ` (${r.filter.place === CLIENT_WORK ? "client work" : r.filter.place})` : ""}{r.filter.tag ? `, tagged ${r.filter.tag}` : ""}: {r.steps.map(describeStep).join(", then ")}.</span>
              </div>
              <button type="button" className="cmt-btn" onClick={() => { setEdit(r); setErr(""); }}>Edit</button>
              <button type="button" className="cmt-btn" disabled={busy} onClick={() => void store(rules.filter((x) => x.id !== r.id), `${r.name} removed.`)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {!edit && <div><button type="button" className="btn primary" disabled={busy || rules.length >= MAX_RULES} onClick={() => { setEdit(newRule()); setErr(""); setNote(""); }}>New automation</button></div>}
      {edit && <RuleEditor rule={edit} onChange={(r) => { setEdit(r); setErr(""); }} onSave={() => void save(edit)} onCancel={() => { setEdit(undefined); setErr(""); }} busy={busy} />}
      {err && <p className="error-text" role="alert">{err}</p>}
      {note && <p className="muted" role="status">{note}</p>}
    </div>
  );
}

function RuleEditor({ rule, onChange, onSave, onCancel, busy }: { rule: Rule; onChange: (r: Rule) => void; onSave: () => void; onCancel: () => void; busy: boolean }) {
  const people = usePeople();
  const customs = useCustomStatuses();
  const cats = useCategories();
  const set = (p: Partial<Rule>) => onChange({ ...rule, ...p });
  const setStep = (i: number, st: Step) => set({ steps: rule.steps.map((x, j) => (j === i ? st : x)) });
  const whenValue = rule.when.on === "status" ? `status:${rule.when.to}` : rule.when.on;
  const pickWhen = (v: string): Trigger => (v.startsWith("status:") ? { on: "status", to: v.slice(7) } : { on: v as "created" | "done" | "owner" });
  const who = (value: string, onPick: (v: string) => void, label: string, blank?: string) => (
    <select className="input" aria-label={label} value={value} onChange={(e) => onPick(e.target.value)}>
      {blank !== undefined && <option value="">{blank}</option>}
      {!people.includes(value) && value && <option value={value}>{value}</option>}
      {people.map((p) => <option key={p} value={p}>{p}</option>)}
    </select>
  );
  return (
    <section className="auto-edit" aria-label="Automation">
      <label className="field"><span>Name</span><input className="input" value={rule.name} maxLength={80} placeholder="New VAT tasks go to Alex" onChange={(e) => set({ name: e.target.value })} /></label>
      <div className="auto-when">
        <label className="field"><span>When</span>
          <select className="input" aria-label="When" value={whenValue} onChange={(e) => set({ when: pickWhen(e.target.value) })}>
            <option value="created">A task is created</option>
            <option value="done">A task is done</option>
            <option value="owner">A task gets a new owner</option>
            <optgroup label="A task's status changes to">
              {CORE_STATUSES.filter((x) => x !== "Done" && x !== "Cancelled").map((x) => <option key={x} value={`status:${x}`}>{x}</option>)}
              {customs.map((c) => <option key={c.name} value={`status:cs:${c.name}`}>{c.name}</option>)}
            </optgroup>
          </select>
        </label>
        <label className="field"><span>Only for</span>
          <select className="input" aria-label="Only for" value={rule.filter.place} onChange={(e) => set({ filter: { ...rule.filter, place: e.target.value } })}>
            <option value="">Every task</option><option value={CLIENT_WORK}>Client work</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="field"><span>And tagged (optional)</span><input className="input" aria-label="And tagged" value={rule.filter.tag} maxLength={40} onChange={(e) => set({ filter: { ...rule.filter, tag: e.target.value } })} /></label>
      </div>
      <h4>Then</h4>
      <ol className="auto-steps">
        {rule.steps.map((st, i) => (
          <li key={i}>
            <span className="auto-step-name">{STEP_NAMES[st.do]}</span>
            {(st.do === "assign" || st.do === "person" || st.do === "watch") && who(st.who, (v) => setStep(i, { ...st, who: v }), STEP_NAMES[st.do])}
            {st.do === "priority" && <select className="input" aria-label="Priority" value={st.value} onChange={(e) => setStep(i, { ...st, value: e.target.value as "high" })}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>}
            {st.do === "tag" && <input className="input" aria-label="Tag" value={st.value} maxLength={40} onChange={(e) => setStep(i, { ...st, value: e.target.value })} />}
            {st.do === "due" && <label className="auto-inline">in <input className="input auto-n" type="number" min={0} max={365} aria-label="Days" value={st.days} onChange={(e) => setStep(i, { ...st, days: Number(e.target.value) })} /> days</label>}
            {st.do === "checklist" && <input className="input" aria-label="Checklist line" value={st.text} maxLength={200} onChange={(e) => setStep(i, { ...st, text: e.target.value })} />}
            {st.do === "comment" && <input className="input" aria-label="Comment" value={st.text} maxLength={1000} onChange={(e) => setStep(i, { ...st, text: e.target.value })} />}
            {st.do === "followUp" && <>
              <input className="input" aria-label="Follow-up task name" placeholder="Task name" value={st.title} maxLength={200} onChange={(e) => setStep(i, { ...st, title: e.target.value })} />
              <label className="auto-inline">due in <input className="input auto-n" type="number" min={0} max={365} aria-label="Follow-up days" value={st.days} onChange={(e) => setStep(i, { ...st, days: Number(e.target.value) })} /> days</label>
              {who(st.who, (v) => setStep(i, { ...st, who: v }), "Follow-up for", "Same owner")}
            </>}
            <button type="button" className="cmt-btn" aria-label={`Remove step ${i + 1}`} onClick={() => set({ steps: rule.steps.filter((_, j) => j !== i) })}>×</button>
          </li>
        ))}
      </ol>
      {rule.steps.length < MAX_STEPS && (
        <select className="input auto-add" aria-label="Add a step" value="" onChange={(e) => e.target.value && set({ steps: [...rule.steps, blankStep(e.target.value as Step["do"], people)] })}>
          <option value="">+ Add a step</option>{(Object.keys(STEP_NAMES) as Step["do"][]).map((d) => <option key={d} value={d}>{STEP_NAMES[d]}</option>)}
        </select>
      )}
      <div className="form-actions"><button type="button" className="btn" onClick={onCancel}>Cancel</button><button type="button" className="btn primary" disabled={busy} onClick={onSave}>Save automation</button></div>
    </section>
  );
}
