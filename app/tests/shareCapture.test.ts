import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { readShared, sharedText, subjectNames, suggestFor } from "../src/lib/meetingNotes";

test("a share is read safely, whatever was stored", () => {
  assert.equal(readShared(null), null);
  assert.equal(readShared({ id: "../../x" }), null);
  const m = readShared({ id: "abc123", at: "2026-12-15T10:00:00Z", title: "T", text: "x", url: "", files: [{ name: "a.jpg", type: "image/jpeg", size: "5" }, { nope: 1 }], skipped: ["big.mov"] })!;
  assert.deepEqual(m.files, [{ name: "a.jpg", type: "image/jpeg", size: 5 }]);
  assert.deepEqual(m.skipped, ["big.mov"]);
  assert.equal(sharedText({ ...m, text: "See this", url: "https://x.test/a" }), "See this\nhttps://x.test/a");
  assert.equal(sharedText({ ...m, text: "See https://x.test/a", url: "https://x.test/a" }), "See https://x.test/a");
});

test("an appointment names a client when all the client's main words are in it", () => {
  assert.ok(subjectNames("Acme year end meeting", "Acme Ltd"));
  assert.ok(subjectNames("Catch up: Smith & Jones", "Smith and Jones LLP"));
  assert.ok(subjectNames("Jane Smith tax planning", "Mrs Jane Smith"));
  assert.ok(!subjectNames("Smith tax planning", "Mrs Jane Smith"));
  assert.ok(!subjectNames("Lunch", "Acme Ltd"));
  assert.ok(!subjectNames("anything", "Ltd"));
});

const local = (s: string) => new Date(s); // "2026-12-15T14:00" is read as local time

test("a meeting in XProFlow around now is suggested first", () => {
  const clients = [{ Key: "A", Title: "Acme Ltd" }, { Key: "B", Title: "Beta Ltd" }];
  const meetings = [
    { Key: "M1", ClientKey: "A", When: "2026-12-15T09:00" }, // 5 hours ago: too long ago
    { Key: "M2", ClientKey: "B", When: "2026-12-15T13:30" },
    { Key: "M3", ClientKey: "A", When: "2026-12-15T16:30" }, // 2.5 hours ahead: too far
  ];
  const s = suggestFor(local("2026-12-15T14:00"), { meetings, clients })!;
  assert.equal(s.clientKey, "B"); assert.equal(s.meetingKey, "M2");
  assert.match(s.why, /Beta Ltd at 13:30/);
});

test("otherwise an appointment that names exactly one client", () => {
  const clients = [{ Key: "A", Title: "Acme Ltd" }, { Key: "B", Title: "Acme Trading Ltd" }, { Key: "C", Title: "Jones Builders", Status: "Archived" }, { Key: "D", Title: "Dee Ltd" }];
  const ev = (subject: string, at: string, extra = {}) => ({ subject, start: local(at), end: new Date(local(at).getTime() + 3600_000), ...extra });
  assert.equal(suggestFor(local("2026-12-15T14:00"), { meetings: [], clients, events: [ev("Acme Trading accounts", "2026-12-15T13:00")] }), null, "two clients match: no guess");
  assert.equal(suggestFor(local("2026-12-15T14:00"), { meetings: [], clients, events: [ev("Jones Builders", "2026-12-15T13:00")] }), null, "archived clients aren't suggested");
  assert.equal(suggestFor(local("2026-12-15T14:00"), { meetings: [], clients, events: [ev("Dee Ltd review", "2026-12-15T13:00", { cancelled: true })] }), null, "cancelled appointments don't count");
  const s = suggestFor(local("2026-12-15T14:00"), { meetings: [], clients, events: [ev("Lunch", "2026-12-15T13:00"), ev("Dee review", "2026-12-15T12:30")] })!;
  assert.equal(s.clientKey, "D"); assert.equal(s.meetingKey, undefined);
  assert.match(s.why, /"Dee review" at 12:30/);
  assert.equal(suggestFor(local("2026-12-15T14:00"), { meetings: [], clients, events: [ev("Dee review", "2026-12-15T08:00")] }), null, "too long ago");
});

// The service worker, run with a stand-in for the browser's cache, to check what it keeps from a share.
test("the service worker keeps shared files on the phone and opens the save screen", async () => {
  const store = new Map<string, Response>();
  const cache = { put: async (k: string, r: Response) => { store.set(k, r); }, match: async (k: string) => store.get(k), keys: async () => [], delete: async () => true };
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = { addEventListener: (t: string, f: (e: unknown) => void) => { handlers[t] = f; }, location: { origin: "https://app.test" }, skipWaiting: () => undefined, clients: { claim: async () => undefined } };
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), { self, caches: { open: async () => cache, keys: async () => [], delete: async () => true }, Response, URL, Date, Math, String, JSON, fetch: () => { throw new Error("no network in tests"); } });
  const form = new FormData();
  form.append("title", "Meeting notes");
  form.append("text", "Notes from today");
  form.append("files", new File([new Uint8Array([1, 2, 3])], "page1.jpg", { type: "image/jpeg" }));
  form.append("files", new File([], "empty.pdf", { type: "application/pdf" }));
  let answer: Promise<Response> | undefined;
  handlers.fetch({ request: new Request("https://app.test/share-target", { method: "POST", body: form }), respondWith: (p: Promise<Response>) => { answer = p; } });
  const res = await answer!;
  assert.equal(res.status, 303);
  const id = res.headers.get("Location")!.match(/#\/comms\/share\/([a-z0-9]+)$/)![1];
  const meta = await store.get(`/share/${id}/meta`)!.json();
  assert.equal(meta.title, "Meeting notes"); assert.equal(meta.text, "Notes from today");
  assert.deepEqual(meta.files, [{ name: "page1.jpg", type: "image/jpeg", size: 3 }]);
  assert.deepEqual(meta.skipped, ["empty.pdf"]);
  assert.deepEqual([...new Uint8Array(await store.get(`/share/${id}/file/0`)!.arrayBuffer())], [1, 2, 3]);
  // ordinary page loads are untouched: a POST elsewhere isn't answered by the worker
  let other = false;
  handlers.fetch({ request: new Request("https://app.test/somewhere", { method: "POST", body: "x" }), respondWith: () => { other = true; } });
  assert.equal(other, false);
});
