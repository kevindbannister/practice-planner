import "./support/reactGlobal";
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHART_BLOCKS, MODERN_COLORS, TABLE_BLOCKS, TEMPLATES, fromTemplate, newReport } from "../src/lib/reportBuilder";
import { mixSlices, revExpSeries } from "../src/lib/reportComponents";
import { publishedHtml } from "../src/ui/ReportingReports";
import { pal } from "../src/ui/ReportingComponents";

const row = (group: string, name: string, amounts: number[]) => ({ code: "", group, name, amounts });
const months = Array.from({ length: 24 }, (_, i) => { const t = 2024 * 12 + 10 + i; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; }); // 2024-11 .. 2026-10
const d = {
  v: 3, at: "", tenantId: "", tenantName: "", notes: [], months, bsMonths: months,
  pl: [row("income", "Sales", months.map((_, i) => 1000 + i * 10)), row("income", "Fees", months.map(() => 200)), row("cos", "Materials", months.map(() => 300)), row("expense", "Rent", months.map(() => 200)), row("expense", "Wages", months.map(() => 400))],
  bs: [row("bank", "Bank", months.map(() => 5000)), row("curAsset", "Trade debtors", months.map(() => 3000)), row("curAsset", "Stock", months.map(() => 1500)), row("curAsset", "Prepayments", months.map(() => 400)), row("curAsset", "VAT", months.map(() => 100)), row("curLiab", "Trade creditors", months.map(() => 2000)), row("equity", "Retained earnings", months.map(() => 8000))],
};

test("a pie of the current assets takes the bank in and folds the smallest into Other", () => {
  const s = mixSlices(d as never, "curAsset", ["2026-10"], 4);
  assert.deepEqual(s.map((x) => x.name), ["Cash & Equivalents", "Trade debtors", "Stock", "Other"]);
  assert.equal(s[3].amount, 500);
  assert.equal(Math.round(s.reduce((a, x) => a + x.pct, 0)), 100);
  assert.deepEqual(mixSlices(d as never, "fixed", ["2026-10"], 4), []);
});
test("revenue against expenses, with expenses as a share of revenue", () => {
  const r = revExpSeries(d as never, "2026-10", 13);
  assert.equal(r.length, 13);
  const last = r[r.length - 1];
  assert.equal(last.month, "2026-10"); assert.equal(last.revenue, 1430); assert.equal(last.expenses, 900);
  assert.equal(Math.round(last.ratio as number), 63);
  assert.equal(revExpSeries(d as never, "2024-11", 13).length, 1); // only the months there are figures for
});
test("new reports use the modern look and its colours", () => {
  const r = newReport("Pack", "month", "2026-10", "portrait", "x");
  assert.equal(r.look, "modern");
  assert.deepEqual(pal({ look: "modern" }), MODERN_COLORS);
  assert.notDeepEqual(pal({}), MODERN_COLORS);
});
test("the modern template has eight pages of the new components", () => {
  const t = TEMPLATES.find((x) => x.name === "Monthly report, modern");
  assert.ok(t);
  const r = fromTemplate(t, "", "2026-10", "x");
  assert.equal(r.look, "modern"); assert.equal(r.sections.length, 8);
  const types = r.sections.flatMap((s) => s.blocks.map((b) => b.type));
  for (const k of ["revexp", "mix", "kpitrend", "aged", "cashflow", "kpis", "table"]) assert.ok(types.includes(k as never), k);
  assert.equal(fromTemplate(TEMPLATES[0], "", "2026-10", "x").look, "management");
});
test("every new component draws in the published page without failing", () => {
  const blocks = [...CHART_BLOCKS, ...TABLE_BLOCKS].map((p) => p.make());
  const doc = { ...newReport("Pack", "month", "2026-10", "portrait", "x"), sections: [{ id: "s", title: "All", blocks }] };
  const html = publishedHtml(doc, { d: d as never, kind: "month", anchor: "2026-10", endMonth: 3, kpi: {} }, "Acme Ltd");
  assert.match(html, /rp-modern/);
  assert.match(html, /Expense-to-Revenue Ratio/);
  assert.match(html, /Cash &amp; Equivalents/);
  assert.match(html, /OPERATING CASH FLOW/);
  assert.match(html, /KPI Trends/);
  assert.match(html, /Common Size/);
  assert.match(html, /KPIs on track/);
});
test("older reports move to the modern look once, and a look chosen after that is kept", async () => {
  const { upgradeLook } = await import("../src/lib/reportBuilder");
  const old = { ...newReport("Old", "month", "2026-10", "portrait", "x"), look: "management" as const, lookV: undefined };
  const up = upgradeLook(old);
  assert.equal(up.look, "modern"); assert.equal(up.lookV, 2);
  const chosen = { ...up, look: "standard" as const };
  assert.equal(upgradeLook(chosen).look, "standard");
  assert.equal(upgradeLook({ ...old, look: undefined }).look, "modern");
});
