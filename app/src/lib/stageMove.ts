// Moving a job to a chosen stage from a quick menu (the status button on the Jobs page), following the same rules as the
// job panel: reaching a "records received" stage notes the records as in, going back before the client had it makes it a
// whole job again, and the moves that need a question answered (the client has it now) or an email offered open the job.
import { Row } from "./schema";
import { isOpen } from "./domain";
import { StageRule, ruleOnMove } from "./stageMail";
import { firstWaitStage, inFinalise, isWaitStage, stageAt, unwaitPatch } from "./waiting";

export type StageMove = { kind: "save"; patch: Row } | { kind: "open"; why: "wait" | "email" } | { kind: "none" };

/** The stages in order, for the menu. */
export const orderedStages = (stages: Row[]): Row[] => [...stages].sort((a, b) => Number(a.StageNo) - Number(b.StageNo));

/** The job's current stage number, kept within the stages the type of work has. */
export const currentStage = (job: Row, stages: Row[]): number => Math.min(Math.max(1, Number(job.StageNo || 1)), Math.max(stages.length, 1));

/** What choosing stage n does: save a change, open the job (when the move needs more), or nothing (it's already there). */
export function stageMove(job: Row, stages: Row[], n: number, today: string, rules: StageRule[] = []): StageMove {
  const ordered = orderedStages(stages);
  const current = currentStage(job, ordered);
  if (n === current || n < 1 || n > Math.max(ordered.length, 1)) return { kind: "none" };
  const target = stageAt(ordered, n) || ordered[n - 1];
  // the client has it now: the panel asks when you're speaking to them first
  if (isWaitStage(target) && !inFinalise(job) && isOpen(job as { Status?: string })) return { kind: "open", why: "wait" };
  // finishing a stage that sends the client an email: the panel offers the email
  if (ruleOnMove(rules, String(job.ServiceKey || ""), current, n)) return { kind: "open", why: "email" };
  const name = String(target?.Title || "");
  const patch: Row = { StageNo: n, StageName: name };
  if (/received/i.test(name) && !job.RecordsReceived) patch.RecordsReceived = today;
  const first = firstWaitStage(ordered);
  if (inFinalise(job) && first !== undefined && n < first) Object.assign(patch, unwaitPatch());
  return { kind: "save", patch };
}
