import "./support/reactGlobal";
import assert from "node:assert/strict";
import { test } from "node:test";
import { TEMPLATES, fromTemplate } from "../src/lib/reportBuilder";
import { periodCols, periodMonths } from "../src/lib/reportData";
import { publishedHtml } from "../src/ui/ReportingReports";

const row = (group: string, name: string, amounts: number[]) => ({ code: "", group, name, amounts });
const months = Array.from({ length: 24 }, (_, i) => { const t = 2024 * 12 + 10 + i; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; }); // 2024-11 .. 2026-10
const d = {
  v: 3, at: "", tenantId: "", tenantName: "", notes: [], months, bsMonths: months,
  pl: [row("income", "Sales", months.map((_, i) => 1000 + i * 10)), row("cos", "Materials", months.map(() => 300)), row("expense", "Rent", months.map(() => 200)), row("expense", "Wages", months.map(() => 400))],
  bs: [row("bank", "Bank", months.map(() => 5000)), row("curAsset", "Trade debtors", months.map(() => 3000)), row("curLiab", "Trade creditors", months.map(() => 1000)), row("equity", "Retained earnings", months.map(() => 7000))],
};

test("the standard set of templates, grouped", () => {
  const names = TEMPLATES.map((t) => t.name);
  for (const n of ["Monthly Performance Report", "Quarterly Performance Report", "Annual Performance Report", "KPI Analysis", "Revenue Analysis", "Profitability Analysis",
    "Cash Flow Analysis", "Aged Receivables and Payables", "This month vs Budget", "This month vs Last month", "This quarter vs Last quarter", "This year vs Last year", "Rolling 12 months vs Last year"]) assert.ok(names.includes(n), n);
  assert.equal(new Set(names).size, names.length);
  assert.ok(TEMPLATES.every((t) => t.group));
  const pages = (n: string) => TEMPLATES.find((t) => t.name === n)!.sections().length;
  assert.ok(pages("Monthly Performance Report") >= 14);
  assert.ok(pages("KPI Analysis") >= 5); assert.ok(pages("Revenue Analysis") >= 3); assert.ok(pages("Profitability Analysis") >= 4);
  assert.ok(pages("Cash Flow Analysis") >= 3); assert.ok(pages("Aged Receivables and Payables") >= 2); assert.ok(pages("This month vs Budget") >= 2);
  assert.equal(TEMPLATES.find((t) => t.name === "Quarterly Performance Report")!.kind, "quarter");
});

test("every template draws for a client without failing", () => {
  for (const t of TEMPLATES) {
    const r = fromTemplate(t, "", "2026-10", "x");
    const html = publishedHtml(r, { d: d as never, kind: r.kind, anchor: "2026-10", endMonth: 3, kpi: {} }, "Acme Ltd");
    assert.ok(html.length > 2000, t.name);
  }
});

test("a rolling 12 months runs to the report's month, beside the 12 before", () => {
  assert.deepEqual(periodMonths("rolling", "2026-10", 3), months.slice(12));
  const c = periodCols("rolling", "2026-10", 3, "lastYear");
  assert.equal(c[0].label, "12 months to Oct 26"); assert.deepEqual(c[1].months, months.slice(0, 12));
  const r = fromTemplate(TEMPLATES.find((t) => t.name === "Rolling 12 months vs Last year")!, "", "2026-10", "x");
  const html = publishedHtml(r, { d: d as never, kind: "month", anchor: "2026-10", endMonth: 3, kpi: {} }, "Acme Ltd");
  assert.match(html, /12 months to Oct 26/);
});

test("report images: only PNG, JPEG or WebP data is drawn", async () => {
  const { safeImage } = await import("../src/lib/reportBuilder");
  assert.equal(safeImage("data:image/png;base64,iVBORw0KGgo="), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(safeImage("data:image/svg+xml;base64,PHN2Zz4="), "");
  assert.equal(safeImage("https://example.com/x.png"), "");
  assert.equal(safeImage("data:image/png;base64," + "A".repeat(500000)), "");
});

test("the saved time reads in words", async () => {
  const { agoWords } = await import("../src/ui/ReportingReports");
  const now = Date.UTC(2026, 11, 31, 12, 0, 0);
  assert.equal(agoWords(now - 10000, now), "just now");
  assert.equal(agoWords(now - 60000, now), "a minute ago");
  assert.equal(agoWords(now - 5 * 60000, now), "5 minutes ago");
  assert.equal(agoWords(0, now), "");
});

test("a chart can show one series as bars and another as a line, and sections can be outlined and shaded", async () => {
  const { newReport, uid } = await import("../src/lib/reportBuilder");
  const chart = { id: uid(), type: "chart" as const, title: "Mixed", measures: ["revenue", "gross"], months: 13 as const, opts: { types: ["bar", "line"] as ("bar" | "line")[] } };
  const image = { id: uid(), type: "image" as const, src: "data:image/png;base64,iVBORw0KGgo=", alt: "Logo", caption: "Our logo" };
  const doc = { ...newReport("Pack", "month", "2026-10", "portrait", "x"), sections: [{ id: "s", title: "All", outline: true, shade: true, blocks: [chart, image] }] };
  const html = publishedHtml(doc, { d: d as never, kind: "month", anchor: "2026-10", endMonth: 3, kpi: {} }, "Acme Ltd");
  assert.match(html, /<rect[^>]*fill/); assert.match(html, /<polyline/);
  assert.match(html, /rp-outline/); assert.match(html, /rp-shade/);
  assert.match(html, /Our logo/); assert.match(html, /<img[^>]*alt="Logo"/);
});
