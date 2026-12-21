// Deadlines: everything due in the next 30, 60 or 90 days (and anything late), by month.
// Prints cleanly (or saves as PDF from the print dialog) and downloads as a CSV.
import { ReactNode, useMemo, useState } from "react";
import { monthName, monthWeeks, shiftMonth } from "../lib/monthGrid";
import { Job, Task, fmtDate, isOnHold, jobState, todayIso } from "../lib/domain";
import { addDays } from "../lib/planning";
import { ElementsLink, Icon, PlanTabs, href, useRoute } from "./bits";
import { jobsAtStage, readStageQuery } from "../lib/stageView";
import { BAND_LABEL, SCOPE_LABEL, START_KEY, jobsForBand, readBandQuery, readStartRules, readyOn, startRuleFor } from "../lib/jobBands";
import { TypeFilter, useRememberedTypes } from "./TypeFilter";
import { svcClass } from "../lib/serviceColour";
import { inFinalise, waitingForClient } from "../lib/waiting";
import { isStatutory } from "../lib/workGroups";
import { GROUP_NAME, workGroupOf } from "../lib/invoicing";
import { readSetting, useData, useIndex } from "./data";
import { taskAsJob, useEditor } from "./Editors";

type Range = "30" | "60" | "90" | "180" | "all";
type Kind = "all" | "statutory" | "other";
type Line = {
  key: string; kind: "job" | "task"; row: Job | Task; deadline: string; client: string; clientKey?: string; groupKey?: string; work: string; type: string;
  periodEnd?: string; stage?: string; planned?: string; records?: string; held: boolean; urgent: boolean; wait?: string; statutory: boolean;
  /** The first day the work can be done, when that is still to come (its period hasn't ended, or it's too early before the deadline). */
  notBefore?: string;
};

const monthLabel = (iso: string) => new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export function DeadlinesView() {
  const { data, user } = useData();
  const idx = useIndex();
  const { open } = useEditor();
  const today = todayIso();
  const [range, setRange] = useState<Range>("90");
  const [picked, setPicked] = useRememberedTypes("pp.deadlines.types");
  // statutory deadlines (filing dates the law sets) or everything else; remembered on this device
  const [kind, setKindState] = useState<Kind>(() => { try { const v = localStorage.getItem("pp.deadlines.kind"); return v === "statutory" || v === "other" ? v : "all"; } catch { return "all"; } });
  const setKind = (k: Kind) => { setKindState(k); try { localStorage.setItem("pp.deadlines.kind", k); } catch { /* this visit only */ } };
  const [tasks, setTasks] = useState(true);
  const [held, setHeld] = useState(false); // jobs on hold are hidden until asked for
  const [search, setSearch] = useState("");
  // a list by month, or a calendar of one month at a time (remembered on this device)
  const [layout, setLayoutState] = useState<"list" | "calendar">(() => { try { return localStorage.getItem("pp.deadlines.layout") === "calendar" ? "calendar" : "list"; } catch { return "list"; } });
  const setLayout = (v: "list" | "calendar") => { setLayoutState(v); try { localStorage.setItem("pp.deadlines.layout", v); } catch { /* this visit only */ } };
  const [month, setMonth] = useState(() => todayIso().slice(0, 7));
  const [day, setDay] = useState("");
  // one group's clients together (remembered on this device)
  const [group, setGroupState] = useState(() => { try { return localStorage.getItem("pp.deadlines.group") || ""; } catch { return ""; } });
  const setGroup = (g: string) => {
    setGroupState(g);
    try { localStorage.setItem("pp.deadlines.group", g); } catch { /* no storage */ }
  };
  const groups = [...data.groups].sort((a, b) => String(a.Title).localeCompare(String(b.Title)));
  const theGroup = groups.find((g) => g.Key === group);
  const inGroup = (clientKey?: string) => !!clientKey && (idx.groupsByMember.get(clientKey) || []).some((g) => g.Key === group);
  const members = theGroup ? data.clients.filter((c) => inGroup(c.Key as string)).sort((a, b) => String(a.Title).localeCompare(String(b.Title))) : [];

  // opened from a number on Home: just the jobs that number counted, worked out the same way
  const { query } = useRoute();
  const fromHome = useMemo(() => readBandQuery(query), [query]);
  const fromStage = useMemo(() => (fromHome ? undefined : readStageQuery(query)), [query, fromHome]);
  const homeKeys = useMemo(() => {
    if (fromStage) return new Set(jobsAtStage(fromStage, {
      jobs: idx.allOpenJobs, user: user || "", clientOf: (k) => idx.clientByKey.get(k), stagesFor: (k) => idx.stagesByService.get(k) || [], clientStages: data.clientStages,
    }).map((j) => String(j.Key)));
    if (!fromHome) return undefined;
    const rules = readStartRules(readSetting(data.settings, START_KEY));
    return new Set(jobsForBand(fromHome, {
      jobs: idx.allOpenJobs, user: user || "", today, clientOf: (k) => idx.clientByKey.get(k), stagesFor: (k) => idx.stagesByService.get(k) || [],
      clientStages: data.clientStages, ruleFor: (k) => startRuleFor(rules, k), groupOf: (k) => workGroupOf(k, data.services),
    }).map((j) => String(j.Key)));
  }, [fromHome, fromStage, idx, data.settings, data.clientStages, data.services, user, today]);

  const lines = useMemo(() => {
    const out: Line[] = [];
    const startRules = readStartRules(readSetting(data.settings, START_KEY));
    for (const j of idx.allOpenJobs) {
      if (!j.Deadline) continue;
      // work that can't be done yet: the period hasn't ended (CIS, VAT, accounts…) or it's too early before the deadline (payroll)
      const ready = readyOn(j, startRuleFor(startRules, j.ServiceKey || ""));
      const notBefore = ready && today < ready && j.Deadline >= today ? ready : undefined;
      out.push({
        notBefore,
        key: j.Key, kind: "job", row: j, deadline: j.Deadline, client: idx.clientByKey.get(j.ClientKey)?.Title || (j.ClientName as string) || "", clientKey: j.ClientKey,
        work: j.Title, type: j.ServiceKey || "", periodEnd: j.PeriodEnd, stage: j.StageName ? `${j.StageNo || 1}. ${j.StageName}` : j.StageNo ? `Stage ${j.StageNo}` : "",
        planned: j.PlannedDate, records: j.RecordsReceived ? `In ${fmtDate(j.RecordsReceived, { year: false })}` : "", held: isOnHold(j), urgent: j.Priority === "urgent",
        statutory: isStatutory(data.services.find((x) => x.Key === j.ServiceKey), j.ServiceKey),
        wait: waitingForClient(j, idx.stagesByService.get(j.ServiceKey || "") || []) ? `With the client${j.SpeakOn ? ` · speaking ${fmtDate(j.SpeakOn as string, { year: false })}` : ""}` : inFinalise(j) ? "Ready to finalise" : "",
      });
    }
    for (const t of idx.allOpenTasks) {
      if (!t.DueDate) continue;
      out.push({
        key: t.Key, kind: "task", row: t, deadline: t.DueDate, client: (t.ClientKey && idx.clientByKey.get(t.ClientKey)?.Title) || "", clientKey: t.ClientKey || undefined, groupKey: (t.GroupKey as string) || undefined,
        work: t.Title, type: "TASK", planned: t.PlannedDate, held: isOnHold(t), urgent: false, statutory: false,
      });
    }
    return out.sort((a, b) => a.deadline.localeCompare(b.deadline) || a.client.localeCompare(b.client));
  }, [idx, data.services, data.settings, today]);

  const types = [...new Set(lines.map((l) => l.type))]
    .map((k) => [k, k === "TASK" ? "Tasks" : idx.serviceName.get(k) || k] as const)
    .sort((a, b) => a[1].localeCompare(b[1]));
  // only count choices that are still on offer
  const chosen = picked.filter((k) => types.some(([t]) => t === k));
  const typeOptions = types.map(([key, name]) => ({ key, name, count: lines.filter((l) => l.type === key).length }));
  const until = range === "all" ? "9999-12-31" : addDays(today, Number(range));
  const matches = (l: Line) => (
    (!chosen.length || chosen.includes(l.type)) &&
    (kind === "all" || (kind === "statutory") === l.statutory) &&
    (tasks || l.kind !== "task") &&
    (held || !l.held) &&
    (!theGroup || inGroup(l.clientKey) || l.groupKey === group) &&
    (!search || `${l.client} ${l.work}`.toLowerCase().includes(search.toLowerCase())));
  const shown = homeKeys ? lines.filter((l) => l.kind === "job" && homeKeys.has(l.key)) : lines.filter((l) => l.deadline <= until && matches(l));
  // the calendar shows its month whatever the "due within" range says
  const forCalendar = homeKeys ? shown : lines.filter(matches);
  const late = shown.filter((l) => l.deadline < today);
  const dueToday = shown.filter((l) => l.deadline === today);
  const months = new Map<string, Line[]>();
  for (const l of shown.filter((x) => x.deadline > today)) {
    const k = l.deadline.slice(0, 7);
    if (!months.has(k)) months.set(k, []);
    months.get(k)!.push(l);
  }
  const inRange = lines.filter((l) => l.deadline <= until);
  const kindCount = { all: inRange.length, statutory: inRange.filter((l) => l.statutory).length, other: inRange.filter((l) => !l.statutory).length };
  const rangeText = range === "all" ? "all deadlines" : `the next ${range} days`;
  const typeText = (kind === "statutory" ? " · Statutory deadlines only" : kind === "other" ? " · Other deadlines only" : "") + (theGroup ? ` · ${theGroup.Title}` : "") + (chosen.length ? ` · ${chosen.map((k) => types.find(([t]) => t === k)?.[1]).join(", ")}` : "");

  const downloadCsv = () => {
    const head = ["Deadline", "Client", "Work", "Type of work", "Period end", "Stage", "Planned", "Records", "Kind", "Status"];
    const rows = shown.map((l) => [
      l.deadline, l.client, l.work, l.type === "TASK" ? "Task" : idx.serviceName.get(l.type) || l.type, l.periodEnd || "", l.stage || "",
      l.planned || "", l.records || "", l.statutory ? "Statutory" : "Deadline", status(l, today).map((s) => s.text).join("; "),
    ]);
    const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `Deadlines ${today}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  /** Statutory deadlines first, then the other deadlines; soonest first within each. */
  const row = (l: Line) => (
    <tr key={l.key} className={`clickable${l.notBefore ? " dl-notready" : ""}`} onClick={() => open(l.kind === "job" ? { kind: "job", key: l.key } : { kind: "task", key: l.key })}>
      <td className="c-date mono" style={{ whiteSpace: "nowrap" }}>{fmtDate(l.deadline, { weekday: true, year: l.deadline.slice(0, 4) !== today.slice(0, 4) })}</td>
      <td className="c-client cell-title">
        {l.client || "—"}
        {l.kind === "job" && <div><ElementsLink client={idx.clientByKey.get((l.row as Job).ClientKey)} /></div>}
      </td>
      <td className="c-work">
        <span className={`svc-dot ${svcClass(l.type)}`} aria-hidden="true" style={{ marginRight: 7, verticalAlign: "-1px" }} />{l.work}
        {l.periodEnd && <div className="cell-sub">Period to {fmtDate(l.periodEnd)}</div>}
      </td>
      <td className="c-stage">{l.stage || "—"}</td>
      <td className="c-planned">{l.planned ? <>Planned {fmtDate(l.planned, { weekday: true, year: false })}</> : <span className="muted">Not planned</span>}</td>
      <td className="c-records">{l.records || (l.kind === "task" ? "—" : <span className="muted">Not in</span>)}</td>
      <td className="c-status"><span className="row-wrap" style={{ gap: 4 }}>{status(l, today).map((s) => <span key={s.text} className={`chip ${s.tone}`}>{s.text}</span>)}</span></td>
    </tr>
  );
  const table = (list: Line[]) => {
    const sorted = (xs: Line[]) => [...xs].sort((a, b) => a.deadline.localeCompare(b.deadline) || a.client.localeCompare(b.client));
    const stat = sorted(list.filter((l) => l.statutory)), other = sorted(list.filter((l) => !l.statutory));
    const block = (name: string, tone: string, xs: Line[]) => xs.length > 0 && (
      <tbody key={name}>
        <tr className="date-row"><th scope="colgroup" colSpan={7}><span className={`chip ${tone}`}>{name}</span><span className="muted"> · {xs.length}</span></th></tr>
        {xs.map(row)}
      </tbody>
    );
    return (
      <table className="grid deadlines">
        <thead>
          <tr>
            <th scope="col">Deadline</th><th scope="col">Client</th><th scope="col">Work</th><th scope="col">Stage</th>
            <th scope="col">Planned</th><th scope="col">Records</th><th scope="col">Status</th>
          </tr>
        </thead>
        {block("Statutory deadlines", "blue", stat)}
        {block("Other deadlines", "", other)}
      </table>
    );
  };

  return (
    <div className="page">
      <PlanTabs current="deadlines" />
      <div className="print-only print-head">
        <strong>Deadlines: {rangeText}{typeText}</strong>
        <span>Printed {fmtDate(today, { weekday: true })}{user ? ` by ${user}` : ""} · {shown.length} items</span>
      </div>
      {fromStage && (
        <div className="dl-from-home" role="status">
          <span>
            <strong>{shown.length} job{shown.length === 1 ? "" : "s"} at stage {fromStage.stage}{(() => { const t = (idx.stagesByService.get(fromStage.type) || []).find((x) => Number(x.StageNo) === fromStage.stage)?.Title; return t ? `, ${t}` : ""; })()}</strong>
            {" · "}{idx.serviceName.get(fromStage.type) || fromStage.type}
            {" · "}{SCOPE_LABEL[fromStage.scope].toLowerCase()}
            <span className="muted"> · as counted on Home{homeKeys && homeKeys.size > shown.length ? ` · ${homeKeys.size - shown.length} more with no deadline, not listed here` : ""}</span>
          </span>
          <span className="row-wrap" style={{ gap: 8 }}>
            <a className="btn small" href="#/home/overview"><Icon name="left" size={14} /> Back to Home</a>
            <a className="btn small" href="#/plan/deadlines">Show all deadlines</a>
          </span>
        </div>
      )}
      {fromHome && (
        <div className="dl-from-home" role="status">
          <span>
            <strong>{shown.length} job{shown.length === 1 ? "" : "s"}: {BAND_LABEL[fromHome.band].toLowerCase()}</strong>
            {" · "}{fromHome.type ? idx.serviceName.get(fromHome.type) || fromHome.type : fromHome.group ? GROUP_NAME[fromHome.group].toLowerCase() : "all work"}
            {" · "}{SCOPE_LABEL[fromHome.scope].toLowerCase()}
            {fromHome.band !== "overdue" && fromHome.band !== "hold" ? ` · next ${fromHome.days} days` : ""}
            <span className="muted"> · as counted on Home</span>
          </span>
          <span className="row-wrap" style={{ gap: 8 }}>
            <a className="btn small" href="#/home/overview"><Icon name="left" size={14} /> Back to Home</a>
            <a className="btn small" href="#/plan/deadlines">Show all deadlines</a>
          </span>
        </div>
      )}
      <div className={`row-wrap no-print${(fromHome || fromStage) ? " dl-filters-off" : ""}`}>
        <div className="seg" role="group" aria-label="Show as">
          <button type="button" aria-pressed={layout === "list"} onClick={() => setLayout("list")}><Icon name="list" size={15} /> List</button>
          <button type="button" aria-pressed={layout === "calendar"} onClick={() => setLayout("calendar")}><Icon name="calendar" size={15} /> Calendar</button>
        </div>
        {layout === "list" && <div className="seg" role="group" aria-label="Due within">
          {(["30", "60", "90", "180", "all"] as Range[]).map((r) => (
            <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)} aria-label={r === "all" ? "All" : `${r} days`}>
              {r === "all" ? "All" : <>{r}<span className="hide-phone">&nbsp;days</span><span className="only-phone">d</span></>}
            </button>
          ))}
        </div>}
        <div className="seg" role="group" aria-label="Kind of deadline">
          {([["all", "All"], ["statutory", "Statutory"], ["other", "Other"]] as [Kind, string][]).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} title={k === "statutory" ? "Filing and payment dates set by law or HMRC / Companies House" : k === "other" ? "Everything else: internal targets, client-agreed dates and tasks" : "Every deadline"}>{l} <span className="muted">{kindCount[k]}</span></button>
          ))}
        </div>
        <div className="deadline-types">
          <TypeFilter options={typeOptions} selected={picked} onChange={setPicked} />
        </div>
        <label>
          <span className="sr-only">Group</span>
          <select className="input" value={theGroup ? group : ""} onChange={(e) => setGroup(e.target.value)} style={{ width: "auto", maxWidth: 260 }}>
            <option value="">Any group</option>
            {groups.map((g) => <option key={g.Key as string} value={g.Key as string}>{g.Title as string}</option>)}
          </select>
        </label>
        <label className="search" style={{ flex: "1 1 200px" }}>
          <Icon name="search" />
          <span className="sr-only">Search deadlines</span>
          <input type="search" placeholder="Client or work" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label className="row-wrap" style={{ gap: 6, fontSize: 15 }}>
          <input type="checkbox" checked={tasks} onChange={(e) => setTasks(e.target.checked)} style={{ width: 18, height: 18 }} /> Tasks
        </label>
        <label className="row-wrap" style={{ gap: 6, fontSize: 15 }}>
          <input type="checkbox" checked={held} onChange={(e) => setHeld(e.target.checked)} style={{ width: 18, height: 18 }} /> On hold
        </label>
        <div className="row-wrap" style={{ marginLeft: "auto" }}>
          <button type="button" className="btn" onClick={downloadCsv}><Icon name="download" />CSV</button>
          <button type="button" className="btn primary" onClick={() => window.print()}><Icon name="print" />Print or PDF</button>
        </div>
      </div>
      {!(fromHome || fromStage) && <p className="muted no-print" style={{ margin: 0, fontSize: 13 }}>
        {shown.length} item{shown.length === 1 ? "" : "s"} due in {rangeText}{typeText}{late.length ? `, including ${late.length} late` : ""}{shown.some((l) => l.notBefore) ? `. ${shown.filter((l) => l.notBefore).length} can't be started yet (greyed)` : ""}.
        To save a PDF, choose Print or PDF and pick "Save as PDF".
      </p>}

      {theGroup && (
        <section className="card pad stack group-strip" aria-label={`${theGroup.Title} group`} style={{ gap: 8 }}>
          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <h2 className="sec-h">{theGroup.Title as string}</h2>
            <button type="button" className="linkbtn no-print" onClick={() => setGroup("")}>Show every client</button>
          </div>
          <div className="row-wrap" style={{ gap: 8 }}>
            {members.map((c) => {
              const n = shown.filter((l) => l.clientKey === c.Key).length;
              return <a key={c.Key as string} className={`chip${n ? " blue" : ""}`} href={href("clients", c.Key as string)}>{c.Title as string}{` · ${n}`}</a>;
            })}
            {!members.length && <span className="muted">No clients in this group yet.</span>}
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            {members.length} client{members.length === 1 ? "" : "s"} in the group. The number on each is how many deadlines it has in {rangeText}.
          </p>
        </section>
      )}
      {layout === "calendar" && !(fromHome || fromStage) && (
        <DeadlineCalendar lines={forCalendar} month={month} setMonth={setMonth} day={day} setDay={setDay} today={today}
          openLine={(l) => open(l.kind === "job" ? { kind: "job", key: l.key } : { kind: "task", key: l.key })} dayTable={table} />
      )}
      {(layout === "list" || (fromHome || fromStage)) && <>
      {dueToday.length > 0 ? (
        <section className="card deadline-group deadline-today" aria-labelledby="dl-today">
          <div className="card-head">
            <h2 id="dl-today">Due today: action needed</h2>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{dueToday.length} due{dueToday.filter((l) => l.statutory).length ? `, ${dueToday.filter((l) => l.statutory).length} statutory` : ""}</span>
          </div>
          <div className="table-wrap">{table(dueToday)}</div>
        </section>
      ) : !(fromHome || fromStage) && (
        <p className="muted no-print" style={{ margin: 0, fontSize: 13 }}>Nothing is due today.</p>
      )}
      {late.length > 0 && (
        <section className="card deadline-group" aria-labelledby="dl-late">
          <div className="card-head"><h2 id="dl-late" style={{ color: "var(--red-ink)" }}>Late</h2><span className="muted" style={{ fontSize: 13 }}>{late.length}</span></div>
          <div className="table-wrap">{table(late)}</div>
        </section>
      )}
      {[...months.entries()].map(([k, list]) => (
        <section key={k} className="card deadline-group" aria-labelledby={`dl-${k}`}>
          <div className="card-head"><h2 id={`dl-${k}`}>{monthLabel(`${k}-01`)}</h2><span className="muted" style={{ fontSize: 13 }}>{list.length}</span></div>
          <div className="table-wrap">{table(list)}</div>
        </section>
      ))}
      </>}
      {!shown.length && (layout === "list" || (fromHome || fromStage)) && <div className="card empty">{(fromHome || fromStage) ? "None of these jobs now. They may have been finished or moved since Home was opened." : <>Nothing due in {rangeText}{theGroup ? ` for ${theGroup.Title}` : ""}.</>}</div>}
    </div>
  );
}

function status(l: Line, today: string): { text: string; tone: string }[] {
  const out: { text: string; tone: string }[] = [];
  if (l.notBefore) out.push({ text: `Can't start until ${fmtDate(l.notBefore, { year: false })}`, tone: "notready" });
  if (l.held) out.push({ text: "On hold", tone: "hold" });
  if (l.wait) out.push({ text: l.wait, tone: "wait" });
  if (l.urgent) out.push({ text: "Urgent", tone: "red" });
  const st = jobState(l.kind === "task" ? taskAsJob(l.row as Task) : (l.row as Job), today);
  if (st.state === "overdue") out.push({ text: `${-st.days!}d late`, tone: "red" });
  else if (st.state === "tight") out.push({ text: `Tight · ${st.days}d`, tone: "amber" });
  else if (st.days !== undefined) out.push({ text: `${st.days}d`, tone: "" });
  return out;
}

/** One month of deadlines as a calendar: up to three on each day, and the whole day's list when you pick it. */
function DeadlineCalendar({ lines, month, setMonth, day, setDay, today, openLine, dayTable }: {
  lines: Line[]; month: string; setMonth: (m: string) => void; day: string; setDay: (d: string) => void; today: string;
  openLine: (l: Line) => void; dayTable: (list: Line[]) => ReactNode;
}) {
  const byDay = new Map<string, Line[]>();
  for (const l of lines) { if (!byDay.has(l.deadline)) byDay.set(l.deadline, []); byDay.get(l.deadline)!.push(l); }
  const weeks = monthWeeks(month);
  const inMonth = lines.filter((l) => l.deadline.startsWith(month));
  const picked = day ? byDay.get(day) || [] : [];
  const go = (m: string) => { setMonth(m); setDay(""); };
  return (
    <section className="card dl-cal" aria-label={`Deadlines in ${monthName(month)}`}>
      <div className="card-head dl-cal-head">
        <button type="button" className="btn icon-btn" aria-label="Previous month" onClick={() => go(shiftMonth(month, -1))}><Icon name="left" size={16} /></button>
        <h2>{monthName(month)}</h2>
        <button type="button" className="btn icon-btn" aria-label="Next month" onClick={() => go(shiftMonth(month, 1))}><Icon name="right" size={16} /></button>
        {month !== today.slice(0, 7) && <button type="button" className="btn small" onClick={() => go(today.slice(0, 7))}>This month</button>}
        <span className="muted" style={{ marginLeft: "auto", fontSize: 13 }}>{inMonth.length} deadline{inMonth.length === 1 ? "" : "s"}{inMonth.some((l) => l.statutory) ? `, ${inMonth.filter((l) => l.statutory).length} statutory` : ""}</span>
      </div>
      <div className="table-wrap">
        <table className="dl-cal-grid">
          <thead><tr>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <th key={d} scope="col">{d}</th>)}</tr></thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w[0]}>
                {w.map((d) => {
                  const items = [...(byDay.get(d) || [])].sort((a, b) => Number(b.statutory) - Number(a.statutory) || a.client.localeCompare(b.client));
                  const out = !d.startsWith(month);
                  return (
                    <td key={d} className={`${out ? "dl-out" : ""}${d === today ? " dl-today" : ""}${d === day ? " dl-picked" : ""}${d < today && items.length ? " dl-late" : ""}`}>
                      <button type="button" className="dl-day" aria-pressed={d === day} disabled={!items.length}
                        aria-label={`${fmtDate(d, { weekday: true })}: ${items.length ? `${items.length} deadline${items.length === 1 ? "" : "s"}` : "nothing due"}`}
                        onClick={() => setDay(d === day ? "" : d)}>{Number(d.slice(8))}</button>
                      {items.slice(0, 3).map((l) => (
                        <button key={l.key} type="button" className={`dl-item${l.statutory ? " stat" : ""}${l.held ? " held" : ""}`} title={`${l.client}: ${l.work}`} onClick={() => openLine(l)}>
                          <span className={`svc-dot ${svcClass(l.type)}`} aria-hidden="true" />{l.client || l.work}
                        </button>
                      ))}
                      {items.length > 3 && <button type="button" className="dl-more" onClick={() => setDay(d)}>+{items.length - 3} more</button>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {day && picked.length > 0 && (
        <div className="dl-cal-day">
          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>{fmtDate(day, { weekday: true })} · {picked.length}</h3>
            <button type="button" className="linkbtn" onClick={() => setDay("")}>Close</button>
          </div>
          <div className="table-wrap">{dayTable(picked)}</div>
        </div>
      )}
    </section>
  );
}
