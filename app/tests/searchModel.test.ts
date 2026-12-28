import test from "node:test";
import assert from "node:assert/strict";
import { arrange, dueChip, highlight, nextFilter, pushRecent, readRecent, readSearchStyle, searchStyleKeyFor, snippet, type Found } from "../src/lib/searchModel";

const job = (key: string, client: string, due: string): Found => ({ kind: "job", key, clientKey: client, due, title: `Acme Ltd: ${key}`, sub: "", score: 2 });
test("the search style: with a preview unless Spotlight was chosen; one per person", () => {
  assert.equal(readSearchStyle(undefined), "preview");
  assert.equal(readSearchStyle("spotlight"), "spotlight");
  assert.equal(readSearchStyle("<b>"), "preview");
  assert.equal(searchStyleKeyFor(" Kevin "), "search.style.kevin");
});
test("Tab moves through the filters and wraps round", () => {
  assert.equal(nextFilter("all"), "clients");
  assert.equal(nextFilter("commands"), "all");
  assert.equal(nextFilter("all", true), "commands");
});
test("All: a client's open jobs sit under it, soonest first, three then Show all; they aren't repeated under Jobs", () => {
  const jobs = [job("J1", "C1", "2026-12-20"), job("J2", "C1", "2026-11-01"), job("J3", "C1", "2027-01-10"), job("J4", "C1", "2027-03-01")];
  const found: Found[] = [{ kind: "client", key: "C1", title: "Acme Ltd", sub: "", score: 3 }, ...jobs, job("J5", "C2", "2026-12-01"),
    { kind: "task", key: "T1", title: "Chase Acme", sub: "", score: 2 }];
  const { sections, counts } = arrange(found, "all", (k) => (k === "C1" ? jobs : []));
  assert.deepEqual(sections.map((s) => s.filter), ["clients", "jobs", "tasks"]);
  assert.deepEqual(sections[0].lines.map((l) => l.id), ["client:C1", "job:J2", "job:J1", "job:J3", "more:C1"]);
  assert.deepEqual(sections[1].lines.map((l) => l.id), ["job:J4", "job:J5"]);
  assert.equal(counts.jobs, 5); assert.equal(counts.all, 7); assert.equal(counts.meetings, 0);
});
test("one filter: only that kind, best match first", () => {
  const found: Found[] = [{ ...job("A", "C1", ""), score: 1 }, { ...job("B", "C1", ""), score: 3 }, { kind: "task", key: "T", title: "t", sub: "", score: 9 }];
  const { sections } = arrange(found, "jobs", () => []);
  assert.deepEqual(sections.map((s) => s.lines.map((l) => l.id)), [["job:B", "job:A"]]);
});
test("late and due-soon chips", () => {
  assert.deepEqual(dueChip("2026-12-01", "2026-12-28"), { text: "27d late", tone: "late" });
  assert.deepEqual(dueChip("2026-12-28", "2026-12-28"), { text: "due today", tone: "warn" });
  assert.equal(dueChip("2026-12-31", "2026-12-28")?.tone, "warn");
  assert.equal(dueChip("2027-06-01", "2026-12-28")?.tone, "");
  assert.equal(dueChip("", "2026-12-28"), null);
});
test("recent: newest first, no repeats, no commands, junk ignored", () => {
  let r = pushRecent([], { kind: "client", key: "C1" });
  r = pushRecent(r, { kind: "job", key: "J1" });
  r = pushRecent(r, { kind: "client", key: "C1" });
  r = pushRecent(r, { kind: "command", key: "new-task" });
  assert.deepEqual(r, [{ kind: "client", key: "C1" }, { kind: "job", key: "J1" }]);
  assert.deepEqual(readRecent('[{"kind":"client","key":"C1"},{"kind":"evil","key":"x"},5,null]'), [{ kind: "client", key: "C1" }]);
  assert.deepEqual(readRecent("not json"), []);
});
test("highlighting the words typed, as plain text pieces", () => {
  assert.deepEqual(highlight("Chase Acme <b>", ["acme"]), [{ text: "Chase ", hit: false }, { text: "Acme", hit: true }, { text: " <b>", hit: false }]);
  assert.deepEqual(highlight("Acme", []), [{ text: "Acme", hit: false }]);
  assert.equal(snippet("word ".repeat(100), 40).endsWith("…"), true);
});
