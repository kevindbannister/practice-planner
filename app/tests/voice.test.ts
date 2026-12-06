import test from "node:test";
import assert from "node:assert/strict";
import { VoiceJob, checkAnswer, clock, dictationRange, micProblem, pickRecordingType, spaced, staleReason } from "../src/lib/voice";

const job = (o: Partial<VoiceJob> = {}): VoiceJob => ({ id: 1, mode: "dictate", kind: "email", draftKey: "M1", clientKey: "C1", bodyAtStart: "Hi Sarah,\n\nThanks.", start: 11, end: 11, ...o });

test("records in a format the browser supports: Opus where it can, MP4 on Safari", () => {
  assert.equal(pickRecordingType(() => true), "audio/webm;codecs=opus");
  assert.equal(pickRecordingType((t) => t === "audio/mp4"), "audio/mp4");
  assert.equal(pickRecordingType(() => false), null);
  assert.equal(pickRecordingType(() => { throw new Error("old browser"); }), null);
});

test("a late answer is dropped if you've moved to another draft or client", () => {
  const j = job();
  assert.equal(staleReason(j, { draftKey: "M1", clientKey: "C1", kind: "email" }), null);
  assert.match(staleReason(j, { draftKey: "M2", clientKey: "C1", kind: "email" })!, /another letter or email/);
  assert.match(staleReason(j, { draftKey: "M1", clientKey: "C2", kind: "email" })!, /client changed/);
  assert.match(staleReason(j, { draftKey: "M1", clientKey: "C1", kind: "letter" })!, /letter and email/);
});

test("dictation goes at the cursor or over the selection, or at the end if the text changed meanwhile", () => {
  assert.deepEqual(dictationRange(job({ start: 3, end: 8 }), "Hi Sarah,\n\nThanks."), { start: 3, end: 8, moved: false });
  assert.deepEqual(dictationRange(job({ start: 3, end: 8 }), "Hi Sarah,\n\nThanks. More"), { start: 23, end: 23, moved: true });
});

test("inserted text doesn't run into the words either side", () => {
  assert.equal(spaced("Thanks.", 7, 7, "See you soon."), " See you soon.");
  assert.equal(spaced("Hello world", 5, 5, "there"), " there");
  assert.equal(spaced("Helloworld", 5, 5, "there"), " there ");
  assert.equal(spaced("", 0, 0, "  New text. "), "New text.");
  assert.equal(spaced("Hi,\n\nEnd", 5, 5, "Para one.\n\nPara two."), "Para one.\n\nPara two.\n\n");
  assert.equal(spaced("Para", 4, 4, "A.\n\nB."), "\n\nA.\n\nB.");
  assert.equal(spaced("x", 1, 1, "   "), "");
});

test("answers are checked before they touch the editor", () => {
  assert.deepEqual(checkAnswer("dictate", "email", { text: " Tidy. " }), { ok: true, text: "Tidy." });
  assert.deepEqual(checkAnswer("dictate", "email", { body: "x" }), { ok: false });
  assert.deepEqual(checkAnswer("draft", "email", { body: "Body" }), { ok: false }); // email needs a subject
  assert.deepEqual(checkAnswer("draft", "letter", { body: "Body", review: ["a", 4 as unknown as string, " "] }), { ok: true, subject: "", body: "Body", review: ["a"] });
  const m = checkAnswer("draft", "email", { subject: "S", body: "B", mismatch: "You said Tom" });
  assert.ok(m.ok && "mismatch" in m && m.mismatch === "You said Tom");
  assert.deepEqual(checkAnswer("draft", "email", null), { ok: false });
});

test("microphone problems are explained, with the fix for a refusal", () => {
  assert.equal(micProblem({ name: "NotAllowedError" }).denied, true);
  assert.match(micProblem({ name: "NotAllowedError" }).message, /address bar/);
  assert.match(micProblem({ name: "NotFoundError" }).message, /No microphone/);
  assert.match(micProblem({ name: "NotReadableError" }).message, /another app/);
  assert.equal(micProblem(new Error("x")).denied, false);
  assert.equal(clock(65400), "1:05");
});
