import { test } from "node:test";
import assert from "node:assert/strict";
import { FAVOURITES_MAX, addFavourite, moveFavourite, readMenuPrefs, removeFavourite, withDefault } from "../src/lib/menuPrefs";
import { NO_FILTERS, matchRow, readCriteria } from "../src/lib/clientFilter";
import { stagesFor } from "../src/lib/clientStage";

test("favourites: added once, moved, removed, and capped", () => {
  let l = addFavourite([], { to: "#/plan/month", label: "Plan · Month" });
  l = addFavourite(l, { to: "#/clients/C1", label: "Acme Ltd" });
  l = addFavourite(l, { to: "#/plan/month", label: "again" });
  assert.deepEqual(l.map((f) => f.to), ["#/plan/month", "#/clients/C1"]);
  assert.deepEqual(moveFavourite(l, "#/clients/C1", -1).map((f) => f.to), ["#/clients/C1", "#/plan/month"]);
  assert.deepEqual(moveFavourite(l, "#/plan/month", -1), l);
  assert.deepEqual(removeFavourite(l, "#/plan/month").map((f) => f.to), ["#/clients/C1"]);
  assert.deepEqual(addFavourite(l, { to: "https://evil.example", label: "x" }), l);
  let many = l; for (let i = 0; i < 40; i++) many = addFavourite(many, { to: `#/p${i}`, label: `P${i}` });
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
