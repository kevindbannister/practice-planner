import { test } from "node:test";
import assert from "node:assert/strict";
import { PRACTICE_ITEMS, itemHref, locate } from "../src/lib/navItems";

const at = (hash: string) => locate(hash.replace(/^#\/?/, "").split("/").filter(Boolean));

test("each Practice menu item opens one page", () => {
  assert.deepEqual(PRACTICE_ITEMS.map((i) => i.key), ["plan", "tasks", "clients", "sales", "comms", "files", "compliance", "reports"]);
  assert.equal(itemHref("tasks"), "#/plan/tasks");
  assert.equal(itemHref("reports"), "#/practice");
});

test("an address finds its menu item and view", () => {
  assert.deepEqual(at("#/plan"), { item: "plan", key: "week" });
  assert.deepEqual(at("#/plan/week"), { item: "plan", key: "week" });
  assert.deepEqual(at("#/plan/tasks"), { item: "tasks", key: "tasks" });
  assert.deepEqual(at("#/plan/history"), { item: "tasks", key: "done" });
  assert.deepEqual(at("#/plan/overview"), { item: "reports", key: "overview" });
  assert.deepEqual(at("#/sales/fees"), { item: "reports", key: "fees" });
  assert.deepEqual(at("#/sales/lead/L1"), { item: "sales", key: "leads" });
  assert.deepEqual(at("#/practice/notes/n1"), { item: "tasks", key: "notes" });
  assert.deepEqual(at("#/aml"), { item: "compliance", key: "a-overview" });
  assert.deepEqual(at("#/compliance/audit"), { item: "compliance", key: "c-audit" });
  assert.deepEqual(at("#/clients/C1"), { item: "clients", key: "" });
  assert.equal(at("#/papers"), undefined);
});
