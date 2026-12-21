import { test } from "node:test";
import assert from "node:assert/strict";
import { isSnoozed, snoozeChoices, snoozePatch, snoozeText, wakePatch } from "../src/lib/snooze";

test("a job is snoozed only while its wake-up date is after today", () => {
  assert.equal(isSnoozed({ SnoozeUntil: "2026-12-28" }, "2026-12-21"), true);
  assert.equal(isSnoozed({ SnoozeUntil: "2026-12-21" }, "2026-12-21"), false, "it wakes on the day");
  assert.equal(isSnoozed({ SnoozeUntil: "" }, "2026-12-21"), false);
  assert.equal(isSnoozed({ SnoozeUntil: "soon" }, "2026-12-21"), false);
  assert.equal(isSnoozed({}, "2026-12-21"), false);
});

test("snoozing needs a date after today; waking notes it in the job's notes", () => {
  assert.equal(snoozePatch("2026-12-21", "x", "2026-12-21"), undefined);
  assert.deepEqual(snoozePatch("2027-01-04", "  Out for signing ", "2026-12-21"), { SnoozeUntil: "2027-01-04", SnoozeReason: "Out for signing" });
  const w = wakePatch({ SnoozeUntil: "2027-01-04", SnoozeReason: "Out for signing", Notes: "Earlier note" }, "2026-12-23");
  assert.equal(w.SnoozeUntil, ""); assert.equal(w.SnoozeReason, "");
  assert.match(String(w.Notes), /^Earlier note\nSnoozed until .*woken .*: Out for signing$/);
  assert.match(snoozeText({ SnoozeUntil: "2027-01-04", SnoozeReason: "With the client" }), /^Snoozed until .+: With the client$/);
  assert.deepEqual(snoozeChoices("2026-12-21").map(([, d]) => d), ["2026-12-28", "2027-01-04", "2027-01-20"]);
});
