import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_FILTER, buildFeed, filterCount, filterFeed, groupFeed, needsYou } from "../src/lib/commsFeed";

const NOW = "2026-12-17T11:00";
const data = {
  comms: [
    { Key: "C1", Kind: "letter", Status: "draft", Subject: "Self Assessment reminder", ClientKey: "A", Updated: "2026-12-17T09:12:00Z", Body: "Dear **Jamie** <b>hello</b>" },
    { Key: "C2", Kind: "email", Status: "outlook", Subject: "VAT figures", ClientKey: "B", JobKey: "J1", Updated: "2026-12-10T08:00:00Z" },
  ],
  meetings: [
    { Key: "M1", Kind: "meeting", Template: "yearend", Status: "planned", When: "2026-12-17T10:30", ClientKey: "A" },
    { Key: "M2", Kind: "call", Template: "call", Status: "done", When: "2026-12-15T14:00", ClientKey: "B", Summary: "Payroll", Actions: JSON.stringify([{ text: "Add Tom", who: "Me", due: "" }]) },
    { Key: "M3", Kind: "meeting", Template: "", Status: "planned", When: "2026-12-20T09:00", ClientKey: "B" },
    { Key: "M4", Kind: "call", Template: "call", Status: "done", When: "2026-01-02T09:00", ClientKey: "A", Summary: "Old", Actions: "[]" },
  ],
  documents: [{ Key: "D1", Title: "Engagement letter", ClientKey: "B", Status: "Sent", SentOn: "2026-12-16T10:00:00Z", FileUrl: "https://x/doc" }],
  meetingNotes: [{ Key: "N1", Title: "Paper notes", Status: "inbox", Received: "2026-12-17T08:40:00Z" }, { Key: "N2", Title: "Board notes", Status: "filed", MeetingKey: "M2", Received: "2026-12-15T15:00:00Z" }],
};

test("comms feed: every kind of record becomes one row, coming-up meetings first", () => {
  const f = buildFeed(data, NOW);
  assert.equal(f.length, 9);
  assert.equal(f[0].key, "m:M3");
  assert.equal(f[0].status, "Coming up");
  const byKey = new Map(f.map((i) => [i.key, i]));
  assert.deepEqual([byKey.get("c:C1")!.status, byKey.get("c:C1")!.need, byKey.get("c:C1")!.snippet], ["Draft", "draft", "Dear Jamie hello"]);
  assert.equal(byKey.get("c:C2")!.status, "In Outlook drafts");
  assert.equal(byKey.get("m:M1")!.status, "Notes to write up"); // started already, not written up
  assert.equal(byKey.get("m:M1")!.need, "writeup");
  assert.equal(byKey.get("m:M2")!.kind, "call");
  assert.equal(byKey.get("m:M2")!.status, "1 action open");
  assert.equal(byKey.get("m:M4")!.status, "Done");
  assert.equal(byKey.get("d:D1")!.href, "https://x/doc");
  assert.equal(byKey.get("d:D1")!.external, true);
  assert.equal(byKey.get("n:N1")!.status, "To file");
  assert.equal(byKey.get("n:N2")!.href, "#/comms/meetings/M2");
});

test("comms feed: filters by type, client, job, status, need, date and words", () => {
  const f = buildFeed(data, NOW);
  const keys = (x: typeof f) => x.map((i) => i.key).sort();
  assert.deepEqual(keys(filterFeed(f, { ...NO_FILTER, kinds: ["call"] }, NOW)), ["m:M2", "m:M4"]);
  assert.deepEqual(keys(filterFeed(f, { ...NO_FILTER, clientKey: "A" }, NOW)), ["c:C1", "m:M1", "m:M4"]);
  assert.deepEqual(keys(filterFeed(f, { ...NO_FILTER, clientKey: "B", jobKey: "J1" }, NOW)), ["c:C2"]);
  assert.deepEqual(keys(filterFeed(f, { ...NO_FILTER, state: "draft" }, NOW)), ["c:C1"]);
  assert.deepEqual(keys(filterFeed(f, { ...NO_FILTER, need: "file" }, NOW)), ["n:N1"]);
  // the last 7 days keeps meetings still to come
  assert.ok(!filterFeed(f, { ...NO_FILTER, range: "7" }, NOW).some((i) => i.key === "m:M4"));
  assert.ok(filterFeed(f, { ...NO_FILTER, range: "7" }, NOW).some((i) => i.key === "m:M3"));
  assert.deepEqual(keys(filterFeed(f, { ...NO_FILTER, search: "northfield" }, NOW, (k) => (k === "A" ? "Northfield Bakery" : ""))), ["c:C1", "m:M1", "m:M4"]);
  assert.equal(filterCount(NO_FILTER), 0);
  assert.equal(filterCount({ ...NO_FILTER, clientKey: "A", range: "30", kinds: ["letter"] }), 2);
});

test("comms feed: what's waiting on you, and grouping by date, client and type", () => {
  const f = buildFeed(data, NOW);
  assert.deepEqual(needsYou(f), [
    { need: "draft", count: 1, label: "draft to finish" },
    { need: "writeup", count: 1, label: "meeting to write up" },
    { need: "file", count: 1, label: "note to file to a client" },
  ]);
  const name = (k: string) => ({ A: "Northfield", B: "Greystone" } as Record<string, string>)[k] || "";
  assert.deepEqual(groupFeed(f, "date", NOW, name).map((g) => [g.label, g.items.length]), [["Coming up", 1], ["Today", 3], ["Yesterday", 1], ["This week", 3], ["Earlier", 1]]);
  assert.deepEqual(groupFeed(f, "client", NOW, name).map((g) => g.label), ["Greystone", "Northfield", "No client yet"]);
  assert.deepEqual(groupFeed(f, "kind", NOW, name).map((g) => g.label), ["Letters", "Emails", "Meetings", "Calls", "Documents", "Notes"]);
});
