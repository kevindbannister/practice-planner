import { test } from "node:test";
import assert from "node:assert/strict";
import { KEEP_DAYS, addDays, allWritten, deletedRecording, dueToDelete, newRecording, partName, readRecording, recordingFolder, textName, totalSeconds, withPart, withText } from "../src/lib/meetingAudio";

test("meeting audio: a recording lives in its own folder and is kept 90 days", () => {
  const r = newRecording("M-1 2/x", "2026-12-17T10:30:00Z");
  assert.equal(r.folder, "Meeting recordings/M-1_2_x");
  assert.equal(KEEP_DAYS, 90);
  assert.equal(r.deleteOn, "2027-03-17");
  assert.equal(addDays("2026-12-31T23:00:00Z", 1), "2027-01-01");
  assert.equal(partName(0, "audio/webm;codecs=opus"), "Part 01.webm");
  assert.equal(partName(11, "audio/mp4"), "Part 12.m4a");
  assert.equal(textName("Part 03.webm"), "Part 03.txt");
});

test("meeting audio: parts are saved as they grow, then marked written out", () => {
  let r = newRecording("M1", "2026-12-17T10:00:00Z");
  r = withPart(r, 0, { name: "Part 01.webm", mime: "audio/webm", bytes: 10, seconds: 20, open: true });
  r = withPart(r, 0, { name: "Part 01.webm", mime: "audio/webm", bytes: 30, seconds: 60, open: false });
  // a later part landing first keeps the numbering
  r = withPart(r, 2, { name: "Part 03.webm", mime: "audio/webm", bytes: 5, seconds: 10, open: false });
  assert.deepEqual(r.parts.map((p) => p.name), ["Part 01.webm", "Part 02.webm", "Part 03.webm"]);
  assert.equal(totalSeconds(r), 70);
  assert.equal(allWritten(r), false);
  r = withText(withText(withText(r, 0), 1), 2);
  assert.equal(allWritten(r), true);
  const back = readRecording(JSON.stringify(r))!;
  assert.deepEqual(back.parts.map((p) => [p.name, p.text, p.open]), [["Part 01.webm", true, false], ["Part 02.webm", true, true], ["Part 03.webm", true, false]]);
  assert.equal(readRecording(""), undefined);
  assert.equal(readRecording("not json"), undefined);
  assert.equal(readRecording('{"parts":[]}'), undefined);
});

test("meeting audio: deleted after its date, once", () => {
  const r = newRecording("M1", "2026-09-01T10:00:00Z");
  assert.equal(dueToDelete(r, "2026-11-29"), false);
  assert.equal(dueToDelete(r, r.deleteOn), true);
  const gone = deletedRecording(withPart(r, 0, { name: "Part 01.webm", mime: "audio/webm", bytes: 1, seconds: 1 }), "2026-12-17");
  assert.equal(gone.parts.length, 0);
  assert.equal(gone.deleted, "2026-12-17");
  assert.equal(dueToDelete(gone, "2027-01-01"), false);
  assert.equal(dueToDelete(undefined, "2027-01-01"), false);
});
