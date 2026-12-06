import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeGraph } from "../src/lib/fakeGraph";
import { linkedFolder, childrenUrl, clientFolders, crumbs, familyOf, fmtSize, hiddenByDefault, insideAppFolders, isWorkingFile, kindOf, listFolder, parentFromRef, parentPath, searchDrive, searchUrl, sortBy } from "../src/lib/driveFiles";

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

test("searching the whole of OneDrive finds files and folders, each knowing where it lives", async () => {
  const g = new FakeGraph();
  await g.put("/me/drive/root:/Practice%20Planner%20Letters/Acme%20Ltd/Letter.docx:/content", bytes, "x");
  await g.put("/me/drive/root:/Personal/Acme%20receipts.pdf:/content", bytes, "x");
  await g.put("/me/drive/root:/Personal/Holiday.jpg:/content", bytes, "x");
  const hits = await searchDrive(g, "acme");
  assert.deepEqual(hits.map((e) => [e.name, e.isFolder, e.path]), [["Acme Ltd", true, "Practice Planner Letters/Acme Ltd"], ["Acme receipts.pdf", false, "Personal/Acme receipts.pdf"]]);
  assert.ok(searchUrl("O'Brien").includes("search(q='O''Brien')"));
});

test("where a search result lives, from Graph's parent reference", () => {
  assert.equal(parentFromRef("/drive/root:/Practice Planner Letters/Acme Ltd"), "Practice Planner Letters/Acme Ltd");
  assert.equal(parentFromRef("/drive/root:/Brown%20%26%20Co"), "Brown & Co");
  assert.equal(parentFromRef("/drive/root:"), "");
  assert.equal(parentFromRef(undefined), "");
  assert.equal(parentPath("A/B/c.pdf"), "A/B");
  assert.equal(parentPath("A"), "");
});

test("sorting keeps folders first; working files hide only in the planner's folders; file families", () => {
  const e = (name: string, isFolder: boolean, size: number, modified: string) => ({ id: name, name, isFolder, size, modified, path: name });
  const list = [e("b.pdf", false, 5, "2026-01-02"), e("Zed", true, 0, "2026-01-01"), e("a.docx", false, 9, "2026-01-03"), e("Alpha", true, 0, "2026-01-05")];
  assert.deepEqual(sortBy(list, "name", false).map((x) => x.name), ["Alpha", "Zed", "a.docx", "b.pdf"]);
  assert.deepEqual(sortBy(list, "size", true).map((x) => x.name), ["Alpha", "Zed", "a.docx", "b.pdf"]);
  assert.deepEqual(sortBy(list, "modified", true).map((x) => x.name), ["Alpha", "Zed", "a.docx", "b.pdf"]);
  assert.deepEqual(sortBy(list, "modified", false).map((x) => x.name), ["Zed", "Alpha", "b.pdf", "a.docx"]);
  assert.ok(hiddenByDefault({ ...e("reporting.json", false, 1, ""), path: "Practice Planner Xero/C1/reporting.json" }));
  assert.ok(!hiddenByDefault({ ...e("settings.json", false, 1, ""), path: "Personal/settings.json" }));
  assert.equal(familyOf({ name: "Letter.DOCX", isFolder: false }), "word");
  assert.equal(familyOf({ name: "Figures.xlsx", isFolder: false }), "excel");
  assert.equal(familyOf({ name: "Reply.msg", isFolder: false }), "email");
  assert.equal(familyOf({ name: "Acme", isFolder: true }), "folder");
  assert.equal(kindOf("Reply.msg"), "Email");
});

test("a client's linked OneDrive folder is kept as a clean path", () => {
  assert.equal(linkedFolder({ OneDriveFolder: " /Clients/Acme Ltd/ " }), "Clients/Acme Ltd");
  assert.equal(linkedFolder({ OneDriveFolder: "Clients\\Acme Ltd//Correspondence" }), "Clients/Acme Ltd/Correspondence");
  assert.equal(linkedFolder({}), "");
});

test("folders are matched to clients by name, ignoring case, punctuation, Ltd and bracketed codes", async () => {
  const { matchFolders, nameKey } = await import("../src/lib/driveFiles");
  const f = (name: string) => ({ id: name, name, isFolder: true, size: 0, modified: "", path: `Clients/${name}` });
  assert.equal(nameKey("Brown & Co Limited"), "brown and co");
  assert.equal(nameKey("ACME LTD (C001)"), "acme");
  const m = matchFolders(
    [{ Key: "C1", Title: "Acme Ltd" }, { Key: "C2", Title: "Brown and Co" }, { Key: "C3", Title: "Smith" }, { Key: "C4", Title: "Smith" }, { Key: "C5", Title: "Nobody" }],
    [f("ACME (C001)"), f("Brown & Co"), f("Smith"), f("Zeta")],
  );
  assert.deepEqual(m.map((x) => [x.clientKey, x.folder.name]), [["C1", "ACME (C001)"], ["C2", "Brown & Co"]]);
});

test("suggesting a client's folder: names in another order, partial names, and the clients folder", async () => {
  const { nameScore, rankFolders, guessClientsRoot, readClientsRoot } = await import("../src/lib/driveFiles");
  const f = (name: string, childCount = 1) => ({ id: name, name, isFolder: true, size: 0, modified: "", path: name, childCount });
  assert.equal(nameScore("Acme Ltd", "ACME LIMITED"), 100);
  assert.equal(nameScore("Mr John Smith", "Smith, John"), 95);
  assert.equal(nameScore("Acme Trading Ltd", "Acme Trading Ltd - 2026"), 80);
  assert.equal(nameScore("Acme Ltd", "Zeta"), 0);
  assert.deepEqual(rankFolders("John Smith", [f("Smith John"), f("Jones"), f("John Smith Holdings")]).map((x) => x.folder.name), ["Smith John", "John Smith Holdings"]);
  assert.equal(guessClientsRoot([f("Documents"), f("Clients"), f("Client archive")]), "Clients");
  assert.equal(guessClientsRoot([f("Documents"), f("Client Files", 40), f("Practice Planner Clients")]), "Client Files");
  assert.equal(guessClientsRoot([f("Documents")]), "");
  assert.equal(readClientsRoot([{ Key: "files", Value: JSON.stringify({ clientsRoot: "/Work/Clients/" }) }]), "Work/Clients");
  assert.equal(readClientsRoot([]), "");
});
