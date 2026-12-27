// The practice's own task statuses ("With the partner", "Ready to file"…). Each one means one of the built-in statuses, which is what's saved in Status,
// so every list, filter, count and rule that looks at Status keeps working. The name is kept beside it in CustomStatus, and shown instead.
// Only for the practice's own work: an action for the client follows the request-and-check steps, which stay as they are.
import { Row } from "../schema";
import { clientFolder, LETTERS_FOLDER } from "../comms";

export const CUSTOM_STATUSES_KEY = "tasks.customStatuses";
export const MEANS = ["Open", "In progress", "On hold", "Done"] as const;
export type Means = (typeof MEANS)[number];
/** `for` is where the status is offered: empty for every task, or practice categories and "Client work". */
export type CustomStatus = { name: string; means: Means; for: string[] };
export const CLIENT_WORK = "Client work";
export const MAX_STATUSES = 20;

const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
export const tidyStatus = (v: string) => v.replace(/\s+/g, " ").trim().slice(0, 30);
const BUILT_IN = ["open", "in progress", "on hold", "done", "cancelled", "complete", "waiting", "requested", "submitted"];

export function readCustomStatuses(v: unknown): CustomStatus[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: CustomStatus[] = [];
  for (const x of v) {
    const name = tidyStatus(s((x as CustomStatus)?.name));
    const means = (MEANS as readonly string[]).includes(s((x as CustomStatus)?.means)) ? ((x as CustomStatus).means as Means) : "In progress";
    if (!name || seen.has(name.toLowerCase()) || BUILT_IN.includes(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, means, for: Array.isArray((x as CustomStatus).for) ? (x as CustomStatus).for.map(s).filter(Boolean).slice(0, 30) : [] });
    if (out.length >= MAX_STATUSES) break;
  }
  return out;
}

export function statusProblem(name: string, list: CustomStatus[], was = ""): string {
  const n = tidyStatus(name);
  if (!n) return "Give the status a name.";
  if (BUILT_IN.includes(n.toLowerCase())) return `"${n}" is already one of the built-in statuses.`;
  if (list.some((x) => x.name.toLowerCase() === n.toLowerCase() && x.name !== was)) return `There's already a status called ${n}.`;
  if (!was && list.length >= MAX_STATUSES) return `You can have up to ${MAX_STATUSES} of your own statuses.`;
  return "";
}

/** The practice's statuses that can be used on this task. */
export function statusesFor(list: CustomStatus[], t: { ownerType?: string; clientKey?: string; category?: string }): CustomStatus[] {
  if ((t.ownerType || "user") !== "user") return [];
  const where = t.clientKey ? CLIENT_WORK : s(t.category);
  return list.filter((x) => !x.for.length || x.for.some((f) => f.toLowerCase() === where.toLowerCase()));
}

/** What a task's status reads as: its own status while it still means what's saved, otherwise the built-in one (someone changed it elsewhere). */
export function shownStatus(row: Row, list: CustomStatus[]): string {
  const cs = s(row.CustomStatus), st = s(row.Status) || "Open";
  const def = list.find((x) => x.name === cs);
  return def && def.means === st ? def.name : st;
}

/** Choosing a status in the task card: "cs:<name>" is one of the practice's, anything else is built in (and clears the practice's). */
export function pickStatus(value: string, list: CustomStatus[]): { status: string; custom: string } | null {
  if (!value.startsWith("cs:")) return { status: value, custom: "" };
  const def = list.find((x) => x.name === value.slice(3));
  return def ? { status: def.means, custom: def.name } : null;
}

// ------------------------------------------------------------------ files on tasks

export type TaskFile = { name: string; url: string; path?: string; size?: number; added: string; by: string };
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_FILES = 30;

export function readTaskFiles(v: unknown): TaskFile[] {
  try {
    const a = JSON.parse(s(v) || "[]");
    return Array.isArray(a) ? a.filter((f) => f && /^https:\/\//i.test(s(f.url)) && s(f.name)).slice(0, MAX_FILES).map((f) => ({ name: s(f.name).slice(0, 200), url: s(f.url), path: f.path ? s(f.path) : undefined, size: Number(f.size) || undefined, added: s(f.added), by: s(f.by) })) : [];
  } catch { return []; }
}

/** A file name that is safe in OneDrive: no path parts or reserved characters, and not empty. */
export const safeFileName = (n: string) => n.split(/[\\/]/).pop()!.replace(/[:*?"<>|#%{}~&]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "file";

/** Where an uploaded file goes: the client's folder (Letters and documents), in Task files. A task with no client keeps it under Practice. */
export function taskFilePath(clientTitle: string, fileName: string): string {
  return `${LETTERS_FOLDER}/${clientTitle ? clientFolder(clientTitle) : "Practice"}/Task files/${safeFileName(fileName)}`;
}

/** Adding a file or a link to a task. Only https links, no duplicates, a limit on how many. */
export function addFile(list: TaskFile[], f: TaskFile): TaskFile[] | { error: string } {
  if (!/^https:\/\//i.test(f.url)) return { error: "Links need to start with https://" };
  if (!f.name.trim()) return { error: "Give it a name." };
  if (list.length >= MAX_FILES) return { error: `A task can have up to ${MAX_FILES} files.` };
  if (list.some((x) => x.url === f.url)) return { error: "That file is already on this task." };
  return [...list, { ...f, name: f.name.trim().slice(0, 200) }];
}
