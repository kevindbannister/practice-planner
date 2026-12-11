// Registrations (Clients › Registrations): new VAT, CIS, PAYE, Self Assessment and other registrations for clients.
// Pick a client and a type; the answers start from the client record; anything missing the client can answer is sent
// to them as a form; the documents are ticked off; the deadline and the rules are checked as you go; and once the
// reference comes back it is written to the client. Nothing is sent to HMRC from here: the answers are laid out ready
// to put into the online service.
import { useEffect, useMemo, useRef, useState } from "react";
import { Row } from "../lib/schema";
import { fmtDate, todayIso } from "../lib/domain";
import { newKey } from "../lib/planning";
import { readRequest } from "../lib/forms";
import {
  REG_TYPES, RegField, RegStatus, RegType, Registration, STATUS_CHIP, STATUS_LABEL, STATUS_STEPS, answersFromForm, asText, checks, clientQuestions, clientUpdates,
  deadline, missingFields, progress, readRegistration, regType, shownFields, startAnswers, typesFor,
} from "../lib/registrations";
import { Icon, go, href, useRoute } from "./bits";
import { useData } from "./data";

const nowIso = () => new Date().toISOString();
const KIND_LABEL: Record<string, string> = { Ltd: "Limited company", LLP: "LLP", Individual: "Individual", Partnership: "Partnership", Trust: "Trust" };

export function RegistrationsPage() {
  const { parts } = useRoute();
  if (parts[1] === "new") return <NewRegistration />;
  if (parts[1] === "types") return <TypeGuide />;
  if (parts[1]) return <Workspace key={parts[1]} regKey={parts[1]} />;
  return <RegistrationList />;
}

function Head({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{sub}</p>}</div>
      {children && <div className="row-wrap" style={{ gap: 8 }}>{children}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ the list

function RegistrationList() {
  const { data } = useData();
  const { query } = useRoute();
  const onlyClient = query.get("client") || "";
  const [show, setShow] = useState<"open" | "done" | "all">("open");
  const today = todayIso();
  const regs = useMemo(() => data.registrations.map((r) => ({ row: r, reg: readRegistration(r) })).filter((x) => !onlyClient || x.reg.clientKey === onlyClient), [data.registrations, onlyClient]);
  const shown = regs.filter(({ reg }) => (show === "all" ? true : show === "done" ? reg.status === "done" || reg.status === "cancelled" : reg.status !== "done" && reg.status !== "cancelled"))
    .sort((a, b) => (a.reg.due || "9999").localeCompare(b.reg.due || "9999") || b.reg.updated.localeCompare(a.reg.updated));
  const client = (k: string) => data.clients.find((c) => c.Key === k);
  const counts = { open: regs.filter((x) => x.reg.status !== "done" && x.reg.status !== "cancelled").length, done: regs.filter((x) => x.reg.status === "done" || x.reg.status === "cancelled").length, all: regs.length };

  return (
    <div className="page reg-page">
      <Head title="Registrations" sub={onlyClient ? `For ${client(onlyClient)?.Title || "this client"}` : "New VAT, CIS, PAYE, Self Assessment and other registrations for clients"}>
        <a className="btn" href="#/registrations/types"><Icon name="book" size={15} /> What each one needs</a>
        <a className="btn primary" href={`#/registrations/new${onlyClient ? `?client=${encodeURIComponent(onlyClient)}` : ""}`}><Icon name="plus" size={15} /> New registration</a>
      </Head>
      <div className="mail-filters" role="group" aria-label="Show" style={{ marginBottom: 12 }}>
        {([["open", "In progress"], ["done", "Finished"], ["all", "All"]] as const).map(([k, l]) => <button key={k} type="button" className="mail-filter" aria-pressed={show === k} onClick={() => setShow(k)}>{l} {counts[k]}</button>)}
        {onlyClient && <a className="mail-filter" href="#/registrations">Every client</a>}
      </div>
      {!shown.length ? (
        <section className="card reg-empty">
          <Icon name="form" size={28} />
          <p><strong>{show === "open" ? "No registrations in progress." : "Nothing here yet."}</strong></p>
          <p className="muted">Start one for a client: VAT, CIS, PAYE, Self Assessment, Corporation Tax, a new company, Making Tax Digital, workplace pension, trusts or the ICO fee.</p>
          <a className="btn primary" href="#/registrations/new"><Icon name="plus" size={15} /> New registration</a>
        </section>
      ) : (
        <ul className="reg-list">
          {shown.map(({ reg }) => {
            const t = regType(reg.type);
            const c = client(reg.clientKey);
            if (!t) return null;
            const p = progress(t, String(c?.Kind || ""), reg.answers);
            const late = reg.due && reg.due < today && reg.status !== "done" && reg.status !== "submitted" && reg.status !== "cancelled";
            return (
              <li key={reg.key}>
                <a className="reg-card card" href={href("registrations", reg.key)}>
                  <span className="reg-badge" aria-hidden="true">{t.short.slice(0, 3).toUpperCase()}</span>
                  <span className="reg-main">
                    <strong>{t.name}</strong>
                    <span className="muted">{c?.Title || "Client not found"}{c?.Kind ? ` · ${KIND_LABEL[String(c.Kind)] || c.Kind}` : ""}</span>
                    {reg.status === "gathering" && <span className="progress reg-progress" title={`${p.done} of ${p.total} required answers`}><span style={{ width: `${p.pct}%` }} /></span>}
                  </span>
                  <span className="reg-side">
                    <span className={`chip ${STATUS_CHIP[reg.status]}`}>{STATUS_LABEL[reg.status]}</span>
                    {reg.due && reg.status !== "done" && reg.status !== "cancelled" && <span className={late ? "reg-late" : "muted"}>{late ? "Overdue: " : "By "}{fmtDate(reg.due)}</span>}
                    {reg.status === "gathering" && <span className="muted">{p.done} of {p.total} answered</span>}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ starting one

function NewRegistration() {
  const { data, create, user } = useData();
  const { query } = useRoute();
  const [clientKey, setClientKey] = useState(query.get("client") || "");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const client = data.clients.find((c) => c.Key === clientKey);
  const kind = String(client?.Kind || "");
  const fits = client ? typesFor(kind) : REG_TYPES;
  const others = client ? REG_TYPES.filter((t) => !fits.includes(t)) : [];
  const q = find.trim().toLowerCase();
  const matches = q ? data.clients.filter((c) => String(c.Title || "").toLowerCase().includes(q) && c.Status !== "Archived").slice(0, 8) : [];
  const existing = (type: string) => data.registrations.map(readRegistration).find((r) => r.clientKey === clientKey && r.type === type && r.status !== "cancelled" && r.status !== "done");

  const start = async (t: RegType) => {
    if (!client) return;
    const already = existing(t.key);
    if (already) { go(`/registrations/${already.key}`); return; }
    setBusy(true); setErr("");
    try {
      const key = newKey("RG");
      const answers = startAnswers(t, client as Row);
      await create("Registrations", { Key: key, PracticeId: "", ClientKey: client.Key, Title: `${t.name}: ${client.Title}`, Type: t.key, Status: "gathering", Answers: JSON.stringify(answers), Docs: "[]", Results: "{}", DueDate: deadline(t.key, answers)?.date || "", Created: nowIso(), CreatedBy: user || "", Updated: nowIso() });
      go(`/registrations/${key}`);
    } catch {
      setErr("Couldn't start it. Nothing was saved; try again.");
      setBusy(false);
    }
  };

  return (
    <div className="page reg-page">
      <Head title="New registration" sub="Choose the client, then what to register them for." />
      <section className="card pad stack reg-pick-client">
        <strong>1. Client</strong>
        {client ? (
          <div className="row-wrap" style={{ gap: 10, alignItems: "center" }}>
            <span className="chip blue">{client.Title}</span><span className="muted">{KIND_LABEL[kind] || kind || "Kind not set"}</span>
            <button type="button" className="linkbtn" onClick={() => setClientKey("")}>Change</button>
          </div>
        ) : (
          <>
            <input className="input" type="search" placeholder="Type a client or prospect's name" aria-label="Find a client" value={find} onChange={(e) => setFind(e.target.value)} autoFocus />
            {matches.length > 0 && <ul className="reg-matches">{matches.map((c) => <li key={c.Key}><button type="button" onClick={() => { setClientKey(c.Key); setFind(""); }}><strong>{c.Title}</strong><span className="muted">{KIND_LABEL[String(c.Kind)] || c.Kind}{c.Status === "Prospect" ? " · prospect" : ""}</span></button></li>)}</ul>}
            {q && !matches.length && <p className="muted" style={{ margin: 0 }}>No client called that. Add them as a prospect first from Clients.</p>}
          </>
        )}
      </section>
      <h2 className="reg-h2">2. Registration {client && <span className="muted">for {KIND_LABEL[kind] ? KIND_LABEL[kind].toLowerCase() : "this client"}</span>}</h2>
      {err && <p className="error-text" role="alert">{err}</p>}
      <div className="reg-types">
        {fits.map((t) => {
          const open = client ? existing(t.key) : undefined;
          return (
            <button key={t.key} type="button" className="reg-type card" disabled={!client || busy} onClick={() => void start(t)}>
              <span className="reg-type-top"><strong>{t.name}</strong><span className="chip">{t.body}</span></span>
              <span className="muted">{t.summary}</span>
              <span className="reg-type-when"><Icon name="clock" size={13} /> {t.when.split(". ")[0]}.</span>
              {open && <span className="chip amber">Already in progress: open it</span>}
            </button>
          );
        })}
      </div>
      {others.length > 0 && <p className="muted" style={{ fontSize: 13 }}>Not for this kind of client: {others.map((t) => t.short).join(", ")}.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ what each one needs

function TypeGuide() {
  const [open, setOpen] = useState<string>(REG_TYPES[0].key);
  return (
    <div className="page reg-page">
      <Head title="What each registration needs" sub="The questions, documents, time limits and what comes back. Rules change: the link on each goes to the official page, which wins.">
        <a className="btn" href="#/registrations"><Icon name="left" size={15} /> Registrations</a>
      </Head>
      <div className="reg-guide">
        {REG_TYPES.map((t) => (
          <section key={t.key} className="card reg-guide-item">
            <button type="button" className="reg-guide-head" aria-expanded={open === t.key} onClick={() => setOpen(open === t.key ? "" : t.key)}>
              <span><strong>{t.name}</strong> <span className="muted">· {t.body} · {t.who.map((k) => KIND_LABEL[k]).join(", ")}</span></span>
              <Icon name={open === t.key ? "up" : "down"} size={14} />
            </button>
            {open === t.key && (
              <div className="reg-guide-body">
                <p>{t.summary}</p>
                <div className="reg-guide-grid">
                  <div><h3>When</h3><p>{t.when}</p><h3>How</h3><p>{t.how}</p><h3>What comes back</h3><ul>{t.results.map((r) => <li key={r.id}>{r.label}</li>)}</ul><h3>Documents</h3><ul>{t.docs.map((d) => <li key={d}>{d}</li>)}</ul><h3>Afterwards</h3><ul>{t.after.map((d) => <li key={d}>{d}</li>)}</ul></div>
                  <div><h3>Questions</h3>{t.sections.map((s) => <div key={s.title}><strong className="reg-guide-sec">{s.title}</strong><ul>{s.fields.filter((f) => f.type !== "tick").map((f) => <li key={f.id}>{f.label}{f.who ? <span className="muted"> ({f.who.map((k) => KIND_LABEL[k]).join(", ")})</span> : ""}{f.practice ? <span className="muted"> · practice</span> : ""}</li>)}</ul></div>)}</div>
                </div>
                <a href={t.source} target="_blank" rel="noreferrer">Official guidance <Icon name="right" size={12} /></a>
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ working on one

function Input({ f, value, set }: { f: RegField; value: string; set: (v: string) => void }) {
  const id = `rf-${f.id}`;
  const label = <label htmlFor={id} className="reg-label">{f.label}{f.required && <span className="reg-req" aria-label="required"> *</span>}{f.practice && <span className="chip reg-tag">Practice</span>}</label>;
  if (f.type === "tick") return <label className="reg-tick"><input type="checkbox" checked={value === "yes"} onChange={(e) => set(e.target.checked ? "yes" : "")} /> {f.label}</label>;
  return (
    <div className={`reg-field${f.required && !value.trim() ? " reg-blank" : ""}`}>
      {label}
      {f.type === "longtext" ? <textarea id={id} className="input" rows={3} value={value} onChange={(e) => set(e.target.value)} />
        : f.type === "yesno" ? (
          <div className="reg-yesno" role="radiogroup" aria-labelledby={id}>
            {["Yes", "No"].map((o) => <button key={o} id={o === "Yes" ? id : undefined} type="button" role="radio" aria-checked={value === o} className="mail-filter" aria-pressed={value === o} onClick={() => set(value === o ? "" : o)}>{o}</button>)}
          </div>
        ) : f.type === "choice" ? (
          <select id={id} className="input" value={value} onChange={(e) => set(e.target.value)}><option value="">Choose…</option>{(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}</select>
        ) : <input id={id} className="input" type={f.type === "date" ? "date" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} value={value} onChange={(e) => set(e.target.value)} />}
      {f.help && <span className="muted reg-help">{f.help}</span>}
    </div>
  );
}

function Workspace({ regKey }: { regKey: string }) {
  const { data, update, create, user } = useData();
  const row = data.registrations.find((r) => r.Key === regKey);
  const reg = row ? readRegistration(row) : undefined;
  const t = reg ? regType(reg.type) : undefined;
  const client = reg ? data.clients.find((c) => c.Key === reg.clientKey) : undefined;
  const kind = String(client?.Kind || "");
  const [answers, setAnswers] = useState<Record<string, string>>(reg?.answers || {});
  const [results, setResults] = useState<Record<string, string>>(reg?.results || {});
  const [subRef, setSubRef] = useState(reg?.submissionRef || "");
  const [subOn, setSubOn] = useState(reg?.submittedOn || todayIso());
  const [notes, setNotes] = useState(reg?.notes || "");
  const [saving, setSaving] = useState<"" | "saving" | "saved" | "error">("");
  const [msg, setMsg] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  const latest = useRef({ row, answers, notes, results });
  latest.current = { row, answers, notes, results };

  // save a moment after typing stops
  useEffect(() => {
    if (!dirty.current || !t) return;
    const timer = window.setTimeout(async () => {
      const { row: r, answers: a, notes: n, results: res } = latest.current;
      if (!r) return;
      dirty.current = false; setSaving("saving");
      try { await update("Registrations", r, { Answers: JSON.stringify(a), Notes: n, Results: JSON.stringify(res), DueDate: deadline(t.key, a)?.date || "", Updated: nowIso() }); setSaving("saved"); }
      catch { setSaving("error"); dirty.current = true; }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [answers, notes, results]); // eslint-disable-line react-hooks/exhaustive-deps

  const request = useMemo(() => (reg?.requestKey ? data.formRequests.find((r) => r.Key === reg.requestKey) : undefined), [data.formRequests, reg?.requestKey]);
  const req = request ? readRequest(request) : undefined;

  if (!row || !reg) return <div className="page"><div className="card empty" style={{ padding: 24 }}>That registration isn't here any more. <a href="#/registrations">Back to registrations</a></div></div>;
  if (!t) return <div className="page"><div className="card empty" style={{ padding: 24 }}>This registration type isn't known to this version of the planner. <a href="#/registrations">Back</a></div></div>;

  const set = (id: string, v: string) => { dirty.current = true; setAnswers((a) => ({ ...a, [id]: v })); };
  const fields = shownFields(t, kind, answers);
  const missing = missingFields(t, kind, answers);
  const p = progress(t, kind, answers);
  const dl = deadline(t.key, answers);
  const today = todayIso();
  const tests = client ? checks(t.key, kind, answers, client as Row, today) : [];
  const askable = clientQuestions(t, kind, answers);
  const updates = client ? clientUpdates(t, kind, { answers, results }, client as Row) : [];
  const sections = t.sections.map((s) => ({ title: s.title, fields: fields.filter((x) => x.section === s.title).map((x) => x.field) })).filter((s) => s.fields.length);
  const docsDone = new Set(reg.docs);
  const stepIndex = STATUS_STEPS.findIndex((s) => s.key === reg.status);

  const patch = async (p: Row, done?: string) => {
    setBusy(true); setMsg("");
    try { await update("Registrations", row, { ...p, Updated: nowIso() }); if (done) setMsg(done); }
    catch { setMsg("Couldn't save that. Nothing was changed; try again."); }
    finally { setBusy(false); }
  };
  const setStatus = (s: RegStatus, extra: Row = {}, done?: string) => patch({ Status: s, Answers: JSON.stringify(answers), Results: JSON.stringify(results), Notes: notes, ...extra }, done);
  const toggleDoc = (d: string) => void patch({ Docs: JSON.stringify(docsDone.has(d) ? reg.docs.filter((x) => x !== d) : [...reg.docs, d]) });

  const askClient = async () => {
    if (!client || !askable.length) return;
    setBusy(true); setMsg("");
    try {
      const key = newKey("FR");
      const due = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      await create("FormRequests", { Key: key, PracticeId: "", ClientKey: client.Key, TemplateKey: `registration:${t.key}`, TemplateVersion: 1, Title: `${t.name}: details we need`, Status: "open", DueDate: due, Fields: JSON.stringify(askable), Answers: "{}", Created: nowIso(), CreatedBy: user || "", Updated: nowIso() });
      await update("Registrations", row, { RequestKey: key, Updated: nowIso() });
      setMsg(`Made a form of the ${askable.length} missing question${askable.length === 1 ? "" : "s"}. Put it to the client from their portal page; their answers can be brought in here.`);
    } catch { setMsg("Couldn't make the form. Nothing was changed; try again."); }
    finally { setBusy(false); }
  };
  const fromForm = req ? answersFromForm(answers, req.answers) : [];
  const bringIn = () => { dirty.current = true; setAnswers((a) => ({ ...a, ...Object.fromEntries(fromForm.map((x) => [x.id, x.to])) })); setMsg(`Brought in ${fromForm.length} answer${fromForm.length === 1 ? "" : "s"} from the client's form.`); };

  const copy = async () => {
    try { await navigator.clipboard.writeText(asText(t, kind, client as Row, { answers })); setMsg("Answers copied. Paste them beside the online form, or into a note."); }
    catch { setMsg("Couldn't copy. Use Print instead."); }
  };
  const finish = async () => {
    if (!client) return;
    setBusy(true); setMsg("");
    try {
      if (updates.length) await update("Clients", client as Row, Object.fromEntries(updates.map((u) => [u.field, u.to])));
      await update("Registrations", row, { Status: "done", Answers: JSON.stringify(answers), Results: JSON.stringify(results), Notes: notes, Updated: nowIso() });
      const refs = t.results.filter((r) => results[r.id]).map((r) => `${r.label}: ${r.type === "date" ? fmtDate(results[r.id]) : results[r.id]}`).join(" · ");
      await create("Activities", { Key: newKey("A"), ClientKey: client.Key, Type: "registration", Title: `${t.name}: registered`, Summary: refs, At: nowIso(), Actor: user || "", Source: "registrations", SourceKey: reg.key, EventKey: `registration:${reg.key}:done`, Visibility: "normal", Created: nowIso() });
      setConfirm(false);
      setMsg(updates.length ? `Registered. ${updates.length} detail${updates.length === 1 ? "" : "s"} saved to the client record.` : "Registered.");
    } catch { setMsg("Couldn't finish it. Check the client record and try again."); }
    finally { setBusy(false); }
  };

  return (
    <div className="page reg-page reg-work">
      <div className="page-head reg-head">
        <div>
          <a className="muted reg-back" href={`#/registrations${client ? `?client=${encodeURIComponent(client.Key)}` : ""}`}><Icon name="left" size={13} /> Registrations</a>
          <h1>{t.name}</h1>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>{client ? <a href={href("clients", client.Key)}>{client.Title}</a> : "Client not found"} · {KIND_LABEL[kind] || kind} · {t.body} <span className="reg-saving" role="status">{saving === "saving" ? "Saving…" : saving === "saved" ? "Saved" : saving === "error" ? "Not saved yet, retrying with your next change" : ""}</span></p>
        </div>
        <div className="row-wrap" style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={() => void copy()}><Icon name="copy" size={15} /> Copy answers</button>
          <button type="button" className="btn" onClick={() => window.print()}><Icon name="print" size={15} /> Print</button>
          <a className="btn" href={t.source} target="_blank" rel="noreferrer">Official guidance</a>
        </div>
      </div>

      {reg.status === "cancelled" ? <p className="reg-banner">Cancelled. <button type="button" className="linkbtn" disabled={busy} onClick={() => void setStatus("gathering")}>Reopen</button></p> : (
        <ol className="reg-steps" aria-label="Progress">
          {STATUS_STEPS.map((s, i) => <li key={s.key} className={i < stepIndex ? "done" : i === stepIndex ? "now" : ""}><span>{i < stepIndex ? <Icon name="check" size={12} /> : i + 1}</span>{s.label}</li>)}
        </ol>
      )}
      {msg && <p className="reg-msg" role="status">{msg}</p>}

      <div className="reg-layout">
        <div className="reg-form">
          {sections.map((s) => (
            <section key={s.title} className="card reg-section">
              <h2>{s.title}<span className="muted">{s.fields.filter((f) => f.required && !(f.type === "tick" ? answers[f.id] === "yes" : String(answers[f.id] || "").trim())).length || ""}</span></h2>
              <div className="reg-fields">{s.fields.map((f) => <Input key={f.id} f={f} value={String(answers[f.id] || "")} set={(v) => set(f.id, v)} />)}</div>
            </section>
          ))}
          <section className="card reg-section">
            <h2>Notes</h2>
            <textarea className="input" rows={3} aria-label="Notes" placeholder="Anything to remember: calls with HMRC, letters received…" value={notes} onChange={(e) => { dirty.current = true; setNotes(e.target.value); }} />
          </section>
        </div>

        <aside className="reg-side-col">
          <section className="card reg-box">
            <h2>Progress</h2>
            <div className="progress"><span style={{ width: `${p.pct}%` }} /></div>
            <p className="muted">{p.done} of {p.total} required answers{missing.length ? `; still to find: ${missing.slice(0, 3).map((f) => f.label.toLowerCase()).join(", ")}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""}` : ". All there."}</p>
            {askable.length > 0 && !req && <button type="button" className="btn small" disabled={busy || !client} onClick={() => void askClient()}><Icon name="mail" size={14} /> Ask the client for {askable.length} missing detail{askable.length === 1 ? "" : "s"}</button>}
            {req && (
              <div className="reg-req-box">
                <span className={`chip ${req.status === "complete" ? "green" : "amber"}`}>Client form: {req.status === "complete" ? "answered" : req.status === "cancelled" ? "cancelled" : "waiting"}</span>
                {fromForm.length > 0 && <button type="button" className="btn small" onClick={bringIn}>Bring in {fromForm.length} answer{fromForm.length === 1 ? "" : "s"}</button>}
                {client && <a className="linkbtn" href={href("clients", client.Key, "portal")}>Open the client's portal page</a>}
              </div>
            )}
          </section>

          {(dl || tests.length > 0) && (
            <section className="card reg-box">
              <h2>Deadline and checks</h2>
              {dl && <div className={`reg-dl${dl.date < today && reg.status !== "done" && reg.status !== "submitted" ? " late" : ""}`}><Icon name="clock" size={14} /><span><strong>{fmtDate(dl.date)}</strong><span className="muted">{dl.label}</span>{dl.also && <span className="muted">{dl.also.label}: {fmtDate(dl.also.date)}</span>}</span></div>}
              <ul className="reg-checks">{tests.map((c, i) => <li key={i} className={c.ok === true ? "ok" : c.ok === false ? "bad" : "info"}><Icon name={c.ok === true ? "check" : c.ok === false ? "alert" : "spark"} size={13} /><span>{c.text}</span></li>)}</ul>
              {t.needs?.filter((n) => client && !n.unless(client as Row)).map((n) => <a key={n.type} className="btn small" href={`#/registrations/new?client=${encodeURIComponent(reg.clientKey)}`}>Start {regType(n.type)?.short} first</a>)}
            </section>
          )}

          <section className="card reg-box">
            <h2>Documents</h2>
            <ul className="reg-docs">{t.docs.map((d) => <li key={d}><label><input type="checkbox" checked={docsDone.has(d)} disabled={busy} onChange={() => toggleDoc(d)} /> {d}</label></li>)}</ul>
          </section>

          <section className="card reg-box">
            <h2>{reg.status === "done" ? "Registered" : "Submit"}</h2>
            <p className="muted">{t.how}</p>
            {reg.status === "gathering" && <button type="button" className="btn primary" disabled={busy} onClick={() => void setStatus("ready", {}, missing.length ? `Marked ready with ${missing.length} required answer${missing.length === 1 ? "" : "s"} still blank.` : "Ready to submit.")}>Mark ready to submit</button>}
            {reg.status === "ready" && (
              <div className="stack" style={{ gap: 8 }}>
                <label className="reg-label" htmlFor="reg-subon">Submitted on</label><input id="reg-subon" className="input" type="date" value={subOn} onChange={(e) => setSubOn(e.target.value)} />
                <label className="reg-label" htmlFor="reg-subref">Submission reference (if given)</label><input id="reg-subref" className="input" value={subRef} onChange={(e) => setSubRef(e.target.value)} />
                <div className="row-wrap" style={{ gap: 8 }}>
                  <button type="button" className="btn primary" disabled={busy || !subOn} onClick={() => void setStatus("submitted", { SubmittedOn: subOn, SubmittedBy: user || "", SubmissionRef: subRef.trim() }, "Recorded as submitted. Add the references here when they arrive.")}>Record as submitted</button>
                  <button type="button" className="btn" disabled={busy} onClick={() => void setStatus("gathering")}>Back to gathering</button>
                </div>
              </div>
            )}
            {(reg.status === "submitted" || reg.status === "done") && (
              <div className="stack" style={{ gap: 8 }}>
                {reg.submittedOn && <p className="muted" style={{ margin: 0 }}>Submitted {fmtDate(reg.submittedOn)}{reg.submissionRef ? `, reference ${reg.submissionRef}` : ""}{reg.submittedBy ? ` by ${reg.submittedBy}` : ""}.</p>}
                {t.results.map((r) => (
                  <div key={r.id} className="reg-field">
                    <label className="reg-label" htmlFor={`rr-${r.id}`}>{r.label}{r.clientField && <span className="muted"> · saved to the client</span>}</label>
                    <input id={`rr-${r.id}`} className="input" type={r.type === "date" ? "date" : "text"} value={results[r.id] || ""} onChange={(e) => { dirty.current = true; setResults((x) => ({ ...x, [r.id]: e.target.value })); }} />
                  </div>
                ))}
                {reg.status === "submitted" && !confirm && <button type="button" className="btn primary" disabled={busy || !Object.values(results).some((v) => v.trim())} onClick={() => setConfirm(true)}>Mark as registered</button>}
                {confirm && (
                  <div className="reg-confirm">
                    {updates.length ? <><strong>This will update the client record:</strong><ul>{updates.map((u) => <li key={u.field}>{u.label}: {u.from ? <><s>{u.from}</s> → </> : null}{u.to}</li>)}</ul></> : <p style={{ margin: 0 }}>No client details change.</p>}
                    <div className="row-wrap" style={{ gap: 8 }}><button type="button" className="btn primary" disabled={busy} onClick={() => void finish()}>Confirm</button><button type="button" className="btn" onClick={() => setConfirm(false)}>Not yet</button></div>
                  </div>
                )}
                {reg.status === "done" && <div><strong>Next</strong><ul className="reg-after">{t.after.map((a) => <li key={a}>{a}</li>)}</ul></div>}
              </div>
            )}
            {reg.status !== "done" && reg.status !== "cancelled" && <button type="button" className="linkbtn reg-cancel" disabled={busy} onClick={() => void setStatus("cancelled")}>Cancel this registration</button>}
          </section>
        </aside>
      </div>
    </div>
  );
}
