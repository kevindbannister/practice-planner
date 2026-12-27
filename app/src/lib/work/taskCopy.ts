// Duplicate, move and merge tasks. Pure functions: the screens show what will happen, get a yes, then save the rows.
// Nothing here touches the client portal, sends anything or changes a job: a task that has been shared with the client can't be merged away.
import { Row } from "../schema";
import { readSubtasks, writeSubtasks } from "../subtasks";
import { names } from "./model";

const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const isDone = (r: Row) => ["Done", "Cancelled", "Complete", "Completed"].includes(s(r.Status));
type Ctx = { user: string; now: string; key: string };

/** What a copy keeps: the work itself (what, for whom, who, when, how long, the checklist), never its progress or history. */
const KEEP = ["Title", "Description", "Notes", "ClientKey", "ProjectKey", "Category", "Area", "Type", "JobKey", "ParentTaskKey", "MeetingKey", "OwnerType", "AssignedUser", "AssignedContact", "ExternalParty", "InternalOwner",
  "Priority", "DueDate", "StartDate", "InternalTargetDate", "EstimateHours", "EstimateMinutes", "Tags", "PrivacyLevel", "People", "Watchers", "PracticeId"] as const;

/** A copy of a task, open, with its checklist unticked. With `withDates: false` the dates are left off, for the same work at another time. */
export function duplicateRow(row: Row, c: Ctx, o: { withDates?: boolean } = {}): Row {
  const out: Row = {};
  for (const k of KEEP) { const v = row[k]; if (v !== undefined && v !== null && v !== "") (out as Record<string, unknown>)[k] = v; }
  if (o.withDates === false) for (const k of ["DueDate", "StartDate", "InternalTargetDate"]) delete out[k];
  const subs = readSubtasks(row.Subtasks);
  if (subs.length) out.Subtasks = writeSubtasks(subs.map((x, i) => ({ ...x, id: `${c.key}-${i + 1}`, done: false })));
  return { ...out, Key: c.key, Title: `${s(row.Title) || "Task"} (copy)`.slice(0, 255), Status: "Open", Version: 1, Created: c.now, CreatedBy: c.user, Updated: c.now };
}

/** Moving a task to another client (or to none, under a practice category). A job or parent task belongs to the old client, so the link goes. */
export function movePatch(row: Row, to: { clientKey: string; category?: string }, now: string): Row | { error: string } {
  const from = s(row.ClientKey);
  if (s(row.PortalRequestId)) return { error: "This task has been shared with the client through the portal, so it stays with them." };
  if (!to.clientKey && !to.category) return { error: "Choose a client, or a category for practice work." };
  if (to.clientKey === from && (to.clientKey || s(row.Category) === to.category)) return { error: "It's already there." };
  const patch: Row = { ClientKey: to.clientKey, Category: to.clientKey ? "" : to.category || "", Version: (Number(row.Version) || 0) + 1, Updated: now };
  if (to.clientKey !== from) { patch.JobKey = ""; patch.ParentTaskKey = ""; }
  if (s(row.Area) === "inbox" || s(row.Area) === "client" || s(row.Area) === "practice") patch.Area = to.clientKey ? "client" : "practice";
  return patch;
}

export type MergePlan = { keep: Row; from: Row; keepPatch: Row; fromPatch: Row; note: string };

/** Merging `from` into `keep`: the kept task gets the other's description, checklist, people, watchers and tags; the other is cancelled with a note
 *  saying where it went. Its history stays where it is. Both must be open, for the same client, and not shared through the portal. */
export function mergePlan(keep: Row, from: Row, c: { user: string; now: string }): MergePlan | { error: string } {
  if (s(keep.Key) === s(from.Key)) return { error: "Choose a different task to merge with." };
  if (isDone(keep) || isDone(from)) return { error: "Both tasks need to be open." };
  if (s(from.PortalRequestId)) return { error: "That task has been shared with the client through the portal, so it can't be merged away." };
  if (s(keep.ClientKey) !== s(from.ClientKey)) return { error: "Only tasks for the same client can be merged." };
  if ((s(keep.PrivacyLevel) === "private") !== (s(from.PrivacyLevel) === "private")) return { error: "A private task can only be merged with another private task." };
  const join = (a: unknown, b: unknown) => { const seen = new Set<string>(); return [...names(a), ...names(b)].filter((x) => !seen.has(x.toLowerCase()) && !!seen.add(x.toLowerCase())).join("; "); };
  const owner = s(keep.AssignedUser), otherOwner = s(from.AssignedUser);
  const people = join(keep.People, [s(from.People), otherOwner && otherOwner.toLowerCase() !== owner.toLowerCase() ? otherOwner : ""].filter(Boolean).join("; "));
  const tags = [...new Set([...s(keep.Tags).split(","), ...s(from.Tags).split(",")].map((x) => x.trim()).filter(Boolean))].join(", ");
  const desc = [s(keep.Description || keep.Notes).trim(), `Merged from "${s(from.Title)}" on ${c.now.slice(0, 10)} by ${c.user || "someone"}.${s(from.Description || from.Notes).trim() ? `\n${s(from.Description || from.Notes).trim()}` : ""}`].filter(Boolean).join("\n\n");
  const subs = [...readSubtasks(keep.Subtasks), ...readSubtasks(from.Subtasks).filter((x) => !readSubtasks(keep.Subtasks).some((k) => k.text.trim().toLowerCase() === x.text.trim().toLowerCase()))];
  const due = [s(keep.DueDate).slice(0, 10), s(from.DueDate).slice(0, 10)].filter(Boolean).sort()[0] || "";
  const keepPatch: Row = { Description: desc, Version: (Number(keep.Version) || 0) + 1, Updated: c.now };
  if (people !== s(keep.People)) keepPatch.People = people;
  const watchers = join(keep.Watchers, from.Watchers); if (watchers !== s(keep.Watchers)) keepPatch.Watchers = watchers;
  if (tags !== s(keep.Tags)) keepPatch.Tags = tags;
  if (subs.length !== readSubtasks(keep.Subtasks).length) keepPatch.Subtasks = writeSubtasks(subs);
  if (due && due !== s(keep.DueDate).slice(0, 10)) keepPatch.DueDate = due;
  const note = `Merged into "${s(keep.Title)}".`;
  const fromPatch: Row = { Status: "Cancelled", CompletedDate: c.now.slice(0, 10), CompletedBy: c.user, BlockedReason: note, Version: (Number(from.Version) || 0) + 1, Updated: c.now };
  return { keep, from, keepPatch, fromPatch, note };
}

/** Tasks that `row` could be merged into: open, same client, not itself, best matches (shared words in the title) first. */
export function mergeCandidates(row: Row, tasks: Row[]): Row[] {
  const words = (v: unknown) => new Set(s(v).toLowerCase().split(/\W+/).filter((w) => w.length > 2));
  const mine = words(row.Title);
  return tasks
    .filter((t) => s(t.Key) !== s(row.Key) && !isDone(t) && s(t.ClientKey) === s(row.ClientKey) && (s(t.PrivacyLevel) === "private") === (s(row.PrivacyLevel) === "private"))
    .map((t) => ({ t, n: [...words(t.Title)].filter((w) => mine.has(w)).length }))
    .sort((a, b) => b.n - a.n || s(a.t.Title).localeCompare(s(b.t.Title)))
    .map((x) => x.t);
}
