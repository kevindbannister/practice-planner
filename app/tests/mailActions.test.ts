import { test } from "node:test";
import assert from "node:assert/strict";
import { draftResponse, dueFromText, moveTo, parseAddresses, printDoc, replyTo, sendDraft, taskTitle } from "../src/lib/mailActions";
import { FakeGraph } from "../src/lib/fakeGraph";

const today = "2026-12-14"; // a Monday

test("due dates read from what the email asks", () => {
  assert.deepEqual(dueFromText("Can you let me know by Friday?", today), { date: "2026-12-18", from: "by friday" });
  assert.equal(dueFromText("by Monday please", today).date, "2026-12-14"); // today counts
  assert.equal(dueFromText("by Monday please", "2026-12-15").date, "2026-12-21");
  assert.equal(dueFromText("send it tomorrow", today).date, "2026-12-15");
  assert.equal(dueFromText("tomorrow", "2026-12-18").date, "2026-12-21"); // Saturday rolls to Monday
  assert.equal(dueFromText("by the end of the week", today).date, "2026-12-18");
  assert.equal(dueFromText("sometime next week", today).date, "2026-12-21");
  assert.equal(dueFromText("this is urgent", today).date, today);
  assert.deepEqual(dueFromText("Lunch?", "2026-12-19"), { date: "2026-12-21" }); // nothing asked: next working day
});

test("addresses typed into To", () => {
  assert.deepEqual(parseAddresses("jo@a.example; Sam <SAM@b.example>, bad, jo@a.example"), { ok: ["jo@a.example", "sam@b.example"], bad: ["bad"] });
  assert.deepEqual(parseAddresses(""), { ok: [], bad: [] });
});

test("task titles drop Re:/Fw:; who a reply goes to", () => {
  assert.equal(taskTitle("Jo Bright", "RE: Fw: VAT return question"), "Reply to Jo Bright: VAT return question");
  const m = { from: "Jo", address: "jo@a.example", to: ["me@x.example", "sam@b.example"], toNames: [] };
  assert.equal(replyTo("reply", m, [], "me@x.example"), "Jo");
  assert.equal(replyTo("replyAll", m, ["pat@c.example"], "me@x.example"), "Jo and 2 others");
  assert.equal(replyTo("forward", m, [], "me@x.example"), "");
});

test("print page runs no scripts and escapes the header", () => {
  const html = printDoc({ subject: "<b>Hi</b>", from: "Jo", address: "jo@a.example", toNames: ["Me"], to: [], received: "" },
    { html: true, content: "<p>Body</p><script>alert(1)</script>", cc: [] }, "14 Dec 2026");
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /&lt;b&gt;Hi/);
  assert.match(html, /Jo &lt;jo@a.example&gt;/);
});

test("reply, forward, send and move against the demo mailbox", async () => {
  const g = new FakeGraph();
  const d = await draftResponse(g, "in-1", "reply", "Yes, it does.");
  assert.ok(d.id && d.webLink);
  const drafts = await g.get<{ value: any[] }>("/me/mailFolders/fld-drafts/messages");
  const mine = drafts.value.find((x) => x.id === d.id);
  assert.equal(mine.subject, "RE: VAT return question");
  assert.equal(mine.toRecipients[0].emailAddress.address, "jo@brightbakes.example");
  await sendDraft(g, d.id);
  const sent = await g.get<{ value: any[] }>("/me/mailFolders/fld-sent/messages");
  assert.ok(sent.value.some((x) => x.id === d.id));
  await assert.rejects(draftResponse(g, "in-1", "forward", "fyi"), /forward it to/);
  const f = await draftResponse(g, "in-3", "forward", "fyi", ["pat@c.example"]);
  assert.equal((await g.get(`/me/messages/${f.id}`)).toRecipients[0].emailAddress.address, "pat@c.example");
  const nid = await moveTo(g, "in-5", "deleteditems");
  assert.equal((await g.get(`/me/messages/${nid}`)).parentFolderId, "fld-deleted");
  await moveTo(g, nid, "fld-inbox"); // undo
  assert.equal((await g.get(`/me/messages/${nid}`)).parentFolderId, "fld-inbox");
  await moveTo(g, "in-4", "junkemail");
  assert.equal((await g.get("/me/messages/in-4")).parentFolderId, "fld-junk");
});
