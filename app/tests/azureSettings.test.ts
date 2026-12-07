import assert from "node:assert/strict";
import { test } from "node:test";
import demo from "../src/lib/azureSettingsDemo.json";
import { SetupReport, guideLink, setupLink, sortGroups, todo } from "../src/lib/azureSettings";

const r = demo as unknown as SetupReport;
const by = (k: string) => r.groups.find((g) => g.key === k)!;

test("half-done connections come first, then the rest", () => {
  const p = sortGroups(r.groups);
  assert.deepEqual(p.first.map((g) => g.key).sort(), ["approvals", "hmrc", "xero"]);
  assert.ok(p.ready.some((g) => g.key === "server"));
  assert.ok(p.off.some((g) => g.key === "address"));
  assert.deepEqual(p.later.map((g) => g.key), ["filing"]);
});

test("what's left to do in a connection", () => {
  assert.deepEqual(todo(by("xero")).missing.map((s) => s.name), ["XERO_CLIENT_SECRET"]);
  assert.deepEqual(todo(by("hmrc")).missing.map((s) => s.name), ["HMRC_TOKEN_STORE"]);
  assert.deepEqual(todo(by("approvals")).wrong.map((s) => s.name), ["APPROVAL_SEAL_KEY"]);
});

test("links go to the right part of the guides", () => {
  assert.match(setupLink(by("address")), /connections-setup\.md#17-address-finder-postcode-lookup$/);
  assert.match(guideLink(by("ch")), /azure-settings\.md#companies-house-company-data$/);
});
