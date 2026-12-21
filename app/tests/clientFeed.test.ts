import test from "node:test";
import assert from "node:assert/strict";
import { clientFeed, sinceDay, whenText } from "../src/lib/clientFeed.ts";

const today = "2026-12-21"; // a Monday
const names: Record<string, string> = { C1: "Northgate Joinery", C2: "Dana Whitfield", C3: "Okafor & Reed", C4: "Harbour Lane Bakery" };
const base = { today, clientName: (k: string) => names[k] || k, attention: [], formRequests: [], engagements: [], proposals: [], proposalVersions: [], chase: [] };

test("the feed starts from the last working day", () => {
  assert.equal(sinceDay("2026-12-21"), "2026-12-18"); // Monday → Friday
  assert.equal(sinceDay("2026-12-22"), "2026-12-21");
  assert.equal(sinceDay("2026-12-20"), "2026-12-18"); // Sunday → Friday
});

test("client actions since then, newest first, then records still to come in", () => {
  const f = clientFeed({
    ...base,
    attention: [
      { kind: "document", at: "2026-12-21T08:12:00Z", text: 'Sam uploaded "Bank statements" for Northgate Joinery.', link: "#/clients/C1", clientKey: "C1" },
      { kind: "message", at: "2026-12-10T08:00:00Z", text: "old", link: "#/x", clientKey: "C1" },
    ],
    formRequests: [
      { Key: "F1", ClientKey: "C2", Title: "Tax return questionnaire", Status: "complete", CompletedOn: "2026-12-20T17:00:00Z" },
      { Key: "F2", ClientKey: "C2", Title: "Open one", Status: "open", CompletedOn: "" },
    ],
    engagements: [{ Key: "E1", ClientKey: "C3", SignedAt: "2026-12-19T10:00:00Z" }, { Key: "E2", ClientKey: "C3", SignedAt: "2026-11-01T10:00:00Z" }],
    proposals: [{ Key: "P1", ClientKey: "", Title: "Bookkeeping" }],
    proposalVersions: [{ Key: "PV1", ProposalKey: "P1", AcceptedAt: "2026-12-18T09:00:00Z", AcceptedBy: "Jo Prospect" }],
    chase: [
      { clientKey: "C4", items: [{}, {}] as never, status: "late", neededBy: "2026-12-12" },
      { clientKey: "C1", items: [{}] as never, status: "soon", neededBy: "2026-12-30" },
    ],
  });
  assert.equal(f.since, "2026-12-18");
  assert.deepEqual(f.items.map((i) => [i.client, i.what, i.action]), [
    ["", 'Sam uploaded "Bank statements" for Northgate Joinery.', "File"],
    ["Dana Whitfield", "finished Tax return questionnaire", "Open"],
    ["Okafor & Reed", "signed the engagement letter", "Open"],
    ["Jo Prospect", 'accepted the proposal "Bookkeeping"', "Open"],
    ["Harbour Lane Bakery", "hasn't sent the records for 2 jobs", "Chase"],
  ]);
  assert.equal(f.items[2].link, "#/clients/C3/engagement");
  assert.equal(f.more, 0);
});

test("the list is cut short with a count of the rest", () => {
  const attention = Array.from({ length: 9 }, (_, i) => ({ kind: "message", at: `2026-12-21T0${i}:00:00Z`, text: `m${i}`, link: "#/x", clientKey: "C1" }));
  const f = clientFeed({ ...base, attention, limit: 6 });
  assert.equal(f.items.length, 6);
  assert.equal(f.more, 3);
  assert.equal(f.items[0].what, "m8");
});

test("when reads as yesterday, a day, or when records were needed", () => {
  const it = (at: string, action = "Open") => ({ at, clientKey: "", client: "", what: "", action, link: "", tone: action === "Chase" ? "chase" as const : "new" as const });
  assert.equal(whenText(it("2026-12-20T09:00:00Z"), today), "Yesterday");
  assert.equal(whenText(it("2026-12-18T09:00:00Z"), today), "Friday");
  assert.equal(whenText(it("2026-12-12", "Chase"), today), "Needed by 12 Dec");
  assert.match(whenText(it("2026-12-21T09:00:00Z"), today), /^Today, \d\d:\d\d$/);
});
