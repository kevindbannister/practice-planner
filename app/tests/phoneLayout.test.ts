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

test("a set width also sets the zoom that fills the screen, so an installed app on an unfolded phone doesn't scroll sideways", async () => {
  const { fixedWidth } = await import("../src/lib/phoneLayout");
  assert.equal(viewportContent(true, 904, "desktop"), "width=1100, initial-scale=0.8218, minimum-scale=0.8218, viewport-fit=cover");
  assert.equal(viewportContent(true, 904), "width=720, initial-scale=1.2555, minimum-scale=1.2555, viewport-fit=cover");
  assert.match(viewportContent(false, 1280, "desktop"), /^width=device-width, initial-scale=1,/);
  assert.equal(fixedWidth(720, 720), "width=device-width, initial-scale=1, viewport-fit=cover");
  // never wider than the screen: 1100 × scale ≤ the screen
  for (const w of [690, 768, 841, 904, 1000]) { const s = Number(/initial-scale=([\d.]+)/.exec(viewportContent(true, w, "desktop"))![1]); assert.ok(1100 * s <= w, String(w)); }
});
