// Jobs that can be worked on now, shaped like tasks so every view of a client's tasks can show them next to the one-off tasks. Only jobs that are open, not
// on hold, and past their "can start" date (the same rule as the Deadlines list) are included. These are read-only stand-ins: the job itself is never changed here.
import type { Row } from "../schema";
import { isOnHold, isOpen } from "../domain";
import { StartRule, notReady, readyOn, startRuleFor } from "../jobBands";
import { WorkTask } from "./model";

export const JOB_PREFIX = "job:";
export const isJobItem = (t: Pick<WorkTask, "key">) => t.key.startsWith(JOB_PREFIX);
export const jobKeyOf = (t: Pick<WorkTask, "key">) => (isJobItem(t) ? t.key.slice(JOB_PREFIX.length) : "");

const day = (v: unknown) => String(v ?? "").slice(0, 10);

/** The client's jobs that can be worked on today and aren't finished, as task-shaped items. */
export function readyJobItems(jobs: Row[], clientKey: string | undefined, rules: Record<string, StartRule>, today: string): WorkTask[] {
  return jobs
    .filter((j) => (!clientKey || j.ClientKey === clientKey) && isOpen(j as { Status?: string }) && !isOnHold(j as { Status?: string }) && !notReady(j, startRuleFor(rules, String(j.ServiceKey || "")), today))
    .map((j) => {
      const key = String(j.Key);
      return {
        key: JOB_PREFIX + key, title: String(j.Title || j.ServiceKey || key), description: "", area: "client", parentKey: "", clientKey: String(j.ClientKey || ""), jobKey: key, projectKey: "", category: "", meetingKey: "",
        ownerType: "user", owner: String(j.Owner || ""), people: [], watchers: [], responsible: "", createdBy: "", created: readyOn(j, startRuleFor(rules, String(j.ServiceKey || ""))) || "", updated: "",
        status: String(j.Status) === "In progress" ? "In progress" : "Open", priority: "", dueDate: day(j.Deadline), startDate: "", internalTarget: "", clientAgreed: "", legacyPlanned: "",
        completedAt: "", completedBy: "", blockedReason: "", waitingSince: "", followUpDate: "", recurrence: "", privacy: "shared", tags: [], version: 0, captureKey: "", legacy: false,
      } as WorkTask;
    });
}

/** Tasks linked to one of these jobs sit under it (unless they are already a smaller task of another task). */
export function nestUnderJobs(tasks: WorkTask[], jobs: WorkTask[]): WorkTask[] {
  const by = new Map(jobs.map((j) => [j.jobKey, j.key]));
  return tasks.map((t) => (!t.parentKey && t.jobKey && by.has(t.jobKey) ? { ...t, parentKey: by.get(t.jobKey)! } : t));
}
