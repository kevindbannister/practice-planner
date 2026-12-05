import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeGraph } from "../src/lib/fakeGraph";
import { childrenUrl, clientFolders, crumbs, fmtSize, insideAppFolders, isWorkingFile, kindOf, listFolder } from "../src/lib/driveFiles";

const bytes = new Uint8Array([1, 2, 3]);

test("lists a folder: its files and a folder for each deeper level, folders first", async () => {
  const g = new FakeGraph();
  await g.put("/me/drive/root:/Practice%20Planner%20Letters/Acme%20Ltd/Letter.docx:/content", bytes, "x");
  await g.put("/me/drive/root:/Practice%20Planner%20Letters/Brown%20%26%20Co/Proposal.pdf:/content", bytes, "x");
  await g.put("/me/drive/root:/Practice%20Planner%20Letters/Letterhead.docx:/content", bytes, "x");
  const top = await listFolder(g, "Practice Planner Letters");
  assert.deepEqual(top.map((e) => [e.name, e.isFolder]), [["Acme Ltd", true], ["Brown & Co", true], ["Letterhead.docx", false]]);
  assert.equal(top[0].path, "Practice Planner Letters/Acme Ltd");
  const acme = await listFolder(g, "Practice Planner Letters/Acme Ltd");
  assert.deepEqual(acme.map((e) => e.name), ["Letter.docx"]);
  assert.equal(acme[0].size, 3);
  assert.match(acme[0].webUrl || "", /Acme%20Ltd\/Letter\.docx$/);
});

test("a folder nothing has been saved to yet is empty, not an error", async () => {
  assert.deepEqual(await listFolder(new FakeGraph(), "Practice Planner AML/Nobody"), []);
});

test("a client's folders: by name for letters and AML, by key for reports, by name prefix for tax copies", () => {
  const f = clientFolders({ Key: "C1", Title: "Acme: Ltd" });
  assert.deepEqual(f.map((x) => x.path), ["Practice Planner Letters/Acme Ltd", "Practice Planner AML/Acme Ltd", "Practice Planner Xero/C1/reports", "Practice Planner Tax History"]);
  assert.equal(f[3].nameStarts, "Acme Ltd ");
});

test("Graph addresses, breadcrumbs and the fence around the planner's folders", () => {
  assert.equal(childrenUrl(""), "/me/drive/root/children?$select=id,name,size,lastModifiedDateTime,webUrl,file,folder&$top=200");
  assert.ok(childrenUrl("Practice Planner Letters/Brown & Co").startsWith("/me/drive/root:/Practice%20Planner%20Letters/Brown%20%26%20Co:/children?"));
  assert.deepEqual(crumbs("Practice Planner Letters/Acme Ltd").map((c) => c.name), ["Letters and documents", "Acme Ltd"]);
  assert.ok(insideAppFolders("Practice Planner AML/Acme Ltd"));
  assert.ok(!insideAppFolders("Personal/Photos"));
  assert.ok(!insideAppFolders("Practice Planner Letters Old"));
});

test("sizes, kinds and working files", () => {
  assert.equal(fmtSize(0), "");
  assert.equal(fmtSize(2048), "2 KB");
  assert.equal(fmtSize(1.5 * 1024 * 1024), "1.5 MB");
  assert.equal(kindOf("a.PDF"), "PDF");
  assert.equal(kindOf("a.docx"), "Word");
  assert.ok(isWorkingFile({ name: "reporting.json", isFolder: false } as never));
  assert.ok(!isWorkingFile({ name: "Letter.docx", isFolder: false } as never));
});
