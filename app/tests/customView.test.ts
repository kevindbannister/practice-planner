import { test } from "node:test";
import assert from "node:assert/strict";
import { CustomDef, readDefs } from "../src/lib/customFields";
import { compareField, fieldBits, fieldGroups, fieldId, fieldOf, groupFields, isFieldId, moveField, readFieldList, shownFields, sortFields, toggleField, valuesByKey } from "../src/lib/customView";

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
