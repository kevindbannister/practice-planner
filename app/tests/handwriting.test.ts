import test from "node:test";
import assert from "node:assert/strict";
import { emptyDoc, parseDoc, serializeDoc, widthAt, hits, touches, readIndex, filterNotes, sortNotes, noteTitle, MAX_PAGES, Stroke } from "../src/lib/handwriting";

const line: Stroke = { t: "pen", c: "#1b1f27", w: 2, p: [100, 100, 0.5, 200, 100, 0.5, 300, 100, 0.5] };

test("a note survives saving and reading; damage is dropped, not fatal", () => {
  const d = emptyDoc("grid"); d.pages[0].strokes.push(line); d.pages.push({ strokes: [] });
  assert.deepEqual(parseDoc(serializeDoc(d)), d);
  assert.equal(parseDoc("not json").pages.length, 1);
  const bad = parseDoc({ pages: [{ strokes: [{ t: "laser", c: "red", w: -5, p: [1, 2, 3, 4] }, "x", { p: [1, 2] }] }, 5], paper: "weird" });
  assert.equal(bad.paper, "lined"); assert.equal(bad.pages[0].strokes.length, 1);
  assert.equal(bad.pages[0].strokes[0].t, "pen"); assert.equal(bad.pages[0].strokes[0].p.length, 3); assert.ok(bad.pages[0].strokes[0].w >= 0.5);
  assert.equal(parseDoc({ pages: Array.from({ length: MAX_PAGES + 20 }, () => ({ strokes: [] })) }).pages.length, MAX_PAGES);
});

test("pressure changes the width of a pen, not a marker", () => {
  assert.ok(widthAt("pen", 3, 1) > widthAt("pen", 3, 0.1));
  assert.equal(widthAt("marker", 8, 1), widthAt("marker", 8, 0.1));
});

test("the eraser touches strokes it passes over, last drawn first", () => {
  const far: Stroke = { ...line, p: [100, 600, 0.5, 300, 600, 0.5] };
  assert.equal(touches(line, 150, 104, 5), true); assert.equal(touches(line, 150, 140, 5), false);
  assert.deepEqual(hits([line, far, { ...line }], 150, 100, 6), [2, 0]);
});

test("the list of notes: sorted, filtered by client or general, titled", () => {
  const l = readIndex([{ id: "a", title: "Meeting", clientKey: "C1", updated: "2026-12-01", pages: 2 }, { id: "b", title: "", clientKey: "", updated: "2026-12-03" }, { nope: 1 }, "x"]);
  assert.equal(l.length, 2);
  const name = (k: string) => (k === "C1" ? "Acme Ltd" : "");
  assert.deepEqual(sortNotes(l).map((n) => n.id), ["b", "a"]);
  assert.deepEqual(filterNotes(l, "general", "", name).map((n) => n.id), ["b"]);
  assert.deepEqual(filterNotes(l, "C1", "", name).map((n) => n.id), ["a"]);
  assert.deepEqual(filterNotes(l, "", "acme", name).map((n) => n.id), ["a"]);
  assert.equal(noteTitle(l[1], name), "Untitled note"); assert.equal(noteTitle({ ...l[1], clientKey: "C1" }, name), "Acme Ltd note");
});
