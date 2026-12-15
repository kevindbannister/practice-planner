import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeView, defaultOf, encodeView, readFlags, saveAs, toggleDefault, togglePin, viewLink } from "../src/lib/viewSettings";

type V = { name: string; pin?: boolean; def?: boolean; n: number };
const list: V[] = [{ name: "A", n: 1 }, { name: "B", n: 2, pin: true }, { name: "C", n: 3, def: true }];

test("pinning a saved view turns it on and off", () => {
  const on = togglePin(list, "A");
  assert.equal(on.find((s) => s.name === "A")!.pin, true);
  const off = togglePin(on, "A");
  assert.equal("pin" in off.find((s) => s.name === "A")!, false);
  assert.equal(off.find((s) => s.name === "B")!.pin, true, "others keep theirs");
});

test("only one saved view can be the one the page opens with", () => {
  const a = toggleDefault(list, "A");
  assert.deepEqual(a.filter((s) => s.def).map((s) => s.name), ["A"]);
  assert.equal(defaultOf(a)!.name, "A");
  const none = toggleDefault(a, "A");
  assert.equal(defaultOf(none), undefined);
});

test("saving over a view keeps its pin and default", () => {
  const out = saveAs(list, { name: "C", n: 30 });
  const c = out.find((s) => s.name === "C")!;
  assert.deepEqual([c.n, c.def, out.length], [30, true, 3]);
  assert.equal(saveAs(list, { name: "D", n: 4 }).length, 4);
});

test("flags are read strictly", () => {
  assert.deepEqual(readFlags({ pin: true, def: "yes" }), { pin: true });
  assert.deepEqual(readFlags({}), {});
});

test("a view goes into a link and back", () => {
  const v = { view: "board", prefs: { search: "Café £5 & co", order: "client" } };
  const text = encodeView(v);
  assert.match(text, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeView(text), v);
  assert.equal(viewLink("https://x.test/", "#/jobs/board", v), `https://x.test/#/jobs/board?view=${text}`);
});

test("damaged, too long or odd links are ignored", () => {
  assert.equal(decodeView(""), undefined);
  assert.equal(decodeView(null), undefined);
  assert.equal(decodeView("not base64!"), undefined);
  assert.equal(decodeView("abc"), undefined);
  assert.equal(decodeView(encodeView([1, 2])), undefined, "arrays aren't views");
  assert.equal(decodeView("A".repeat(7000)), undefined);
});
