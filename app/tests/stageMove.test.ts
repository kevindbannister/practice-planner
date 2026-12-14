import { test } from "node:test";
import assert from "node:assert/strict";
import { currentStage, stageMove } from "../src/lib/stageMove";

const stages = [
  { StageNo: 2, Title: "Records received" },
  { StageNo: 1, Title: "Request records" },
  { StageNo: 3, Title: "Prepare draft" },
  { StageNo: 4, Title: "With the client", WaitClient: true },
  { StageNo: 5, Title: "File" },
];
const today = "2026-12-14";
const job = (o: Record<string, unknown> = {}) => ({ Key: "J1", ServiceKey: "SA", Status: "Open", StageNo: 1, ...o });

test("moving to a stage saves its number and name, and notes records in on a received stage", () => {
  assert.deepEqual(stageMove(job(), stages, 3, today), { kind: "save", patch: { StageNo: 3, StageName: "Prepare draft" } });
  assert.deepEqual(stageMove(job(), stages, 2, today), { kind: "save", patch: { StageNo: 2, StageName: "Records received", RecordsReceived: today } });
  assert.deepEqual(stageMove(job({ RecordsReceived: "2026-12-01" }), stages, 2, today), { kind: "save", patch: { StageNo: 2, StageName: "Records received" } });
  // backwards too
  assert.deepEqual(stageMove(job({ StageNo: 3 }), stages, 1, today), { kind: "save", patch: { StageNo: 1, StageName: "Request records" } });
});

test("the same stage, or one that isn't there, does nothing", () => {
  assert.deepEqual(stageMove(job({ StageNo: 3 }), stages, 3, today), { kind: "none" });
  assert.deepEqual(stageMove(job(), stages, 9, today), { kind: "none" });
  assert.equal(currentStage(job({ StageNo: 12 }), stages), 5);
});

test("moves that need a question or an email open the job instead", () => {
  assert.deepEqual(stageMove(job({ StageNo: 3 }), stages, 4, today), { kind: "open", why: "wait" });
  const rules = [{ serviceKey: "SA", stageNo: 2, enabled: true, subject: "", body: "" }];
  assert.deepEqual(stageMove(job({ StageNo: 2 }), stages, 3, today, rules), { kind: "open", why: "email" });
  // going back never sends the email
  assert.equal(stageMove(job({ StageNo: 3 }), stages, 2, today, rules).kind, "save");
});

test("going back before the client had it makes it a whole job again", () => {
  const m = stageMove(job({ StageNo: 5, WaitingSince: "2026-12-01" }), stages, 3, today);
  assert.equal(m.kind, "save");
  assert.equal((m as { patch: Record<string, unknown> }).patch.WaitingSince, "");
  const later = stageMove(job({ StageNo: 4, WaitingSince: "2026-12-01" }), stages, 5, today);
  assert.deepEqual(later, { kind: "save", patch: { StageNo: 5, StageName: "File" } });
});
