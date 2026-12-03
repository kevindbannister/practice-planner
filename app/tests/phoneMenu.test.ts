import { test } from "node:test";
import assert from "node:assert/strict";
import { phoneMenuShown, readPhoneMenu } from "../src/lib/railPref";

test("the phone menu follows the left rail unless chosen", () => {
  assert.equal(phoneMenuShown("auto", true), "side");
  assert.equal(phoneMenuShown("auto", false), "bar");
  assert.equal(phoneMenuShown("bar", true), "bar");
  assert.equal(phoneMenuShown("side", false), "side");
  assert.equal(readPhoneMenu({ getItem: () => "side" }), "side");
  assert.equal(readPhoneMenu({ getItem: () => "junk" }), "auto");
  assert.equal(readPhoneMenu({ getItem: () => null }), "auto");
});

test("the White theme is kept with the rest of a person's view", async () => {
  const { readPersonal } = await import("../src/lib/appearance");
  assert.equal(readPersonal({ theme: "white" }).theme, "white");
  assert.equal(readPersonal({ theme: "pink" }).theme, "system");
});
