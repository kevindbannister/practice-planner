// The report components that have their own settings: key numbers, rule-based observations, series charts, top-accounts charts and financial
// tables, each drawn from the client's monthly figures; and the "Edit component" panel that changes them. Used on screen and in the published page.
import { Fragment, ReactNode, useEffect, useState } from "react";
import { MEASURES, measureById } from "../lib/analysis";
import { AgedData } from "../lib/aged";
import { figuresFor, KpiSettings } from "../lib/kpis";
import { Block, ChartOpts, CashView, KpiView, Look, MODERN_COLORS, SeriesType, TERMS, Terms, chartH, spanOf, Fmt, Icon, Op, Operand, TopGroup, TopView as TopShape, When } from "../lib/reportBuilder";
import { OP_LABEL, TOP_GROUPS, cumulate, WHEN_LABEL, buckets, evalRule, fmtValue, keyData, measureValue, movements, periodMonthsFor, splitSeries, tableCols, topAccounts } from "../lib/reportComponents";
import { PeriodKind, ReportData, StRow, addMonths, bsStatement, monthLabel, monthRange, periodCols, periodMonths, plStatement, yearEndCol, yearOf } from "../lib/reportData";
import { Seg } from "./reportingKit";
import { M, TopTableView } from "./ReportingModern";

export type Ctx = { /** the client's name, for figures written into text */ client?: string; /** what the statements are called */ terms?: Terms; /** pictures kept on OneDrive, read back as data, by where they are kept */ media?: Record<string, string>; d: ReportData; kind: PeriodKind; anchor: string; endMonth: number; kpi: KpiSettings; aged?: AgedData; land?: boolean; palette?: string[]; /** the practice's name and logo, from its document branding */ brand?: { name: string; logo: string }; /** the report's look */ look?: Look };
export const NAVY = "#131b30", RED = "#d4300f", AMBER = "#f5a30a", GREY = "#b8bbc4", MUTED = "#6b6f7a", RULE = "#dcdde1";
export const LINE = [NAVY, RED, AMBER, "#5b7bb3", "#6f9a3a", "#8a8f9a"];
export const pal = (c: { palette?: string[]; look?: Look }) => (c.palette && c.palette.length ? c.palette : c.look === "modern" ? MODERN_COLORS : LINE);
export const modern = (c?: { look?: Look }) => c?.look === "modern";
export const labelsOn = (o: ChartOpts, n: number) => o.labels ?? n <= 13;
export const T: Record<string, React.CSSProperties> = {
  h2: { margin: "0 0 24px", fontSize: 24, fontWeight: 500, letterSpacing: -0.25, borderBottom: "1px solid #8a8d94", paddingBottom: 7, color: "#111" },
  cap: { margin: "20px 0 6px", fontSize: 12, fontWeight: 500, color: MUTED },
  p: { margin: "6px 0", fontSize: 10.7, lineHeight: 1.5, whiteSpace: "pre-wrap" },
  th: { textAlign: "right", padding: "4px 4px", fontWeight: 600, whiteSpace: "nowrap", borderBottom: "1px solid #111", color: "#111" },
  td: { textAlign: "right", padding: "3px 4px", fontVariantNumeric: "tabular-nums" },
};
const money0 = (v?: number) => (v === undefined ? "" : `${v < 0 ? "-" : ""}£${Math.abs(Math.round(v)).toLocaleString("en-GB")}`);
function nice(lo: number, hi: number) {
  const span = hi - lo || Math.abs(hi) || 1, raw = span / 4, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p, a = Math.floor(lo / step + 1e-9) * step, z = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = a; v <= z + step / 2; v += step) ticks.push(+v.toFixed(10));
  return { lo: a, hi: z, ticks };
}
const axisMoney = (v: number) => { const a = Math.abs(v), sg = v < 0 ? "-" : ""; return a >= 1e6 ? `${sg}£${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${sg}£${+(a / 1e3).toFixed(1)}K` : a === 0 ? "£0" : `${sg}£${Math.round(a)}`; };
const gbp = (n?: number) => (n === undefined ? "" : n === 0 ? "–" : n < 0 ? `(${Math.abs(Math.round(n)).toLocaleString("en-GB")})` : Math.round(n).toLocaleString("en-GB"));
const withPeriod = (c: Ctx, p?: PeriodKind): Ctx => (p ? { ...c, kind: p } : c);
const none = (t: string) => <p style={{ ...T.p, color: "#7a8591" }}>{t}</p>;
type B<K extends Block["type"]> = Extract<Block, { type: K }>;

// ------------------------------------------------------------------ series chart

export function ChartView({ b, c }: { b: B<"chart">; c: Ctx }) {
  const o: ChartOpts = b.opts || {};
  const unit = measureById(b.measures[0])?.unit || "money";
  const ids = b.measures.filter((id) => measureById(id)?.unit === unit && (!measureById(id)?.balance || c.d.bs.length));
  let bk = buckets(b.freq || "month", c.anchor, c.endMonth, b.freq ? b.previous ?? 13 : b.months, c.d.months);
  let series = ids.map((id) => bk.map((x) => measureValue(c.d, id, x.months)));
  let names = ids.map((id) => measureById(id)?.label || id);
  const greyFrom = b.lastYear && !b.split ? ids.length : Infinity; // last year's series are drawn pale
  if (b.split) ({ labels: names, series } = splitSeries(c.d, b.split, bk, 5));
  else if (b.lastYear) {
    const back = (ms: string[]) => { const x = ms.map((m) => addMonths(m, -12)); return x.length && x.every((m) => c.d.months.includes(m)) ? x : []; };
    series = [...series, ...ids.map((id) => bk.map((x) => measureValue(c.d, id, back(x.months))))];
    names = [...names, ...names.map((n) => `${n}, a year earlier`)];
  }
  if (o.trim) {
    const has = (i: number) => series.some((s) => s[i] !== undefined && s[i] !== 0);
    let a = 0, z = bk.length - 1;
    while (a <= z && !has(a)) a++;
    while (z >= a && !has(z)) z--;
    bk = bk.slice(a, z + 1); series = series.map((s) => s.slice(a, z + 1));
  }
  // a running total applies to money that flows (not to balances at a date, nor to percentages and days)
  const canCumulate = b.split ? true : unit === "money" && ids.some((id) => !measureById(id)?.balance);
  if (o.cumulate && canCumulate) series = series.map((s, k) => (b.split || !measureById(ids[k % ids.length])?.balance ? cumulate(s, bk, o.cumulate!, c.endMonth) : s));
  const all = series.flat().filter((v): v is number => v !== undefined);
  const n = series.length;
  if (!all.length || !bk.length) return none(`There are no figures for this chart${ids.length < b.measures.length || !c.d.bs.length ? " yet (balance sheet measures need the balance sheet read from Xero)" : ""}.`);
  // a narrow chart is drawn on a smaller canvas (same shape), so its labels stay readable when printed
  const W = Math.max(400, Math.round((760 * spanOf(b)) / 12)), H = Math.round(chartH(b) * (W / 760)), L = 58, Tp = 22, B2 = 30, R = 16;
  // each series is drawn as bars or as a line: its own choice, else the chart's; a year-earlier series follows the one it repeats
  const isBar = (k: number) => (b.split ? !!b.bars || !!o.stack : (o.types?.[k % Math.max(1, ids.length)] ?? (b.bars ? "bar" : "line")) === "bar" || (!!o.stack && !o.types));
  const isArea = (k: number) => !b.split && k < ids.length && o.types?.[k] === "area"; // a year-earlier series stays a plain line
  const barKs = series.map((_, k) => k).filter(isBar), lineKs = series.map((_, k) => k).filter((k) => !isBar(k));
  const bars = barKs.length > 0;
  const stacked = !!o.stack && unit === "money" && barKs.length > 1;
  const tot = stacked ? bk.map((_, i) => barKs.reduce((a, k) => a + Math.max(0, series[k][i] || 0), 0)) : [];
  const hi0 = stacked ? Math.max(...tot) : Math.max(...all), lo0 = stacked ? 0 : Math.min(...all);
  const forceZero = bars || !!o.zero;
  const nz = nice(forceZero ? Math.min(0, lo0) : lo0, forceZero ? Math.max(0, hi0) : hi0);
  const lo = nz.lo, hi = nz.hi;
  const slot = (W - L - R) / bk.length;
  const X = (i: number) => (bars ? L + slot * (i + 0.5) : L + slot * 0.5 + (bk.length < 2 ? 0 : (i / (bk.length - 1)) * (W - L - R - slot)));
  const Y = (v: number) => H - B2 - ((v - lo) / (hi - lo)) * (H - Tp - B2);
  const fmt = (v: number) => fmtValue(unit, v, { rounded: true });
  const axis = (v: number) => (unit === "money" ? axisMoney(v) : fmtValue(unit, v, { rounded: true }));
  const showLabels = labelsOn(o, bk.length);
  const groupW = Math.max(4, slot * 0.72), bw = stacked ? groupW : groupW / Math.max(1, barKs.length);
  const P = pal(c), col = (k: number) => (k >= greyFrom ? GREY : o.colors?.[k] || P[k % P.length]);
  // label every month while they fit, otherwise every other (or third), always including the latest
  const every = Math.max(bk.length > 13 ? 2 : 1, Math.ceil(40 / slot));
  const last = bk.length - 1, zero = Y(Math.max(lo, Math.min(hi, 0)));
  const halo = { stroke: "#fff", strokeWidth: 3, paintOrder: "stroke" } as const;
  const mo = modern(c);
  return (
    <div>
      {n > 1 && o.legend !== false && <div style={{ display: "flex", gap: 16, fontSize: mo ? 10 : 9.3, flexWrap: "wrap", justifyContent: mo ? "flex-start" : "flex-end", margin: "0 0 4px" }}>{names.map((nm, k) => <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 8, height: 8, background: col(k), display: "inline-block" }} />{nm}</span>)}</div>}
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={b.title}>
        {nz.ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke={mo ? M.grid : "#e4e5e9"} /><text x={L - 8} y={Y(v)} fontSize={9.4} fill={mo ? "#333" : MUTED} textAnchor="end" dominantBaseline="middle">{axis(v)}</text></g>)}
        {!mo && bk.map((_, i) => <line key={i} x1={X(i)} x2={X(i)} y1={Tp} y2={H - B2} stroke="#e4e5e9" strokeDasharray="1 3" />)}
        {o.highlight && <rect x={bars ? L + slot * last : X(last) - 14} y={Tp} width={bars ? slot : 28} height={H - Tp - B2} fill={mo ? M.band : "#f1f1f4"} />}
        {mo && <line x1={L} x2={W - R} y1={Y(Math.max(lo, 0))} y2={Y(Math.max(lo, 0))} stroke={M.heavy} />}
        {lo < 0 && hi > 0 && <line x1={L} x2={W - R} y1={zero} y2={zero} stroke="#8c8f97" />}
        {bk.map((x, i) => (last - i) % every === 0 && <text key={i} x={X(i)} y={H - 10} fontSize={9.4} fill={MUTED} textAnchor="middle">{x.label}</text>)}
        {barKs.map((k, j) => series[k].map((v, i) => {
            if (v === undefined) return null;
            const base = stacked ? barKs.slice(0, j).reduce((a, q) => a + Math.max(0, series[q][i] || 0), 0) : 0, top = base + (stacked ? Math.max(0, v) : v);
            const x0 = stacked ? X(i) - bw / 2 : X(i) - groupW / 2 + j * bw;
            const fill = n === 1 ? (v < 0 ? P[1] : col(0)) : col(k);
            return (
              <g key={`${k}-${i}`}>
                <rect x={x0} y={Math.min(Y(top), Y(stacked ? base : 0))} width={Math.max(1, bw - 1.5)} height={Math.abs(Y(top) - Y(stacked ? base : 0))} fill={fill} />
                {showLabels && !stacked && <text x={x0 + bw / 2} y={v < 0 ? Y(v) + 11 : Y(v) - 4} fontSize={7.8} textAnchor="middle" fill="#2b2f36" {...halo}>{fmt(v)}</text>}
              </g>
            );
          }))}
        {lineKs.map((k) => {
            const s = series[k];
            const pts = s.map((v, i) => (v === undefined ? undefined : [X(i), Y(v)] as [number, number])).filter(Boolean) as [number, number][];
            const lc = col(k);
            return (
              <g key={k}>
                {pts.length > 1 && (isArea(k) || (!mo && !bars)) && <polygon fill={lc} opacity={isArea(k) ? 0.28 : 0.16} points={[`${pts[0][0]},${zero}`, ...pts.map((q) => q.join(",")), `${pts[pts.length - 1][0]},${zero}`].join(" ")} />}
                <polyline fill="none" stroke={lc} strokeWidth={2} strokeLinejoin="round" points={pts.map((q) => q.join(",")).join(" ")} />
                {s.map((v, i) => v !== undefined && <g key={i}><circle cx={X(i)} cy={Y(v)} r={3} fill="#fff" stroke={lc} strokeWidth={1.6} />{showLabels && <text x={X(i)} y={v < 0 ? Y(v) + 14 : Y(v) - 7} fontSize={7.8} textAnchor="middle" fill="#2b2f36" {...halo}>{fmt(v)}</text>}</g>)}
              </g>
            );
          })}
        {stacked && showLabels && tot.map((v, i) => <text key={i} x={X(i)} y={Y(v) - 4} fontSize={7.8} textAnchor="middle" fill="#2b2f36" {...halo}>{fmt(v)}</text>)}
      </svg>
    </div>
  );
}

// ------------------------------------------------------------------ financial tables

const COLS: [string, string][] = [["this", "This period"], ["prior", "Last period"], ["lastYear", "Same period last year"], ["ytd", "Financial year to date (profit and loss)"], ["ytdLast", "Year to date last year (profit and loss)"], ["prior2", "Two periods before"], ["lastYear2", "Two years earlier"], ["budget", "Budget for the period (profit and loss, from Xero)"], ["ytdBudget", "Budget for the year to date (profit and loss)"], ["proj", "Full year projection: actual to date, then budget (profit and loss)"], ["var", "Variance £"], ["varPct", "Variance %"], ["pctRev", "% of revenue (on the balance sheet, % of total assets)"], ["yearEnd", "Last financial year end (balance sheet)"], ["months", "Every month of the year (instead of the others)"]];

function one(b: B<"table">, c: Ctx, which: "pl" | "bs") {
  const keys = new Set(tableCols(b));
  const base = (compare: "none" | "prior" | "lastYear" | "months", i: number) => periodCols(c.kind, c.anchor, c.endMonth, compare)[i];
  const monthly = keys.has("months");
  // month by month: the months of the financial year up to the report's month (later ones would be blank), then the total to date
  let cols = monthly ? periodCols(c.kind, c.anchor, c.endMonth, "months").filter((x) => x.total || x.months.length > 0) : [keys.has("this") && base("none", 0), keys.has("prior") && base("prior", 1), keys.has("lastYear") && base("lastYear", 1)].filter(Boolean) as ReturnType<typeof periodCols>;
  if (!cols.length && !(which === "pl" && (keys.has("ytd") || keys.has("ytdLast")))) cols = [base("none", 0)];
  // the year to date so far (this financial year up to the month), and the same months a year earlier: profit and loss only
  const ytdOn = !monthly && which === "pl";
  if (ytdOn && keys.has("ytd")) cols = [...cols, { ...periodCols("year", c.anchor, c.endMonth, "none")[0], key: "ytd" }];
  if (ytdOn && keys.has("ytdLast")) cols = [...cols, { ...periodCols("year", c.anchor, c.endMonth, "lastYear")[1], key: "ytdLast" }];
  if (!cols.length) cols = [base("none", 0)];
  // the budget, from Xero: the same months as the period, and as the year to date
  const hasBudget = c.d.pl.some((r) => r.budget);
  const budgetWanted = !monthly && which === "pl" && (keys.has("budget") || keys.has("ytdBudget"));
  if (budgetWanted && hasBudget) {
    if (keys.has("budget")) cols = [...cols, { ...periodCols(c.kind, c.anchor, c.endMonth, "none")[0], key: "budget", src: "budget" as const, label: "Budget" }];
    if (keys.has("ytdBudget")) cols = [...cols, { ...periodCols("year", c.anchor, c.endMonth, "none")[0], key: "ytdBudget", src: "budget" as const, label: "Budget YTD" }];
  }
  if (!monthly && which === "bs" && keys.has("yearEnd")) cols = [...cols, yearEndCol(c.anchor, c.endMonth)];
  // further comparisons: two periods before, and two years earlier
  if (!monthly) {
    const back = (k: string, by: number) => { const p = periodCols(c.kind, addMonths(c.anchor, -by), c.endMonth, "none")[0]; return p && p.months.length ? { ...p, key: k } : undefined; };
    const ym = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
    const pc = periodCols(c.kind, c.anchor, c.endMonth, "prior"), step = pc[1]?.months.length ? Math.max(1, ym(pc[0].months[0]) - ym(pc[1].months[0])) : 1;
    if (keys.has("prior2")) { const x = back("prior2", step * 2); if (x) cols = [...cols, x]; }
    if (keys.has("lastYear2")) { const x = back("lastYear2", 24); if (x) cols = [...cols, x]; }
    if (which === "pl" && keys.has("proj") && hasBudget) { const y = yearOf(c.anchor, c.endMonth); cols = [...cols, { key: "proj", label: "Full year projection", months: monthRange(y.first, y.last), src: "proj" as const, upTo: c.anchor }]; }
    // the order the columns were chosen in
    const order = tableCols(b);
    const rank = (k: string) => { const key = k === "cur" ? "this" : k; const r = order.indexOf(key); return r < 0 ? 99 : r; };
    cols = cols.map((x, n) => ({ x, n })).sort((p, q) => rank(p.x.key) - rank(q.x.key) || p.n - q.n).map((p) => p.x).slice(0, 12);
  }
  const hidden = new Set(b.hidden || []);
  const layout = b.layout || "standard", noZero = b.hideZero ?? layout === "management";
  const detail = b.snippet ? "detailed" : b.detail; // a snippet shows its part of the statement account by account
  const rows = (which === "pl" ? plStatement(c.d, cols, detail, layout) : bsStatement(c.d, cols, detail, layout))
    .filter((r) => (r.kind !== "line" || r.code === undefined || r.vals.some((v) => v)) && !hidden.has(r.label))
    .filter((r) => !noZero || r.kind !== "line" || r.pct || r.vals.some((v) => v));
  // a snippet: one heading and its lines, down to its total
  if (b.snippet) {
    const from = rows.findIndex((r) => r.kind === "head" && r.label === b.snippet);
    if (from >= 0) { let to = from + 1; while (to < rows.length && rows[to].kind === "line") to++; if (to < rows.length && (rows[to].kind === "total" || rows[to].kind === "sub")) to++; rows.splice(0, rows.length, ...rows.slice(from, to)); }
  }
  // variances are worked between a period and the one it is compared with: the month and its comparison, and the year to date and its comparison
  const at = (k: string) => cols.findIndex((x) => x.key === k);
  const groups: { a: number; b: number }[] = [];
  const actual = cols.filter((x) => !x.src).length;
  if (!monthly) {
    if (cols.some((x) => x.key === "ytd" || x.key === "ytdLast")) {
      const cmp = at("prior") >= 0 ? at("prior") : at("lastYear");
      if (at("cur") >= 0 && cmp >= 0) groups.push({ a: at("cur"), b: cmp });
      if (at("ytd") >= 0 && at("ytdLast") >= 0) groups.push({ a: at("ytd"), b: at("ytdLast") });
    } else if (actual >= 2) {
      // the period against the first comparison chosen, wherever the columns sit
      const a0 = at("cur") >= 0 ? at("cur") : 0, b0 = cols.findIndex((x, n) => n !== a0 && !x.src);
      if (b0 >= 0) groups.push({ a: a0, b: b0 });
    }
    // the actual against the budget: the period against its budget, and the year to date against its own
    if (at("budget") >= 0) groups.push({ a: at("cur") >= 0 ? at("cur") : 0, b: at("budget") });
    if (at("ytdBudget") >= 0) groups.push({ a: at("ytd") >= 0 ? at("ytd") : 0, b: at("ytdBudget") });
  }
  const showVar = groups.length > 0;
  const revenue = figuresFor(c.d, cols[0].months).revenue;
  // "% of revenue" on the balance sheet is each line's share of total assets (common size)
  const assets = which === "bs" ? (rows.find((r) => r.label === "Total Assets")?.vals[0] as number | undefined) : undefined;
  return { cols, rows, showVar, groups, budgetMissing: budgetWanted && !hasBudget, varCols: showVar && keys.has("var"), pctCols: showVar && keys.has("varPct"), pctRev: !monthly && keys.has("pctRev"), revenue: which === "bs" ? assets || 0 : revenue };
}

/** A table's figures as spreadsheet rows, for Excel: the same columns and lines as on the page, amounts as numbers (not text), with the
 *  variances worked as the page works them. One sheet part per statement. */
export function tableRows(b: B<"table">, c: Ctx): (string | number | undefined)[][] {
  const cc = withPeriod(c, b.period);
  const parts: ("pl" | "bs")[] = b.statement === "both" ? ["pl", "bs"] : [b.statement];
  const out: (string | number | undefined)[][] = [];
  for (const which of parts) {
    const t = one(b, cc, which);
    if (out.length) out.push([]);
    const groups = t.showVar ? t.groups : [];
    const name = (j: number) => t.cols[j]?.label || "";
    out.push([
      (which === "pl" ? TERMS[cc.terms || "uk"].pl : TERMS[cc.terms || "uk"].bs), ...t.cols.map((col) => col.label),
      ...(t.pctRev ? [which === "bs" ? "Common size %" : "% of revenue"] : []),
      ...groups.flatMap((g) => [...(t.varCols ? [`Variance £ (${name(g.a)} v ${name(g.b)})`] : []), ...(t.pctCols ? [`Variance % (${name(g.a)} v ${name(g.b)})`] : [])]),
    ]);
    const r1 = (n: number) => Math.round(n * 10) / 10;
    for (const row of t.rows) {
      const head = row.kind === "head", v0 = row.vals[groups[0]?.a ?? 0];
      out.push([
        row.kind === "line" ? `  ${row.label}` : row.label,
        ...t.cols.map((_, j) => (head ? undefined : row.vals[j] === undefined ? undefined : Math.round((row.vals[j] as number) * 100) / 100)),
        ...(t.pctRev ? [head || v0 === undefined || !t.revenue ? undefined : r1(((v0 as number) / t.revenue) * 100)] : []),
        ...groups.flatMap((g) => {
          const a = row.vals[g.a], z = row.vals[g.b];
          const ok = !head && a !== undefined && z !== undefined;
          return [...(t.varCols ? [ok ? Math.round(((a as number) - (z as number)) * 100) / 100 : undefined] : []), ...(t.pctCols ? [ok && z ? r1((((a as number) - (z as number)) / Math.abs(z as number)) * 100) : undefined] : [])];
        }),
      ]);
    }
  }
  return out;
}

// the management accounts table: negatives in brackets, £ or £000, percentages from the column totals, variances beside the comparison,
// material variances marked favourable (green) or unfavourable (red), shaded subtotals and lightly banded lines
const FAV = "#2f7d32", ADV = "#c62828";
function MgmtTable({ b, c, which }: { b: B<"table">; c: Ctx; which: "pl" | "bs" }) {
  const t = one(b, c, which);
  const k = !!b.fmt?.thousands;
  const amt = (v?: number) => { if (v === undefined) return ""; const n = Math.round(k ? v / 1000 : v); return n === 0 ? "–" : n < 0 ? `(${Math.abs(n).toLocaleString("en-GB")})` : n.toLocaleString("en-GB"); };
  const per = (v?: number) => (v === undefined ? "" : v < 0 ? `(${Math.abs(v).toFixed(1)}%)` : `${v.toFixed(1)}%`);
  const monthly = t.cols.length > 6;
  // the variance columns sit straight after the comparison they are worked from
  const heads = (g: { b: number }) => (t.cols[g.b]?.src === "budget" ? ["Over / (under) budget", "% of budget"] : t.cols[g.b]?.key === "lastYear" || t.cols[g.b]?.key === "ytdLast" ? ["Change", "YoY %"] : t.cols[g.b]?.key === "prior" ? ["Movement", "Movement %"] : ["Variance", "Variance %"]);
  const groupAfter = (j: number) => t.groups.find((g) => g.b === j);
  const size = monthly ? (c.land ? 8.6 : 7.2) : c.land ? 11 : 9.6;
  const th: React.CSSProperties = { ...T.th, fontSize: size, padding: monthly ? "4px 3px" : "5px 6px", color: NAVY, borderBottom: `1.5px solid ${NAVY}`, whiteSpace: "normal", verticalAlign: "bottom" };
  const varCells = (row: StRow, g: { a: number; b: number }) => {
    const v0 = row.vals[g.a], v1 = row.vals[g.b], head = row.kind === "head";
    if (head || v0 === undefined || v1 === undefined) return <>{t.varCols && <td style={T.td} />}{t.pctCols && <td style={T.td} />}</>;
    const ch = (v0 as number) - (v1 as number);
    const pc = row.pct ? undefined : v1 ? (ch / Math.abs(v1 as number)) * 100 : undefined;
    const m = b.material, big = !row.pct && !!m && Math.abs(ch) > m.amount && (pc === undefined ? ch !== 0 : Math.abs(pc) > m.pct);
    const good = (row.dir || 1) * ch > 0;
    const mark: React.CSSProperties = big ? { color: good ? FAV : ADV, fontWeight: 700, background: good ? "#e8f3e8" : "#fbe9e7" } : {};
    return <>
      {t.varCols && <td style={{ ...T.td, ...mark }}>{row.pct ? `${ch >= 0 ? "+" : "−"}${Math.abs(ch).toFixed(1)} pts` : amt(ch)}</td>}
      {t.pctCols && <td style={{ ...T.td, ...mark }}>{pc === undefined ? "" : per(pc)}</td>}
    </>;
  };
  let band = 0;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: size, marginBottom: 12, color: "#111", tableLayout: monthly ? "fixed" : undefined }}>
      <thead><tr>
        <th style={{ ...th, textAlign: "left", width: monthly ? "19%" : "34%" }}>{k ? "£000" : "£"}</th>
        {t.cols.map((col, j) => <Fragment key={col.key}>
          <th style={{ ...th, ...(col.total ? { borderLeft: `1px solid ${RULE}` } : {}) }}>{col.label}</th>
          {(() => { const g = groupAfter(j); return g && <>{t.varCols && <th style={th}>{heads(g)[0]}</th>}{t.pctCols && <th style={th}>{heads(g)[1]}</th>}</>; })()}
        </Fragment>)}
      </tr></thead>
      <tbody>
        {t.rows.map((row, i) => {
          const tot = row.kind === "total" || row.kind === "sub", head = row.kind === "head";
          const zebra = row.kind === "line" && !row.pct && band++ % 2 === 1;
          const rs: React.CSSProperties = { fontWeight: tot || head ? 700 : 400, background: tot ? "#eef1f6" : zebra ? "#f7f8fa" : undefined, borderTop: tot ? `1px solid ${NAVY}` : undefined, borderBottom: row.kind === "total" ? `1px solid ${NAVY}` : `1px solid #eceef2`, fontStyle: row.pct ? "italic" : undefined, color: row.pct ? "#3a4252" : undefined };
          const pad = monthly ? "3px 3px" : "4px 6px";
          if (head) band = 0;
          return (
            <tr key={i} style={rs}>
              <td style={{ ...T.td, textAlign: "left", padding: pad, paddingLeft: row.kind === "line" && row.code !== undefined ? 14 : 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: head ? NAVY : undefined }}>{row.label}</td>
              {t.cols.map((col, j) => <Fragment key={col.key}>
                <td style={{ ...T.td, padding: pad, whiteSpace: "nowrap", ...(col.total ? { borderLeft: `1px solid ${RULE}`, fontWeight: 700 } : {}) }}>{head ? "" : row.pct ? per(row.vals[j]) : amt(row.vals[j])}</td>
                {(() => { const g = groupAfter(j); return g ? varCells(row, g) : null; })()}
              </Fragment>)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Lines where less is better, for the colour of a variance where the statement doesn't say: costs, expenses, liabilities, tax and interest. */
const COSTLY = /cost|expense|liabilit|payable|creditor|\btax\b|interest|loan|overdraft/i;
const NO_BUDGET = "There is no budget for this client yet: add the Budgets permission in Settings › Xero, connect again and read the figures again. (A budget has to exist in Xero too.)";
export function TableView({ b, c }: { b: B<"table">; c: Ctx }) {
  const cc = withPeriod(c, b.period);
  const noBudget = (b.statement !== "bs") && one(b, cc, "pl").budgetMissing ? <p style={{ ...T.p, fontSize: 8.4, color: MUTED }}>{NO_BUDGET}</p> : null;
  if (b.layout === "management") {
    const parts: ("pl" | "bs")[] = b.statement === "both" ? ["pl", "bs"] : [b.statement];
    return <div>{parts.map((w) => <MgmtTable key={w} b={b} c={cc} which={w} />)}{b.material && tableCols(b).some((k) => k === "var" || k === "varPct") && !tableCols(b).includes("months") && <p style={{ ...T.p, fontSize: 8.4, color: MUTED }}>Variances of more than £{b.material.amount.toLocaleString("en-GB")} and {b.material.pct}% are marked: green favourable, red unfavourable.{b.fmt?.thousands ? " Amounts in £000." : ""}</p>}</div>;
  }
  const fmtOn = !!(b.fmt?.rounded || b.fmt?.decimals || b.fmt?.symbol === false);
  const f = (v?: number) => (v === undefined ? "" : fmtOn ? fmtValue("money", v, b.fmt) : money0(v));
  const parts: ("pl" | "bs")[] = b.statement === "both" ? ["pl", "bs"] : [b.statement];
  return (
    <div>
      {parts.map((which) => {
        const t = one(b, cc, which);
        const hl = t.cols.findIndex((col) => !col.total && col.months.length === 1 && col.months[0] === cc.anchor && t.cols.length > 3) >= 0 ? t.cols.findIndex((col) => !col.total && col.months.length === 1 && col.months[0] === cc.anchor) : t.cols.length > 1 && t.cols.length <= 3 ? 0 : -1;
        const mo = modern(cc);
        const tint = (j: number): React.CSSProperties => (j === hl ? { background: b.tint || (mo ? M.tint : "#efe7f1") } : {});
        const size = t.cols.length > 10 ? (cc.land ? 8.8 : 7.8) : mo ? 9.6 : 8.8;
        const many = t.cols.length > 6;
        const thm: React.CSSProperties = mo ? { ...T.th, borderBottom: `1.5px solid ${M.heavy}`, color: M.ink, whiteSpace: "normal", verticalAlign: "bottom" } : T.th;
        return (
          <table key={which} style={{ width: "100%", borderCollapse: "collapse", fontSize: size, marginBottom: 16, color: "#111", tableLayout: many ? "fixed" : undefined }}>
            <thead><tr>
              <th style={{ ...thm, textAlign: "left", color: mo ? M.ink : MUTED, fontSize: size, width: many ? "17%" : undefined }}>{b.hideTitles ? "" : (which === "pl" ? TERMS[cc.terms || "uk"].pl : TERMS[cc.terms || "uk"].bs).toUpperCase()}</th>
              {t.cols.map((col, j) => <th key={col.key} style={{ ...thm, ...tint(j), padding: many ? "4px 3px" : T.th.padding }}>{col.label}</th>)}
              {t.pctRev && <th style={thm}>{which === "bs" ? "Common Size" : "% of Revenue"}</th>}
              {t.varCols && <th style={thm}>Variance £</th>}{t.pctCols && <th style={thm}>Variance %</th>}
            </tr></thead>
            <tbody>
              {t.rows.map((row, i) => {
                const strong = row.kind !== "line", head = row.kind === "head";
                const ga = t.groups[0]?.a ?? 0, gb = t.groups[0]?.b ?? 1;
                const v0 = row.vals[ga], v1 = row.vals[gb];
                const v = t.showVar && v0 !== undefined && v1 !== undefined ? Math.round((v0 as number) - (v1 as number)) : undefined;
                const pcN = v1 ? (((v0 as number) - (v1 as number)) / Math.abs(v1 as number)) * 100 : undefined;
                const pc = pcN === undefined ? "" : mo ? `${pcN.toFixed(1)}%` : `${Math.round(pcN)}%`;
                // modern: a coloured variance %, green when the change is good for the business
                const pcStyle: React.CSSProperties = mo && pcN !== undefined && v !== undefined && v !== 0 ? { color: (row.dir || (COSTLY.test(row.label) ? -1 : 1)) * v > 0 ? M.good : M.bad } : {};
                const rule = mo ? (strong ? `1.5px solid ${M.heavy}` : `1px solid ${M.rule}`) : strong ? "1px solid #111" : "1px solid #e6e6ea";
                const rs: React.CSSProperties = { fontWeight: strong ? 600 : 400, borderBottom: rule, borderTop: !mo && (row.kind === "total" || row.kind === "sub") ? "1px solid #111" : undefined, color: mo ? "#2f2f2f" : undefined };
                return (
                  <tr key={i} style={rs}>
                    <td style={{ ...T.td, textAlign: "left", paddingLeft: row.kind === "line" ? 12 : 4, fontSize: size }}>{row.label}</td>
                    {t.cols.map((col, j) => <td key={col.key} style={{ ...T.td, ...tint(j), padding: many ? "3px 3px" : T.td.padding, whiteSpace: "nowrap" }}>{head ? "" : f(row.vals[j])}</td>)}
                    {t.pctRev && <td style={T.td}>{head || v0 === undefined || !t.revenue ? "" : `${(((v0 as number) / t.revenue) * 100).toFixed(1)}%`}</td>}
                    {t.varCols && <td style={T.td}>{head ? "" : f(v)}</td>}{t.pctCols && <td style={{ ...T.td, ...pcStyle }}>{head ? "" : pc}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
      })}
      {noBudget}
    </div>
  );
}

// ------------------------------------------------------------------ key number, observation, top accounts

function Spark({ values, color, shade = true, shadeColor, zeroLine = true }: { values: (number | undefined)[]; color: string; shade?: boolean; shadeColor?: string; zeroLine?: boolean }) {
  const v = values.filter((x): x is number => x !== undefined);
  if (v.length < 2) return null;
  const lo = Math.min(...v, zeroLine ? 0 : Infinity), hi = Math.max(...v, zeroLine ? 0 : -Infinity), W = 90, H = 18;
  const y = (x: number) => H - 3 - ((x - lo) / (hi - lo || 1)) * (H - 6);
  const pts = values.map((x, i) => (x === undefined ? undefined : [(i / (values.length - 1)) * W, y(x)] as [number, number])).filter(Boolean) as [number, number][];
  const line = pts.map((q) => q.join(",")).join(" ");
  return <svg viewBox={`0 0 ${W} ${H}`} style={{ width: 90, height: 18, display: "block", margin: "12px 0" }} aria-hidden="true">{zeroLine && <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#c9ccd2" strokeWidth={0.8} />}{shade && <polygon fill={shadeColor || color} opacity={shadeColor ? 0.35 : 0.14} points={`0,${y(0)} ${line} ${W},${y(0)}`} />}<polyline fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" points={line} /></svg>;
}

export function KeyView({ b, c, label, tone = 0 }: { b: B<"key">; c: Ctx; label?: ReactNode; tone?: number }) {
  const cc = withPeriod(c, b.period);
  const m = measureById(b.measure);
  const k = keyData(cc.d, b.measure, cc.kind, cc.anchor, cc.endMonth, b.compare);
  const tag = periodCols(cc.kind, cc.anchor, cc.endMonth, "none")[0]?.label;
  const head = <div style={{ borderBottom: "1px solid #8a8d94", paddingBottom: 6, marginBottom: 12, fontSize: 10.7, fontWeight: 700, letterSpacing: 0.2, textTransform: "uppercase", color: "#8a8d94", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label ?? b.title}{tag && <span style={{ fontWeight: 500, textTransform: "none" }}> ({tag})</span>}</div>;
  if (!m || k.value === undefined) return <div>{head}{none("No figure for this yet.")}</div>;
  const diff = k.compare !== undefined ? k.value - k.compare : undefined;
  const cmpLabel = b.compare === "none" ? "" : periodCols(cc.kind, cc.anchor, cc.endMonth, b.compare)[1]?.label;
  // green when the change is good for the business: up for income and profit, down for costs
  const good = (d?: number) => ((m.dir || 1) * (d ?? 0)) >= 0;
  const line = (d: number | undefined, lbl: string | undefined) => d === undefined ? null : (
    <div style={{ fontSize: 9.3, color: MUTED, marginTop: 6 }}><span style={{ color: good(d) ? "#5b8a2d" : RED }}>{d >= 0 ? "▲" : "▼"} {m.unit === "money" ? fmtValue(m.unit, Math.abs(d), b.fmt) : m.unit === "percent" ? `${Math.abs(d).toFixed(1)} pts` : m.unit === "ratio" ? Math.abs(d).toFixed(2) : fmtValue(m.unit, Math.abs(d), b.fmt)}</span> vs {lbl}</div>);
  const k2 = b.compare2 ? keyData(cc.d, b.measure, cc.kind, cc.anchor, cc.endMonth, b.compare2) : undefined;
  const lbl2 = b.compare2 ? periodCols(cc.kind, cc.anchor, cc.endMonth, b.compare2)[1]?.label : undefined;
  if (modern(cc)) {
    // the modern key number: a spaced capital title over a rule, a big figure, the change as a percentage, and a teal sparkline
    const pct = (a?: number, z?: number) => (a === undefined || z === undefined || !z ? undefined : ((a - z) / Math.abs(z)) * 100);
    const from = (lbl?: string, cmp?: string) => (cmp === "prior" ? (cc.kind === "month" ? "last month" : cc.kind === "quarter" ? "last quarter" : cc.kind === "rolling" ? "the 12 months before" : "last year") : cmp === "lastYear" ? "a year earlier" : lbl || "");
    const mline = (a: number | undefined, z: number | undefined, cmp?: string, lbl?: string) => {
      const d = a !== undefined && z !== undefined ? a - z : undefined;
      if (d === undefined) return null;
      const p = m.unit === "money" ? pct(a, z) : undefined;
      const txt = p !== undefined ? `${Math.abs(p).toFixed(1)}%` : m.unit === "percent" ? `${Math.abs(d).toFixed(1)} pts` : fmtValue(m.unit, Math.abs(d), b.fmt);
      return <div style={{ fontSize: 11.5, color: "#9a9a9a", marginTop: 6 }}><span style={{ color: good(d) ? M.up : M.cross }}>{d >= 0 ? "▲" : "▼"} {txt}</span> from {from(lbl, cmp)}</div>;
    };
    return (
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 500, letterSpacing: 1.1, color: "#8a8a8a", textTransform: "uppercase", borderBottom: "1.5px solid #cfcfcf", paddingBottom: 7, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label ?? b.title}</div>
        <div style={{ fontSize: c.land ? 30 : 32, fontWeight: 600, letterSpacing: -0.5, color: "#000", lineHeight: 1, marginTop: 10 }}>{fmtValue(m.unit, k.value, b.fmt)}</div>
        {b.compare !== "none" && mline(k.value, k.compare, b.compare, cmpLabel)}
        {k2 && mline(k2.value, k2.compare, b.compare2, lbl2)}
        {b.spark && <Spark values={k.spark} color={b.color || M.spark} shade={b.shade !== false} shadeColor={b.shadeColor || M.sparkFill} zeroLine={false} />}
        {b.showDesc && b.desc && <div style={{ fontSize: 11, lineHeight: 1.5, color: "#3a3a3a", fontWeight: 300, marginTop: 4, whiteSpace: "pre-wrap" }}>{b.desc}</div>}
      </div>
    );
  }
  return (
    <div>
      {head}
      <div style={{ fontSize: 24, fontWeight: 500, letterSpacing: -0.25, lineHeight: 1.1, color: "#111" }}>{fmtValue(m.unit, k.value, b.fmt)}</div>
      {line(diff, cmpLabel)}
      {k2 && line(k2.value !== undefined && k2.compare !== undefined ? k2.value - k2.compare : undefined, lbl2)}
      {b.spark && <Spark values={k.spark} color={b.color || pal(cc)[tone % 3]} shade={b.shade !== false} shadeColor={b.shadeColor} zeroLine={b.zeroLine !== false} />}
      {b.showDesc && b.desc && <div style={{ fontSize: 10.7, lineHeight: 1.4, color: "#222", marginTop: 4, whiteSpace: "pre-wrap" }}>{b.desc}</div>}
    </div>
  );
}

const Thumb = ({ icon, color }: { icon: Icon; color?: string }) => (icon === "none" ? null : (
  <svg viewBox="0 0 16 16" width={20} height={20} aria-label={icon === "up" ? "Good" : "Bad"} style={{ verticalAlign: "-6px", marginRight: 8 }}><path d={icon === "up" ? "M3 14V7M3 7l4-5c1.5 0 2 1 1.7 2.5L8.4 6H13c.8 0 1.2.7 1 1.4l-1.4 5.6c-.2.6-.7 1-1.3 1H3" : "M3 2v7M3 9l4 5c1.5 0 2-1 1.7-2.5L8.4 10H13c.8 0 1.2-.7 1-1.4L11.6 3c-.2-.6-.7-1-1.3-1H3"} fill="none" stroke={color || (icon === "up" ? "#5b8a2d" : RED)} strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" /></svg>
));

/** Whether an observation is hidden (its extra condition says so) – the screen still shows it, dimmed, so it can be edited. */
export function observationHidden(b: B<"observation">, c: Ctx): boolean {
  const cc = withPeriod(c, b.period);
  const r = evalRule(cc.d, cc.kind, cc.anchor, cc.endMonth, b.left, b.op, b.right);
  return (b.hideWhen === "true" && r.ok === true) || (b.hideWhen === "false" && r.ok === false);
}
export function ObservationView({ b, c }: { b: B<"observation">; c: Ctx }) {
  const cc = withPeriod(c, b.period);
  const r = evalRule(cc.d, cc.kind, cc.anchor, cc.endMonth, b.left, b.op, b.right);
  const lm = measureById(b.left.measure), rm = "measure" in b.right ? measureById(b.right.measure) : undefined;
  const icon = r.ok === undefined ? "none" : r.ok ? b.thenIcon : b.elseIcon, text = r.ok === undefined ? "" : r.ok ? b.thenText : b.elseText;
  return (
    <div style={{ margin: "20px 0" }}>
      <div style={{ fontSize: 10.7, letterSpacing: 0.3, color: "#8a8d94", textTransform: "uppercase", marginBottom: 6 }}><Thumb icon={icon} color={r.ok === undefined ? undefined : r.ok ? b.thenColor : b.elseColor} />{b.title}</div>
      <div style={{ fontSize: 10.7, fontWeight: 700, color: "#111" }}>{lm?.label} {fmtValue(lm?.unit || "money", r.left)} <span style={{ fontWeight: 400, color: "#8a8d94", fontSize: 9.3 }}>({"measure" in b.right ? WHEN_LABEL[b.right.when] : "Target"} {fmtValue(rm?.unit || lm?.unit || "money", r.right)})</span></div>
      <div style={{ fontSize: 10.7, lineHeight: 1.45, whiteSpace: "pre-wrap", marginTop: 2 }}>{r.ok === undefined ? <span style={{ color: "#8a8d94" }}>No figures to compare yet.</span> : text}</div>
    </div>
  );
}

export function TopView({ b, c }: { b: B<"top">; c: Ctx }) {
  if (b.view === "table") return <TopTableView b={b} c={c} />;
  const cc = withPeriod(c, b.period);
  const rows = topAccounts(cc.d, b.group, periodMonths(cc.kind, cc.anchor, cc.endMonth), b.n, b.order, b.hideNil);
  if (!rows.length) return none("No accounts have a balance for this period.");
  const nz = nice(0, Math.max(...rows.map((r) => r.amount), 1));
  // room at the right for the amount beside the longest bar: more of the width when the chart is narrow
  const room = spanOf(b) <= 6 ? 1.42 : spanOf(b) <= 8 ? 1.25 : 1.12;
  const pos = (v: number) => `${Math.max(0, Math.min(100, (v / (nz.hi * room)) * 100))}%`;
  const red = b.group === "expense" || b.group === "cos";
  const P = pal(cc), mo = modern(cc), colour = (i: number) => (mo ? (i === 0 ? b.color || M.bar1 : b.color2 || M.bar2) : red ? b.color || P[1] : i === 0 ? b.color || P[0] : b.color2 || GREY);
  const LAB = "28%";
  return (
    <div style={{ fontSize: 9.3 }}>
      <div style={{ display: "flex", borderBottom: `1px solid ${RULE}`, height: 22, alignItems: "flex-end" }}>
        <div style={{ width: LAB }} />
        <div style={{ position: "relative", flex: 1, height: 14 }}>{nz.ticks.map((v) => <span key={v} style={{ position: "absolute", left: pos(v), transform: "translateX(-50%)", fontSize: 8, color: MUTED, whiteSpace: "nowrap" }}>{axisMoney(v).replace("K", "K")}</span>)}</div>
      </div>
      {rows.map((r, i) => (
        <div key={r.name} style={{ display: "flex", alignItems: "center", height: 32, borderBottom: `1px solid ${RULE}` }}>
          <div style={{ width: LAB, paddingRight: 10, color: "#111", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</div>
          <div style={{ position: "relative", flex: 1, height: "100%", borderLeft: `1px solid ${RULE}` }}>
            <div style={{ position: "absolute", left: 0, top: 7, height: 18, width: pos(Math.max(0, r.amount)), background: colour(i), opacity: red && !mo ? Math.max(0.35, 1 - i * 0.09) : 1 }} />
            <span style={{ position: "absolute", left: `calc(${pos(Math.max(0, r.amount))} + 8px)`, top: 0, lineHeight: "32px", fontSize: 10.7, fontWeight: 500, color: "#3a3d45", fontVariantNumeric: "tabular-nums" }}>{fmtValue("money", r.amount)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** The accounts that moved most against the period before, past the materiality threshold, with a comment against each (typed in the editor). */
export function MovementsView({ b, c, onNotes }: { b: B<"movements">; c: Ctx; onNotes?: (notes: Record<string, string>) => void }) {
  const cc = withPeriod(c, b.period);
  const cols = periodCols(cc.kind, cc.anchor, cc.endMonth, "prior");
  const rows = movements(cc.d, b.group, cols[0].months, cols[1]?.months || [], b.n, b.amount, b.pct);
  const cost = b.group === "expense" || b.group === "cos";
  const amt = (v: number) => { const n = Math.round(v); return n === 0 ? "–" : n < 0 ? `(${Math.abs(n).toLocaleString("en-GB")})` : n.toLocaleString("en-GB"); };
  const th: React.CSSProperties = { ...T.th, fontSize: 9.4, padding: "5px 6px", color: NAVY, borderBottom: `1.5px solid ${NAVY}`, whiteSpace: "normal" };
  if (!rows.length) return none(`No account moved by more than £${b.amount.toLocaleString("en-GB")} and ${b.pct}% against ${cols[1]?.label || "the period before"}.`);
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 9.4, color: "#111" }}>
      <thead><tr>
        <th style={{ ...th, textAlign: "left", width: "26%" }}>Account</th><th style={th}>{cols[0].label}</th><th style={th}>{cols[1]?.label}</th><th style={th}>Movement £</th><th style={th}>Movement %</th>
        <th style={{ ...th, textAlign: "left", width: "34%" }}>Comment</th>
      </tr></thead>
      <tbody>
        {rows.map((r, i) => {
          const good = (cost ? -1 : 1) * r.change > 0;
          const mark: React.CSSProperties = { color: good ? "#2f7d32" : "#c62828", fontWeight: 700 };
          const note = b.notes?.[r.name] || "";
          return (
            <tr key={r.name} style={{ background: i % 2 ? "#f7f8fa" : undefined, borderBottom: "1px solid #eceef2" }}>
              <td style={{ ...T.td, textAlign: "left", padding: "4px 6px" }}>{r.name}</td>
              <td style={{ ...T.td, padding: "4px 6px" }}>{amt(r.now)}</td><td style={{ ...T.td, padding: "4px 6px" }}>{amt(r.before)}</td>
              <td style={{ ...T.td, padding: "4px 6px", ...mark }}>{amt(r.change)}</td>
              <td style={{ ...T.td, padding: "4px 6px", ...mark }}>{r.pct === undefined ? "new" : `${r.pct < 0 ? "(" : ""}${Math.abs(r.pct).toFixed(1)}%${r.pct < 0 ? ")" : ""}`}</td>
              <td style={{ ...T.td, textAlign: "left", padding: "4px 6px", whiteSpace: "pre-wrap" }}>{onNotes
                ? <input aria-label={`Comment on ${r.name}`} value={note} placeholder="Add a comment…" onChange={(e) => onNotes({ ...(b.notes || {}), [r.name]: e.target.value })} style={{ width: "100%", boxSizing: "border-box", font: "inherit", border: "1px dashed #cbd5e1", padding: "2px 4px" }} />
                : note}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ------------------------------------------------------------------ the Edit component panel

const Sec = ({ title, children }: { title: string; children: ReactNode }) => <div className="stack" style={{ gap: 6, borderTop: "1px solid var(--line-soft, #eef2f7)", paddingTop: 8 }}><div style={{ fontWeight: 600, fontSize: 13 }}>{title}</div>{children}</div>;
const Check = ({ label, on, set, disabled }: { label: string; on: boolean; set: (v: boolean) => void; disabled?: boolean }) => <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center", opacity: disabled ? 0.5 : 1 }}><input type="checkbox" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} />{label}</label>;
const measureOpts = MEASURES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>);
const PERIODS: [string, string][] = [["", "Report"], ["month", "Month"], ["quarter", "Quarter"], ["year", "Year"], ["rolling", "12 months"]];
const PeriodSec = ({ value, set }: { value?: PeriodKind; set: (p?: PeriodKind) => void }) => <Sec title="Show"><Seg value={value || ""} set={(v) => set((v || undefined) as PeriodKind | undefined)} opts={PERIODS} label="Period" /><span className="muted" style={{ fontSize: 12 }}>“Report” uses the report's own period.</span></Sec>;
const FmtSec = ({ f, set, only }: { f: Fmt; set: (f: Fmt) => void; only?: boolean }) => (
  <Sec title="Currency formatting">
    <Check label="Display rounded figures (£105.8K)" on={!!f.rounded} set={(v) => set({ ...f, rounded: v })} />
    <Check label="Display decimal places" on={!!f.decimals} set={(v) => set({ ...f, decimals: v })} />
    {!only && <Check label="Show currency symbol with each result" on={f.symbol !== false} set={(v) => set({ ...f, symbol: v })} />}
  </Sec>
);
export const Swatch = ({ label, value, fallback, set }: { label: string; value?: string; fallback: string; set: (v: string | undefined) => void }) => (
  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
    <input type="color" list="rb-brand" aria-label={label} value={/^#[0-9a-f]{6}$/i.test(value || "") ? (value as string) : fallback} onChange={(e) => set(e.target.value)} style={{ width: 30, height: 24, padding: 0, border: "1px solid #cbd5e1", borderRadius: 4, background: "none", cursor: "pointer", flex: "none" }} />
    <span style={{ flex: 1 }}>{label}</span>
    {value && <button type="button" className="linkbtn" style={{ fontSize: 12 }} onClick={() => set(undefined)}>Reset</button>}
  </label>
);
const ICONS: [Icon, string][] = [["up", "Thumbs up"], ["down", "Thumbs down"], ["none", "No icon"]];

/** The chart's series, as Fathom lists them: each with its colour, bars or a line, and a menu to move or remove it; the full list behind a link. */
function SeriesList({ b, P, unit, upd }: { b: B<"chart">; P: string[]; unit?: string; upd: (p: Partial<Block>) => void }) {
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState(-1);
  const o = b.opts || {};
  const typeOf = (k: number) => o.types?.[k] ?? (b.bars ? "bar" : "line");
  // measures, their colours and their types move together
  const write = (order: number[]) => {
    const colors = order.map((k) => o.colors?.[k] || ""), types = order.map((k) => typeOf(k));
    upd({ measures: order.map((k) => b.measures[k]), opts: { ...o, colors: colors.some(Boolean) ? colors : undefined, types: o.types ? types : undefined } });
  };
  const idx = b.measures.map((_, k) => k);
  const setType = (k: number, t: SeriesType) => { const types = idx.map(typeOf); types[k] = t; upd({ opts: { ...o, types } }); };
  const NEXT: Record<SeriesType, SeriesType> = { bar: "line", line: "area", area: "bar" };
  const WORD: Record<SeriesType, string> = { bar: "bars", line: "a line", area: "an area" };
  const setColour = (k: number, v?: string) => { const cs = idx.map((i) => o.colors?.[i] || ""); cs[k] = v || ""; upd({ opts: { ...o, colors: cs.some(Boolean) ? cs : undefined } }); };
  const toggle = (id: string, on: boolean) => {
    if (on) { upd({ measures: [...b.measures, id], opts: { ...o, ...(o.types ? { types: [...idx.map(typeOf), b.bars ? "bar" : "line"] } : {}), ...(o.colors ? { colors: [...idx.map((i) => o.colors?.[i] || ""), ""] } : {}) } }); return; }
    const k = b.measures.indexOf(id); if (k >= 0 && b.measures.length > 1) write(idx.filter((i) => i !== k));
  };
  const ico = (t: SeriesType) => <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{t === "bar" ? <path d="M3 13V8M8 13V3M13 13V6" /> : t === "line" ? <path d="M2 12l4-5 3 3 5-6" /> : <path d="M2 13V12l4-5 3 3 5-6v9Z" fill="currentColor" fillOpacity=".35" />}</svg>;
  return (
    <Sec title={`Series (${b.measures.length} of ${MEASURES.length} selected)`}>
      <div className="rb-series">
        {b.measures.map((id, k) => (
          <div key={id} className="rb-series-row">
            <input type="color" list="rb-brand" aria-label={`Colour of ${measureById(id)?.label || id}`} value={/^#[0-9a-f]{6}$/i.test(o.colors?.[k] || "") ? (o.colors?.[k] as string) : P[k % P.length]} onChange={(e) => setColour(k, e.target.value)} />
            <span className="rb-series-name">{measureById(id)?.label || id}</span>
            <button type="button" className="rb-ico" aria-label={`Show ${measureById(id)?.label || id} as ${WORD[NEXT[typeOf(k)]]}`} title={`Shown as ${WORD[typeOf(k)]}: click for ${WORD[NEXT[typeOf(k)]]}`} onClick={() => setType(k, NEXT[typeOf(k)])}>{ico(typeOf(k))}</button>
            <span style={{ position: "relative" }}>
              <button type="button" className="rb-ico" aria-label={`More for ${measureById(id)?.label || id}`} aria-expanded={menu === k} onClick={() => setMenu(menu === k ? -1 : k)}>⋮</button>
              {menu === k && <span className="rb-menu" role="menu" onMouseLeave={() => setMenu(-1)}>
                <button type="button" role="menuitem" disabled={k === 0} onClick={() => { setMenu(-1); write(moveIdx(idx, k, k - 1)); }}>Move up</button>
                <button type="button" role="menuitem" disabled={k === b.measures.length - 1} onClick={() => { setMenu(-1); write(moveIdx(idx, k, k + 1)); }}>Move down</button>
                {o.colors?.[k] && <button type="button" role="menuitem" onClick={() => { setMenu(-1); setColour(k, undefined); }}>Reset colour</button>}
                <button type="button" role="menuitem" disabled={b.measures.length < 2} onClick={() => { setMenu(-1); toggle(id, false); }}>Remove</button>
              </span>}
            </span>
          </div>
        ))}
      </div>
      <button type="button" className="linkbtn" style={{ alignSelf: "flex-start", fontSize: 12 }} aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? "Done" : "Add or remove series"}</button>
      {adding && <>
        <div style={{ maxHeight: 190, overflowY: "auto" }} className="stack">
          {MEASURES.map((m) => <Check key={m.id} label={m.label} on={b.measures.includes(m.id)} disabled={!!unit && m.unit !== unit && !b.measures.includes(m.id)} set={(v) => toggle(m.id, v)} />)}
        </div>
        <span className="muted" style={{ fontSize: 12 }}>Measures of one kind (money, or percentages) go on one chart.</span>
      </>}
    </Sec>
  );
}
const moveIdx = (a: number[], from: number, to: number) => { const x = [...a]; const [m] = x.splice(from, 1); x.splice(to, 0, m); return x; };

export function ComponentEditor({ block, c, onSave, onCancel, preview, onDraft }: { block: Block; c?: Ctx; onSave: (b: Block) => void; onCancel: () => void; preview?: (b: Block) => ReactNode; onDraft?: (b?: Block) => void }) {
  const [b, setB] = useState<Block>(block);
  const P = c ? pal(c) : LINE;
  // the report shows each change as it is made; nothing is kept until Save
  useEffect(() => { onDraft?.(b); }, [b]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDraft?.(undefined), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState<"columns" | "rows">("columns");
  const upd = (patch: Partial<Block>) => setB((x) => ({ ...x, ...patch }) as Block);
  const title = "title" in b ? b.title : "";
  const rowLabels = (() => {
    if (b.type !== "table" || !c) return [] as string[];
    const cols = [periodCols(c.kind, c.anchor, c.endMonth, "none")[0]];
    const labels = (b.statement === "bs" ? [] : plStatement(c.d, cols, b.detail, b.layout)).concat(b.statement === "pl" ? [] : bsStatement(c.d, cols, b.detail, b.layout));
    return [...new Set(labels.filter((r) => r.kind !== "head" || true).map((r) => r.label))];
  })();
  // the headings a snippet can show on its own
  const heads = (() => {
    if (b.type !== "table" || !c) return [] as string[];
    const cols = [periodCols(c.kind, c.anchor, c.endMonth, "none")[0]];
    const rows = (b.statement === "bs" ? [] : plStatement(c.d, cols, "detailed", b.layout)).concat(b.statement === "pl" ? [] : bsStatement(c.d, cols, "detailed", b.layout));
    return [...new Set(rows.filter((r) => r.kind === "head").map((r) => r.label))];
  })();
  return (
    <div className="stack" style={{ gap: 10 }} aria-label="Edit component">
      <div className="rb-drawer-head"><strong>Edit component</strong><button type="button" className="rb-x" aria-label="Close without saving" title="Close without saving" onClick={onCancel}>×</button></div>
      {preview && <div className="rb-prev" aria-label="Preview"><div className="rb-prev-in">{preview(b)}</div></div>}
      {"title" in b && <label className="stack" style={{ gap: 2, fontSize: 13 }}>{b.type === "chart" || b.type === "top" ? "Chart title" : b.type === "key" ? "Key number title" : b.type === "observation" ? "Observation title" : "Title"}<input aria-label="Title" value={title} onChange={(e) => upd({ title: e.target.value } as Partial<Block>)} /></label>}

      {b.type === "key" && <>
        <Sec title="Key number">
          <select aria-label="Measure" value={b.measure} onChange={(e) => upd({ measure: e.target.value })}>{measureOpts}</select>
          <PeriodSec value={b.period} set={(p) => upd({ period: p })} />
        </Sec>
        <FmtSec f={b.fmt} set={(fmt) => upd({ fmt })} only />
        <Sec title="Second comparison"><select aria-label="Second comparison" value={b.compare2 || ""} onChange={(e) => upd({ compare2: (e.target.value || undefined) as typeof b.compare2 })}><option value="">None</option><option value="prior">Last period</option><option value="lastYear">Same period last year</option></select></Sec>
        <Check label="Leave out of the finished report when there is no figure" on={!!b.hideEmpty} set={(v) => upd({ hideEmpty: v })} />
        <Sec title="Show comparative"><select aria-label="Comparative" value={b.compare} onChange={(e) => upd({ compare: e.target.value as typeof b.compare })}><option value="none">None</option><option value="prior">Last period</option><option value="lastYear">Same period last year</option></select></Sec>
        <Sec title="Sparkline"><Check label="Show sparkline (last 13 months)" on={b.spark} set={(v) => upd({ spark: v })} />{b.spark && <>
          <Swatch label="Line colour" value={b.color} fallback={P[0]} set={(color) => upd({ color })} />
          <Check label="Shade under sparkline" on={b.shade !== false} set={(v) => upd({ shade: v })} />
          {b.shade !== false && <Swatch label="Shade colour" value={b.shadeColor} fallback={b.color || P[0]} set={(shadeColor) => upd({ shadeColor })} />}
          <Check label="Show zero line" on={b.zeroLine !== false} set={(v) => upd({ zeroLine: v })} />
        </>}</Sec>
        <Sec title="Description"><Check label="Show description" on={b.showDesc} set={(v) => upd({ showDesc: v })} />{b.showDesc && <><textarea aria-label="Description" rows={4} maxLength={200} value={b.desc} onChange={(e) => upd({ desc: e.target.value })} /><div style={{ textAlign: "right", fontSize: 11, color: "#8a8d94" }}>{200 - b.desc.length} characters remaining</div></>}</Sec>
      </>}

      {b.type === "observation" && (() => {
        const operand = (label: string, v: { measure: string; when: When }, set: (x: { measure: string; when: When }) => void) => (
          <div className="stack" style={{ gap: 4 }}>
            <select aria-label={`${label} measure`} value={v.measure} onChange={(e) => set({ ...v, measure: e.target.value })}>{measureOpts}</select>
            <select aria-label={`${label} period`} value={v.when} onChange={(e) => set({ ...v, when: e.target.value as When })}>{(Object.keys(WHEN_LABEL) as When[]).map((w) => <option key={w} value={w}>{WHEN_LABEL[w]}</option>)}</select>
          </div>
        );
        const right: Operand = b.right;
        return <>
          <PeriodSec value={b.period} set={(p) => upd({ period: p })} />
          <Sec title="Rule">
            <span className="muted" style={{ fontSize: 12 }}>If</span>
            {operand("If", b.left, (left) => upd({ left }))}
            <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}>is <select aria-label="Comparison" value={b.op} onChange={(e) => upd({ op: e.target.value as Op })}>{(Object.keys(OP_LABEL) as Op[]).map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}</select></label>
            <select aria-label="Compare with" value={"value" in right ? "number" : "measure"} onChange={(e) => upd({ right: e.target.value === "number" ? { value: 0 } : { measure: b.left.measure, when: "lastYear" } })}><option value="measure">another figure</option><option value="number">a number</option></select>
            {"value" in right ? <input type="number" step="any" aria-label="Number" value={right.value} onChange={(e) => upd({ right: { value: Number(e.target.value) || 0 } })} /> : operand("Then compare", right, (r) => upd({ right: r }))}
          </Sec>
          <Sec title="Icon colours"><Swatch label="Then icon" value={b.thenColor} fallback={b.thenIcon === "down" ? "#d4300f" : "#5b8a2d"} set={(thenColor) => upd({ thenColor })} /><Swatch label="Else icon" value={b.elseColor} fallback={b.elseIcon === "up" ? "#5b8a2d" : "#d4300f"} set={(elseColor) => upd({ elseColor })} /></Sec>
          <Sec title="Then"><select aria-label="Then icon" value={b.thenIcon} onChange={(e) => upd({ thenIcon: e.target.value as Icon })}>{ICONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><textarea aria-label="Then text" rows={3} maxLength={1500} value={b.thenText} onChange={(e) => upd({ thenText: e.target.value })} /></Sec>
          <Sec title="Else"><select aria-label="Else icon" value={b.elseIcon} onChange={(e) => upd({ elseIcon: e.target.value as Icon })}>{ICONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><textarea aria-label="Else text" rows={3} maxLength={1500} value={b.elseText} onChange={(e) => upd({ elseText: e.target.value })} /></Sec>
          <Sec title="Extra condition"><label style={{ fontSize: 13 }}>Hide this observation when the rule is <select aria-label="Hide when" value={b.hideWhen} onChange={(e) => upd({ hideWhen: e.target.value as typeof b.hideWhen })}><option value="never">never hidden</option><option value="true">true (the Then case)</option><option value="false">false (the Else case)</option></select></label></Sec>
        </>;
      })()}

      {b.type === "top" && <>
        <PeriodSec value={b.period} set={(p) => upd({ period: p })} />
        <Sec title="For the account classification"><select aria-label="Classification" value={b.group} onChange={(e) => upd({ group: e.target.value as TopGroup })}>{TOP_GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Sec>
        <Sec title="Colours"><Swatch label={b.group === "expense" || b.group === "cos" ? "Bars" : "Largest bar"} value={b.color} fallback={b.group === "expense" || b.group === "cos" ? P[1] : P[0]} set={(color) => upd({ color })} />{!(b.group === "expense" || b.group === "cos") && <Swatch label="Other bars" value={b.color2} fallback="#b8bbc4" set={(color2) => upd({ color2 })} />}</Sec>
        <Sec title="Display">
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
            <select aria-label="Top or bottom" value={b.order} onChange={(e) => upd({ order: e.target.value as "top" | "bottom" })}><option value="top">Top</option><option value="bottom">Bottom</option></select>
            <input type="number" min={1} max={50} aria-label="How many" value={b.n} onChange={(e) => upd({ n: Math.max(1, Math.min(50, Number(e.target.value) || 10)) })} style={{ width: 64 }} /> accounts
          </div>
          <Check label="Hide accounts with nil balances" on={b.hideNil} set={(v) => upd({ hideNil: v })} />
        </Sec>
      </>}

      {b.type === "chart" && (() => {
        const o = b.opts || {};
        const unit = measureById(b.measures[0])?.unit;
        const setO = (p: Partial<ChartOpts>) => upd({ opts: { ...o, ...p } });
        return <>
          <Check label="Add the same months a year earlier" on={!!b.lastYear} disabled={!!b.split} set={(v) => upd({ lastYear: v })} />
          <Sec title="Split by account (instead of the series below)"><select aria-label="Split by account" value={b.split || ""} onChange={(e) => upd({ split: (e.target.value || undefined) as TopGroup | undefined })}><option value="">No: show the series</option>{TOP_GROUPS.filter(([g]) => ["income", "cos", "expense", "other"].includes(g)).map(([g, l]) => <option key={g} value={g}>{l}: the five biggest and the rest</option>)}</select></Sec>
          {!b.split && <SeriesList b={b} P={P} unit={unit} upd={upd} />}
          <Sec title="Frequency of results"><select aria-label="Frequency" value={b.freq || "month"} onChange={(e) => upd({ freq: e.target.value as "month" | "quarter" | "year", previous: b.previous ?? b.months })}><option value="month">Month</option><option value="quarter">Quarter</option><option value="year">Year</option></select></Sec>
          <Sec title="Date range"><label style={{ fontSize: 13 }}>Show the previous <input type="number" min={1} max={60} aria-label="Previous periods" value={b.freq ? b.previous ?? 13 : b.months} onChange={(e) => upd({ freq: b.freq || "month", previous: Math.max(1, Math.min(60, Number(e.target.value) || 13)) })} style={{ width: 64 }} /> {b.freq === "year" ? "years" : b.freq === "quarter" ? "quarters" : "months"}</label></Sec>
          <Sec title="Options">
            <Check label="Show every series as bars" on={!!b.bars && !o.types} set={(v) => upd({ bars: v, opts: { ...o, types: undefined } })} />
            <Check label="Highlight the current period" on={!!o.highlight} set={(v) => setO({ highlight: v })} />
            <Check label="Trim periods without results" on={!!o.trim} set={(v) => setO({ trim: v })} />
            <Check label="Stack results" on={!!o.stack} set={(v) => setO({ stack: v })} />
            <Check label="Cumulate the results (a running total)" on={!!o.cumulate} disabled={!b.split && !(unit === "money" && b.measures.some((id) => !measureById(id)?.balance))} set={(v) => setO({ cumulate: v ? "year" : undefined })} />
            {o.cumulate && <div style={{ marginLeft: 22 }}><Seg value={o.cumulate} set={(v) => setO({ cumulate: v })} opts={[["year", "Restart each financial year"], ["all", "From the first period shown"]]} label="Cumulate from" /></div>}
            {!b.split && unit === "money" && b.measures.some((id) => measureById(id)?.balance) && <span className="muted" style={{ fontSize: 12 }}>Balances, like cash at bank, are shown as they stand and aren't cumulated.</span>}
            <Check label="Always show zero on the vertical axis" on={!!o.zero} set={(v) => setO({ zero: v })} />
            <Check label="Show legend" on={o.legend !== false} set={(v) => setO({ legend: v })} />
            <Check label="Show data labels" on={labelsOn(o, b.freq ? b.previous ?? 13 : b.months)} set={(v) => setO({ labels: v })} />
          </Sec>
        </>;
      })()}

      {b.type === "table" && <>
        <Check label="Hide default financial statement titles" on={!!b.hideTitles} set={(v) => upd({ hideTitles: v })} />
        <Sec title="Layout"><select aria-label="Layout" value={b.layout || "standard"} onChange={(e) => upd({ layout: e.target.value as "standard" | "management" })}><option value="standard">Standard</option><option value="management">Management accounts (margins, finance costs, trade debtors, net current assets)</option></select></Sec>
        {b.layout === "management" && <>
          <Sec title="Highlight variances of more than">
            <div className="row-wrap" style={{ gap: 6, alignItems: "center", fontSize: 13 }}>£<input aria-label="Material amount" type="number" min={0} style={{ width: 90 }} value={b.material?.amount ?? ""} onChange={(e) => upd({ material: e.target.value === "" ? undefined : { amount: Number(e.target.value), pct: b.material?.pct ?? 10 } })} /> and <input aria-label="Material percent" type="number" min={0} style={{ width: 60 }} value={b.material?.pct ?? ""} onChange={(e) => upd({ material: e.target.value === "" ? undefined : { amount: b.material?.amount ?? 1000, pct: Number(e.target.value) } })} />%</div>
          </Sec>
          <Check label="Amounts in £000" on={!!b.fmt?.thousands} set={(v) => upd({ fmt: { ...(b.fmt || {}), thousands: v } })} />
          <Check label="Leave out lines that are nil in every column" on={b.hideZero ?? true} set={(v) => upd({ hideZero: v })} />
        </>}
        <PeriodSec value={b.period} set={(p) => upd({ period: p })} />
        <Sec title="Statements"><select aria-label="Statements" value={b.statement} onChange={(e) => upd({ statement: e.target.value as "pl" | "bs" | "both" })}><option value="both">Both Financial Statements</option><option value="pl">Profit & Loss</option><option value="bs">Balance Sheet</option></select>
          <select aria-label="Detail" value={b.detail} onChange={(e) => upd({ detail: e.target.value as "summary" | "detailed" })}><option value="summary">Summary</option><option value="detailed">Detailed (every account)</option></select></Sec>
        <Sec title="Show"><select aria-label="Snippet" value={b.snippet || ""} onChange={(e) => upd({ snippet: e.target.value || undefined })}><option value="">The whole statement</option>{heads.map((h) => <option key={h} value={h}>Only {h} (a snippet)</option>)}</select></Sec>
        <Seg value={tab} set={setTab} opts={[["columns", "Columns"], ["rows", "Rows"]]} label="Columns or rows" />
        {tab === "columns" && (() => {
          // the figures' columns in the order they are shown (up to 12); variances and percentages follow them
          const cur = tableCols(b), shown = cur.filter((k) => !["var", "varPct", "pctRev", "months"].includes(k));
          if (shown.length < 2) return null;
          const move = (k: string, by: number) => { const i = shown.indexOf(k), j = i + by; if (j < 0 || j >= shown.length) return; const o = [...shown]; [o[i], o[j]] = [o[j], o[i]]; upd({ cols: [...o, ...cur.filter((x) => !shown.includes(x))] }); };
          return (
            <Sec title={`Column order (${shown.length} of 12)`}>
              <div className="rb-series">{shown.map((k, i) => (
                <div key={k} className="rb-series-row" style={{ gridTemplateColumns: "1fr 26px 26px" }}>
                  <span className="rb-series-name">{(COLS.find(([x]) => x === k)?.[1] || k).replace(/ \(.*\)$/, "")}</span>
                  <button type="button" className="rb-ico" aria-label={`Move ${k} left`} title="Earlier" disabled={i === 0} onClick={() => move(k, -1)}>↑</button>
                  <button type="button" className="rb-ico" aria-label={`Move ${k} right`} title="Later" disabled={i === shown.length - 1} onClick={() => move(k, 1)}>↓</button>
                </div>))}
              </div>
            </Sec>
          );
        })()}
        {tab === "columns" ? (
          <div className="stack" style={{ gap: 4 }}>
            {COLS.map(([k, l]) => { const cur = tableCols(b); return <Check key={k} label={l} on={cur.includes(k)} set={(v) => { let next = v ? [...cur, k] : cur.filter((x) => x !== k); if (v && k === "months") next = ["months"]; if (v && k !== "months") next = next.filter((x) => x !== "months"); upd({ cols: next.length ? next : ["this"] }); }} />; })}
          </div>
        ) : (
          <div className="stack" style={{ gap: 4, maxHeight: 260, overflowY: "auto" }}>
            {rowLabels.map((l) => <Check key={l} label={l} on={!(b.hidden || []).includes(l)} set={(v) => upd({ hidden: v ? (b.hidden || []).filter((x) => x !== l) : [...(b.hidden || []), l] })} />)}
          </div>
        )}
        <FmtSec f={b.fmt || {}} set={(fmt) => upd({ fmt })} />
        <Sec title="Colour"><Swatch label="Current period column" value={b.tint} fallback="#efe7f1" set={(tint) => upd({ tint })} /></Sec>
      </>}

      {b.type === "kpis" && <Sec title="Show as"><Seg value={b.view || "list"} set={(v: KpiView) => upd({ view: v === "list" ? undefined : v })} opts={[["list", "List"], ["scorecard", "Scorecard"], ["wheel", "Wheel"]]} label="Show KPIs as" /></Sec>}
      {b.type === "cashflow" && <Sec title="Show as"><Seg value={b.view || "table"} set={(v: CashView) => upd({ view: v === "table" ? undefined : v })} opts={[["table", "Table"], ["waterfall", "Waterfall"]]} label="Show the cash flow as" /></Sec>}
      {b.type === "top" && <Sec title="Show as"><Seg value={b.view || "bars"} set={(v: TopShape) => upd({ view: v === "bars" ? undefined : v })} opts={[["bars", "Bars"], ["table", "Table with bars behind"]]} label="Show the accounts as" /></Sec>}
      {b.type === "mix" && <>
        <Sec title="Show as"><Seg value={b.donut ? "donut" : "pie"} set={(v) => upd({ donut: v === "donut" || undefined })} opts={[["pie", "Pie"], ["donut", "Doughnut"]]} label="Pie or doughnut" /></Sec>
        <PeriodSec value={b.period} set={(p) => upd({ period: p })} />
        <Sec title="Accounts"><select aria-label="Accounts" value={b.group} onChange={(e) => upd({ group: e.target.value as TopGroup })}>{TOP_GROUPS.map(([g, l]) => <option key={g} value={g}>{l}{g === "curAsset" ? " (with cash)" : ""}</option>)}</select></Sec>
        <Sec title="Slices"><label style={{ fontSize: 13 }}>Show <input type="number" min={2} max={6} aria-label="Slices" value={b.n} onChange={(e) => upd({ n: Math.max(2, Math.min(6, Number(e.target.value) || 4)) })} style={{ width: 56 }} /> slices, the smallest together as Other</label></Sec>
      </>}
      {(b.type === "revexp" || b.type === "kpitrend") && <Sec title="Date range"><label style={{ fontSize: 13 }}>Show the last <input type="number" min={3} max={b.type === "kpitrend" ? 12 : 24} aria-label="Months" value={b.months} onChange={(e) => upd({ months: Math.max(3, Math.min(b.type === "kpitrend" ? 12 : 24, Number(e.target.value) || 12)) })} style={{ width: 56 }} /> months</label></Sec>}
      {(b.type === "kpis" || b.type === "cashflow" || b.type === "aged" || b.type === "revexp" || b.type === "kpitrend") && <p className="muted" style={{ margin: 0, fontSize: 12 }}>This component uses the report's period. Change its title above.</p>}
      {(b.type === "cashflow" || b.type === "aged") && <Check label="Leave out of the finished report when there are no figures" on={!!b.hideEmpty} set={(v) => upd({ hideEmpty: v })} />}
      {b.type === "movements" && <>
        <PeriodSec value={b.period} set={(p) => upd({ period: p })} />
        <Sec title="Accounts"><select aria-label="Accounts" value={b.group} onChange={(e) => upd({ group: e.target.value as TopGroup })}>{TOP_GROUPS.filter(([g]) => ["income", "cos", "expense", "other"].includes(g)).map(([g, l]) => <option key={g} value={g}>{l}</option>)}</select></Sec>
        <Sec title="Show up to"><input aria-label="How many" type="number" min={1} max={30} style={{ width: 70 }} value={b.n} onChange={(e) => upd({ n: Math.max(1, Math.min(30, Number(e.target.value) || 10)) })} /></Sec>
        <Sec title="Only movements of more than">
          <div className="row-wrap" style={{ gap: 6, alignItems: "center", fontSize: 13 }}>£<input aria-label="Movement amount" type="number" min={0} style={{ width: 90 }} value={b.amount} onChange={(e) => upd({ amount: Math.max(0, Number(e.target.value) || 0) })} /> and <input aria-label="Movement percent" type="number" min={0} style={{ width: 60 }} value={b.pct} onChange={(e) => upd({ pct: Math.max(0, Number(e.target.value) || 0) })} />%</div>
        </Sec>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>Type a comment against each account straight on the report.</p>
      </>}

      <div className="rb-drawer-foot"><button type="button" className="btn primary" onClick={() => onSave(b)}>Save changes</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </div>
  );
}
