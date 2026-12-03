import test from "node:test";
import assert from "node:assert/strict";
import { isPhoneUA, viewportContent } from "../src/lib/phoneLayout";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const ANDROID_DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const IOS_DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

test("phones are recognised; desktop-site mode and tablets are not", () => {
  assert.equal(isPhoneUA(IPHONE), true); assert.equal(isPhoneUA(ANDROID), true);
  for (const ua of [ANDROID_DESKTOP, IOS_DESKTOP, IPAD, ANDROID_TABLET]) assert.equal(isPhoneUA(ua), false);
});

test("a phone wider than the mobile breakpoint is laid out at the breakpoint width", () => {
  assert.match(viewportContent(true, 844), /^width=720,/);
  assert.match(viewportContent(true, 430), /^width=device-width,/);
  assert.match(viewportContent(false, 1200), /^width=device-width,/);
});

test("the person's own choice wins over the device", async () => {
  const { readMode } = await import("../src/lib/phoneLayout");
  assert.match(viewportContent(true, 430, "desktop"), /^width=1100,/);
  assert.match(viewportContent(false, 1000, "mobile"), /^width=720,/);
  assert.match(viewportContent(false, 400, "mobile"), /^width=device-width,/);
  assert.match(viewportContent(false, 1200, null), /^width=device-width,/);
  assert.equal(readMode({ getItem: () => "mobile" }), "mobile");
  assert.equal(readMode({ getItem: () => "x" }), null);
  assert.equal(readMode({ getItem: () => { throw new Error("blocked"); } }), null);
});

test("the second menu bar choice is read from storage and survives a blocked one", async () => {
  const { readBandHidden } = await import("../src/lib/bandPref");
  assert.equal(readBandHidden({ getItem: () => "1" }), true);
  assert.equal(readBandHidden({ getItem: () => null }), false);
  assert.equal(readBandHidden({ getItem: () => { throw new Error("blocked"); } }), false);
});
