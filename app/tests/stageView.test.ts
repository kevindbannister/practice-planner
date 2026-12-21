import test from "node:test";
import assert from "node:assert/strict";
import { countLevel, dueText, jobsAtStage, progressLevel, readStageQuery, readWidgets, stageLink, stageView } from "../src/lib/stageView.ts";
import { bandLink, readBandQuery } from "../src/lib/jobBands.ts";

const today = "2026-12-21";
const stages = [
  { Key: "S2", ServiceKey: "ACCS_LTD", StageNo: 2, Title: "Draft accounts" },
  { Key: "S1", ServiceKey: "ACCS_LTD", StageNo: 1, Title: "Records requested", WaitClient: true },
  { Key: "S3", ServiceKey: "ACCS_LTD", StageNo: 3, Title: "Review" },
];
const job = (over: Record<string, unknown>) => ({ Key: "J", ClientKey: "C1", ServiceKey: "ACCS_LTD", StageNo: 1, Deadline: "2027-01-31", ...over });

test("jobs are spread over the stages in stage order, with late ones counted and held ones left out", () => {
  const v = stageView([
    job({ Key: "A", StageNo: 1 }), job({ Key: "B", StageNo: 3, Deadline: "2026-12-15" }), job({ Key: "C", StageNo: 3, Deadline: "2026-12-30" }),
    job({ Key: "D", StageNo: 2, Status: "On hold" }), job({ Key: "E", StageNo: 9 }), job({ Key: "F", StageNo: undefined }),
  ], stages, today);
  assert.deepEqual(v.cells.map((c) => [c.no, c.title, c.wait, c.jobs.map((j) => j.Key), c.late]), [
    [1, "Records requested", true, ["A", "F"], 0],
    [2, "Draft accounts", false, [], 0],
    [3, "Review", false, ["B", "C"], 1],
  ]);
  assert.deepEqual(v.other.map((j) => j.Key), ["E"]);
  assert.equal(v.total, 5);
  assert.equal(stageView([job({ StageNo: 2, Status: "On hold" })], stages, today, true).cells[1].jobs.length, 1);
});

test("block shading follows the count, and progress shading follows the stage's place", () => {
  assert.equal(countLevel(0, 10), -1);
  assert.equal(countLevel(1, 10), 0);
  assert.equal(countLevel(10, 10), 3);
  assert.equal(countLevel(5, 0), 3);
  assert.deepEqual([0, 3, 6, 9, 12].map((i) => progressLevel(i, 13)), [0, 0, 1, 2, 3]);
  assert.equal(progressLevel(0, 1), 0);
});

test("a deadline reads as late, today or a date", () => {
  assert.deepEqual(dueText({ Deadline: "2026-12-15" }, today), { text: "6 days late", late: true });
  assert.deepEqual(dueText({ Deadline: "2026-12-20" }, today), { text: "1 day late", late: true });
  assert.deepEqual(dueText({ Deadline: today }, today), { text: "Due today", late: false });
  assert.equal(dueText({ Deadline: "2027-01-31" }, today).text, "Due 31 Jan");
  assert.deepEqual(dueText({}, today), { text: "No deadline", late: false });
});

test("the Deadlines address for a stage reads back, and is never mistaken for a band count", () => {
  const q = { type: "ACCS_LTD", stage: 3, scope: "mine" as const, holds: false };
  const link = stageLink(q);
  const p = new URLSearchParams(link.split("?")[1]);
  assert.deepEqual(readStageQuery(p), q);
  assert.equal(readBandQuery(p), undefined);
  const band = new URLSearchParams(bandLink({ type: "ACCS_LTD", band: "overdue", days: 14, holds: false, scope: "everyone" }).split("?")[1]);
  assert.equal(readStageQuery(band), undefined);
  assert.equal(readStageQuery(new URLSearchParams("type=VAT&stage=0")), undefined);
  assert.equal(readStageQuery(new URLSearchParams("stage=2")), undefined);
  assert.equal(readStageQuery(new URLSearchParams("type=VAT&stage=2&scope=odd&holds=1"))?.scope, "everyone");
});

test("the jobs at a stage are the ones the stage count is made of", () => {
  const jobs = [job({ Key: "A", StageNo: 3 }), job({ Key: "B", StageNo: 3, Status: "On hold" }), job({ Key: "C", StageNo: 2 }), job({ Key: "D", StageNo: 3, ServiceKey: "VAT" })];
  const o = { jobs, user: "Sam", clientOf: () => undefined, stagesFor: () => stages, clientStages: [] };
  assert.deepEqual(jobsAtStage({ type: "ACCS_LTD", stage: 3, scope: "everyone", holds: false }, o).map((j) => j.Key), ["A"]);
  assert.deepEqual(jobsAtStage({ type: "ACCS_LTD", stage: 3, scope: "everyone", holds: true }, o).map((j) => j.Key), ["A", "B"]);
  assert.deepEqual(jobsAtStage({ type: "ACCS_LTD", stage: 3, scope: "mine", holds: false }, o), []);
});

test("saved widgets are read safely", () => {
  assert.deepEqual(readWidgets(undefined), { bars: { on: false, services: [] }, cards: [], sections: [] });
  assert.deepEqual(readWidgets("junk"), { bars: { on: false, services: [] }, cards: [], sections: [] });
  assert.deepEqual(readWidgets({ bars: { on: true, services: ["VAT", "VAT", 3, ""] }, cards: ["ACCS_LTD", null], sections: ["week", "nope", "today", "week"] }),
    { bars: { on: true, services: ["VAT"] }, cards: ["ACCS_LTD"], sections: ["week", "today"] });
  assert.deepEqual(readWidgets({ bars: { on: "yes" } }).bars.on, false);
});
