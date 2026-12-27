import test from "node:test";
import assert from "node:assert/strict";
import { planAutomations, readRules, triggered } from "../src/lib/automations";

let n = 0; const ctx = { today: "2026-12-10", now: "2026-12-10T09:00:00Z", user: "Kevin", key: (p: string) => `${p}${++n}` };
const rules = readRules([
  { id: "a", name: "New VAT tasks to Alex", when: { on: "created" }, filter: { place: "Client work", tag: "vat" }, steps: [{ do: "assign", who: "Alex" }, { do: "watch", who: "Kevin" }, { do: "due", days: 3 }, { do: "send-email", to: "client@x" }] },
  { id: "b", name: "Done → review", when: { on: "done" }, filter: {}, steps: [{ do: "followUp", title: "Review the work", days: 2, who: "Pat" }, { do: "comment", text: "Ready for review" }] },
  { id: "c", name: "Partner step", when: { on: "status", to: "cs:With the partner" }, filter: {}, steps: [{ do: "person", who: "Pat" }, { do: "priority", value: "high" }, { do: "checklist", text: "Partner sign-off" }] },
  { id: "c", name: "duplicate id is dropped", when: { on: "created" }, steps: [{ do: "tag", value: "x" }] },
  { id: "d", name: "Off", on: false, when: { on: "created" }, steps: [{ do: "tag", value: "x" }] },
  { id: "e", name: "No steps", when: { on: "created" }, steps: [{ do: "nonsense" }] },
]);

test("reading rules: unknown steps (like sending an email) are dropped, ids are unique", () => {
  assert.deepEqual(rules.map((r) => r.id), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(rules[0].steps.map((s) => s.do), ["assign", "watch", "due"]);
  assert.equal(rules[4].steps.length, 0);
});
test("triggers: created with filters, done, status — never for a client action, an off rule, or no steps", () => {
  const vat = { Key: "T1", Title: "VAT Q4", ClientKey: "C1", Tags: "VAT, quarterly", Status: "Open" };
  assert.equal(triggered(rules[0], { kind: "created", after: vat }), true);
  assert.equal(triggered(rules[0], { kind: "created", after: { ...vat, Tags: "" } }), false);
  assert.equal(triggered(rules[0], { kind: "created", after: { ...vat, ClientKey: "", Category: "Admin" } }), false);
  assert.equal(triggered(rules[0], { kind: "created", after: { ...vat, OwnerType: "contact" } }), false);
  assert.equal(triggered(rules[1], { kind: "updated", before: { Status: "Open" }, after: { Status: "Done" } }), true);
  assert.equal(triggered(rules[1], { kind: "updated", before: { Status: "Done" }, after: { Status: "Done", Title: "x" } }), false);
  assert.equal(triggered(rules[2], { kind: "updated", before: { Status: "Open" }, after: { Status: "On hold", CustomStatus: "With the partner" } }), true);
  assert.equal(triggered(rules[3], { kind: "created", after: vat }), false, "off");
  assert.equal(triggered(rules[4], { kind: "created", after: vat }), false, "no steps");
});
test("planning: one patch for the task, follow-up tasks and comments as new rows; nothing that changes nothing", () => {
  const r = planAutomations(rules, { kind: "created", after: { Key: "T1", Title: "VAT Q4", ClientKey: "C1", Tags: "vat", Status: "Open", Watchers: "Kevin", Version: 2 } }, ctx);
  assert.deepEqual(r.patch, { AssignedUser: "Alex", OwnerType: "user", DueDate: "2026-12-13", Version: 3, Updated: ctx.now });
  assert.deepEqual(r.ran.map((x) => [x.rule.id, x.did]), [["a", ["assign it to Alex", "make it due in 3 days"]]]);
  const d = planAutomations(rules, { kind: "updated", before: { Status: "Open" }, after: { Key: "T2", Title: "Accounts", ClientKey: "C2", Status: "Done", AssignedUser: "Kevin", Version: 1 } }, ctx);
  assert.deepEqual(d.patch, {});
  assert.equal(d.tasks.length, 1);
  assert.equal(d.tasks[0].Title, "Review the work"); assert.equal(d.tasks[0].AssignedUser, "Pat"); assert.equal(d.tasks[0].ClientKey, "C2"); assert.equal(d.tasks[0].DueDate, "2026-12-12"); assert.equal(d.tasks[0].Status, "Open");
  assert.equal(d.comments[0].Body, "Ready for review"); assert.equal(d.comments[0].CreatedBy, "Automation: Done → review");
  const p = planAutomations(rules, { kind: "updated", before: { Status: "Open" }, after: { Key: "T3", Status: "On hold", CustomStatus: "With the partner", Subtasks: JSON.stringify([{ id: "s", text: "partner sign-off", done: false }]) } }, ctx);
  assert.deepEqual(Object.keys(p.patch).sort(), ["People", "Priority", "Updated", "Version"]);
});
