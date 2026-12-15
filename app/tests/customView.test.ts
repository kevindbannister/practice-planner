import { test } from "node:test";
import assert from "node:assert/strict";
import { CustomDef, addDef, displayValue, matchCustom, mergeValues, readDefs, saveValues, valueProblem } from "../src/lib/customFields";
import { compareField, fieldBits, fieldGroups, fieldId, fieldOf, groupFields, isFieldId, moveField, readFieldList, shownFields, sortFields, toggleField, valuesByKey, withProgress } from "../src/lib/customView";

const defs: CustomDef[] = readDefs([
  { label: "Complexity", type: "choice", appliesTo: "job", options: ["Simple", "Normal", "Hard"] },
  { label: "Bank lines", type: "number", appliesTo: "job" },
  { label: "Signed", type: "yesno", appliesTo: "job" },
  { label: "Effort", type: "choice", appliesTo: "task", options: ["Quick", "Long"] },
  { label: "Notes", type: "text", appliesTo: "client" },
]);

test("fields can be on tasks as well as clients and jobs", () => {
  assert.deepEqual(defs.map((d) => d.appliesTo), ["job", "job", "job", "task", "client"]);
  assert.equal(readDefs([{ label: "X", type: "text", appliesTo: "elsewhere" }])[0].appliesTo, "client");
});

test("field ids are checked", () => {
  assert.equal(fieldId("complexity"), "cf:complexity");
  assert.ok(isFieldId("cf:bank_lines"));
  assert.ok(!isFieldId("cf:Bad Key") && !isFieldId("type") && !isFieldId(3));
  assert.equal(fieldOf(defs, "job", "cf:complexity")?.label, "Complexity");
  assert.equal(fieldOf(defs, "task", "cf:complexity"), undefined, "a job field isn't a task field");
});

test("only fields with set answers can group; any can order", () => {
  assert.deepEqual(groupFields(defs, "job").map(([, l]) => l), ["Complexity", "Signed"]);
  assert.deepEqual(sortFields(defs, "job").map(([, l]) => l), ["Complexity", "Bank lines", "Signed"]);
  assert.deepEqual(groupFields(defs, "task").map(([k]) => k), ["cf:effort"]);
});

test("groups follow the choices, with no value last", () => {
  const items = [{ k: "a", v: { complexity: "Hard" } }, { k: "b", v: {} }, { k: "c", v: { complexity: "Simple" } }, { k: "d", v: { complexity: "Hard" } }, { k: "e", v: { complexity: "Gone" } }];
  const g = fieldGroups(items, defs[0], (i) => i.v);
  assert.deepEqual(g.map((x) => [x.label, x.items.map((i) => i.k).join("")]), [["Simple", "c"], ["Hard", "ad"], ["Complexity: not set", "be"]]);
  const yn = fieldGroups([{ v: { signed: "no" } }, { v: { signed: "yes" } }], defs[2], (i) => i.v);
  assert.deepEqual(yn.map((x) => x.label), ["Yes", "No"]);
});

test("ordering by a field keeps empty values last either way", () => {
  const n = defs[1];
  const vals = ["40", "", "900", "120"];
  const by = (dir: number) => [...vals].sort((a, b) => compareField(n, a, b, dir));
  assert.deepEqual(by(1), ["40", "120", "900", ""]);
  assert.deepEqual(by(-1), ["900", "120", "40", ""]);
  assert.ok(compareField(defs[0], "Simple", "Hard", 1) < 0, "choices run in the order they were set up");
});

test("what a card shows", () => {
  const shown = shownFields(defs, "job", ["bank_lines", "gone", "complexity"]);
  assert.deepEqual(shown.map((d) => d.label), ["Bank lines", "Complexity"]);
  assert.deepEqual(fieldBits(shown, { complexity: "Hard" }, false).map((b) => `${b.label}=${b.text}`), ["Complexity=Hard"]);
  assert.deepEqual(fieldBits(shown, { complexity: "Hard" }, true).map((b) => `${b.label}=${b.text}`), ["Bank lines=–", "Complexity=Hard"]);
  assert.deepEqual(fieldBits(shownFields(defs, "job", ["signed"]), { signed: "yes" }, false)[0].text, "Yes");
});

test("ticking and moving fields", () => {
  assert.deepEqual(toggleField(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggleField(["a", "b"], "a"), ["b"]);
  assert.deepEqual(moveField(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
  assert.deepEqual(moveField(["a", "b"], "a", -1), ["a", "b"], "the first can't go further up");
  assert.deepEqual(readFieldList(["a", "a", 3, "Bad Key", "b"]), ["a", "b"]);
});

test("values by item", () => {
  const m = valuesByKey([{ Kind: "job", EntityKey: "J1", Json: '{"x":"1","n":2}' }, { Kind: "client", EntityKey: "J1", Json: '{"x":"2"}' }, { Kind: "job", EntityKey: "J2", Json: "broken" }], "job");
  assert.deepEqual(m.get("J1"), { x: "1", n: "2" });
  assert.equal(m.has("J2"), false);
});

// ---- the newer field types

const more: CustomDef[] = readDefs([
  { label: "Areas", type: "labels", appliesTo: "job", options: ["Bank", "VAT|x", "Payroll"] },
  { label: "Fee agreed", type: "money", appliesTo: "client" },
  { label: "Reviewer", type: "person", appliesTo: "job" },
  { label: "Email", type: "email", appliesTo: "client" },
  { label: "Phone", type: "phone", appliesTo: "client" },
  { label: "Site", type: "url", appliesTo: "client" },
  { label: "Story", type: "longtext", appliesTo: "client" },
  { label: "Done", type: "progress", appliesTo: "job" },
  { label: "Client progress", type: "progress", appliesTo: "client" },
]);
const byLabel = (l: string) => more.find((d) => d.label === l)!;

test("the newer types are read, and progress never goes on clients", () => {
  assert.equal(more.length, 8);
  assert.ok(!more.some((d) => d.label === "Client progress"));
  assert.deepEqual(byLabel("Areas").options, ["Bank", "VAT/x", "Payroll"], "the separator can't be in a choice");
  assert.match(addDef([], { label: "P", type: "progress", appliesTo: "client", options: [], help: "" }).problem || "", /only go on jobs or tasks/);
  assert.match(addDef([], { label: "L", type: "labels", appliesTo: "job", options: ["One"], help: "" }).problem || "", /at least two/);
});

test("typed values are checked", () => {
  assert.equal(valueProblem(byLabel("Fee agreed"), "£1,250.50"), "");
  assert.match(valueProblem(byLabel("Fee agreed"), "lots"), /amount/);
  assert.match(valueProblem(byLabel("Email"), "nope"), /email/);
  assert.equal(valueProblem(byLabel("Email"), "a@b.co"), "");
  assert.match(valueProblem(byLabel("Phone"), "12"), /phone/);
  assert.equal(valueProblem(byLabel("Phone"), "+44 (0)1234 567890"), "");
  assert.match(valueProblem(byLabel("Site"), "not a site"), /website/);
  assert.match(valueProblem(byLabel("Areas"), "Bank|Tax"), /isn't one of the choices/);
  assert.match(valueProblem(byLabel("Story"), "x".repeat(2001)), /too long/);
});

test("values are tidied as they are saved, and progress is never stored", () => {
  const all = [...more];
  const job = saveValues(all, "job", "J1", "C1", {}, { areas: "Payroll|Bank", done: "50", reviewer: "Sam" }, undefined, () => "K", "now");
  assert.deepEqual(JSON.parse(String(job.row.Json)), { areas: "Bank|Payroll", reviewer: "Sam" });
  const cl = saveValues(all, "client", "C1", "C1", {}, { fee_agreed: "£1,250.5", email: "Me@X.com", site: "x.com" }, undefined, () => "K", "now");
  assert.deepEqual(JSON.parse(String(cl.row.Json)), { fee_agreed: "1250.50", email: "me@x.com", site: "https://x.com" });
});

test("values read as people expect", () => {
  assert.equal(displayValue(byLabel("Fee agreed"), "1250.50"), "£1,250.50");
  assert.equal(displayValue(byLabel("Areas"), "Bank|Payroll"), "Bank, Payroll");
  assert.equal(displayValue(byLabel("Done"), "33.4"), "33%");
  assert.equal(displayValue(byLabel("Site"), "https://x.com/"), "x.com");
  assert.equal(mergeValues(more, "client", { fee_agreed: "10" })["client.custom.fee_agreed"], "£10.00");
  assert.equal("job.custom.done" in mergeValues(more, "job", {}), false, "progress has no merge field");
});

test("client filters on the newer types", () => {
  assert.ok(matchCustom(more, [{ key: "fee_agreed", min: 1000 }], { fee_agreed: "1250.00" }));
  assert.ok(!matchCustom(more, [{ key: "fee_agreed", max: 1000 }], { fee_agreed: "1250.00" }));
  assert.ok(matchCustom(more, [{ key: "email", is: "example" }], { email: "a@example.com" }));
});

test("people group, labels don't; progress and money order", () => {
  assert.deepEqual(groupFields(more, "job").map(([, l]) => l), ["Reviewer"]);
  assert.deepEqual(sortFields(more, "job").map(([, l]) => l), ["Reviewer", "Done"]);
  const g = fieldGroups([{ v: { reviewer: "Sam" } }, { v: {} }, { v: { reviewer: "Ali" } }], byLabel("Reviewer"), (i) => i.v);
  assert.deepEqual(g.map((x) => x.label), ["Ali", "Sam", "Reviewer: not set"]);
  assert.ok(compareField(byLabel("Fee agreed"), "900.00", "1250.00", 1) < 0, "money compares as amounts");
  assert.deepEqual(withProgress({ a: "1" }, more, "job", 66.6), { a: "1", done: "67" });
  assert.deepEqual(withProgress({ a: "1" }, more, "task", 50), { a: "1" }, "no task progress field, nothing added");
});
