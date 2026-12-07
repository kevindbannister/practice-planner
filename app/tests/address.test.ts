import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeAddress, normalisePostcode, postcodeIn, withPostcode } from "../src/lib/address";

test("postcodes are tidied and checked", () => {
  assert.equal(normalisePostcode("sw1a1aa"), "SW1A 1AA");
  assert.equal(normalisePostcode("m1 1ae"), "M1 1AE");
  assert.equal(normalisePostcode("EC1A-1BB"), "EC1A 1BB");
  assert.equal(normalisePostcode("12345"), "");
  assert.equal(normalisePostcode(""), "");
});

test("the postcode on an address already held starts the finder", () => {
  assert.equal(postcodeIn("10 High Street, Leeds, ls1 4ap"), "LS1 4AP");
  assert.equal(postcodeIn("10 High Street, Leeds LS1 4AP, United Kingdom"), "LS1 4AP");
  assert.equal(postcodeIn("10 High Street, Leeds"), "");
});

test("a typed address gets the postcode once", () => {
  assert.equal(withPostcode("10 High Street, Leeds", "LS1 4AP"), "10 High Street, Leeds, LS1 4AP");
  assert.equal(withPostcode("10 High Street, Leeds, LS1 4AP", "LS1 4AP"), "10 High Street, Leeds, LS1 4AP");
  assert.equal(withPostcode("", "LS1 4AP"), "LS1 4AP");
});

test("the demo stand-in answers any postcode with made-up addresses", async () => {
  const r = await new FakeAddress().find("ab12cd");
  assert.equal(r.postcode, "AB1 2CD");
  assert.ok(r.addresses.length > 3 && r.addresses.every((a) => a.address.endsWith(", AB1 2CD")));
  await assert.rejects(new FakeAddress().find("ZZ1 1ZZ"), /No addresses found/);
});
