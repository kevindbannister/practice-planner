import assert from "node:assert/strict";
import { test } from "node:test";
import { cosecCompanyHref, cosecInClientKeyFor, cosecRedirect, isCompanyClient, readCosecInClient } from "../src/lib/cosecInClient";

test("Co Sec on the client page is a per-person test, off unless switched on", () => {
  assert.equal(cosecInClientKeyFor(" Kevin B "), "test.cosecInClient.kevin b");
  assert.equal(readCosecInClient(undefined), false);
  assert.equal(readCosecInClient("yes"), false);
  assert.equal(readCosecInClient(true), true);
});

test("only companies and LLPs get it", () => {
  assert.equal(isCompanyClient({ Kind: "Ltd" }), true);
  assert.equal(isCompanyClient({ Kind: "LLP" }), true);
  assert.equal(isCompanyClient({ Kind: "Individual" }), false);
  assert.equal(isCompanyClient(undefined), false);
});

test("a company's Co Sec views open on the client page with the test on, and in the Co Sec section without it", () => {
  assert.equal(cosecCompanyHref("C1", "officers", true), "#/clients/C1/cosec/officers");
  assert.equal(cosecCompanyHref("C1", "overview", true), "#/clients/C1/cosec");
  assert.equal(cosecCompanyHref("C1", "officers", false), "#/cosec/company/C1/officers");
  assert.equal(cosecCompanyHref("C1", undefined, false), "#/cosec/company/C1");
});

test("old company links move to the client page only with the test on; the rest of Co Sec stays where it is", () => {
  assert.equal(cosecRedirect(["cosec", "company", "C1", "cs01"], true), "#/clients/C1/cosec/cs01");
  assert.equal(cosecRedirect(["cosec", "company", "C1"], true), "#/clients/C1/cosec");
  assert.equal(cosecRedirect(["cosec", "company", "C1", "cs01"], false), undefined);
  assert.equal(cosecRedirect(["cosec", "filings"], true), undefined);
  assert.equal(cosecRedirect(["cosec", "filing", "T1"], true), undefined);
});
