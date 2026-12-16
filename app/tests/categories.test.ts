import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CATEGORIES, categoryProblem, rankMatches, readCategories, whoOfValue, whoValue } from "../src/lib/work/categories";
import { newTaskRow, readTask } from "../src/lib/work/model";
import { applyExtra, NO_EXTRA } from "../src/lib/work/taskFilters";
import { groupTasks } from "../src/lib/work/tasks";
import { groupPrefill } from "../src/lib/work/taskPage";

test("task categories: a starting list until saved, then the practice's own, tidied", () => {
  assert.deepEqual(readCategories(undefined), DEFAULT_CATEGORIES);
  assert.deepEqual(readCategories(["  Admin ", "admin", "", "Marketing", 3]), ["Admin", "Marketing", "3"]);
  assert.deepEqual(readCategories([]), []);
  assert.equal(categoryProblem("marketing", ["Admin", "Marketing"]), "There's already a category called marketing.");
  assert.equal(categoryProblem("Marketing", ["Admin", "Marketing"], "Marketing"), "");
  assert.equal(categoryProblem("  ", []), "Give the category a name.");
  assert.deepEqual(whoOfValue(whoValue({ category: "Sales" })), { category: "Sales" });
  assert.deepEqual(whoOfValue("c:C1"), { clientKey: "C1" });
});

test("searching for a client puts names that start with what's typed first", () => {
  const names = ["Brown & Co", "Acme Ltd", "The Bakery", "Abbott Brothers"];
  assert.deepEqual(rankMatches(names, "b", (x) => x), ["Brown & Co", "Abbott Brothers", "The Bakery"]);
  assert.deepEqual(rankMatches(names, "kery", (x) => x), ["The Bakery"]);
  assert.deepEqual(rankMatches(names, "zz", (x) => x), []);
});

test("a task for a category has no client, is practice work, and groups and filters under its category", () => {
  const ctx = { user: "me", now: "2026-12-16T09:00:00Z", key: "T1" };
  const { row } = newTaskRow({ title: "Post on LinkedIn", category: "Marketing" }, ctx);
  assert.equal(row!.Area, "practice"); assert.equal(row!.Category, "Marketing"); assert.equal(row!.ClientKey, "");
  assert.equal(newTaskRow({ title: "x", clientKey: "C1", category: "Marketing" }, ctx).row!.Category, undefined);
  const list = [readTask(row!), readTask({ Key: "T2", Title: "Year end", ClientKey: "C1" })];
  const g = groupTasks(list, "client", { today: "2026-12-16", clientTitle: () => "Acme" });
  assert.deepEqual(g.map((x) => `${x.key}=${x.label}`), ["C1=Acme", "cat:Marketing=Marketing"]);
  assert.deepEqual(groupPrefill("client", "cat:Marketing", { today: "2026-12-16" }), { category: "Marketing" });
  assert.deepEqual(applyExtra(list, { ...NO_EXTRA, client: "cat:Marketing" }, "2026-12-16", () => "").map((t) => t.key), ["T1"]);
  assert.deepEqual(applyExtra(list, { ...NO_EXTRA, q: "marketing" }, "2026-12-16", () => "").map((t) => t.key), ["T1"]);
});
