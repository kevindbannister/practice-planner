import test from "node:test";
import assert from "node:assert/strict";
import { addFile, pickStatus, readCustomStatuses, readTaskFiles, safeFileName, shownStatus, statusProblem, statusesFor, taskFilePath } from "../src/lib/work/customStatuses";

const list = readCustomStatuses([{ name: " With the  partner ", means: "On hold", for: [] }, { name: "Ready to file", means: "In progress", for: ["Client work"] }, { name: "Drafting", means: "nonsense", for: ["Admin"] }, { name: "done", means: "Done" }, { name: "with the partner", means: "Open" }, 7]);

test("reading the practice's statuses: tidy, unique, never a built-in name, a known meaning", () => {
  assert.deepEqual(list.map((x) => [x.name, x.means]), [["With the partner", "On hold"], ["Ready to file", "In progress"], ["Drafting", "In progress"]]);
  assert.equal(statusProblem("Open", list), '"Open" is already one of the built-in statuses.');
  assert.equal(statusProblem("ready TO file", list), "There's already a status called ready TO file.");
  assert.equal(statusProblem("Ready to file", list, "Ready to file"), "");
});
test("offered where they apply, and only for the practice's own work", () => {
  assert.deepEqual(statusesFor(list, { ownerType: "user", clientKey: "C1" }).map((x) => x.name), ["With the partner", "Ready to file"]);
  assert.deepEqual(statusesFor(list, { ownerType: "user", category: "admin" }).map((x) => x.name), ["With the partner", "Drafting"]);
  assert.deepEqual(statusesFor(list, { ownerType: "contact", clientKey: "C1" }), []);
});
test("choosing and showing: Status holds the meaning; a changed Status shows the built-in one", () => {
  assert.deepEqual(pickStatus("cs:With the partner", list), { status: "On hold", custom: "With the partner" });
  assert.deepEqual(pickStatus("Done", list), { status: "Done", custom: "" });
  assert.equal(pickStatus("cs:Gone", list), null);
  assert.equal(shownStatus({ Status: "On hold", CustomStatus: "With the partner" }, list), "With the partner");
  assert.equal(shownStatus({ Status: "Done", CustomStatus: "With the partner" }, list), "Done");
  assert.equal(shownStatus({ Status: "On hold", CustomStatus: "Removed one" }, list), "On hold");
});
test("files: https only, no repeats, safe names in the client's folder", () => {
  assert.deepEqual(readTaskFiles('[{"name":"a.pdf","url":"https://x/a.pdf"},{"name":"b","url":"javascript:alert(1)"},{"url":"https://x/c"}]').map((f) => f.name), ["a.pdf"]);
  assert.deepEqual(readTaskFiles("not json"), []);
  const one = addFile([], { name: "P60.pdf", url: "https://drive/P60.pdf", added: "", by: "" });
  assert.ok(Array.isArray(one));
  assert.ok("error" in addFile(one as never, { name: "x", url: "https://drive/P60.pdf", added: "", by: "" }));
  assert.ok("error" in addFile([], { name: "x", url: "http://insecure", added: "", by: "" }));
  assert.equal(safeFileName("..\\../etc/pass:wd?.pdf"), "pass wd .pdf");
  assert.equal(taskFilePath("Acme Ltd", "P60.pdf"), "Practice Planner Letters/Acme Ltd/Task files/P60.pdf");
  assert.equal(taskFilePath("", "notes.txt"), "Practice Planner Letters/Practice/Task files/notes.txt");
});
