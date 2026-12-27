// Notifications you can answer: timed nudges about your own work (a deadline coming up or missed, a stage that is now yours, a task due,
// a reminder you set), each with the buttons that deal with it there and then ("Already done", "Remind me tomorrow").
// Worked out from the live records, so a nudge goes away by itself once the work is done. Per person: which types you want, in the bell
// and as a pop-up, what you've cleared or snoozed, and your own reminders, are kept in the practice's Settings list under your name.
// A button never changes anything by itself out of sight: finishing a job opens its own finish step (the next job, the invoice question
// and the checklist all still apply); a stage is ticked through the job card, so its usual questions are asked. Nothing is sent to a client.
import { Row } from "./schema";
import { daysBetween, fmtDate, isOnHold, isOpen } from "./domain";
import { assigneeOf, ownerOf } from "./jobBands";
import { stageAt } from "./waiting";
import { NotifyPrefs, Pop, inQuiet } from "./notify";
import { Comment, forPerson, toComment } from "./comments";

export type NudgeType = "dueSoon" | "dueMissed" | "stageMine" | "taskDue" | "mention" | "assigned" | "watch" | "reminder";
export const NUDGE_TYPES: { key: NudgeType; group: string; label: string; hint: string; locked?: boolean }[] = [
  { key: "dueSoon", group: "Deadlines", label: "Deadline coming up", hint: "Your jobs, at the days ahead you choose below" },
  { key: "dueMissed", group: "Deadlines", label: "Deadline missed", hint: "Once, the day after a job's deadline passes" },
  { key: "stageMine", group: "My work", label: "Stage handed to me", hint: "When a job reaches a stage you do" },
  { key: "taskDue", group: "My work", label: "Task due today", hint: "Tasks given to you, on the day they're due" },
  { key: "mention", group: "Comments", label: "Someone @mentions me", hint: "In a comment on a task or a job" },
  { key: "assigned", group: "Comments", label: "A comment assigned to me", hint: "Stays until you tick it off" },
  { key: "watch", group: "My work", label: "A task I watch changes", hint: "Someone else changes a task you're watching or are one of the people on" },
  { key: "reminder", group: "Reminders I set", label: "My reminders", hint: "Always on: you asked for them", locked: true },
];

export type Act = "finish" | "stage" | "task" | "snooze" | "clear" | "reminderDone" | "seen" | "resolve" | "open";
export type Button = { act: Act; label: string };
export type Nudge = {
  key: string; type: NudgeType; title: string; body: string; clientName: string;
  /** what tapping the nudge itself opens */ open: { kind: "job" | "task"; key: string } | null;
  /** the answers offered, the most useful first (a pop-up shows the first two) */ buttons: Button[];
  /** for the reminder buttons */ reminderId?: string; /** for the comment buttons */ commentKey?: string; /** the change events a watch nudge covers */ eventKeys?: string[]; sortAt: string;
};

export type Reminder = { id: string; jobKey?: string; taskKey?: string; clientKey: string; title: string; mode: "date" | "stage"; at?: string; stageNo?: number; stageName?: string; note: string; done?: boolean; created: string };
export type NudgePrefs = { types: Record<string, { bell: boolean; pop: boolean }>; leads: number[] };
export const DEFAULT_NUDGE_PREFS: NudgePrefs = { types: Object.fromEntries(NUDGE_TYPES.map((t) => [t.key, { bell: true, pop: true }])), leads: [7, 3, 1] };
export type NudgeState = { cleared: Record<string, string>; snoozed: Record<string, string> };
export const EMPTY_NUDGE_STATE: NudgeState = { cleared: {}, snoozed: {} };

export const prefsKeyFor = (me: string) => `nudges.prefs.${me.trim().toLowerCase()}`;
export const stateKeyFor = (me: string) => `nudges.state.${me.trim().toLowerCase()}`;
export const remindersKeyFor = (me: string) => `nudges.reminders.${me.trim().toLowerCase()}`;
const obj = (v: unknown): Record<string, unknown> => { if (!v) return {}; if (typeof v === "object") return v as Record<string, unknown>; try { const o = JSON.parse(String(v)); return o && typeof o === "object" ? o : {}; } catch { return {}; } };

export function readNudgePrefs(v: unknown): NudgePrefs {
  const o = obj(v); const types = { ...DEFAULT_NUDGE_PREFS.types };
  const t = obj(o.types); for (const k of Object.keys(types)) { const x = obj(t[k]); if (Object.keys(x).length) types[k] = { bell: x.bell !== false, pop: x.pop !== false }; }
  types.reminder = { bell: true, pop: types.reminder.pop }; // reminders always show in the bell
  const leads = Array.isArray(o.leads) ? [...new Set((o.leads as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 60))].sort((a, b) => b - a) : DEFAULT_NUDGE_PREFS.leads;
  return { types, leads: leads.length ? leads : DEFAULT_NUDGE_PREFS.leads };
}
export function readNudgeState(v: unknown): NudgeState {
  const o = obj(v); const pick = (x: unknown) => Object.fromEntries(Object.entries(obj(x)).filter(([, d]) => typeof d === "string")) as Record<string, string>;
  return { cleared: pick(o.cleared), snoozed: pick(o.snoozed) };
}
export function readReminders(v: unknown): Reminder[] {
  let a: unknown = v; if (typeof v === "string") { try { a = JSON.parse(v); } catch { a = []; } }
  return Array.isArray(a) ? (a as Reminder[]).filter((r) => r && typeof r.id === "string" && (r.mode === "date" || r.mode === "stage")) : [];
}

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const same = (a: string, b: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export type NudgeSource = {
  me: string; today: string; /** local "YYYY-MM-DDTHH:MM" */ now: string;
  jobs: Row[]; tasks: Row[]; clients: Row[]; stageTemplates: Row[]; clientStages: Row[];
  /** comments on tasks and jobs (lib/comments.ts), and task change events for watchers; optional */ comments?: Row[]; taskEvents?: Row[];
  /** every task, finished ones included, so a watcher hears that a task was completed */ allTasks?: Row[];
  prefs: NudgePrefs; state: NudgeState; reminders: Reminder[];
};

/** Who a job's nudges go to: whoever does its current stage, else the person it belongs to (its owner, the client's manager or partner). */
export function jobPerson(job: Row, src: Pick<NudgeSource, "clients" | "stageTemplates" | "clientStages">): string {
  const templates = src.stageTemplates.filter((t) => t.ServiceKey === job.ServiceKey);
  const who = assigneeOf(src.clientStages, templates, str(job.ClientKey), str(job.ServiceKey), Number(job.StageNo || 1));
  return who || ownerOf(job, src.clients.find((c) => c.Key === job.ClientKey));
}

/** Every nudge for this person now, before their type choices (see forBell / forPopups). Snoozed and cleared ones are left out. */
export function buildNudges(src: NudgeSource): Nudge[] {
  const out: Nudge[] = [];
  const clientName = (k: unknown) => str(src.clients.find((c) => c.Key === k)?.Title);
  const later: Button = { act: "snooze", label: "Remind me tomorrow" };
  const leads = [...src.prefs.leads].sort((a, b) => a - b);
  for (const j of src.jobs) {
    if (!isOpen(j as never) || isOnHold(j as never)) continue;
    const mine = same(jobPerson(j, src), src.me); if (!mine) continue;
    const nm = clientName(j.ClientKey), title = `${nm ? `${nm}: ` : ""}${str(j.Title)}`;
    const dl = str(j.Deadline).slice(0, 10);
    const open = { kind: "job" as const, key: str(j.Key) };
    const finish: Button = { act: "finish", label: "Already done" };
    if (/^\d{4}-\d{2}-\d{2}$/.test(dl)) {
      const left = daysBetween(src.today, dl);
      if (left < 0) out.push({ key: `late:${j.Key}`, type: "dueMissed", title, body: `Deadline was ${fmtDate(dl)} (${plural(-left, "day")} ago). Done it already? Say so and it's finished properly.`, clientName: nm, open, buttons: [finish, later], sortAt: dl });
      else { const lead = leads.find((l) => left <= l); if (lead !== undefined) out.push({ key: `due:${j.Key}:${lead}`, type: "dueSoon", title, body: left === 0 ? `Due today (${fmtDate(dl)}).` : `Due in ${plural(left, "day")}, on ${fmtDate(dl)}.`, clientName: nm, open, buttons: [finish, later], sortAt: dl }); }
    }
    // the stage now yours: only where someone is named for it (a stage with nobody named falls to the owner, and isn't a hand-over)
    const no = Number(j.StageNo || 1);
    const templates = src.stageTemplates.filter((t) => t.ServiceKey === j.ServiceKey);
    const named = assigneeOf(src.clientStages, templates, str(j.ClientKey), str(j.ServiceKey), no);
    if (no > 1 && same(named, src.me)) {
      const st = str(stageAt(templates, no)?.Title || j.StageName || `Stage ${no}`);
      out.push({ key: `stage:${j.Key}:${no}`, type: "stageMine", title, body: `Now at "${st}", which is yours.`, clientName: nm, open, buttons: [{ act: "stage", label: `${st} done` }, later], sortAt: dl || "9" });
    }
  }
  for (const t of src.tasks) {
    const due = str(t.DueDate).slice(0, 10);
    if (!due || due > src.today || !same(str(t.Assignee), src.me) || ["Done", "Complete", "Cancelled"].includes(str(t.Status))) continue;
    const nm = clientName(t.ClientKey);
    out.push({ key: `task:${t.Key}:${due}`, type: "taskDue", title: `${nm ? `${nm}: ` : ""}${str(t.Title)}`, body: due === src.today ? "Due today." : `Was due ${fmtDate(due)}.`, clientName: nm, open: { kind: "task", key: str(t.Key) }, buttons: [{ act: "task", label: "Done" }, later], sortAt: due });
  }
  // comments: mentioned and not yet seen; assigned and not yet ticked off
  if (src.comments?.length) {
    const fc = forPerson(src.comments, src.me);
    const whatOf = (c: Comment) => {
      const row = c.kind === "job" ? src.jobs.find((j) => j.Key === c.entityKey) : src.tasks.find((t) => t.Key === c.entityKey);
      const nm = clientName(c.clientKey || row?.ClientKey);
      return { title: `${nm ? `${nm}: ` : ""}${str(row?.Title) || (c.kind === "job" ? "a job" : "a task")}`, nm };
    };
    const snip = (b: string) => (b.length > 160 ? `${b.slice(0, 157)}…` : b);
    for (const c of fc.mentioned) { const w = whatOf(c); out.push({ key: `men:${c.key}`, type: "mention", title: `${c.createdBy} mentioned you · ${w.title}`, body: snip(c.body), clientName: w.nm, open: { kind: c.kind, key: c.entityKey }, buttons: [{ act: "seen", label: "Seen" }, { act: "open", label: "Reply" }], commentKey: c.key, sortAt: c.created.slice(0, 10) }); }
    for (const c of fc.assigned) { const w = whatOf(c); out.push({ key: `asg:${c.key}`, type: "assigned", title: `${c.createdBy} asked you · ${w.title}`, body: snip(c.body), clientName: w.nm, open: { kind: c.kind, key: c.entityKey }, buttons: [{ act: "resolve", label: "Done" }, later], commentKey: c.key, sortAt: c.created.slice(0, 10) }); }
  }
  // tasks I watch or am one of the people on: someone else changed them, or commented, in the last 14 days. One nudge per task, renewed by each new change.
  {
    const since = new Date(`${src.today}T12:00:00Z`); since.setUTCDate(since.getUTCDate() - 14); const from = since.toISOString().slice(0, 10);
    const listed = (v: unknown) => str(v).split(";").map((x) => x.trim()).filter(Boolean);
    const watched = (src.allTasks || src.tasks).filter((t) => [...listed(t.Watchers), ...listed(t.People)].some((x) => same(x, src.me)) && !same(str(t.AssignedUser), src.me));
    if (watched.length) {
      const byTask = new Map(watched.map((t) => [str(t.Key), t]));
      const changes = new Map<string, { key: string; at: string; by: string; text: string }[]>();
      const add = (taskKey: string, c: { key: string; at: string; by: string; text: string }) => { if (!byTask.has(taskKey) || same(c.by, src.me) || c.at.slice(0, 10) < from) return; changes.set(taskKey, [...(changes.get(taskKey) || []), c]); };
      const say = (type: string, before: string, after: string) => type === "status" ? `status ${before || "Open"} → ${after}` : type === "owner" ? `owner ${before || "nobody"} → ${after || "nobody"}` : type === "follow-up" ? `follow-up ${after ? fmtDate(after) : "removed"}` : type.replace(/-/g, " ");
      for (const e of src.taskEvents || []) add(str(e.TaskKey), { key: str(e.Key), at: str(e.Created), by: str(e.CreatedBy), text: say(str(e.EventType), str(e.Before), str(e.After)) });
      for (const c of (src.comments || []).map(toComment)) if (c.kind === "task" && !c.withdrawn && !c.seenBy.some((x) => same(x, src.me))) add(c.entityKey, { key: c.key, at: c.created, by: c.createdBy, text: "commented" });
      for (const [taskKey, list] of changes) {
        const t = byTask.get(taskKey)!; list.sort((a, b) => b.at.localeCompare(a.at) || b.key.localeCompare(a.key));
        const nm = clientName(t.ClientKey), last = list[0];
        out.push({ key: `watch:${taskKey}:${last.key}`, type: "watch", title: `${nm ? `${nm}: ` : ""}${str(t.Title) || "A task"}`, body: `${last.by || "Someone"}: ${last.text}${list.length > 1 ? ` (and ${list.length - 1} more change${list.length === 2 ? "" : "s"})` : ""}.`, clientName: nm, open: { kind: "task", key: taskKey }, buttons: [{ act: "clear", label: "Seen" }, { act: "open", label: "Open" }], eventKeys: list.map((x) => x.key), sortAt: last.at.slice(0, 10) });
      }
    }
  }
  for (const r of src.reminders) {
    if (r.done) continue;
    const job = r.jobKey ? src.jobs.find((j) => j.Key === r.jobKey) : undefined;
    const due = r.mode === "date" ? !!r.at && r.at <= src.now : !!job && (Number(job.StageNo || 1) >= Number(r.stageNo || 1) || !isOpen(job as never));
    if (!due) continue;
    const nm = clientName(r.clientKey);
    const when = r.mode === "stage" ? `It has reached "${r.stageName || `stage ${r.stageNo}`}".` : "";
    out.push({ key: `rem:${r.id}`, type: "reminder", title: `Reminder: ${nm ? `${nm}: ` : ""}${r.title}`, body: [r.note, when].filter(Boolean).join(" "), clientName: nm, open: r.jobKey ? { kind: "job", key: r.jobKey } : r.taskKey ? { kind: "task", key: r.taskKey } : null, buttons: [{ act: "reminderDone", label: "Done" }, later], reminderId: r.id, sortAt: r.at || src.today });
  }
  return applyState(out, src.state, src.now)
    .sort((a, b) => (a.type === "reminder" ? 0 : 1) - (b.type === "reminder" ? 0 : 1) || a.sortAt.localeCompare(b.sortAt));
}

/** Leaves out what has been cleared, or snoozed until later. */
export const applyState = (list: Nudge[], state: NudgeState, now: string) => list.filter((n) => !state.cleared[n.key] && !(state.snoozed[n.key] && state.snoozed[n.key] > now));
/** Every nudge that exists now, hidden ones included: what answer() keeps the stored choices for. */
export const liveKeys = (src: NudgeSource) => buildNudges({ ...src, state: EMPTY_NUDGE_STATE }).map((n) => n.key);

export const forBell = (list: Nudge[], p: NudgePrefs) => list.filter((n) => p.types[n.type]?.bell !== false);
export const forPopups = (list: Nudge[], p: NudgePrefs) => list.filter((n) => p.types[n.type]?.pop !== false);

/** Tomorrow at 9am, local, as "YYYY-MM-DDTHH:MM". */
export function tomorrowNine(today: string): string { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return `${d.toISOString().slice(0, 10)}T09:00`; }
export const localNow = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** The state after snoozing or clearing a nudge. `live` is every nudge that exists (liveKeys, hidden ones included); entries for any that no longer exist are dropped, so the stored copy stays small. */
export function answer(state: NudgeState, live: string[], key: string, act: "snooze" | "clear", today: string, now: string): NudgeState {
  const keep = new Set([...live, key]);
  const trim = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).filter(([k]) => keep.has(k)));
  const snoozed = trim(state.snoozed), cleared = trim(state.cleared);
  if (act === "snooze") snoozed[key] = tomorrowNine(today); else { cleared[key] = now; delete snoozed[key]; }
  // a lapsed snooze is no longer needed
  for (const [k, until] of Object.entries(snoozed)) if (until <= now && k !== key) delete snoozed[k];
  return { cleared, snoozed };
}

/** Quick choices for "Remind me", as local date-times. */
export function quickTimes(today: string, deadline?: string): { label: string; at: string }[] {
  const at = (iso: string) => `${iso}T09:00`;
  const plus = (n: number) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const out = [{ label: "Tomorrow 9am", at: at(plus(1)) }, { label: "In 3 days", at: at(plus(3)) }, { label: "Next Monday", at: at(plus(((8 - dow) % 7) || 7)) }];
  if (deadline && /^\d{4}-\d{2}-\d{2}/.test(deadline)) {
    const d = new Date(`${deadline.slice(0, 10)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 7); const w = d.toISOString().slice(0, 10);
    if (w > today) out.push({ label: "A week before the deadline", at: at(w) });
  }
  return out;
}

/** How a reminder reads in a list. */
export function reminderWhen(r: Reminder): string {
  if (r.mode === "stage") return `When it reaches ${r.stageName ? `"${r.stageName}"` : `stage ${r.stageNo}`}`;
  if (!r.at) return "";
  const [d, t] = r.at.split("T");
  return `${fmtDate(d)}${t ? ` at ${t}` : ""}`;
}

// ---------------------------------------------------------------- pop-ups (per device)
export type PopSeen = { baselined: boolean; seen: string[] };
/** Which nudges to pop up now, as the Action Centre pop-ups do: the first run only notes what's already there (your own reminders still pop up),
 *  nothing during quiet hours (they wait until it ends), nothing while you're looking at the planner if you chose that, more than three as one summary.
 *  Each pop-up carries its first two buttons; with details off it says only that something needs you. */
export function planNudgePops(list: Nudge[], prefs: NotifyPrefs, s: PopSeen, o: { minutesNow: number; inFront: boolean }): { pops: Pop[]; state: PopSeen } {
  const live = new Set(list.map((n) => n.key));
  const seen = new Set(s.seen.filter((k) => live.has(k)));
  const fresh = list.filter((n) => !seen.has(n.key) && (s.baselined || n.type === "reminder"));
  if (!s.baselined) for (const n of list) if (n.type !== "reminder") seen.add(n.key);
  const done = (pops: Pop[]) => { for (const n of fresh) seen.add(n.key); return { pops, state: { baselined: true, seen: [...seen] } }; };
  if (!fresh.length) return { pops: [], state: { baselined: true, seen: [...seen] } };
  if (inQuiet(prefs, o.minutesNow)) return { pops: [], state: { baselined: true, seen: [...seen] } };
  if (prefs.onlyWhenAway && o.inFront) return done([]);
  if (fresh.length > 3) return done([{ tag: "nudges", title: `${fresh.length} things need you`, body: prefs.details ? fresh.slice(0, 3).map((n) => n.title).join("; ") + `; and ${fresh.length - 3} more` : "Open the planner to see them.", href: "#/actions" }]);
  return done(fresh.map((n) => {
    const href = n.open ? `editor:${n.open.kind}:${n.open.key}` : "#/actions";
    return prefs.details
      ? { tag: n.key, title: n.title, body: n.body, href, nudge: n.key, actions: n.buttons.slice(0, 2).map((b) => ({ action: b.act, title: b.label })) }
      : { tag: n.key, title: "Something needs you", body: "Open the planner to see it.", href: "#/actions" };
  }));
}
