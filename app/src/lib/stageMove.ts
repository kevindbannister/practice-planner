// Moving a job to a chosen stage from a quick menu (the status button on the Jobs page), following the same rules as the
// job panel: reaching a "records received" stage notes the records as in, reaching the stage where the client has it
// starts the wait (with the usual finalising time and no call booked yet), and going back before that makes it a whole job again.
import { Row } from "./schema";
import { isOpen } from "./domain";
import { finaliseDefault, firstWaitStage, inFinalise, isWaitStage, stageAt, unwaitPatch, waitPatch } from "./waiting";

export type StageMove = { kind: "save"; patch: Row } | { kind: "none" };

/** The stages in order, for the menu. */
export const orderedStages = (stages: Row[]): Row[] => [...stages].sort((a, b) => Number(a.StageNo) - Number(b.StageNo));

/** The job's current stage number, kept within the stages the type of work has. */
export const currentStage = (job: Row, stages: Row[]): number => Math.min(Math.max(1, Number(job.StageNo || 1)), Math.max(stages.length, 1));

/** What choosing stage n does: the change to save, or nothing (it's already there, or there's no such stage). */
export function stageMove(job: Row, stages: Row[], n: number, today: string, services: Row[] = []): StageMove {
  const ordered = orderedStages(stages);
  const current = currentStage(job, ordered);
  if (n === current || n < 1 || n > Math.max(ordered.length, 1)) return { kind: "none" };
  const target = stageAt(ordered, n) || ordered[n - 1];
  const name = String(target?.Title || "");
  const patch: Row = { StageNo: n, StageName: name };
  if (/received/i.test(name) && !job.RecordsReceived) patch.RecordsReceived = today;
  // the client has it now: the wait starts, with the usual time to finalise and no call booked yet (set one in the job if needed)
  if (isWaitStage(target) && !inFinalise(job) && isOpen(job as { Status?: string })) {
    return { kind: "save", patch: waitPatch(job, patch, "", finaliseDefault(String(job.ServiceKey || ""), services), today, services) };
  }
  const first = firstWaitStage(ordered);
  if (inFinalise(job) && first !== undefined && n < first) Object.assign(patch, unwaitPatch());
  return { kind: "save", patch };
}
