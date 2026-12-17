import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRecap, joinTranscripts, mergeActions, mergeDecisions, mergeTopics } from "../src/lib/meetingRecording";

test("recording: the pieces' words join in order, skipping empty ones", () => {
  assert.equal(joinTranscripts([" so Tom starts ", null, "", "and the van"]), "so Tom starts\nand the van");
});

test("recording: the write-up is checked before it reaches the meeting", () => {
  assert.equal(checkRecap(null), null);
  assert.equal(checkRecap({ topics: [], actions: [], decisions: [], summary: " " }), null);
  const r = checkRecap({
    topics: [{ item: " Payroll ", notes: " - Tom " }, { item: "", notes: "x" }],
    actions: [{ text: "Add Tom", who: "", due: "soon" }, { text: " ", who: "me", due: "" }, { text: "Send P45", who: "client", due: "2027-01-02" }],
    decisions: ["Add Tom in January", ""], summary: " Payroll and van ",
  });
  assert.deepEqual(r, {
    topics: [{ item: "Payroll", notes: "- Tom" }],
    actions: [{ text: "Add Tom", who: "me", due: "" }, { text: "Send P45", who: "client", due: "2027-01-02" }],
    decisions: ["Add Tom in January"], summary: "Payroll and van",
  });
});

test("recording: topics fill the agenda without replacing what was typed", () => {
  const agenda = [{ item: "Results for the year", notes: "Typed in the meeting" }, { item: "Balance sheet", notes: "" }, { item: "", notes: "" }];
  const out = mergeTopics(agenda, [
    { item: "results for the year!", notes: "- Turnover up 12%" },
    { item: "Balance Sheet", notes: "- Cash fine" },
    { item: "Buying a van", notes: "- £32k electric" },
    { item: "Bookkeeping", notes: "- November statements" },
  ]);
  assert.deepEqual(out, [
    { item: "Results for the year", notes: "Typed in the meeting\n\n- Turnover up 12%" },
    { item: "Balance sheet", notes: "- Cash fine" },
    { item: "Buying a van", notes: "- £32k electric" },
    { item: "Bookkeeping", notes: "- November statements" },
  ]);
  assert.deepEqual(agenda[0].notes, "Typed in the meeting"); // the original isn't changed
});

test("recording: actions and agreed points join without repeats", () => {
  const cur = [{ text: "Send the accounts", who: "Me", due: "", taskKey: "T1" }];
  assert.deepEqual(mergeActions(cur, [{ text: "send the accounts", who: "me", due: "" }, { text: "Send P45", who: "client", due: "2027-01-02" }, { text: "Ring bank", who: "Sarah", due: "" }]), [
    cur[0], { text: "Send P45", who: "Client", due: "2027-01-02" }, { text: "Ring bank", who: "Sarah", due: "" },
  ]);
  assert.deepEqual(mergeDecisions(["Pay a dividend"], ["pay a dividend", "Add Tom", " "]), ["Pay a dividend", "Add Tom"]);
});
