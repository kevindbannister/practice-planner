import test from "node:test";
import assert from "node:assert/strict";
import { applyExtra, NO_EXTRA, peopleOf, isFiltered } from "../src/lib/work/taskFilters";
import { readTask } from "../src/lib/work/model";

const T = (o: Record<string, unknown>) => readTask({ Key: "T", Title: "x", ClientKey: "C1", Status: "Open", ...o });
const name = (k: string) => ({ C1: "Acme Ltd", C2: "Bright Co" } as Record<string, string>)[k] || "";
const today = "2026-12-02";
const list = [T({ Key: "a", Title: "Chase bank", DueDate: "2026-11-30", Priority: "high", InternalOwner: "Pat" }), T({ Key: "b", Title: "Send letter", ClientKey: "C2", DueDate: "2026-12-05" }), T({ Key: "c", Title: "Plan meeting", ClientKey: "C2" })];
const keys = (e: Partial<typeof NO_EXTRA>) => applyExtra(list, { ...NO_EXTRA, ...e }, today, name).map((t) => t.key);

test("each extra filter narrows the tasks", () => {
  assert.deepEqual(keys({}), ["a", "b", "c"]);
  assert.deepEqual(keys({ client: "C2" }), ["b", "c"]);
  assert.deepEqual(keys({ due: "overdue" }), ["a"]);
  assert.deepEqual(keys({ due: "week" }), ["b"]);
  assert.deepEqual(keys({ due: "none" }), ["c"]);
  assert.deepEqual(keys({ priority: "high" }), ["a"]);
  assert.deepEqual(keys({ person: "Pat" }), ["a"]);
});
test("search matches the title and the client's name, all words", () => {
  assert.deepEqual(keys({ q: "bright" }), ["b", "c"]);
  assert.deepEqual(keys({ q: "bright letter" }), ["b"]);
  assert.deepEqual(keys({ q: "nothing" }), []);
});
test("people list and filtered flag", () => {
  assert.ok(peopleOf(list).includes("Pat")); assert.equal(isFiltered(NO_EXTRA), false); assert.equal(isFiltered({ ...NO_EXTRA, q: "a" }), true);
});
