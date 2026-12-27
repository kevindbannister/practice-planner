// The combined inbox: what needs you, from everywhere, in one list to sort. Pure, so it can be tested without a browser.
// Sources: the planner's own notices (For you), your tasks that are due soon and not yet planned, flagged Outlook emails,
// and, only if you turn them on, your Microsoft To Do and Planner tasks (read only: the planner never changes them).
// "Done" on something from outside only takes it out of this list; it never changes the email, the To Do or the Planner task.
import { Nudge } from "./nudges";
import { WorkTask, isFinished, isOnTask } from "./work/model";

export type InboxSource = "notice" | "task" | "flagged" | "todo" | "planner";
export const SOURCE_LABEL: Record<InboxSource, string> = { notice: "For you", task: "Your task", flagged: "Flagged email", todo: "Microsoft To Do", planner: "Microsoft Planner" };
export type Outside = { id: string; title: string; due: string; at: string; link: string; from?: string; list?: string; /** what a task made from it is marked with */ capture?: string };
export type InboxItem = {
  key: string; source: InboxSource; title: string; sub: string; due: string; at: string;
  taskKey?: string; jobKey?: string; clientKey?: string; link?: string; nudge?: Nudge; outside?: Outside; estimateMin?: number;
};
export type InboxState = { done: string[]; snoozed: Record<string, string> };
export type InboxSources = { flagged: boolean; todo: boolean; planner: boolean };
export const EMPTY_INBOX_STATE: InboxState = { done: [], snoozed: {} };
export const DEFAULT_SOURCES: InboxSources = { flagged: true, todo: false, planner: false };
export const stateKeyFor = (user: string) => `inbox.state.${user.toLowerCase()}`;
export const sourcesKeyFor = (user: string) => `inbox.sources.${user.toLowerCase()}`;
export const TASKS_SCOPE = "Tasks.Read";

const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function readInboxState(v: unknown): InboxState {
  const o = (v || {}) as Partial<InboxState>;
  const snoozed: Record<string, string> = {};
  for (const [k, d] of Object.entries(o.snoozed || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(s(d))) snoozed[k] = s(d);
  return { done: Array.isArray(o.done) ? o.done.map(s).filter(Boolean).slice(-500) : [], snoozed };
}
export function readSources(v: unknown): InboxSources {
  const o = (v || {}) as Partial<InboxSources>;
  return { flagged: o.flagged !== false, todo: o.todo === true, planner: o.planner === true };
}

/** Everything that needs you, newest-due first. Tasks already planned for today are in Plan my day, not here.
 *  A flagged email that already has a task, and a notice about a task already listed, are left out. */
export function buildInbox(src: { me: string; today: string; tasks: WorkTask[]; nudges: Nudge[]; flagged: Outside[]; todo: Outside[]; planner: Outside[]; madeFrom: Set<string>; clientName: (k: string) => string }): InboxItem[] {
  const out: InboxItem[] = [];
  const soon = addDays(src.today, 3);
  const listed = new Set<string>();
  for (const t of src.tasks) {
    if (isFinished(t.status) || t.ownerType !== "user" || !isOnTask(t, src.me)) continue;
    if (t.legacyPlanned === src.today) continue;
    if (t.startDate && t.startDate > src.today) continue;
    if (!t.dueDate || t.dueDate > soon) continue;
    listed.add(t.key);
    const nm = src.clientName(t.clientKey);
    out.push({ key: `task:${t.key}`, source: "task", title: t.title, sub: [nm || t.category, t.dueDate < src.today ? "late" : t.dueDate === src.today ? "due today" : ""].filter(Boolean).join(" · "), due: t.dueDate, at: t.updated || t.created, taskKey: t.key, clientKey: t.clientKey, estimateMin: t.remainingMinutes ?? t.estimateMinutes });
  }
  for (const n of src.nudges) {
    if (n.type === "taskDue" && n.open?.kind === "task" && listed.has(n.open.key)) continue;
    out.push({ key: `nz:${n.key}`, source: "notice", title: n.title, sub: n.body, due: "", at: n.sortAt || "", nudge: n, taskKey: n.open?.kind === "task" ? n.open.key : undefined, jobKey: n.open?.kind === "job" ? n.open.key : undefined });
  }
  const outside = (list: Outside[], source: "flagged" | "todo" | "planner") => {
    for (const o of list) {
      if (src.madeFrom.has(o.capture || `${source}:${o.id}`)) continue;
      out.push({ key: `${source}:${o.id}`, source, title: o.title || "(no title)", sub: [o.from, o.list].filter(Boolean).join(" · "), due: o.due, at: o.at, link: o.link || undefined, outside: o });
    }
  };
  outside(src.flagged, "flagged"); outside(src.todo, "todo"); outside(src.planner, "planner");
  // late and due first (by date), then the rest newest first
  return out.sort((a, b) => (a.due && b.due ? a.due.localeCompare(b.due) : a.due ? -1 : b.due ? 1 : b.at.localeCompare(a.at)) || a.key.localeCompare(b.key));
}

/** What's left after what you've done or snoozed. Snoozes and dones for things that have gone are dropped when the state is next saved. */
export function visible(items: InboxItem[], st: InboxState, today: string): InboxItem[] {
  const done = new Set(st.done);
  return items.filter((i) => !done.has(i.key) && !(st.snoozed[i.key] && st.snoozed[i.key] > today));
}
export function markInbox(st: InboxState, live: string[], key: string, how: "done" | "snooze" | "undo", today: string): InboxState {
  const keep = new Set(live);
  const done = st.done.filter((k) => keep.has(k) && k !== key);
  const snoozed = Object.fromEntries(Object.entries(st.snoozed).filter(([k, d]) => keep.has(k) && k !== key && d > today));
  if (how === "done") done.push(key);
  if (how === "snooze") snoozed[key] = addDays(today, 1);
  return { done, snoozed };
}

/** Plan my day: your tasks planned for today, the time they need, and how that compares with the hours you have. */
export function planDay(tasks: WorkTask[], me: string, today: string, hours: number): { items: WorkTask[]; minutes: number; unknown: number; overBy: number } {
  const items = tasks.filter((t) => !isFinished(t.status) && t.legacyPlanned === today && (t.ownerType !== "user" || isOnTask(t, me) || !t.owner));
  const minutes = items.reduce((m, t) => m + (t.remainingMinutes ?? t.estimateMinutes ?? 0), 0);
  return { items, minutes, unknown: items.filter((t) => t.remainingMinutes === undefined && t.estimateMinutes === undefined).length, overBy: Math.max(0, minutes - Math.round(hours * 60)) };
}

// ------------------------------------------------------------------ Microsoft To Do and Planner (read only)

/** Open Microsoft To Do tasks from Graph's list-of-lists answers. */
export function toTodo(lists: { id: string; displayName?: string }[], tasksByList: Record<string, unknown[]>): Outside[] {
  return lists.flatMap((l) => (tasksByList[l.id] || []).map((x) => x as Record<string, any>).filter((t) => s(t.status) !== "completed").map((t) => ({
    id: s(t.id), title: s(t.title).slice(0, 200), due: s(t.dueDateTime?.dateTime).slice(0, 10), at: s(t.lastModifiedDateTime || t.createdDateTime), link: "", list: s(l.displayName).slice(0, 60),
  })));
}
/** Open Microsoft Planner tasks assigned to you. */
export function toPlanner(tasks: unknown[]): Outside[] {
  return tasks.map((x) => x as Record<string, any>).filter((t) => Number(t.percentComplete) < 100).map((t) => ({
    id: s(t.id), title: s(t.title).slice(0, 200), due: s(t.dueDateTime).slice(0, 10), at: s(t.createdDateTime), link: "",
  }));
}

/** A planner task made from something outside, keeping where it came from so it isn't offered again. Only the title, date and a link: no email body. */
export function taskFromOutside(i: InboxItem, c: { user: string; now: string; key: string; today: string; planToday?: boolean }): Record<string, unknown> {
  const o = i.outside!;
  return {
    Key: c.key, Title: i.title.slice(0, 255), Area: "inbox", Status: "Open", OwnerType: "user", AssignedUser: c.user, DueDate: o.due || "", PlannedDate: c.planToday ? c.today : "",
    Description: `From ${SOURCE_LABEL[i.source]}${o.from ? `, ${o.from}` : ""}.${o.link ? `\n${o.link}` : ""}`, CaptureKey: (o.capture || i.key).slice(0, 255), Created: c.now, CreatedBy: c.user, Updated: c.now, Version: 1,
  };
}
