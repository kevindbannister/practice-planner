// On a client's Details page: an individual's personal tax details, and the other clients they are connected to.
import { useMemo, useState } from "react";
import { Client, fmtDate, todayIso } from "../lib/domain";
import { CHILD_BENEFIT, INCOME_SOURCES, MARITAL, STUDENT_LOAN, ageOn, connections, label, personalNotes, readSources } from "../lib/personal";
import { href } from "./bits";
import { useData, useIndex } from "./data";

export function PersonalTaxCard({ client: c }: { client: Client }) {
  const { data, update } = useData();
  const today = todayIso();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [sources, setSources] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const people = useMemo(() => data.clients.filter((x) => x.Kind === "Individual" && x.Key !== c.Key).sort((a, b) => String(a.Title).localeCompare(String(b.Title))), [data.clients, c.Key]);
  const spouse = c.SpouseClientKey ? data.clients.find((x) => x.Key === c.SpouseClientKey) : undefined;
  const mine = readSources(c.IncomeSources);
  const age = ageOn(c.DateOfBirth, today);
  const notes = personalNotes(c, today);
  const start = () => {
    setDraft({ DateOfBirth: String(c.DateOfBirth || "").slice(0, 10), MaritalStatus: String(c.MaritalStatus || ""), SpouseClientKey: String(c.SpouseClientKey || ""), SpouseName: String(c.SpouseName || ""), StudentLoan: String(c.StudentLoan || ""), ChildBenefit: String(c.ChildBenefit || "") });
    setSources(mine); setErr(""); setEditing(true);
  };
  const save = async () => {
    setBusy(true); setErr("");
    try {
      await update("Clients", c, { ...draft, SpouseName: draft.SpouseClientKey ? "" : draft.SpouseName, IncomeSources: JSON.stringify(sources) });
      setEditing(false);
    } catch { setErr("Couldn't save. Your changes are still here; try again."); } finally { setBusy(false); }
  };
  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const row = (lab: string, v: React.ReactNode) => <div className="kv"><span>{lab}</span><span>{v || <span className="muted">—</span>}</span></div>;
  return (
    <section className="card pad stack" aria-labelledby="ptax-h">
      <div className="card-title-row">
        <h2 id="ptax-h" style={{ margin: 0 }}>Personal tax details</h2>
        {!editing && <button type="button" className="linkbtn" onClick={start}>Edit</button>}
      </div>
      {editing ? (
        <>
          <div className="form" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
            <label>Date of birth<input className="input" type="date" value={draft.DateOfBirth} onChange={(e) => set("DateOfBirth", e.target.value)} /></label>
            <label>Marital status<select className="input" value={draft.MaritalStatus} onChange={(e) => set("MaritalStatus", e.target.value)}>{MARITAL.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Spouse or partner, if a client<select className="input" value={draft.SpouseClientKey} onChange={(e) => set("SpouseClientKey", e.target.value)}><option value="">Not a client</option>{people.map((p) => <option key={p.Key} value={p.Key}>{p.Title}</option>)}</select></label>
            {!draft.SpouseClientKey && <label>Spouse or partner's name<input className="input" value={draft.SpouseName} onChange={(e) => set("SpouseName", e.target.value)} /></label>}
            <label>Student loan<select className="input" value={draft.StudentLoan} onChange={(e) => set("StudentLoan", e.target.value)}>{STUDENT_LOAN.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Child benefit<select className="input" value={draft.ChildBenefit} onChange={(e) => set("ChildBenefit", e.target.value)}>{CHILD_BENEFIT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Sources of income</legend>
            <div className="row-wrap" style={{ gap: 6 }}>
              {INCOME_SOURCES.map(([k, l]) => { const on = sources.includes(k); return <button key={k} type="button" className={`chip-btn${on ? " on" : ""}`} aria-pressed={on} onClick={() => setSources(on ? sources.filter((x) => x !== k) : [...sources, k])}>{l}</button>; })}
            </div>
          </fieldset>
          {err && <p className="error-text" role="alert">{err}</p>}
          <div className="form-actions"><button type="button" className="btn" disabled={busy} onClick={() => setEditing(false)}>Cancel</button><button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button></div>
        </>
      ) : (
        <>
          {row("Date of birth", c.DateOfBirth ? `${fmtDate(String(c.DateOfBirth).slice(0, 10))}${age !== null ? ` (${age})` : ""}` : "")}
          {row("Marital status", c.MaritalStatus ? label(MARITAL, c.MaritalStatus) : "")}
          {row("Spouse or partner", spouse ? <a href={href("clients", spouse.Key, "details")}>{spouse.Title}</a> : String(c.SpouseName || ""))}
          {row("Student loan", c.StudentLoan ? label(STUDENT_LOAN, c.StudentLoan) : "")}
          {row("Child benefit", c.ChildBenefit ? label(CHILD_BENEFIT, c.ChildBenefit) : "")}
          {row("Sources of income", mine.length ? mine.map((k) => label(INCOME_SOURCES, k)).join(", ") : "")}
          {notes.length > 0 && <ul className="muted" style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13 }}>{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
        </>
      )}
    </section>
  );
}

export function ConnectedClientsCard({ client: c }: { client: Client }) {
  const { data } = useData();
  const idx = useIndex();
  const list = useMemo(() => connections(String(c.Key), data as never), [c.Key, data]);
  return (
    <section className="card pad stack" aria-labelledby="conn-h" style={{ gap: 6 }}>
      <h2 id="conn-h" style={{ margin: 0 }}>Connected clients</h2>
      {list.length ? list.map((x) => {
        const o = idx.clientByKey.get(x.clientKey);
        return <div key={x.clientKey} className="kv"><span><a href={href("clients", x.clientKey)}>{o?.Title || x.clientKey}</a></span><span className="muted" style={{ fontSize: 13 }}>{x.relation}</span></div>;
      }) : (
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          None linked yet. {c.Kind === "Ltd" || c.Kind === "LLP" ? "Link each director to their own client record in Co Sec" : "Link them as a director in Co Sec, set a spouse in Personal tax details"}, or add them to a group.
        </p>
      )}
    </section>
  );
}
