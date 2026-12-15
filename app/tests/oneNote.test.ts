import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToText, inkStrokes, mayReplaceText, meetingPageHtml, pageImages, pageTitle, planSync, readConfig, readPages, splitMultipart } from "../src/lib/oneNote";
import { MeetingNote } from "../src/lib/meetingNotes";

const note = (o: Partial<MeetingNote>): MeetingNote => ({
  Key: "MN", Title: "", MeetingKey: "", ClientKey: "", Source: "onenote", SourceId: "", SourceUrl: "", Status: "filed", SourceState: "", Received: "", SourceModified: "",
  Text: "", TextFrom: "onenote", files: [], Fingerprint: "", Version: 1, AddedBy: "", Updated: "", ...o,
});

test("a meeting's page: title, details and agenda, with everything escaped", () => {
  assert.equal(pageTitle("2026-12-15T14:30", "Acme Ltd", "Year-end accounts review"), "2026-12-15 · Acme Ltd · Year-end accounts review");
  const html = meetingPageHtml({ title: "2026-12-15 · A&B <Ltd>", when: "2026-12-15T14:30", kind: "In person", location: "Office", attendees: "Jo, me", agenda: ["Results", "", "Tax <due>"] });
  assert.match(html, /<title>2026-12-15 · A&amp;B &lt;Ltd&gt;<\/title>/);
  assert.match(html, /<meta name="created" content="2026-12-15T14:30:00" \/>/);
  assert.match(html, /<h2>Results<\/h2>[\s\S]*<h2>Tax &lt;due&gt;<\/h2>/);
  assert.doesNotMatch(html, /<h2><\/h2>/);
  assert.match(meetingPageHtml({ title: "x", when: "", kind: "Call", location: "", attendees: "", agenda: [] }), /<h2>Notes<\/h2>/);
});

test("a page's HTML becomes plain text, with no markup or script", () => {
  const html = `<html><head><title>Page title</title></head><body data-absolute-enabled="true"><div><h1>Results</h1><p>Profit up &pound;10,000 &amp; rising</p>
    <ul><li>Dividend in March</li><li>Pension &#8211; max</li></ul><table><tr><td>Cash</td><td>£5k</td></tr></table><script>alert(1)</script><p>Action: send forms<br/>by Friday</p></div></body></html>`;
  assert.equal(htmlToText(html), "Results\nProfit up £10,000 & rising\n• Dividend in March\n• Pension – max\nCash\t£5k\nAction: send forms\nby Friday");
});

test("only OneNote's own pictures are fetched from a page", () => {
  const html = `<img src="https://graph.microsoft.com/v1.0/sites/s1/onenote/resources/0-abc!1-def/$value" data-src-type="image/jpeg" />
    <img src="https://evil.example/x.png" /><img data-fullres-src="https://graph.microsoft.com/v1.0/sites/s1/onenote/resources/0-xyz/$value" data-fullres-src-type="image/png" src="https://graph.microsoft.com/v1.0/sites/s1/onenote/resources/0-small/$value" />`;
  assert.deepEqual(pageImages(html), [
    { url: "https://graph.microsoft.com/v1.0/sites/s1/onenote/resources/0-abc!1-def/$value", type: "image/jpeg" },
    { url: "https://graph.microsoft.com/v1.0/sites/s1/onenote/resources/0-xyz/$value", type: "image/png" },
  ]);
});

test("a page asked for with its ink comes back in parts", () => {
  const body = '--Part_1\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><body><p>Hi</p></body></html>\r\n--Part_1\r\nContent-Type: application/inkml+xml\r\n\r\n<inkml:ink><inkml:trace>1 2, 3 4</inkml:trace></inkml:ink>\r\n--Part_1--\r\n';
  const parts = splitMultipart('multipart/related; boundary="Part_1"', body);
  assert.deepEqual(parts.map((p) => p.type), ["text/html", "application/inkml+xml"]);
  assert.equal(parts[0].body, "<html><body><p>Hi</p></body></html>");
  assert.deepEqual(splitMultipart("text/html", "<p>x</p>"), [{ type: "text/html", body: "<p>x</p>" }]);
});

test("ink strokes are read from InkML, including its compact difference form", () => {
  assert.deepEqual(inkStrokes("<ink><trace>10 20 5, 12 22 6, 15 25 7</trace><trace>1 1</trace></ink>"), [[10, 20, 12, 22, 15, 25], [1, 1]]); // a dot is a stroke too
  // first differences: 10 20, then +2 +2 => 12 22, then +3 +3 => 15 25
  assert.deepEqual(inkStrokes("<inkml:trace>10 20, '2 '2, 3 3</inkml:trace>"), [[10, 20, 12, 22, 15, 25]]);
  // second differences: velocity starts at 2, then +1 => 3
  assert.deepEqual(inkStrokes('<trace>0 0, \'2 \'2, "1 "1</trace>'), [[0, 0, 2, 2, 5, 5]]);
  assert.deepEqual(inkStrokes("<trace></trace>"), []);
});

test("what a sync does: add new pages, refresh changed ones, flag gone ones, never delete", () => {
  const pages = readPages([
    { id: "p1", title: "A", lastModifiedDateTime: "2026-12-15T10:00:00Z", links: { oneNoteWebUrl: { href: "https://x/p1" } } },
    { id: "p2", title: "B", lastModifiedDateTime: "2026-12-15T12:00:00Z" },
    { id: "p4", title: "D", lastModifiedDateTime: "2026-12-15T09:00:00Z" },
    { nope: true },
  ], "meetings");
  assert.equal(pages[0].webUrl, "https://x/p1");
  const notes = [
    note({ Key: "n1", SourceId: "p1", SourceModified: "2026-12-15T10:00:00Z" }), // unchanged
    note({ Key: "n2", SourceId: "p2", SourceModified: "2026-12-15T11:00:00Z" }), // changed
    note({ Key: "n3", SourceId: "p3", SourceModified: "2026-12-15T11:00:00Z" }), // page gone
    note({ Key: "n4", SourceId: "p4", SourceState: "gone", SourceModified: "2026-12-15T09:00:00Z" }), // back again
    note({ Key: "n5", SourceId: "p9", SourceState: "gone" }), // already flagged
    note({ Key: "n6", Source: "upload", SourceId: "" }),
  ];
  const plan = planSync([...pages, ...readPages([{ id: "new", title: "New", lastModifiedDateTime: "2026-12-15T13:00:00Z" }], "inbox")], notes);
  assert.deepEqual(plan.add.map((p) => [p.id, p.section]), [["new", "inbox"]]);
  assert.deepEqual(plan.refresh.map((r) => r.note.Key), ["n2"]);
  assert.deepEqual(plan.gone.map((n) => n.Key), ["n3"]);
  assert.deepEqual(plan.back.map((r) => r.note.Key), ["n4"]);
});

test("text corrected in XProFlow is never replaced by a sync", () => {
  assert.ok(mayReplaceText(note({ Text: "x", TextFrom: "onenote" })));
  assert.ok(mayReplaceText(note({ Text: "x", TextFrom: "ai" })));
  assert.ok(!mayReplaceText(note({ Text: "fixed by hand", TextFrom: "typed" })));
});

test("the notebook settings are read safely", () => {
  assert.equal(readConfig(null), null);
  assert.equal(readConfig({ notebookId: "nb" }), null);
  assert.equal(readConfig({ notebookId: "nb", meetingsSectionId: "m", inboxSectionId: "i" })!.notebookName, "Client Meetings");
});
