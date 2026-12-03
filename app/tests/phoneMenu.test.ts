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

test("White is a colour scheme kept beside light or dark, and the old White theme becomes light + White", async () => {
  const { readPersonal } = await import("../src/lib/appearance");
  assert.deepEqual([readPersonal({ theme: "dark", palette: "white" })!.theme, readPersonal({ theme: "dark", palette: "white" })!.palette], ["dark", "white"]);
  assert.deepEqual([readPersonal({ theme: "white" })!.theme, readPersonal({ theme: "white" })!.palette], ["light", "white"]);
  assert.equal(readPersonal({ theme: "pink" })!.palette, "standard");
});
