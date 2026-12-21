import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEMO_KEEP_MS, demoNeedsReset, readDemoMeta, shiftBundleDates } from "../src/lib/publicDemo";
import { parseBundle } from "../src/lib/importer";

test("the demo starts again when it was never set up, a new version is up, or it's over a day old", () => {
  const now = 1_000_000_000_000;
  assert.equal(demoNeedsReset(undefined, "45.32", now), true);
  assert.equal(demoNeedsReset({ version: "45.31", seededAt: now }, "45.32", now), true);
  assert.equal(demoNeedsReset({ version: "45.32", seededAt: now - DEMO_KEEP_MS - 1 }, "45.32", now), true);
  assert.equal(demoNeedsReset({ version: "45.32", seededAt: now - 60_000 }, "45.32", now), false);
  assert.equal(demoNeedsReset({ version: "45.32", seededAt: now + 60_000 }, "45.32", now), true, "a clock set back starts again");
});

test("demo meta that can't be read counts as none", () => {
  assert.equal(readDemoMeta(null), undefined);
  assert.equal(readDemoMeta("{oops"), undefined);
  assert.equal(readDemoMeta('{"version":1}'), undefined);
  assert.deepEqual(readDemoMeta('{"version":"45.32","seededAt":5}'), { version: "45.32", seededAt: 5 });
});

test("sample dates move up to today, keeping their distance from the day the sample was made", () => {
  const b = parseBundle(JSON.stringify({ format: "practice-planner-import", version: 1, created: "2026-11-17", lists: { Jobs: [{ Key: "J1", Deadline: "2026-11-24", PeriodEnd: "2026-10-31", Title: "VAT 2026-11-17 note", StageNo: 1 }] } }));
  const out = shiftBundleDates(b, new Date(2026, 11, 21));
  assert.equal(out.created, "2026-12-21");
  assert.deepEqual(out.lists.Jobs![0], { Key: "J1", Deadline: "2026-12-28", PeriodEnd: "2026-12-04", Title: "VAT 2026-11-17 note", StageNo: 1 });
  assert.equal(b.lists.Jobs![0].Deadline, "2026-11-24", "the original is left alone");
});

// The demo site is public. Its sample practice must only ever hold made-up names: adding a name here is a deliberate step.
const MADE_UP_CLIENTS = ["Acme Ltd", "Brown & Co", "Cole Trading"];
const MADE_UP_PEOPLE = ["Demo User", "Alex", "Pat", ""];

test("the public demo's sample practice holds only made-up clients and people", () => {
  const b = parseBundle(readFileSync(new URL("../src/demo/samplePractice.json", import.meta.url), "utf8"));
  for (const c of b.lists.Clients || []) assert.ok(MADE_UP_CLIENTS.includes(String(c.Title)), `unexpected client in the demo: ${c.Title}`);
  for (const rows of Object.values(b.lists)) for (const r of rows || []) for (const k of ["Manager", "Partner", "DefaultWho", "Who", "AssignedTo", "Owner"]) {
    if (k in r) assert.ok(MADE_UP_PEOPLE.includes(String(r[k] ?? "")), `unexpected person in the demo: ${r[k]}`);
  }
  assert.ok(!/@(?!example\.)[a-z0-9-]+\.[a-z]/i.test(JSON.stringify(b)), "no real-looking email addresses");
});
