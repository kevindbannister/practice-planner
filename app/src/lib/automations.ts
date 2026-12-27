// Automations the practice sets up: "when a task …, then …". Pure, so they can be tested and previewed.
// Every step is an internal one, on Practice Planner's own tasks: assign, add people or watchers, set a priority, tag or due date,
// add a checklist line, leave a staff comment, or make a follow-up task. No step can email anyone, share anything through the portal,
// change a client's record, change a job, or touch Xero, whatever a rule says. What each rule did is written to the task's history.
import { Row } from "./schema";
import { readSubtasks, writeSubtasks } from "./subtasks";
import { names } from "./work/model";

export const AUTOMATIONS_KEY = "automations.rules";
export const MAX_RULES = 30, MAX_STEPS = 8;

export type Trigger = { on: "created" } | { on: "status"; to: string } | { on: "done" } | { on: "owner" };
export type Filter = { place: string; tag: string };
export type Step =
  | { do: "assign"; who: string }
  | { do: "person"; who: string }
  | { do: "watch"; who: string }
  | { do: "priority"; value: "high" | "medium" | "low" }
  | { do: "tag"; value: string }
  | { do: "due"; days: number }
  | { do: "checklist"; text: string }
  | { do: "comment"; text: string }
  | { do: "followUp"; title: string; days: number; who: string };
export type Rule = { id: string; name: string; on: boolean; when: Trigger; filter: Filter; steps: Step[] };
export type TaskChange = { kind: "created" | "updated"; before?: Row; after: Row };

export const STEP_NAMES: Record<Step["do"], string> = {
  assign: "Assign it to", person: "Add a person", watch: "Add a watcher", priority: "Set the priority", tag: "Add a tag", due: "Set the due date",
  checklist: "Add a checklist line", comment: "Leave a staff comment", followUp: "Make a follow-up task",
};
export const CLIENT_WORK = "Client work";

const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const cut = (v: unknown, n: number) => s(v).replace(/\s+/g, " ").trim().slice(0, n);
const days = (v: unknown) => Math.max(0, Math.min(365, Math.round(Number(v) || 0)));
const isDone = (st: string) => st === "Done" || st === "Complete";

function readStep(x: unknown): Step | null {
  const o = (x || {}) as Record<string, unknown>;
  switch (o.do) {
    case "assign": case "person": case "watch": { const who = cut(o.who, 80); return who ? { do: o.do, who } : null; }
    case "priority": return ["high", "medium", "low"].includes(s(o.value)) ? { do: "priority", value: o.value as "high" } : null;
    case "tag": { const value = cut(o.value, 40).replace(/,/g, " ").trim(); return value ? { do: "tag", value } : null; }
    case "due": return { do: "due", days: days(o.days) };
    case "checklist": { const text = cut(o.text, 200); return text ? { do: "checklist", text } : null; }
    case "comment": { const text = s(o.text).trim().slice(0, 1000); return text ? { do: "comment", text } : null; }
    case "followUp": { const title = cut(o.title, 200); return title ? { do: "followUp", title, days: days(o.days), who: cut(o.who, 80) } : null; }
    default: return null;
  }
}

function readTrigger(x: unknown): Trigger {
  const o = (x || {}) as Record<string, unknown>;
  if (o.on === "status") return { on: "status", to: cut(o.to, 40) || "In progress" };
  if (o.on === "done" || o.on === "owner") return { on: o.on };
  return { on: "created" };
}

export function readRules(v: unknown): Rule[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  return v.slice(0, MAX_RULES).flatMap((x): Rule[] => {
    const o = (x || {}) as Record<string, unknown>;
    const id = cut(o.id, 40), name = cut(o.name, 80);
    if (!id || seen.has(id)) return [];
    seen.add(id);
    const f = (o.filter || {}) as Record<string, unknown>;
    const steps = (Array.isArray(o.steps) ? o.steps : []).map(readStep).filter((x): x is Step => !!x).slice(0, MAX_STEPS);
    return [{ id, name: name || "Automation", on: o.on !== false, when: readTrigger(o.when), filter: { place: cut(f.place, 60), tag: cut(f.tag, 40) }, steps }];
  });
}

export function ruleProblem(r: Rule): string {
  if (!r.name.trim()) return "Give the automation a name.";
  if (!r.steps.length) return "Add at least one step.";
  return "";
}

/** Did this change set the rule off? */
export function triggered(r: Rule, c: TaskChange): boolean {
  const a = c.after, b = c.before || {};
  if (!r.on || !r.steps.length) return false;
  // the practice's own work only: an action for the client follows the request-and-check steps
  if (s(a.OwnerType) && s(a.OwnerType) !== "user") return false;
  if (r.filter.place) {
    const where = s(a.ClientKey) ? CLIENT_WORK : s(a.Category);
    if (where.toLowerCase() !== r.filter.place.toLowerCase()) return false;
  }
  if (r.filter.tag && !s(a.Tags).split(",").map((x) => x.trim().toLowerCase()).includes(r.filter.tag.toLowerCase())) return false;
  switch (r.when.on) {
    case "created": return c.kind === "created";
    case "done": return c.kind === "updated" && isDone(s(a.Status)) && !isDone(s(b.Status));
    case "owner": return c.kind === "updated" && s(a.AssignedUser) !== s(b.AssignedUser) && !!s(a.AssignedUser);
    case "status": {
      if (c.kind !== "updated") return false;
      const to = r.when.to;
      if (to.startsWith("cs:")) return s(a.CustomStatus) === to.slice(3) && (s(b.CustomStatus) !== to.slice(3) || s(b.Status) !== s(a.Status));
      return s(a.Status) === to && s(b.Status) !== to;
    }
  }
}

export function describeTrigger(t: Trigger): string {
  if (t.on === "created") return "a task is created";
  if (t.on === "done") return "a task is done";
  if (t.on === "owner") return "a task gets a new owner";
  return `a task's status changes to ${t.to.startsWith("cs:") ? t.to.slice(3) : t.to}`;
}
export function describeStep(st: Step): string {
  switch (st.do) {
    case "assign": return `assign it to ${st.who}`;
    case "person": return `add ${st.who} to it`;
    case "watch": return `add ${st.who} as a watcher`;
    case "priority": return `set the priority to ${st.value}`;
    case "tag": return `tag it ${st.value}`;
    case "due": return st.days ? `make it due in ${st.days} day${st.days === 1 ? "" : "s"}` : "make it due today";
    case "checklist": return `add "${st.text}" to its checklist`;
    case "comment": return "leave a staff comment";
    case "followUp": return `make a follow-up task "${st.title}"${st.days ? ` due in ${st.days} day${st.days === 1 ? "" : "s"}` : ""}${st.who ? ` for ${st.who}` : ""}`;
  }
}

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const join = (list: string[], who: string) => (list.some((x) => x.toLowerCase() === who.toLowerCase()) ? list : [...list, who]).join("; ");

export type AutoResult = { patch: Row; tasks: Row[]; comments: Row[]; ran: { rule: Rule; did: string[] }[] };

/** What the rules do for one change. The patch is for the task that changed; new tasks and comments are separate rows.
 *  Nothing is done twice: a step that would change nothing is skipped. */
export function planAutomations(rules: Rule[], c: TaskChange, ctx: { today: string; now: string; user: string; key: (prefix: string) => string }): AutoResult {
  const out: AutoResult = { patch: {}, tasks: [], comments: [], ran: [] };
  const cur = (): Row => ({ ...c.after, ...out.patch });
  for (const r of rules) {
    if (!triggered(r, c)) continue;
    const did: string[] = [];
    for (const st of r.steps) {
      const t = cur();
      switch (st.do) {
        case "assign": if (s(t.AssignedUser).toLowerCase() !== st.who.toLowerCase()) { out.patch.AssignedUser = st.who; out.patch.OwnerType = "user"; did.push(describeStep(st)); } break;
        case "person": if (s(t.AssignedUser).toLowerCase() !== st.who.toLowerCase() && !names(t.People).some((x) => x.toLowerCase() === st.who.toLowerCase())) { out.patch.People = join(names(t.People), st.who); did.push(describeStep(st)); } break;
        case "watch": if (!names(t.Watchers).some((x) => x.toLowerCase() === st.who.toLowerCase())) { out.patch.Watchers = join(names(t.Watchers), st.who); did.push(describeStep(st)); } break;
        case "priority": if (s(t.Priority).toLowerCase() !== st.value) { out.patch.Priority = st.value; did.push(describeStep(st)); } break;
        case "tag": { const tags = s(t.Tags).split(",").map((x) => x.trim()).filter(Boolean); if (!tags.some((x) => x.toLowerCase() === st.value.toLowerCase())) { out.patch.Tags = [...tags, st.value].join(", "); did.push(describeStep(st)); } break; }
        case "due": { const d = addDays(ctx.today, st.days); if (s(t.DueDate).slice(0, 10) !== d) { out.patch.DueDate = d; did.push(describeStep(st)); } break; }
        case "checklist": { const list = readSubtasks(t.Subtasks); if (!list.some((x) => x.text.trim().toLowerCase() === st.text.toLowerCase())) { out.patch.Subtasks = writeSubtasks([...list, { id: ctx.key("S"), text: st.text, done: false }]); did.push(describeStep(st)); } break; }
        case "comment": out.comments.push({ Key: ctx.key("CM"), Kind: "task", EntityKey: s(t.Key), ClientKey: s(t.ClientKey), Body: st.text, Mentions: "", AssignedTo: "", SeenBy: "[]", Files: "[]", Created: ctx.now, CreatedBy: `Automation: ${r.name}` }); did.push(describeStep(st)); break;
        case "followUp": out.tasks.push({
          Key: ctx.key("T"), Title: st.title, ClientKey: s(t.ClientKey), Category: s(t.ClientKey) ? "" : s(t.Category), Area: s(t.Area) || (s(t.ClientKey) ? "client" : "practice"), Type: s(t.Type) || (s(t.ClientKey) ? "Client work" : "Practice"),
          ParentTaskKey: "", JobKey: s(t.JobKey), OwnerType: "user", AssignedUser: st.who || s(t.AssignedUser), Status: "Open", DueDate: addDays(ctx.today, st.days), PrivacyLevel: s(t.PrivacyLevel),
          Description: `Made by the automation "${r.name}" after "${s(t.Title)}".`, Created: ctx.now, CreatedBy: ctx.user, Updated: ctx.now, Version: 1,
        }); did.push(describeStep(st)); break;
      }
    }
    if (did.length) out.ran.push({ rule: r, did });
  }
  if (Object.keys(out.patch).length) { out.patch.Version = (Number(c.after.Version) || 0) + 1; out.patch.Updated = ctx.now; }
  return out;
}
