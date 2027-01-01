// Scheduled reports, on the Reporting home page: the practice's schedules, and on the day, one button that reads each client's latest
// figures from Xero and makes their draft from the schedule's template. Nothing is published or sent: each draft is checked and published
// as usual. The morning email lists what is due (see lib/reportSchedule).
import { useState } from "react";
import { todayIso } from "../lib/domain";
import { ReportDoc, TEMPLATES, fromSaved, fromTemplate, periodWords, uid, upgradeLook } from "../lib/reportBuilder";
import { DueReport, SCHEDULE_PREFIX, Schedule, SchedKind, dueReports, endMonthOf, nextDue, readSchedules, whenWords } from "../lib/reportSchedule";
import { XeroError } from "../lib/xero";
import { ReportData, reportItem } from "../lib/reportData";
import { href } from "./bits";
import { readSetting, useData } from "./data";
import { readAndSave, useRecordRead } from "./reportingKit";
import { useXero } from "./XeroSettings";

type Linked = { Key: string; Title: string; tenant: { tenantId: string; tenantName: string } };
const fmtDate = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "");

export function SchedulesPanel({ clients }: { clients: Linked[] }) {
  const { data, saveSetting, remove, store } = useData();
  const api = useXero();
  const record = useRecordRead();
  const today = todayIso();
  const schedules = readSchedules(data.settings);
  const tpls = data.settings.filter((s) => String(s.Key).startsWith("report.template.")).map((s) => readSetting<ReportDoc>(data.settings, String(s.Key))).filter((x): x is ReportDoc => !!x && !!x.id);
  const tplName = (v: string) => (v.startsWith("b:") ? v.slice(2) : tpls.find((t) => t.id === v.slice(2))?.name || "A template that has been deleted");
  // a rolling twelve months ends each month, so it is made monthly
  const tplKind = (v: string): SchedKind | undefined => { const k = v.startsWith("b:") ? TEMPLATES.find((t) => t.name === v.slice(2))?.kind : tpls.find((t) => t.id === v.slice(2))?.kind; return k === "rolling" ? "month" : k; };
  const yearEnd = (k: string) => endMonthOf(data.clients.find((c) => c.Key === k)?.YearEnd);
  const nameOf = (k: string) => clients.find((c) => c.Key === k)?.Title || String(data.clients.find((c) => c.Key === k)?.Title || k);
  const due = schedules.flatMap((s) => dueReports(s, today, yearEnd));

  // ---- making the drafts
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState<{ client: string; name: string; link?: string; problem?: string; note?: string }[]>([]);
  const make = async (list: DueReport[]) => {
    const out: typeof done = [];
    const made = new Map<string, Record<string, string>>();
    let i = 0;
    for (const r of list) {
      i++;
      const c = clients.find((x) => x.Key === r.clientKey), who = nameOf(r.clientKey);
      const t = r.schedule.template, name = `${tplName(t)} – ${periodWords(r.schedule.kind, r.period)}`;
      if (!c) { out.push({ client: who, name, problem: "isn't linked to Xero any more" }); continue; }
      setBusy(`Making ${who}'s report (${i} of ${list.length})…`);
      try {
        // the latest figures from Xero; if Xero can't be read, the figures already kept will do when they cover the period, and it says so
        let d: ReportData, note = "";
        try { d = await readAndSave(api, store, c.Key, c.tenant, (m) => setBusy(`${who}: ${m}`)); await record(c.Key, d); }
        catch (e) {
          const kept = await store.graph.download(reportItem(c.Key)).then((b) => JSON.parse(new TextDecoder().decode(b)) as ReportData, () => undefined);
          if (!kept || kept.v !== 3 || !kept.months.includes(r.period)) throw e;
          d = kept; note = `Xero couldn't be read (${e instanceof XeroError ? e.message.replace(/\.+$/, "") : "an error"}), so it uses the figures read ${kept.at ? new Date(kept.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "earlier"}`;
        }
        if (!d.months.includes(r.period)) { out.push({ client: who, name, problem: `has no figures for ${periodWords(r.schedule.kind, r.period)} in Xero yet` }); continue; }
        const now = new Date().toISOString();
        const built = t.startsWith("b:") ? TEMPLATES.find((x) => x.name === t.slice(2)) : undefined;
        const saved = t.startsWith("c:") ? tpls.find((x) => x.id === t.slice(2)) : undefined;
        if (!built && !saved) { out.push({ client: who, name, problem: "its template has been deleted" }); continue; }
        const doc: ReportDoc = built ? fromTemplate(built, name, r.period, now) : upgradeLook(fromSaved(saved!, name, r.period, saved!.orientation, now));
        doc.name = `${tplName(t)} – ${periodWords(doc.kind, r.period)}`;
        await saveSetting(`report.${c.Key}.${doc.id}`, doc);
        made.set(r.schedule.id, { ...(made.get(r.schedule.id) || r.schedule.made || {}), [c.Key]: r.period });
        out.push({ client: who, name, link: href("reporting", c.Key, "reports", doc.id), note });
      } catch (e) { out.push({ client: who, name, problem: e instanceof XeroError ? `: Xero couldn't be read (${e.message.replace(/\.+$/, "")})` : "couldn't be read from Xero or saved" }); }
    }
    for (const s of schedules) { const m = made.get(s.id); if (m) await saveSetting(SCHEDULE_PREFIX + s.id, { ...s, made: m }); }
    setBusy(""); setDone(out);
  };

  // ---- adding and changing schedules
  const blank = (): Schedule => ({ id: uid("sch"), name: "", template: "b:Monthly report, modern", kind: "month", clients: [], day: 5, on: true });
  const [form, setForm] = useState<Schedule | null>(null);
  const f = form;
  const saveForm = async () => {
    if (!f || !f.clients.length) return;
    const kind = tplKind(f.template) || f.kind;
    await saveSetting(SCHEDULE_PREFIX + f.id, { ...f, kind, name: f.name.trim() || tplName(f.template), day: Math.max(1, Math.min(20, Math.round(f.day) || 5)) });
    setForm(null);
  };
  const drop = async (s: Schedule) => { const row = data.settings.find((r) => r.Key === SCHEDULE_PREFIX + s.id); if (row) await remove("Settings", row); };

  return (
    <div className="card pad stack" style={{ gap: 10 }} aria-label="Scheduled reports">
      <div className="row-wrap" style={{ gap: 10, alignItems: "center", justifyContent: "space-between" }}>
        <strong>Scheduled reports</strong>
        {!f && <button type="button" className="btn small" onClick={() => setForm(blank())}>New schedule</button>}
      </div>
      <span className="muted" style={{ fontSize: 12 }}>On the day, the morning email lists the reports that are due, and the button here reads each client's latest figures from Xero and makes the drafts. Nothing is published or sent until you publish it.</span>

      {due.length > 0 && !busy && (
        <div className="alert amber" role="status">
          <strong>{due.length === 1 ? "1 report is" : `${due.length} reports are`} ready to make</strong>
          <span>{due.map((r) => `${nameOf(r.clientKey)} (${r.schedule.name})`).join(", ")}</span>
          <button type="button" className="btn primary small" onClick={() => void make(due)}>Make the drafts</button>
        </div>
      )}
      {busy && <span className="muted" role="status" aria-live="polite" style={{ fontSize: 13 }}>{busy}</span>}
      {done.length > 0 && !busy && (
        <ul className="stack" style={{ gap: 4, margin: 0, paddingLeft: 18, fontSize: 13 }} aria-label="Drafts made">
          {done.map((x, i) => <li key={i}>{x.link ? <><a href={x.link}>{x.client}: {x.name}</a> <span className="muted">draft made, ready to check{x.note ? `. ${x.note}.` : ""}</span></> : <span>{x.client} {x.problem}. <span className="muted">Nothing was made for it.</span></span>}</li>)}
        </ul>
      )}

      {schedules.length > 0 && (
        <table className="table" style={{ fontSize: 13 }}>
          <thead><tr><th scope="col">Schedule</th><th scope="col">Template</th><th scope="col">When</th><th scope="col">Clients</th><th scope="col">Next</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{schedules.map((s) => (
            <tr key={s.id}>
              <th scope="row" style={{ fontWeight: 600 }}>{s.name}{!s.on && <span className="chip" style={{ marginLeft: 6 }}>Off</span>}</th>
              <td>{tplName(s.template)}</td>
              <td>{whenWords(s)}</td>
              <td title={s.clients.map(nameOf).join(", ")}>{s.clients.length === 1 ? nameOf(s.clients[0]) : `${s.clients.length} clients`}</td>
              <td>{s.on ? fmtDate(nextDue(s, today, yearEnd)) : "—"}</td>
              <td className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                <button type="button" className="btn small" onClick={() => void saveSetting(SCHEDULE_PREFIX + s.id, { ...s, on: !s.on })}>{s.on ? "Pause" : "Resume"}</button>
                <button type="button" className="btn small" onClick={() => setForm(s)}>Change</button>
                <button type="button" className="btn small" aria-label={`Delete ${s.name}`} onClick={() => void drop(s)}>Delete</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}

      {f && (
        <div className="stack rb-schedform" style={{ gap: 10 }} role="group" aria-label="Schedule details">
          <div className="row-wrap" style={{ gap: 10 }}>
            <label className="stack" style={{ gap: 4, fontSize: 13, flex: "1 1 220px" }}>Template
              <select aria-label="Template" value={f.template} onChange={(e) => setForm({ ...f, template: e.target.value, kind: tplKind(e.target.value) || f.kind })}>
                <optgroup label="Built in">{TEMPLATES.map((t) => <option key={t.name} value={`b:${t.name}`}>{t.name}</option>)}</optgroup>
                {tpls.length > 0 && <optgroup label="Your practice's own">{tpls.map((t) => <option key={t.id} value={`c:${t.id}`}>{t.name}</option>)}</optgroup>}
              </select>
            </label>
            <label className="stack" style={{ gap: 4, fontSize: 13, flex: "1 1 200px" }}>Name
              <input aria-label="Schedule name" placeholder={tplName(f.template)} value={f.name} onChange={(e) => setForm({ ...f, name: e.target.value })} />
            </label>
            <label className="stack" style={{ gap: 4, fontSize: 13, flex: "0 0 150px" }}>Working days after the {KIND(tplKind(f.template) || f.kind)} ends
              <input aria-label="Working days after the period ends" type="number" min={1} max={20} value={f.day} onChange={(e) => setForm({ ...f, day: Number(e.target.value) })} />
            </label>
          </div>
          <fieldset className="stack" style={{ gap: 4, border: 0, padding: 0, margin: 0 }}>
            <legend style={{ fontSize: 13, marginBottom: 4 }}>Clients ({f.clients.length} chosen)</legend>
            <div className="rb-schedclients">
              {clients.map((c) => <label key={c.Key} className="row" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={f.clients.includes(c.Key)} onChange={(e) => setForm({ ...f, clients: e.target.checked ? [...f.clients, c.Key] : f.clients.filter((k) => k !== c.Key) })} />{c.Title}</label>)}
            </div>
          </fieldset>
          <span className="muted" style={{ fontSize: 12 }}>Quarters and years follow each client's year end. Bank holidays count as working days.</span>
          <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn small" onClick={() => setForm(null)}>Cancel</button>
            <button type="button" className="btn primary small" disabled={!f.clients.length} onClick={() => void saveForm()}>Save schedule</button>
          </div>
        </div>
      )}
    </div>
  );
}

const KIND = (k: SchedKind) => (k === "month" ? "month" : k === "quarter" ? "quarter" : "year");
