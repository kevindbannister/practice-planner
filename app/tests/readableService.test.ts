import { test } from "node:test";
import assert from "node:assert/strict";
import { readableService } from "../src/lib/domain.ts";

test("a service code reads as a name", () => {
  assert.equal(readableService("BOOKKEEPING"), "Bookkeeping");
  assert.equal(readableService("ACCS_LTD"), "Limited Company Accounts");
  assert.equal(readableService("NEW_THING"), "New thing");
});
