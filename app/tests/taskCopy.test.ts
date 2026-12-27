import test from "node:test";
import assert from "node:assert/strict";
import { duplicateRow, mergeCandidates, mergePlan, movePatch } from "../src/lib/work/taskCopy";
import { ignoreKey, keyAction, matchCommands } from "../src/lib/shortcuts";

const ctx = { user: "Kevin", now: "2026-12-10T10:00:00Z", key: "T9" };
const task = { Key: "T1", Title: "Payroll query", ClientKey: "C1", JobKey: "J1", AssignedUser: "Alex", Status: "Waiting", DueDate: "2026-12-20", People: "Pat", Tags: "payroll",
  Subtasks: JSON.stringify([{ id: "a", text: "Ring client", done: true }, { id: "b", text: "Fix code", done: false }]), ActualHours: 3, CompletedDate: "", PortalRequestId: "", Version: 4, CaptureKey: "cap1", Notes: "n" };

test("a copy keeps the work but not its progress", () => {
  const r = duplicateRow(task, ctx);
  assert.equal(r.Key, "T9"); assert.equal(r.Title, "Payroll query (copy)"); assert.equal(r.Status, "Open"); assert.equal(r.Version, 1);
  assert.equal(r.ClientKey, "C1"); assert.equal(r.AssignedUser, "Alex"); assert.equal(r.People, "Pat"); assert.equal(r.DueDate, "2026-12-20");
  assert.equal(r.ActualHours, undefined); assert.equal(r.CaptureKey, undefined); assert.equal(r.CreatedBy, "Kevin");
  assert.deepEqual(JSON.parse(String(r.Subtasks)).map((x: { done: boolean }) => x.done), [false, false]);
  assert.equal(duplicateRow(task, ctx, { withDates: false }).DueDate, undefined);
});
test("moving to another client drops the job link; a portal task stays put", () => {
  const p = movePatch(task, { clientKey: "C2" }, "now") as Record<string, unknown>;
  assert.equal(p.ClientKey, "C2"); assert.equal(p.JobKey, ""); assert.equal(p.Version, 5);
  assert.equal((movePatch(task, { clientKey: "", category: "Admin" }, "now") as Record<string, unknown>).Category, "Admin");
  assert.ok("error" in movePatch({ ...task, PortalRequestId: "R1" }, { clientKey: "C2" }, "now"));
  assert.ok("error" in movePatch(task, { clientKey: "C1" }, "now"));
});
test("merging: description, checklist, people, watchers, tags and the earlier date go across; the other is cancelled", () => {
  const keep = { Key: "T2", Title: "Payroll for December", ClientKey: "C1", AssignedUser: "Kevin", Status: "Open", DueDate: "2026-12-31", Description: "Main", Subtasks: JSON.stringify([{ id: "x", text: "fix code", done: false }]), Watchers: "Sam", Version: 1 };
  const p = mergePlan(keep, task, ctx);
  assert.ok(!("error" in p));
  if ("error" in p) return;
  assert.match(String(p.keepPatch.Description), /^Main\n\nMerged from "Payroll query" on 2026-12-10 by Kevin\.\nn$/);
  assert.equal(p.keepPatch.People, "Pat; Alex"); assert.equal(p.keepPatch.Tags, "payroll"); assert.equal(p.keepPatch.DueDate, "2026-12-20");
  assert.equal(JSON.parse(String(p.keepPatch.Subtasks)).length, 2, "the same checklist line isn't added twice");
  assert.equal(p.keepPatch.Watchers, undefined);
  assert.equal(p.fromPatch.Status, "Cancelled"); assert.equal(p.fromPatch.BlockedReason, 'Merged into "Payroll for December".');
  assert.ok("error" in mergePlan(keep, { ...task, ClientKey: "C2" }, ctx));
  assert.ok("error" in mergePlan(keep, { ...task, PortalRequestId: "R" }, ctx));
  assert.ok("error" in mergePlan({ ...keep, Status: "Done" }, task, ctx));
  assert.deepEqual(mergeCandidates(task, [keep, { Key: "T3", Title: "Other", ClientKey: "C1", Status: "Open" }, { Key: "T4", Title: "Payroll", ClientKey: "C2", Status: "Open" }, task]).map((t) => t.Key), ["T2", "T3"]);
});
test("keys: G then a letter, N, /, ? — and nothing while typing", () => {
  assert.deepEqual(keyAction("", "g"), { pending: "g" });
  assert.deepEqual(keyAction("g", "j"), { pending: "", action: { go: "#/jobs" } });
  assert.deepEqual(keyAction("g", "z"), { pending: "" });
  assert.deepEqual(keyAction("", "N"), { pending: "", action: { do: "newTask" } });
  assert.deepEqual(keyAction("", "?"), { pending: "", action: { do: "help" } });
  assert.equal(ignoreKey({ ctrlKey: false, metaKey: false, altKey: false, target: { tagName: "INPUT", type: "text" } }), true);
  assert.equal(ignoreKey({ ctrlKey: false, metaKey: false, altKey: false, target: { tagName: "INPUT", type: "checkbox" } }), false);
  assert.equal(ignoreKey({ ctrlKey: true, metaKey: false, altKey: false, target: { tagName: "DIV" } }), true);
  assert.equal(ignoreKey({ ctrlKey: false, metaKey: false, altKey: false, target: { tagName: "DIV", isContentEditable: true } }), true);
});
test("commands: words match the start of words; > lists them all", () => {
  assert.deepEqual(matchCommands("new ta").map((c) => c.key), ["new-task"]);
  assert.deepEqual(matchCommands("go jobs").map((c) => c.key), ["go-j"]);
  assert.ok(matchCommands("notif").some((c) => c.key === "go-notify"));
  assert.ok(matchCommands(">").length > 10);
  assert.deepEqual(matchCommands(""), []);
});
