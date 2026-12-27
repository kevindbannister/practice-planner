import test from "node:test";
import assert from "node:assert/strict";
import { commentRow, findMentions, forPerson, pieces, resolvePatch, seenPatch, threadFor, toComment, withdrawPatch } from "../src/lib/comments";
import { buildNudges, DEFAULT_NUDGE_PREFS, EMPTY_NUDGE_STATE } from "../src/lib/nudges";

const people = ["Kevin", "Alex", "Alex Brown", "Pat"];
const ctx = (user = "Kevin", key = "CM1") => ({ user, now: "2026-12-10T10:00:00Z", key });

test("mentions: longest name first, any case, not inside a word", () => {
  assert.deepEqual(findMentions("@alex brown can you check? cc @Pat", people), ["Alex Brown", "Pat"]);
  assert.deepEqual(findMentions("@Alex please", people), ["Alex"]);
  assert.deepEqual(findMentions("email pat@example.com and @Patrick", people), []);
});
test("a new comment: plain text kept, mentions found (not yourself), assignment only to a colleague", () => {
  const r = commentRow({ kind: "task", entityKey: "T1", clientKey: "C1", body: "  @Alex can you do the <b>VAT</b>? @Kevin  ", people, assignTo: "alex" }, ctx()) as Record<string, unknown>;
  assert.equal(r.Body, "@Alex can you do the <b>VAT</b>? @Kevin");
  assert.equal(r.Mentions, "Alex"); assert.equal(r.AssignedTo, "Alex"); assert.equal(r.SeenBy, '["Kevin"]');
  assert.equal((commentRow({ kind: "task", entityKey: "T1", clientKey: "", body: " ", people }, ctx()) as { error: string }).error, "Write something first.");
  assert.equal((commentRow({ kind: "task", entityKey: "T1", clientKey: "", body: "x", people, assignTo: "Stranger" }, ctx()) as Record<string, unknown>).AssignedTo, "");
});
test("showing: mentions split out, everything else plain text", () => {
  assert.deepEqual(pieces("Hi @Alex, see <i>this</i>", ["Alex"]), [{ text: "Hi " }, { text: "@Alex", mention: true }, { text: ", see <i>this</i>" }]);
});
test("thread order, seen, done and withdraw", () => {
  const a = commentRow({ kind: "job", entityKey: "J1", clientKey: "C1", body: "@Alex check please", people, assignTo: "Alex" }, { ...ctx("Kevin", "CM2"), now: "2026-12-10T11:00:00Z" }) as Record<string, unknown>;
  const b = commentRow({ kind: "job", entityKey: "J1", clientKey: "C1", body: "first", people }, ctx("Pat", "CM1")) as Record<string, unknown>;
  const t = threadFor([a, b, { Key: "X", Kind: "task", EntityKey: "J1" }], "job", "J1");
  assert.deepEqual(t.map((c) => c.key), ["CM1", "CM2"]);
  const c = toComment(a);
  assert.deepEqual(seenPatch(c, "Alex"), { SeenBy: '["Kevin","Alex"]' }); assert.equal(seenPatch(c, "kevin"), null);
  assert.equal((resolvePatch(c, "Alex", "2026-12-11") as Record<string, unknown>).Resolved, "yes");
  assert.equal("error" in resolvePatch(toComment(b), "Alex", "x"), true);
  assert.equal("error" in withdrawPatch(c, "Alex", "x"), true);
  assert.equal((withdrawPatch(c, "kevin", "now") as Record<string, unknown>).Withdrawn, "now");
});
test("what needs a person: unseen mentions and open assignments, not their own", () => {
  const rows = [
    commentRow({ kind: "task", entityKey: "T1", clientKey: "C1", body: "@Kevin look", people }, ctx("Alex", "A")),
    commentRow({ kind: "task", entityKey: "T1", clientKey: "C1", body: "please file", people, assignTo: "Kevin" }, ctx("Pat", "B")),
    commentRow({ kind: "task", entityKey: "T1", clientKey: "C1", body: "@Alex mine", people }, ctx("Kevin", "C")),
    { ...(commentRow({ kind: "task", entityKey: "T1", clientKey: "C1", body: "@Kevin gone", people }, ctx("Alex", "D")) as object), Withdrawn: "x" },
  ] as Record<string, unknown>[];
  const f = forPerson(rows, "kevin");
  assert.deepEqual(f.mentioned.map((c) => c.key), ["A"]); assert.deepEqual(f.assigned.map((c) => c.key), ["B"]);
  const n = buildNudges({ me: "Kevin", today: "2026-12-10", now: "2026-12-10T12:00", jobs: [], tasks: [{ Key: "T1", Title: "Payroll query", ClientKey: "C1" }], clients: [{ Key: "C1", Title: "Acme Ltd" }], stageTemplates: [], clientStages: [], comments: rows, prefs: DEFAULT_NUDGE_PREFS, state: EMPTY_NUDGE_STATE, reminders: [] });
  assert.deepEqual(n.map((x) => [x.type, x.buttons[0].act]), [["mention", "seen"], ["assigned", "resolve"]]);
  assert.equal(n[0].title, "Alex mentioned you · Acme Ltd: Payroll query");
  assert.deepEqual(n[0].open, { kind: "task", key: "T1" });
});
