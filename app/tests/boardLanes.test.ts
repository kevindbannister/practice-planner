import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLanes, subLaneOf } from "../src/lib/boardLanes";

const byFirst = (xs: string[]) => [...new Set(xs.map((x) => x[0]))].map((k) => ({ key: k, label: k.toUpperCase(), items: xs.filter((x) => x[0] === k) }));
const byLen = (xs: string[]) => [...new Set(xs.map((x) => x.length))].map((n) => ({ key: String(n), label: `${n} letters`, items: xs.filter((x) => x.length === n) }));

test("rows and sub-rows: empty ones left out, sub-row keys include the row's", () => {
  const xs = ["ab", "abc", "b", "bc"];
  assert.deepEqual(buildLanes(xs), []);
  const rows = buildLanes(xs, byFirst);
  assert.deepEqual(rows.map((r) => [r.key, r.items, r.subs.length]), [["a", ["ab", "abc"], 0], ["b", ["b", "bc"], 0]]);
  const nested = buildLanes(xs, byFirst, byLen);
  assert.deepEqual(nested[0].subs.map((s) => [s.key, s.items]), [["a/2", ["ab"]], ["a/3", ["abc"]]]);
  assert.deepEqual(buildLanes(xs, () => [{ key: "x", label: "X", items: [] }]), []);
});

test("Then by only counts when it differs from the rows and the columns", () => {
  assert.equal(subLaneOf("client", "type", "status", "none"), "type");
  assert.equal(subLaneOf("none", "type", "status", "none"), "none");
  assert.equal(subLaneOf("client", "client", "status", "none"), "none");
  assert.equal(subLaneOf("client", "status", "status", "none"), "none");
});
