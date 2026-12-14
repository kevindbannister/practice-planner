import { test } from "node:test";
import assert from "node:assert/strict";
import { canReloadQuietly, hasUpdate, readPublished } from "../src/lib/updateCheck";

test("reads the published version safely", () => {
  assert.deepEqual(readPublished({ version: "43.4", build: "abc123" }), { version: "43.4", build: "abc123" });
  assert.equal(readPublished(null), null);
  assert.equal(readPublished("<html>"), null);
  assert.equal(readPublished({ version: "43.4" }), null);
  assert.deepEqual(readPublished({ build: " x " }), { version: "", build: "x" });
});

test("an update is a different build, unless put off", () => {
  const pub = { version: "43.5", build: "new" };
  assert.equal(hasUpdate("old", pub), true);
  assert.equal(hasUpdate("new", pub), false);
  assert.equal(hasUpdate("old", pub, "new"), false);
  assert.equal(hasUpdate("old", null), false);
  assert.equal(hasUpdate("", pub), false);
});

test("reloads by itself only out of sight, with nothing open or typed", () => {
  assert.equal(canReloadQuietly({ hidden: true, typed: false, panelOpen: false }), true);
  assert.equal(canReloadQuietly({ hidden: false, typed: false, panelOpen: false }), false);
  assert.equal(canReloadQuietly({ hidden: true, typed: true, panelOpen: false }), false);
  assert.equal(canReloadQuietly({ hidden: true, typed: false, panelOpen: true }), false);
});
