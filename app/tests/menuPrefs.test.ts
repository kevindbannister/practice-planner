import { test } from "node:test";
import assert from "node:assert/strict";
import { FAVOURITES_MAX, addFavourite, favouritesIn, moveFavourite, readMenuPrefs, removeFavourite, sectionOf, withDefault } from "../src/lib/menuPrefs";
import { NO_FILTERS, matchRow, readCriteria } from "../src/lib/clientFilter";
import { stagesFor } from "../src/lib/clientStage";

test("favourites: added once, moved, removed, and capped", () => {
  let l = addFavourite([], { to: "#/plan/month", label: "Plan · Month" });
  l = addFavourite(l, { to: "#/clients/C1", label: "Acme Ltd" });
  l = addFavourite(l, { to: "#/plan/month", label: "again" });
  assert.deepEqual(l.map((f) => f.to), ["#/plan/month", "#/clients/C1"]);
  // different sections: nothing to swap with
  assert.deepEqual(moveFavourite(l, "#/clients/C1", -1), l);
  assert.deepEqual(moveFavourite(l, "#/plan/month", -1), l);
  assert.deepEqual(removeFavourite(l, "#/plan/month").map((f) => f.to), ["#/clients/C1"]);
  assert.deepEqual(addFavourite(l, { to: "https://evil.example", label: "x" }), l);
  let many = l; for (let i = 0; i < 60; i++) many = addFavourite(many, { to: `#/p${i}`, label: `P${i}` });
  assert.equal(many.length, FAVOURITES_MAX);
});

test("the page a menu item opens on", () => {
  assert.deepEqual(withDefault({}, "clients", "#/clients/active", "#/clients"), { clients: "#/clients/active" });
  assert.deepEqual(withDefault({ clients: "#/clients/active" }, "clients", "#/clients", "#/clients"), {});
  const p = readMenuPrefs(JSON.stringify({ defaults: { clients: "#/clients/active", bad: "javascript:alert(1)" }, favourites: [{ to: "#/plan", label: " Plan " }, { to: 5 }] }));
  assert.deepEqual(p, { defaults: { clients: "#/clients/active" }, favourites: [{ to: "#/plan", label: "Plan" }] });
  assert.deepEqual(readMenuPrefs("not json"), { defaults: {}, favourites: [] });
});

test("clients filter by stage, and saved views keep it", () => {
  const row = (stage: string) => ({ client: { Key: "a", Title: "A" }, groups: [], services: [], attention: false, open: 0, overdue: 0, stage });
  assert.equal(matchRow({ ...NO_FILTERS, stage: "prospect" }, row("prospect")), true);
  assert.equal(matchRow({ ...NO_FILTERS, stage: "prospect" }, row("active")), false);
  assert.equal(matchRow({ ...NO_FILTERS, stage: "active" }, row("")), true);
  assert.equal(readCriteria({ stage: "archived" }).stage, "archived");
  assert.equal(readCriteria({ stage: "nonsense" }).stage, "");
  const m = stagesFor([{ Key: "a", Status: "Archived" }, { Key: "b" }, { Key: "c" }, { Key: "d", Status: "Prospect" }], { onboardings: [{ ClientKey: "c", Status: "draft" }], opportunities: [{ ClientKey: "b" }], jobs: [], clientServices: [] });
  assert.deepEqual([...m.values()], ["archived", "prospect", "onboarding", "prospect"]);
});

test("favourites belong to the menu section their page is in", () => {
  assert.equal(sectionOf("#/clients/C1/details"), "clients");
  assert.equal(sectionOf("#/clients/all?view=Mine"), "clients");
  assert.equal(sectionOf("#/plan/tasks"), "tasks");
  assert.equal(sectionOf("#/plan/month"), "plan");
  assert.equal(sectionOf("#/sales/proposals"), "sales");
  assert.equal(sectionOf("#/compliance/aml"), "compliance");
  assert.equal(sectionOf("#/settings/xero"), "settings");
  assert.equal(sectionOf("#/"), "home");
  const l = [
    { to: "#/clients/C1", label: "Acme" }, { to: "#/plan/month", label: "Month" }, { to: "#/clients/C3", label: "Cole" }, { to: "#/sales", label: "Sales" },
  ];
  assert.deepEqual(favouritesIn(l, "clients").map((f) => f.label), ["Acme", "Cole"]);
  assert.deepEqual(favouritesIn(l, "plan").map((f) => f.label), ["Month"]);
  assert.deepEqual(favouritesIn(l, "reports"), []);
  // moving within Clients steps over the Plan favourite between them, and leaves the others where they are
  assert.deepEqual(moveFavourite(l, "#/clients/C3", -1).map((f) => f.label), ["Cole", "Month", "Acme", "Sales"]);
  assert.deepEqual(moveFavourite(l, "#/clients/C1", 1).map((f) => f.label), ["Cole", "Month", "Acme", "Sales"]);
  assert.deepEqual(moveFavourite(l, "#/clients/C3", 1), l);
});
