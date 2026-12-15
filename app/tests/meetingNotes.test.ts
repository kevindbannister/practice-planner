import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clientChoices, docxText, fileKind, fileProblem, fingerprint, fromNoteRow, inboxNotes, meetingChoices, meetingFolder, notesFor, notesText, safeName,
  siteItem, titleFrom, toNoteRow, uniqueName, MeetingNote, MAX_FILE_BYTES, linkFields,
} from "../src/lib/meetingNotes";

const note = (o: Partial<MeetingNote>): MeetingNote => ({
  Key: "MN1", Title: "Note", MeetingKey: "", ClientKey: "", Source: "upload", SourceId: "", SourceUrl: "", Status: "inbox", SourceState: "", Received: "2026-12-15T10:00:00Z",
  SourceModified: "", Text: "", TextFrom: "", files: [], Fingerprint: "", Version: 1, AddedBy: "", Updated: "", ...o,
});

test("file names are made safe for SharePoint and kept unique", () => {
  assert.equal(safeName(`Year end: "draft" <v2>?.pdf`), "Year end draft v2.pdf");
  assert.equal(safeName("  ..hidden.  "), "hidden");
  assert.equal(safeName(""), "Note");
  assert.equal(safeName("a".repeat(200) + ".jpg").length, 120);
  assert.ok(safeName("a".repeat(200) + ".jpg").endsWith(".jpg"));
  assert.equal(uniqueName("photo.jpg", ["photo.jpg", "Photo (2).jpg"]), "photo (3).jpg");
  assert.equal(uniqueName("notes", []), "notes");
});

test("a meeting's folder is client, year, then date and title", () => {
  assert.equal(meetingFolder("Acme Ltd", "2026-12-15T14:30", "Year-end accounts review"), "Client meeting notes/Acme Ltd/2026/2026-12-15 Year-end accounts review");
  assert.equal(meetingFolder("A/B Partners", "", "Blank"), "Client meeting notes/A B Partners/Undated/Blank");
  assert.equal(siteItem("site-1", "Client meeting notes/A & B/x #1.jpg"), "/sites/site-1/drive/root:/Client%20meeting%20notes/A%20%26%20B/x%20%231.jpg");
});

test("which files can be brought in", () => {
  assert.equal(fileKind("IMG_001.JPG"), "image");
  assert.equal(fileKind("scan", "application/pdf"), "pdf");
  assert.equal(fileKind("notes.docx"), "word");
  assert.equal(fileKind("a.txt"), "text");
  assert.equal(fileKind("voice.m4a", "audio/mp4"), "other");
  assert.equal(fileProblem({ name: "a.jpg", size: 10, type: "image/jpeg" }), "");
  assert.match(fileProblem({ name: "a.jpg", size: MAX_FILE_BYTES + 1, type: "image/jpeg" }), /larger/);
  assert.match(fileProblem({ name: "a.m4a", size: 10, type: "audio/mp4" }), /isn't a photo/);
  assert.match(fileProblem({ name: "a.jpg", size: 0, type: "image/jpeg" }), /empty/);
});

test("titles come from the first useful line, or the file name", () => {
  assert.equal(titleFrom("\n# Meeting with Jo\nmore"), "Meeting with Jo");
  assert.equal(titleFrom("", "Samsung_Notes_2026.pdf"), "Samsung Notes 2026");
  assert.equal(titleFrom("", ""), "Note");
});

test("notes round-trip through a list row, and bad values are tidied", () => {
  const n = note({ Key: "MN9", Status: "filed", MeetingKey: "MT1", files: [{ name: "a.jpg", path: "x/a.jpg", size: 5, type: "image/jpeg" }], TextFrom: "ai", Text: "hello" });
  const back = fromNoteRow(toNoteRow(n));
  assert.deepEqual({ ...back, files: back.files.map((f) => ({ ...f, webUrl: undefined, id: undefined })) }, { ...n, files: n.files.map((f) => ({ ...f, webUrl: undefined, id: undefined })) });
  const odd = fromNoteRow({ Source: "fax", Status: "weird", SourceState: "lost", TextFrom: "magic", Files: "not json" });
  assert.equal(odd.Source, "upload"); assert.equal(odd.Status, "inbox"); assert.equal(odd.SourceState, ""); assert.equal(odd.TextFrom, ""); assert.deepEqual(odd.files, []);
});

test("the inbox and a meeting's notes", () => {
  const list = [
    note({ Key: "a", Received: "2026-12-01" }), note({ Key: "b", Received: "2026-12-03" }),
    note({ Key: "c", Status: "filed", MeetingKey: "M", Received: "2026-12-05" }), note({ Key: "d", Status: "filed", MeetingKey: "M", Received: "2026-12-02" }),
    note({ Key: "e", Status: "filed", MeetingKey: "N" }),
  ];
  assert.deepEqual(inboxNotes(list).map((n) => n.Key), ["b", "a"]);
  assert.deepEqual(notesFor(list, "M").map((n) => n.Key), ["d", "c"]);
});

test("all a meeting's notes go to the AI as one text, marked by source, within a limit", () => {
  const t = notesText({ typed: "Typed bit", notes: [note({ Title: "Photo", Text: "Read text", TextFrom: "ai", Source: "share" }), note({ Title: "Empty" })] });
  assert.match(t, /^Typed bit/);
  assert.match(t, /--- Photo \(shared from phone, handwriting read by AI\)\nRead text/);
  assert.doesNotMatch(t, /Empty/);
  assert.equal(notesText({ typed: "x".repeat(50), notes: [] }, 10).length, 10);
});

test("fingerprints notice changes", () => {
  assert.equal(fingerprint("abc"), fingerprint("abc"));
  assert.notEqual(fingerprint("abc"), fingerprint("abd"));
  assert.equal(fingerprint("").length, 8);
});

test("Word text is read paragraph by paragraph", () => {
  const xml = '<w:body><w:p><w:r><w:t>Hello</w:t></w:r><w:r><w:t xml:space="preserve"> world &amp; co</w:t></w:r></w:p><w:p><w:r><w:tab/><w:t>Next</w:t></w:r></w:p></w:body>';
  assert.equal(docxText(xml), "Hello world & co\n\tNext");
});

test("clients with recent meetings are offered first", () => {
  const clients = [{ Key: "A", Title: "Alpha" }, { Key: "B", Title: "Beta" }, { Key: "C", Title: "Gamma", Status: "Archived" }, { Key: "D", Title: "Delta" }];
  const meetings = [{ ClientKey: "B", When: "2026-12-10T10:00" }, { ClientKey: "D", When: "2026-12-14T10:00" }, { ClientKey: "A", When: "2027-01-10T10:00" }];
  const { recent, rest } = clientChoices(clients, meetings, "2026-12-15");
  assert.deepEqual(recent.map((c) => c.Key), ["D", "B"]);
  assert.deepEqual(rest.map((c) => c.Key), ["A"]);
  assert.deepEqual(meetingChoices([{ ClientKey: "A", When: "2026-01-01", Key: 1 }, { ClientKey: "A", When: "2026-05-01", Key: 2 }, { ClientKey: "B", When: "2026-06-01", Key: 3 }], "A").map((m) => m.Key), [2, 1]);
});

test("a long OneNote link is kept in full without breaking SharePoint's 255-character text column", () => {
  const long = "https://example.sharepoint.com/sites/x/_layouts/15/Doc.aspx?" + "a".repeat(400);
  assert.deepEqual(linkFields("https://short"), { SourceLink: "https://short", SourceUrl: "https://short" });
  assert.deepEqual(linkFields(long), { SourceLink: long, SourceUrl: "" });
  const row = toNoteRow({ ...fromNoteRow({ Key: "k", Title: "t" }), SourceUrl: long });
  assert.equal(row.SourceUrl, "");
  assert.equal(fromNoteRow(row).SourceUrl, long);
  assert.equal(fromNoteRow({ Key: "k", SourceUrl: "https://old" }).SourceUrl, "https://old"); // notes saved before SourceLink existed
});
