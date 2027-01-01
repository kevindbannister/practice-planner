// The morning digest: for one person, what is overdue or due soon among their clients' work, and for managers and partners the
// AML positions that need attention. Built by the server each morning (api/digest) from the same lists the planner uses.
import { asStatus, position } from "../lib/amlAssessment";
import { storeFrom } from "../lib/amlPack";
import { screeningPolicy } from "../lib/amlPolicy";
import { screening } from "../lib/amlScreening";
import { isOpen } from "../lib/domain";
import { readOnboardingSettings } from "../lib/onboarding";
import { Row } from "../lib/schema";
import { dueReports, endMonthOf, periodName, readSchedules } from "../lib/reportSchedule";

const str = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
const same = (a: unknown, b: unknown) => str(a).trim().toLowerCase() === str(b).trim().toLowerCase() && str(a).trim() !== "";
const fmt = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "");
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export type DigestPerson = { name: string; role: string; email: string; everything?: boolean };
export type DigestData = { clients: Row[]; jobs: Row[]; assessments: Row[]; onboardings: Row[]; settings: Row[]; records: Row[]; tasks?: Row[]; services?: Row[] };
export type Tone = "late" | "soon" | "later" | "note";
/** One line of the email: who it's for, what it is, and a chip (late, due soon, a date). Kept as text: never markup. */
export type DigestRow = { client: string; what: string; chip: string; tone: Tone; clientKey?: string };
export type DigestSection = { key: string; title: string; items: string[]; rows: DigestRow[]; more: number };
export type Digest = {
  to: string; name: string; subject: string; date: string; sections: DigestSection[];
  /** what needs doing: overdue, due within 7 days, open tasks and alerts (not the "coming up" list) */
  count: number;
  stats: { overdue: number; week: number; month: number; tasks: number };
};
const day = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "");
const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const CAP = 15;
const section = (key: string, title: string, rows: DigestRow[], cap = CAP): DigestSection => ({
  key, title, rows: rows.slice(0, cap), more: Math.max(0, rows.length - cap),
  items: rows.slice(0, cap).map((r) => (r.client ? `${r.client}: ${r.what}${r.chip ? ` (${r.chip})` : ""}` : `${r.what}${r.chip ? ` (${r.chip})` : ""}`)).concat(rows.length > cap ? [`and ${rows.length - cap} more`] : []),
});
const note = (line: string): DigestRow => { const i = line.indexOf(": "); return i > 0 ? { client: line.slice(0, i), what: line.slice(i + 2), chip: "", tone: "note" } : { client: "", what: line, chip: "", tone: "note" }; };

/** One person's digest. `everything` (no staff list set up) gives the whole practice. Managers and partners also get AML. */
export function digestFor(p: DigestPerson, d: DigestData, today: string): Digest {
  const active = d.clients.filter((c) => !c.CeasedOn);
  const mine = p.everything ? active : active.filter((c) => same(c.Manager, p.name) || same(c.Partner, p.name));
  const keys = new Set(mine.map((c) => str(c.Key)));
  const nameOf = (k: unknown) => str(d.clients.find((c) => c.Key === k)?.Title || k);
  const week = addDays(today, 7);
  const open = d.jobs.filter((j) => keys.has(str(j.ClientKey)) && isOpen(j as { Status?: string }) && str(j.Status) !== "On hold" && str(j.Deadline));
  const overdue = open.filter((j) => str(j.Deadline) < today).sort((a, b) => str(a.Deadline).localeCompare(str(b.Deadline)));
  const soon = open.filter((j) => str(j.Deadline) >= today && str(j.Deadline) <= week).sort((a, b) => str(a.Deadline).localeCompare(str(b.Deadline)));
  const month = addDays(today, 30);
  const later = open.filter((j) => str(j.Deadline) > week && str(j.Deadline) <= month).sort((a, b) => str(a.Deadline).localeCompare(str(b.Deadline)));
  const sections: DigestSection[] = [];
  const service = (j: Row) => str((d.services || []).find((x) => x.Key === j.ServiceKey)?.Title || j.Title);
  const period = (j: Row) => (str(j.PeriodEnd) ? ` · period to ${fmt(str(j.PeriodEnd))}` : "");
  const jobRow = (j: Row): DigestRow => {
    const dl = str(j.Deadline), n = daysBetween(today, dl);
    const chip = n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : n === 0 ? "due today" : n === 1 ? "due tomorrow" : `due ${day(dl)}`;
    return { client: nameOf(j.ClientKey), clientKey: str(j.ClientKey), what: `${service(j)}${period(j)}${str(j.StageName) ? ` · ${str(j.StageName)}` : ""}`, chip, tone: n < 0 ? "late" : n <= 7 ? "soon" : "later" };
  };
  if (overdue.length) sections.push(section("overdue", `Overdue (${overdue.length})`, overdue.map(jobRow)));
  if (soon.length) sections.push(section("week", `Due in the next 7 days (${soon.length})`, soon.map(jobRow)));
  // tasks that are this person's (theirs, or shared with them) and late or due within the week
  const people = (t: Row) => str(t.People).split(/;\s*/).map((x) => x.trim()).filter(Boolean);
  const myTasks = (d.tasks || []).filter((t) => !["Done", "Complete", "Cancelled"].includes(str(t.Status)) && (p.everything || same(t.AssignedUser, p.name) || people(t).some((x) => same(x, p.name))))
    .filter((t) => str(t.DueDate) && str(t.DueDate) <= week).sort((a, b) => str(a.DueDate).localeCompare(str(b.DueDate)));
  const taskRow = (t: Row): DigestRow => {
    const due = str(t.DueDate).slice(0, 10), n = daysBetween(today, due);
    return { client: t.ClientKey ? nameOf(t.ClientKey) : "Practice", clientKey: str(t.ClientKey) || undefined, what: str(t.Title), chip: n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : n === 0 ? "due today" : `due ${day(due)}`, tone: n < 0 ? "late" : "soon" };
  };
  if (myTasks.length) sections.push(section("tasks", `Your tasks (${myTasks.length})`, myTasks.map(taskRow)));
  if (p.everything || p.role === "manager" || p.role === "partner") {
    const amlClients = p.everything || p.role === "partner" ? active : mine;
    const settings = readOnboardingSettings(d.settings);
    const sp = screeningPolicy(d.settings, { high: settings.amlMonths.high, medium: settings.amlMonths.medium, low: settings.amlMonths.low });
    const register = storeFrom(d.records, d.settings, "screening").records;
    const review: string[] = [], waiting: string[] = [], screen: string[] = [];
    for (const c of amlClients) {
      const pos = position(c, d.assessments, d.onboardings, today);
      if (pos.state === "overdue") review.push(`${str(c.Title)}: AML review overdue (${fmt(pos.reviewDate)})`);
      else if (pos.state === "soon") review.push(`${str(c.Title)}: AML review due ${fmt(pos.reviewDate)}`);
      else if (pos.state === "stopped") review.push(`${str(c.Title)}: due diligence not completed, no work to be done`);
      const open = d.assessments.find((r) => r.ClientKey === c.Key && asStatus(r.Status) === "inprogress");
      if (open) waiting.push(`${str(c.Title)}: assessment in progress since ${fmt(str(open.Created).slice(0, 10))}`);
      if (pos.current) { const s = screening(c, pos.risk, sp, d.assessments, register, today); if (s.days !== null && s.days < 0) screen.push(`${str(c.Title)}: sanctions and PEP re-screen overdue (${fmt(s.due)})`); else if (s.match) screen.push(`${str(c.Title)}: possible sanctions or PEP match to resolve`); }
    }
    if (review.length) sections.push(section("aml", `AML reviews (${review.length})`, review.map(note)));
    if (waiting.length) sections.push(section("aml-open", `AML assessments in progress (${waiting.length})`, waiting.map(note)));
    if (screen.length) sections.push(section("screening", `Sanctions and PEP screening (${screen.length})`, screen.map(note)));
  }
  // KPI alerts raised when each client's figures were last read from Xero (kept as settings by Reporting); ignored once over 45 days old
  const alerts: string[] = [];
  for (const c of mine) {
    const row = d.settings.find((r) => r.Key === `reporting.alerts.${str(c.Key)}`);
    let v: { at?: string; month?: string; lines?: string[] } | undefined;
    try { v = row?.Value ? JSON.parse(str(row.Value)) : undefined; } catch { v = undefined; }
    if (!v?.lines?.length || !v.at || v.at.slice(0, 10) < addDays(today, -45)) continue;
    for (const l of v.lines.slice(0, 5)) alerts.push(`${str(c.Title)}: ${l}`);
  }
  if (alerts.length) sections.push(section("kpi", `Client KPI alerts (${alerts.length})`, alerts.map(note)));
  // scheduled reports whose day has come: the drafts are made in the planner (Reporting), where the figures can be read from Xero
  const endFor = (k: string) => endMonthOf(d.clients.find((c) => c.Key === k)?.YearEnd);
  const ready = readSchedules(d.settings).flatMap((s) => dueReports(s, today, endFor)).filter((r) => keys.has(r.clientKey));
  if (ready.length) sections.push(section("reports", `Reports ready to make (${ready.length})`, ready.map((r): DigestRow => ({ client: nameOf(r.clientKey), clientKey: r.clientKey, what: `${r.schedule.name}, ${periodName(r.schedule.kind, r.period)}: open Reporting to make the draft`, chip: r.due < today ? `due ${day(r.due)}` : "due today", tone: "soon" }))));
  // looking further ahead: not counted as something to do today
  if (later.length) sections.push(section("month", `Coming up in the next 30 days (${later.length})`, later.map(jobRow), 12));
  const count = sections.filter((x) => x.key !== "month").reduce((n, x) => n + x.rows.length + x.more, 0);
  const stats = { overdue: overdue.length, week: soon.length, month: later.length, tasks: myTasks.length };
  const bits = [stats.overdue ? `${stats.overdue} overdue` : "", stats.week ? `${stats.week} due this week` : "", stats.tasks ? `${stats.tasks} task${stats.tasks === 1 ? "" : "s"}` : ""].filter(Boolean);
  const subject = `Xproflow · ${day(today)}: ${bits.length ? bits.join(", ") : count ? `${count} thing${count === 1 ? "" : "s"} to look at` : "nothing due this week"}`;
  return { to: p.email, name: p.name, subject, date: today, sections, count, stats };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// The app's colours, for the email (email programs need them written into each element).
const C = { ground: "#F2F2F7", card: "#FFFFFF", ink: "#1C1C1E", ink2: "#3A3A3C", muted: "#636366", line: "#E5E5EA", line2: "#EFEFF4", navy: "#1E3550", blue: "#0850AE", blueSoft: "#E8F1FD",
  red: "#8E2117", redSoft: "#FBE5E2", amber: "#7A4206", amberSoft: "#FBEEDC", green: "#1E6B34", greenSoft: "#E4F1E6", greySoft: "#F2F2F7" };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif";
const TONE: Record<Tone, [string, string]> = { late: [C.red, C.redSoft], soon: [C.amber, C.amberSoft], later: [C.ink2, C.greySoft], note: [C.ink2, C.greySoft] };

/** The email body: plain text, and HTML laid out like the app (white cards on grey, figures along the top, chips for dates). */
export function digestText(g: Digest, link: string): { text: string; html: string } {
  const first = g.name.split(/\s+/)[0] || "there";
  const url = /^https:\/\//.test(link) ? link.replace(/\/+$/, "") : "";
  const date = g.date ? long(g.date) : "";
  const text = [`Good morning ${first},`, date, "", ...g.sections.flatMap((s) => [s.title, ...s.items.map((i) => `- ${i}`), ""]),
    g.sections.length ? "" : "Nothing is overdue or due in the next 30 days.", `Open Xproflow: ${url || link}`, "", "You get this each morning at 9am because the morning email is on in Settings > Your firm."].join("\n");

  const stat = (n: number, label: string, fg: string, bg: string) => `<td width="25%" style="padding:0 4px" valign="top"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;background:${n ? bg : C.greySoft};border-radius:12px"><tr><td style="padding:12px 12px 10px;font-family:${FONT}">
    <div style="font-size:24px;line-height:1.1;font-weight:700;color:${n ? fg : C.muted}">${n}</div><div style="font-size:12px;line-height:1.3;color:${n ? fg : C.muted};padding-top:2px">${esc(label)}</div></td></tr></table></td>`;
  const chip = (r: DigestRow) => { if (!r.chip) return ""; const [fg, bg] = TONE[r.tone]; return `<span style="display:inline-block;white-space:nowrap;font-size:12px;font-weight:600;line-height:1;padding:5px 8px;border-radius:6px;color:${fg};background:${bg}">${esc(r.chip)}</span>`; };
  const name = (r: DigestRow) => (r.client ? (url && r.clientKey ? `<a href="${esc(`${url}/#/clients/${encodeURIComponent(r.clientKey)}`)}" style="color:${C.ink};text-decoration:none;font-weight:600">${esc(r.client)}</a>` : `<span style="font-weight:600;color:${C.ink}">${esc(r.client)}</span>`) : "");
  const row = (r: DigestRow, last: boolean) => `<tr><td style="padding:10px 0;${last ? "" : `border-bottom:1px solid ${C.line2};`}font-family:${FONT};font-size:14px;line-height:1.4;color:${C.ink2}">${name(r)}${r.client ? "<br>" : ""}<span style="color:${r.client ? C.muted : C.ink2};font-size:13px">${esc(r.what)}</span></td><td align="right" valign="middle" style="padding:10px 0 10px 12px;${last ? "" : `border-bottom:1px solid ${C.line2};`}white-space:nowrap">${chip(r)}</td></tr>`;
  const accent: Record<string, string> = { overdue: C.red, week: C.amber, tasks: C.blue, month: C.muted };
  const card = (s: DigestSection) => {
    const title = s.title.replace(/\s*\(\d+\)$/, ""), n = s.rows.length + s.more;
    return `<tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;background:${C.card};border:1px solid ${C.line};border-radius:14px"><tr><td style="padding:14px 18px 6px;font-family:${FONT}">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="font-size:15px;font-weight:700;color:${C.ink};font-family:${FONT}"><span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:${accent[s.key] || C.navy};margin-right:8px;vertical-align:middle"></span>${esc(title)}</td>
      <td align="right" style="font-family:${FONT}"><span style="display:inline-block;font-size:12px;font-weight:600;color:${C.ink2};background:${C.greySoft};border-radius:999px;padding:3px 9px">${n}</span></td></tr></table>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:4px">${s.rows.map((r, i) => row(r, i === s.rows.length - 1 && !s.more)).join("")}${s.more ? `<tr><td colspan="2" style="padding:10px 0 4px;font-family:${FONT};font-size:13px;color:${C.muted}">and ${s.more} more${url ? ` · <a href="${esc(`${url}/#/jobs`)}" style="color:${C.blue};text-decoration:none;font-weight:600">see them all</a>` : ""}</td></tr>` : ""}</table>
    </td></tr></table></td></tr>`;
  };
  const empty = `<tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;background:${C.greenSoft};border-radius:14px"><tr><td style="padding:18px;font-family:${FONT};font-size:15px;color:${C.green};font-weight:600">Nothing is overdue or due in the next 30 days. Enjoy the day.</td></tr></table></td></tr>`;
  const button = url ? `<a href="${esc(url)}" style="display:inline-block;background:${C.navy};color:#FFFFFF;text-decoration:none;font-family:${FONT};font-size:15px;font-weight:600;padding:12px 22px;border-radius:10px">Open Xproflow</a>` : "";
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(g.subject)}</title></head>
<body style="margin:0;padding:0;background:${C.ground}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc([g.stats.overdue ? `${g.stats.overdue} overdue` : "", g.stats.week ? `${g.stats.week} due this week` : "", g.stats.tasks ? `${g.stats.tasks} tasks` : ""].filter(Boolean).join(" · ") || "Nothing due this week")}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.ground}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px">
  <tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;background:${C.navy};border-radius:16px"><tr><td style="padding:20px 22px;font-family:${FONT}">
    <div style="font-size:20px;font-weight:700;letter-spacing:-0.3px;color:#FFFFFF">xproflow</div>
    <div style="font-size:24px;line-height:1.2;font-weight:700;color:#FFFFFF;padding-top:14px">Good morning, ${esc(first)}</div>
    <div style="font-size:14px;color:#C9D6E8;padding-top:4px">${esc(date)}</div>
  </td></tr></table></td></tr>
  <tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
    ${stat(g.stats.overdue, "Overdue", C.red, C.redSoft)}${stat(g.stats.week, "Due in 7 days", C.amber, C.amberSoft)}${stat(g.stats.tasks, "Your tasks", C.blue, C.blueSoft)}${stat(g.stats.month, "Next 30 days", C.ink2, C.card)}
  </tr></table></td></tr>
  ${g.sections.length ? g.sections.map(card).join("") : empty}
  ${button ? `<tr><td align="center" style="padding:6px 0 18px">${button}</td></tr>` : ""}
  <tr><td align="center" style="padding:0 12px 8px;font-family:${FONT};font-size:12px;line-height:1.5;color:${C.muted}">You get this each morning at 9am because the morning email is on in Settings &gt; Your firm.<br>Sent from your practice's mailbox by Xproflow.</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}
