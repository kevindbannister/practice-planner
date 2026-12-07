// A client's linked OneDrive folder being moved, renamed or deleted, and noticed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkLink, decideLink, folderAt, folderById } from "../src/lib/driveFiles";
import { FakeGraph } from "../src/lib/fakeGraph";

const F = (id: string, path: string) => ({ id, name: path.split("/").pop()!, path });

test("decides what became of a linked folder", () => {
  // still there
  assert.deepEqual(decideLink("Clients/Acme", "f1", F("f1", "Clients/Acme"), null), { state: "ok", id: "f1" });
  // linked before ids were kept: fine, and its id is handed back to be stored
  assert.deepEqual(decideLink("Clients/Acme", "", F("f1", "Clients/Acme"), null), { state: "ok", id: "f1" });
  // moved or renamed: nothing at the old path, the same folder elsewhere
  assert.deepEqual(decideLink("Clients/Acme", "f1", null, F("f1", "Archive/Acme Ltd")), { state: "moved", id: "f1", path: "Archive/Acme Ltd", name: "Acme Ltd" });
  // moved, and a new folder made with the old name: still the moved one
  assert.deepEqual(decideLink("Clients/Acme", "f1", F("f9", "Clients/Acme"), F("f1", "Archive/Acme")), { state: "moved", id: "f1", path: "Archive/Acme", name: "Acme" });
  // the old folder's gone, a new one by the same name is there: that one
  assert.deepEqual(decideLink("Clients/Acme", "f1", F("f9", "Clients/Acme"), null), { state: "ok", id: "f9" });
  // gone, or linked before ids were kept and since moved
  assert.deepEqual(decideLink("Clients/Acme", "f1", null, null), { state: "missing" });
  assert.deepEqual(decideLink("Clients/Acme", "", null, null), { state: "missing" });
});

test("finds a moved folder by its id in OneDrive", async () => {
  const g = new FakeGraph();
  await g.put("/me/drive/root:/Clients/Acme Ltd/2026/letter.pdf:/content", new Uint8Array(3), "application/pdf");
  await g.put("/me/drive/root:/Clients/Bravo/notes.txt:/content", new Uint8Array(3), "text/plain");
  const at = await folderAt(g, "Clients/Acme Ltd");
  assert.ok(at && at.id);
  assert.deepEqual(await checkLink(g, "Clients/Acme Ltd", at!.id), { state: "ok", id: at!.id });

  g.moveFolder("Clients/Acme Ltd", "Clients/Archive/Acme Widgets Ltd");
  assert.equal(await folderAt(g, "Clients/Acme Ltd"), null);
  assert.deepEqual(await folderById(g, at!.id), { id: at!.id, name: "Acme Widgets Ltd", path: "Clients/Archive/Acme Widgets Ltd" });
  assert.deepEqual(await checkLink(g, "Clients/Acme Ltd", at!.id), { state: "moved", id: at!.id, path: "Clients/Archive/Acme Widgets Ltd", name: "Acme Widgets Ltd" });
  // a link with no id can't be followed: it's reported missing, to be chosen again
  assert.deepEqual(await checkLink(g, "Clients/Acme Ltd", ""), { state: "missing" });
  assert.equal(await folderById(g, "nope"), null);
  // a path that's a file isn't a folder
  assert.equal(await folderAt(g, "Clients/Bravo/notes.txt"), null);
});

test("other failures aren't mistaken for a moved folder", async () => {
  const boom = { get: async () => { throw Object.assign(new Error("throttled"), { status: 429 }); } };
  await assert.rejects(checkLink(boom, "Clients/Acme", "f1"));
});
