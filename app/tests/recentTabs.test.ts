import { test } from "node:test";
import assert from "node:assert/strict";
import { dropRecent, pushRecent, recentLabel } from "../src/lib/recentTabs";

test("recent pages are named by their menu item and view", () => {
  assert.equal(recentLabel([]), "Home");
  assert.equal(recentLabel(["plan"]), "Plan · Week");
  assert.equal(recentLabel(["plan", "month"]), "Plan · Month");
  assert.equal(recentLabel(["sales", "leads"]), "Sales · Leads");
  assert.equal(recentLabel(["clients"]), "Clients · Groups");
  assert.equal(recentLabel(["clients", "acme"], (k) => (k === "acme" ? "Acme Ltd" : undefined)), "Acme Ltd");
  assert.equal(recentLabel(["settings"]), "Settings");
  assert.equal(recentLabel(["comms"]), "Comms · Inbox");
  assert.equal(recentLabel(["comms", "all"]), "Comms · Everything");
});

test("a page comes to the front once, and the list keeps the newest few", () => {
  let l = pushRecent([], { path: "plan", label: "Plan" });
  l = pushRecent(l, { path: "sales", label: "Sales" });
  l = pushRecent(l, { path: "plan", label: "Plan" });
  assert.deepEqual(l.map((t) => t.path), ["plan", "sales"]);
  for (let i = 0; i < 12; i++) l = pushRecent(l, { path: `p${i}`, label: `Page ${i}` }, 8);
  assert.equal(l.length, 8);
  assert.equal(l[0].path, "p11");
  assert.deepEqual(dropRecent(l, "p11").map((t) => t.path)[0], "p10");
});

test("two routes to the same page show once, as the latest visit", () => {
  let l = pushRecent([], { path: "plan", label: "Plan · Week" });
  l = pushRecent(l, { path: "home", label: "Home" });
  l = pushRecent(l, { path: "plan/week", label: "Plan · Week" });
  assert.deepEqual(l.map((t) => t.path), ["plan/week", "home"]);
});
