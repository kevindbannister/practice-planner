// Payroll calendar: for each client, the tax year's twelve monthly pay periods and pay dates. Choose how they're usually paid (last Friday,
// last working day, or a set date) and the year fills in; then change any single date (December is usually brought forward for
// Christmas). The planner's payroll jobs follow the calendar: open jobs can be brought into line, and the next job made when one is
// completed takes its dates from here. See lib/payrollCalendar.ts.
import { useMemo, useState } from "react";
import { Client, fmtDate, isOpen, todayIso } from "../lib/domain";
import {
  CalRow, Calendars, PAYROLL_SERVICE, PRESET_LABEL, PayPreset, YearCal, applyPreset, buildYear, calKey, calProblems, changedRows, jobChanges, notWorking, payDateFor, readCalendars,
} from "../lib/payrollCalendar";
import { href } from "./bits";
import { readSetting, useData } from "./data";

const startYearOf = (today: string) => { const y = Number(today.slice(0, 4)); return today >= `${y}-04-06` ? y : y - 1; };
const yearLabel = (y: number) => `${y}/${String(y + 1).slice(2)}`;
const monthName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });

export function PayrollCalendarPage({ clientKey }: { clientKey?: string }) {
  return clientKey ? <CalendarEditor clientKey={clientKey} /> : <CalendarList />;
}

/* ---------- the list of payroll clients ---------- */

function CalendarList() {
  const { data } = useData();
  const today = todayIso();
  const year = String(startYearOf(today));
  const [adding, setAdding] = useState("");
  const keys = useMemo(() => {
    const s = new Set<string>();
    for (const cs of data.clientServices) if (cs.ServiceKey === PAYROLL_SERVICE && cs.Off !== true && cs.Off !== "true") s.add(String(cs.ClientKey));
    for (const j of data.jobs) if (j.ServiceKey === PAYROLL_SERVICE && isOpen(j)) s.add(String(j.ClientKey));
    return [...s];
  }, [data.clientServices, data.jobs]);
  const byKey = new Map((data.clients as Client[]).map((c) => [String(c.Key), c]));
  const rows = keys.map((k) => byKey.get(k)).filter(Boolean).map((c) => {
    const cals = readCalendars(readSetting(data.settings, calKey(String(c!.Key))));
    const y = cals[year];
    const next = y?.rows.map((r) => r.pay).filter((p) => p >= today).sort()[0];
    const stale = jobChanges(cals, data.jobs.filter((j) => j.ClientKey === c!.Key && isOpen(j))).length;
    return { c: c as Client, y, next, stale };
  }).sort((a, b) => String(a.c.Title).localeCompare(String(b.c.Title)));
  const others = (data.clients as Client[]).filter((c) => !keys.includes(String(c.Key)) && String(c.Status) !== "Archived").sort((a, b) => String(a.Title).localeCompare(String(b.Title)));
  return (
    <div className="page pc-page">
      <p style={{ margin: 0 }}><a className="linkbtn" href={href("payroll")}>← Payroll</a></p>
      <div className="page-head"><div>
        <h1>Payroll calendars</h1>
        <p className="muted tip" style={{ margin: "4px 0 0" }}>The pay periods and pay dates for each client's tax year. The planner's payroll jobs follow them, so a job is due on the day the client is paid.</p>
      </div></div>
      <section className="card pad stack" aria-label="Clients with payroll">
        <div className="table-wrap"><table className="grid">
          <thead><tr><th scope="col">Client</th><th scope="col">{yearLabel(+year)} calendar</th><th scope="col">Next pay date</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>
            {rows.map(({ c, y, next, stale }) => (
              <tr key={String(c.Key)}>
                <td><a className="cell-title" href={`#/payroll/calendar/${encodeURIComponent(String(c.Key))}`}>{c.Title}</a></td>
                <td>{y ? <>{PRESET_LABEL[y.preset.kind]}{y.preset.kind === "date" ? ` (${y.preset.day})` : ""}{changedRows(+year, y).some(Boolean) && <span className="chip blue" style={{ marginLeft: 6 }}>Some dates changed</span>}{stale > 0 && <span className="chip amber" style={{ marginLeft: 6 }}>{stale} job{stale === 1 ? "" : "s"} to update</span>}</> : <span className="chip amber">Not set up</span>}</td>
                <td className="mono">{next ? fmtDate(next, { weekday: true }) : <span className="muted">—</span>}</td>
                <td><a className="btn small" href={`#/payroll/calendar/${encodeURIComponent(String(c.Key))}`}>{y ? "Open" : "Set up"}</a></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4} className="muted">No client has payroll yet. Choose one below to set up a calendar.</td></tr>}
          </tbody>
        </table></div>
        <label className="row-wrap" style={{ gap: 8, fontSize: 14 }}>Set up another client
          <select className="input" style={{ width: "auto", maxWidth: 320 }} value={adding} onChange={(e) => { setAdding(e.target.value); if (e.target.value) window.location.hash = `#/payroll/calendar/${encodeURIComponent(e.target.value)}`; }}>
            <option value="">Choose a client…</option>
            {others.map((c) => <option key={String(c.Key)} value={String(c.Key)}>{c.Title}</option>)}
          </select>
        </label>
      </section>
    </div>
  );
}

/* ---------- one client's calendar ---------- */

function CalendarEditor({ clientKey }: { clientKey: string }) {
  const { data, update, saveSetting } = useData();
  const today = todayIso();
  const client = (data.clients as Client[]).find((c) => c.Key === clientKey);
  const saved = useMemo(() => readCalendars(readSetting(data.settings, calKey(clientKey))), [data.settings, clientKey]);
  const [year, setYear] = useState(startYearOf(today));
  const cur: YearCal | undefined = saved[String(year)];
  const [preset, setPreset] = useState<PayPreset>(cur?.preset || { kind: "last-working" });
  const [rows, setRows] = useState<CalRow[]>(cur?.rows || buildYear(year, cur?.preset || { kind: "last-working" }));
  const [keep, setKeep] = useState(true);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const draft: YearCal = { preset, rows };
  const changed = changedRows(year, draft);
  const dirty = !cur || JSON.stringify({ preset, rows }) !== JSON.stringify({ preset: cur.preset, rows: cur.rows });
  const problems = calProblems(draft);
  const openJobs = data.jobs.filter((j) => j.ClientKey === clientKey && j.ServiceKey === PAYROLL_SERVICE && isOpen(j));
  const withDraft: Calendars = { ...saved, [String(year)]: draft };
  const pending = jobChanges(withDraft, openJobs);
  const jobOf = (r: CalRow) => openJobs.find((j) => String(j.PeriodEnd || "").slice(0, 10) >= r.from && String(j.PeriodEnd || "").slice(0, 10) <= r.to);

  const pickYear = (y: number) => { const c = saved[String(y)]; setYear(y); setPreset(c?.preset || { kind: "last-working" }); setRows(c?.rows || buildYear(y, c?.preset || { kind: "last-working" })); setMsg(""); };
  const fill = () => { setRows(applyPreset(year, preset, cur || { preset: { kind: "last-working" }, rows }, keep && !!cur)); setMsg(""); };
  const setRow = (i: number, patch: Partial<CalRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const resetRow = (i: number) => setRows(rows.map((r, j) => (j === i ? buildYear(year, preset)[i] : r)));

  const save = async (withJobs: boolean) => {
    setBusy(true); setMsg("");
    try {
      await saveSetting(calKey(clientKey), { ...Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, { preset: v.preset, rows: v.rows, updated: v.updated }])), [String(year)]: { preset, rows, updated: new Date().toISOString() } });
      if (withJobs) for (const c of pending) await update("Jobs", c.job, c.patch);
      setMsg(withJobs ? `Saved, and ${pending.length} open job${pending.length === 1 ? "" : "s"} updated.` : "Saved.");
    } catch {
      setMsg("Couldn't save the calendar. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!client) return <div className="page"><div className="card empty">That client isn't here. <a href={href("payroll", "calendar")}>Back to payroll calendars</a></div></div>;
  return (
    <div className="page pc-page">
      <p style={{ margin: 0 }}><a className="linkbtn" href={href("payroll", "calendar")}>← Payroll calendars</a></p>
      <div className="page-head"><div>
        <h1>{client.Title}: payroll calendar</h1>
        <p className="muted tip" style={{ margin: "4px 0 0" }}>Choose how they're usually paid and the year fills in. Then change any date that's different, such as December for Christmas.</p>
      </div></div>

      <section className="card pad stack pc-setup" aria-label="How they are paid">
        <div className="row-wrap" style={{ gap: 12, alignItems: "flex-end" }}>
          <label className="field">Tax year
            <select className="input" value={year} onChange={(e) => pickYear(Number(e.target.value))}>
              {[startYearOf(today) - 1, startYearOf(today), startYearOf(today) + 1].map((y) => <option key={y} value={y}>{yearLabel(y)}{saved[String(y)] ? "" : " (not set up)"}</option>)}
            </select>
          </label>
          <label className="field">How are they usually paid?
            <select className="input" value={preset.kind} onChange={(e) => setPreset(e.target.value === "date" ? { kind: "date", day: preset.day || 25, move: preset.move || "before" } : { kind: e.target.value as PayPreset["kind"] })}>
              {(Object.keys(PRESET_LABEL) as PayPreset["kind"][]).map((k) => <option key={k} value={k}>{PRESET_LABEL[k]}</option>)}
            </select>
          </label>
          {preset.kind === "date" && (
            <>
              <label className="field" style={{ width: 90 }}>Day
                <input className="input" type="number" min={1} max={31} value={preset.day || 25} onChange={(e) => setPreset({ ...preset, day: Math.min(31, Math.max(1, Number(e.target.value) || 25)) })} />
              </label>
              <label className="field">If it isn't a working day
                <select className="input" value={preset.move || "before"} onChange={(e) => setPreset({ ...preset, move: e.target.value as "before" | "after" })}>
                  <option value="before">Pay on the working day before</option>
                  <option value="after">Pay on the working day after</option>
                </select>
              </label>
            </>
          )}
          <button type="button" className="btn primary" onClick={fill}>Fill the year</button>
        </div>
        {cur && <label className="row-wrap" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep the dates I've changed by hand</label>}
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Weekends and England and Wales bank holidays are skipped. Example: {PRESET_LABEL[preset.kind].toLowerCase()} in December {year} is {fmtDate(payDateFor(preset, year, 12), { weekday: true })}.</p>
      </section>

      <section className="card pad stack" aria-label={`Pay periods ${yearLabel(year)}`}>
        <h2 className="sec-h">Pay periods and pay dates, {yearLabel(year)}</h2>
        <div className="table-wrap"><table className="grid pc-table">
          <thead><tr><th scope="col">Month</th><th scope="col">Pay period from</th><th scope="col">to</th><th scope="col">Pay date</th><th scope="col">Planner job</th><th scope="col"><span className="sr-only">Reset</span></th></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const bad = r.pay ? notWorking(r.pay) : "";
              const job = jobOf(r);
              const differs = job && (String(job.PeriodEnd || "").slice(0, 10) !== r.to || String(job.Deadline || "").slice(0, 10) !== r.pay);
              return (
                <tr key={i} className={`${changed[i] ? "pc-changed" : ""}${r.to < today ? " pc-past" : ""}`}>
                  <th scope="row">{monthName(r.from)}{changed[i] && <span className="chip blue" style={{ marginLeft: 6 }}>Changed</span>}</th>
                  <td><input className="input" type="date" aria-label={`${monthName(r.from)}: period from`} value={r.from} onChange={(e) => e.target.value && setRow(i, { from: e.target.value })} /></td>
                  <td><input className="input" type="date" aria-label={`${monthName(r.from)}: period to`} value={r.to} onChange={(e) => e.target.value && setRow(i, { to: e.target.value })} /></td>
                  <td>
                    <span className="row-wrap" style={{ gap: 6, flexWrap: "nowrap" }}>
                      <input className="input" type="date" aria-label={`${monthName(r.from)}: pay date`} value={r.pay} onChange={(e) => e.target.value && setRow(i, { pay: e.target.value })} />
                      <span className="mono pc-day">{r.pay ? weekday(r.pay) : ""}</span>
                    </span>
                    {bad && <span className="chip amber" style={{ marginTop: 4 }}>{bad}</span>}
                  </td>
                  <td>{job ? (differs ? <span className="chip amber" title={`The job says due ${fmtDate(String(job.Deadline))}`}>Job due {fmtDate(String(job.Deadline), { year: false })}: will change</span> : <span className="chip green">Job matches</span>) : <span className="muted">No job yet</span>}</td>
                  <td>{changed[i] && <button type="button" className="linkbtn" onClick={() => resetRow(i)}>Reset</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Most employers bring December forward for Christmas: change the December pay date here and the job follows. The planner creates each month's payroll job when the one before is completed, using these dates.</p>
        {problems.map((p) => <p key={p} className="warn" style={{ margin: 0 }}>{p}</p>)}
        <div className="row-wrap" style={{ gap: 8 }}>
          <button type="button" className="btn primary" disabled={busy || !dirty || problems.length > 0} onClick={() => void save(false)}>Save the calendar</button>
          {pending.length > 0 && <button type="button" className="btn" disabled={busy || problems.length > 0} onClick={() => void save(true)} title="Saves, then moves each open payroll job to its month's dates">Save and update {pending.length} open job{pending.length === 1 ? "" : "s"}</button>}
          <span role="status" className="muted">{msg || (dirty ? "Not saved yet." : "")}</span>
        </div>
      </section>
    </div>
  );
}
