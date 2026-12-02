import test from "node:test";
import assert from "node:assert/strict";
import { readyJobItems, nestUnderJobs, isJobItem, jobKeyOf } from "../src/lib/work/jobItems";
import { readTask } from "../src/lib/work/model";

const job = (o: Record<string, unknown>) => ({ Key: "J1", ClientKey: "C1", ServiceKey: "VAT", Title: "VAT return", Status: "Open", PeriodEnd: "2026-10-31", Deadline: "2026-12-07", ...o });

test("a job past its start date is offered; one not yet startable, held, finished or another client's is not", () => {
  const today = "2026-12-02";
  const jobs = [job({}), job({ Key: "J2", PeriodEnd: "2026-12-31", Title: "Later" }), job({ Key: "J3", Status: "On hold" }), job({ Key: "J4", Status: "Complete" }), job({ Key: "J5", ClientKey: "C2" })] as never[];
  const out = readyJobItems(jobs, "C1", {}, today);
  assert.deepEqual(out.map((t) => t.key), ["job:J1"]);
  assert.equal(isJobItem(out[0]), true); assert.equal(jobKeyOf(out[0]), "J1"); assert.equal(out[0].dueDate, "2026-12-07");
});

test("tasks linked to a shown job are nested under it; others are left alone", () => {
  const jobs = readyJobItems([job({})] as never[], "C1", {}, "2026-12-02");
  const a = readTask({ Key: "T1", Title: "a", JobKey: "J1", ClientKey: "C1" }), b = readTask({ Key: "T2", Title: "b", JobKey: "J9", ClientKey: "C1" }), c = readTask({ Key: "T3", Title: "c", JobKey: "J1", ParentTaskKey: "T1", ClientKey: "C1" });
  const out = nestUnderJobs([a, b, c], jobs);
  assert.equal(out[0].parentKey, "job:J1"); assert.equal(out[1].parentKey, ""); assert.equal(out[2].parentKey, "T1");
});
