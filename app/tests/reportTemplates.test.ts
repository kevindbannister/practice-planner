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

test("report text: marks are read into formatted lines, and figures are kept by name", async () => {
  const { parseRich, plainText, safeHref } = await import("../src/lib/reportText");
  const l = parseRich("# Highlights\n## Sales\nWe did **well**, _very_ ++well++ at {{revenue}}.\n- one\n1. first\n[site](https://example.com) [bad](javascript:alert(1))\n\\# not a title");
  assert.deepEqual(l.map((x) => x.k), ["title", "sub", "p", "bullet", "num", "p", "p"]);
  assert.deepEqual(l[2].c, ["We did ", { k: "b", c: ["well"] }, ", ", { k: "i", c: ["very"] }, " ", { k: "u", c: ["well"] }, " at ", { k: "ph", id: "revenue" }, "."]);
  assert.deepEqual(l[5].c[0], { k: "a", href: "https://example.com", c: ["site"] });
  assert.equal(l[5].c[1], " [bad](javascript:alert(1))"); // a script link stays as typed words
  assert.equal(plainText("\\# not a title"), "# not a title");
  assert.equal(safeHref("javascript:alert(1)"), "");
});

test("report text: what the editor shows is turned back into the same marks", async () => {
  const { toMarkup, parseRich } = await import("../src/lib/reportText");
  type N = { nodeType: number; nodeName: string; childNodes: N[]; textContent: string | null; getAttribute?: (n: string) => string | null };
  const t = (s: string): N => ({ nodeType: 3, nodeName: "#text", childNodes: [], textContent: s });
  const el = (name: string, kids: N[], attrs: Record<string, string> = {}): N => ({ nodeType: 1, nodeName: name, childNodes: kids, textContent: null, getAttribute: (n) => attrs[n] ?? null });
  const root = el("DIV", [
    el("H3", [t("Highlights")]),
    el("DIV", [t("Sales were "), el("B", [t("strong")]), t("\u00a0at "), el("SPAN", [t("£319,180")], { "data-ph": "revenue" }), t(" 2*3")]),
    el("DIV", [el("BR", [])]),
    el("UL", [el("LI", [t("one")]), el("LI", [t("two")])]),
    el("DIV", [el("A", [t("site")], { href: "https://example.com" }), t(" "), el("A", [t("x")], { href: "javascript:void(0)" })]),
  ]);
  const m = toMarkup(root);
  assert.equal(m, "# Highlights\nSales were **strong** at {{revenue}} 2\\*3\n\n- one\n- two\n[site](https://example.com) x");
  assert.equal(parseRich(m).length, 6);
});

test("formatted text and figures are drawn in the published report", async () => {
  const { newReport, uid } = await import("../src/lib/reportBuilder");
  const text = { id: uid(), type: "text" as const, style: "paragraph" as const, text: "# Highlights\nRevenue was **{{revenue}}** for {{client}}.\n- <script>x</script>" };
  const key = { id: uid(), type: "text" as const, style: "paragraph" as const, row: true, w: 6, text: "x" };
  const doc = { ...newReport("Pack", "month", "2026-10", "portrait", "x"), sections: [{ id: "s", title: "All", blocks: [text, key] }] };
  const html = publishedHtml(doc, { d: d as never, kind: "month", anchor: "2026-10", endMonth: 3, kpi: {} }, "Acme Ltd");
  assert.match(html, /<h3[^>]*>Highlights<\/h3>/);
  assert.match(html, /Revenue was <b><span>£[\d,]+<\/span><\/b> for <span>Acme Ltd<\/span>/);
  assert.match(html, /<li>&lt;script&gt;x&lt;\/script&gt;<\/li>/);
  assert.match(html, /grid-column:1 \/ span 6/);
});

test("report pictures and files: kept paths, page lists and sizes", async () => {
  const { mediaPath, isMediaPath, pageList, imagePaths, mediaBytes } = await import("../src/ui/reportMedia");
  const p = mediaPath("../../secret file.png");
  assert.ok(isMediaPath(p)); assert.ok(!p.includes("..") && !p.includes(" "));
  assert.equal(isMediaPath("/me/drive/root:/Documents/x.png"), false);
  assert.deepEqual(pageList("1-3, 5, 9", 6), [1, 2, 3, 5]);
  assert.deepEqual(pageList("", 30).length, 20);
  assert.deepEqual(pageList("4-2", 6), [2, 3, 4]);
  const { newReport, uid } = await import("../src/lib/reportBuilder");
  const doc = { ...newReport("Pack", "month", "2026-10", "portrait", "x"), cover: { logo: "client" as const, clientLogo: p },
    sections: [{ id: "s", title: "All", blocks: [{ id: uid(), type: "image" as const, src: "", path: p, bytes: 1000, alt: "" }, { id: uid(), type: "file" as const, name: "a.pdf", size: 5000, kind: "pdf" as const, path: mediaPath("a.pdf") }] }] };
  assert.deepEqual(imagePaths(doc), [p]);
  assert.equal(mediaBytes(doc), 6000);
});

test("published report: pictures from their kept files, attached files, the cover, doughnut, area, wording, snippet and column order", async () => {
  const { newReport, uid } = await import("../src/lib/reportBuilder");
  const { mediaPath } = await import("../src/ui/reportMedia");
  const p = mediaPath("logo.png"), png = "data:image/png;base64,iVBORw0KGgo=";
  const blocks = [
    { id: uid(), type: "image" as const, src: "", path: p, alt: "Logo" },
    { id: uid(), type: "file" as const, name: "workings.xlsx", size: 10, kind: "xlsx" as const, path: mediaPath("w.xlsx") },
    { id: uid(), type: "mix" as const, title: "Expenses", group: "expense" as const, n: 4, donut: true },
    { id: uid(), type: "chart" as const, title: "Area", measures: ["revenue"], months: 13 as const, opts: { types: ["area" as const] } },
    { id: uid(), type: "table" as const, title: "Snippet", statement: "pl" as const, compare: "none" as const, detail: "summary" as const, snippet: "Revenue", cols: ["lastYear", "this"] },
  ];
  const doc = { ...newReport("Pack", "month", "2026-10", "portrait", "x"), terms: "ifrs" as const, cover: { logo: "client" as const, clientLogo: p, band: "#0e7c66" }, sections: [{ id: "s", title: "All", blocks }] };
  const html = publishedHtml(doc, { d: d as never, kind: "month", anchor: "2026-10", endMonth: 3, kpi: {}, media: { [p]: png } }, "Acme Ltd");
  assert.match(html, /<img[^>]*src="data:image\/png;base64,iVBORw0KGgo="[^>]*alt="Logo"/);
  assert.match(html, /rp-logo-img/); assert.match(html, /background:#0e7c66/);
  assert.match(html, /workings\.xlsx/); assert.match(html, /Total/); assert.match(html, /INCOME STATEMENT/);
  assert.match(html, /<polygon[^>]*opacity="0.28"/);
  const t = html.slice(html.indexOf("Snippet"));
  const heads = [...t.slice(0, t.indexOf("</thead>")).matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
  assert.ok(heads[1] < heads[2] || /2025/.test(heads[1]), heads.join(" / ")); // last year first, as chosen
  assert.match(t.slice(0, t.indexOf("</table>")), /Total revenue/);
  assert.doesNotMatch(t.slice(0, t.indexOf("</table>")), /Gross Profit/);
});

test("a table's Excel rows: the page's columns, amounts as numbers, variances worked the same way", async () => {
  const { tableRows } = await import("../src/ui/ReportingComponents");
  const { uid } = await import("../src/lib/reportBuilder");
  const b = { id: uid(), type: "table" as const, title: "P&L", statement: "pl" as const, compare: "prior" as const, detail: "summary" as const };
  const rows = tableRows(b, { d: d as never, kind: "month", anchor: "2026-10", endMonth: 3, kpi: {}, terms: "ifrs" });
  assert.equal(rows[0][0], "Income Statement");
  assert.equal(rows[0].length, 5); // label, this, prior, variance £, variance %
  const rev = rows.find((r) => String(r[0]).trim() === "Revenue")!;
  assert.equal(typeof rev[1], "number");
  assert.equal(rev[3], Math.round(((rev[1] as number) - (rev[2] as number)) * 100) / 100);
});

test("AI commentary: figures only go, the section's own first, and the answer is cleaned before it reaches the page", async () => {
  const { commentaryPack, cleanCommentary, sectionMeasures } = await import("../src/lib/reportCommentary");
  const { uid } = await import("../src/lib/reportBuilder");
  const s = { id: "s", title: "Cash", blocks: [{ id: uid(), type: "chart" as const, title: "Cash", measures: ["cash", "nope"], months: 13 as const }] };
  assert.deepEqual(sectionMeasures(s.blocks), ["cash"]);
  const p = commentaryPack(s, d as never, "month", "2026-10", 3);
  assert.equal(p.figures[0].key, "cash");
  assert.ok(p.figures.some((f) => f.key === "revenue" && typeof f.this === "number" && "lastYear" in f));
  assert.equal(p.lines, undefined); // account names only when asked for
  assert.doesNotMatch(JSON.stringify(p), /Acme/);
  const withNames = commentaryPack(s, d as never, "month", "2026-10", 3, { accounts: true });
  assert.ok(withNames.lines!.length > 0 && withNames.lines!.every((l) => l.group === "Revenue" || l.group === "Expenses"));
  const t = cleanCommentary("Revenue was {{revenue}} against {{ revenue:prior }}, and {{secret}}.\n\n\n* See [here](javascript:alert(1)) <img src=x onerror=alert(1)>\n### Big", ["revenue"]);
  assert.equal(t, "Revenue was {{revenue}} against {{revenue:prior}}, and [figure].\n\n- See here \n## Big");
});
