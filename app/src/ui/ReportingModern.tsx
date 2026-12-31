// The modern report look's own components: a pie of what a group of accounts is made of, revenue against expenses with the expense ratio,
// KPIs month by month, a breakdown table with pale bars, the KPI scorecard and wheel, the cash flow waterfall and the aged split bar.
// Each is drawn from the client's figures for the report's period, on screen and in the published page alike.
import { Fragment, ReactElement } from "react";
import { cashFlow } from "../lib/analysis";
import { AGED_BUCKETS, AgedData, AgedKind, agedBook } from "../lib/aged";
import { CATEGORIES, computeKpis, formatKpi, wheelLayout } from "../lib/kpis";
import { Block } from "../lib/reportBuilder";
import { fmtValue, mixSlices, revExpSeries, topAccounts } from "../lib/reportComponents";
import { addMonths, monthLong, periodMonths } from "../lib/reportData";
import type { Ctx } from "./ReportingComponents";

type B<K extends Block["type"]> = Extract<Block, { type: K }>;
/** The modern look's colours and rules. */
export const M = {
  ink: "#1a1a1a", text: "#2b2b2b", soft: "#4d4d4d", muted: "#8f8f8f", faint: "#9a9a9a",
  rule: "#e9e9e9", heavy: "#555555", grid: "#eeeeee", band: "#f5f5f5",
  blue: "#4da2d9", teal: "#49bfa9", navy: "#0e2044", purple: "#5056a4", coral: "#ee5a5a",
  good: "#5a9e3a", bad: "#c0392b", up: "#8cb35a", tick: "#a0be66", cross: "#dc232b",
  tint: "#f2f9ff", peach: "#fef5f0", lilac: "#f0e4ee", lav: "#e8ecf8",
  bar1: "#26ade4", bar2: "#bde7f7", spark: "#49bfa9", sparkFill: "#afe4da",
};
const PIE = [M.navy, M.purple, M.blue, M.teal, M.coral, "#b8bbc4"];
const money = (v?: number) => (v === undefined ? "" : `${v < 0 ? "−" : ""}£${Math.abs(Math.round(v)).toLocaleString("en-GB")}`);
const short = (v: number) => { const a = Math.abs(v), s = v < 0 ? "−" : ""; return a >= 1e6 ? `${s}£${+(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${s}£${Math.round(a / 1e3)}K` : `${s}£${Math.round(a)}`; };
const none = (t: string) => <p style={{ margin: "6px 0", fontSize: 10.7, color: "#7a8591" }}>{t}</p>;
const legend = (items: [string, string][]) => (
  <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 10, color: M.text, margin: "0 0 6px" }}>
    {items.map(([n, c]) => <span key={n} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, background: c, display: "inline-block" }} />{n}</span>)}
  </div>
);
function steps(hi: number) {
  const raw = (hi || 1) / 3, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  return Array.from({ length: Math.ceil(hi / step - 1e-9) + 1 }, (_, i) => i * step);
}

// ------------------------------------------------------------------ pie

export function MixView({ b, c }: { b: B<"mix">; c: Ctx }) {
  const months = periodMonths(b.period || c.kind, c.anchor, c.endMonth);
  const bal = !["income", "cos", "expense", "other"].includes(b.group);
  if (bal && !c.d.bs.length) return none("The balance sheet hasn't been read from Xero yet.");
  const slices = mixSlices(c.d, b.group, months, b.n);
  if (!slices.length) return none("No accounts have a balance for this period.");
  const W = 380, H = 200, cx = 96, cy = 100, R = 92;
  let a = -Math.PI / 2;
  const arcs = slices.map((s, i) => {
    const a0 = a, a1 = a + (s.pct / 100) * Math.PI * 2; a = a1;
    const p = (t: number, r = R) => [cx + r * Math.cos(t), cy + r * Math.sin(t)].map((n) => n.toFixed(2)).join(",");
    const mid = (a0 + a1) / 2;
    const d = s.pct >= 99.99 ? `M${cx},${cy - R} A${R},${R} 0 1 1 ${cx - 0.01},${cy - R} Z` : `M${cx},${cy} L${p(a0)} A${R},${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)} Z`;
    const lr = b.donut ? 0.78 : 0.58;
    return { s, i, d, lx: cx + R * lr * Math.cos(mid), ly: cy + R * lr * Math.sin(mid) };
  });
  const ly0 = cy - ((slices.length - 1) * 22) / 2;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`${b.title}: ${slices.map((s) => `${s.name} ${s.pct.toFixed(1)}%`).join(", ")}`}>
      {arcs.map(({ s, i, d, lx, ly }) => <g key={s.name}><path d={d} fill={PIE[i % PIE.length]} stroke="#fff" strokeWidth={2} />{s.pct >= 10 && <text x={lx} y={ly + 4} fontSize={11} fill="#fff" textAnchor="middle">{s.pct.toFixed(1)}%</text>}</g>)}
      {b.donut && <><circle cx={cx} cy={cy} r={R * 0.56} fill="#fff" /><text x={cx} y={cy - 2} fontSize={9.5} fill={M.ink} textAnchor="middle" opacity={0.7}>Total</text><text x={cx} y={cy + 13} fontSize={12.5} fontWeight={600} fill={M.ink} textAnchor="middle">{fmtValue("money", slices.reduce((a, s) => a + s.amount, 0), { rounded: true })}</text></>}
      {slices.map((s, i) => {
        const y = ly0 + i * 22, name = s.name.length > 22 ? `${s.name.slice(0, 21)}…` : s.name;
        return <g key={s.name}><rect x={206} y={y - 9} width={10} height={10} fill={PIE[i % PIE.length]} /><text x={224} y={y} fontSize={11.5} fill={M.ink}>{name}{s.pct < 10 && <tspan fill="#b5b5b5"> ({s.pct.toFixed(1)}%)</tspan>}</text></g>;
      })}
    </svg>
  );
}

// ------------------------------------------------------------------ revenue v expenses

export function RevExpView({ b, c }: { b: B<"revexp">; c: Ctx }) {
  const rows = revExpSeries(c.d, c.anchor, Math.max(3, Math.min(24, b.months || 13)));
  if (!rows.length) return none("There are no figures for this chart yet.");
  const W = 520, H = 250, L = 48, R = 40, T = 10, Bt = 24, base = H - Bt;
  const hiMoney = Math.max(1, ...rows.map((r) => Math.max(r.revenue, r.expenses)));
  const ticks = steps(hiMoney), top = ticks[ticks.length - 1];
  const ratios = rows.map((r) => r.ratio).filter((v): v is number => v !== undefined);
  const hiRatio = Math.max(100, Math.ceil(Math.max(0, ...ratios) / 50) * 50);
  const y = (v: number) => base - (Math.max(0, v) / top) * (base - T), yr = (v: number) => base - (Math.max(0, Math.min(hiRatio, v)) / hiRatio) * (base - T);
  const slot = (W - L - R) / rows.length, bw = slot * 0.36;
  const X = (i: number) => L + slot * i + slot / 2;
  const every = Math.max(1, Math.ceil(rows.length / 7));
  const pts = rows.map((r, i) => (r.ratio === undefined ? undefined : [X(i), yr(r.ratio)] as const)).filter(Boolean) as (readonly [number, number])[];
  return (
    <div>
      {legend([["Revenue", M.blue], ["Total Expenses", M.teal], ["Expense-to-Revenue Ratio", M.navy]])}
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`${b.title}, ${rows.length} months`}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={M.grid} /><text x={L - 6} y={y(v) + 3} fontSize={9} fill="#333" textAnchor="end">{short(v)}</text></g>)}
        {[0, 0.5, 1].map((f) => <text key={f} x={W - R + 6} y={yr(hiRatio * f) + 3} fontSize={9} fill="#333">{Math.round(hiRatio * f)}%</text>)}
        <rect x={L + slot * (rows.length - 1)} y={T} width={slot} height={base - T} fill={M.band} />
        {rows.map((r, i) => <g key={r.month}>
          <rect x={X(i) - bw} y={y(r.expenses)} width={bw - 1} height={base - y(r.expenses)} fill={M.teal}><title>{`${monthLong(r.month)} expenses ${money(r.expenses)}`}</title></rect>
          <rect x={X(i)} y={y(r.revenue)} width={bw - 1} height={base - y(r.revenue)} fill={M.blue}><title>{`${monthLong(r.month)} revenue ${money(r.revenue)}`}</title></rect>
          {(rows.length - 1 - i) % every === 0 && <text x={X(i)} y={H - 8} fontSize={9} fill="#555" textAnchor="middle">{r.label}</text>}
        </g>)}
        {pts.length > 1 && <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={M.navy} strokeWidth={2} />}
        {pts.map(([px, py], i) => <circle key={i} cx={px} cy={py} r={3.5} fill="#fff" stroke={M.navy} strokeWidth={1.8} />)}
        <line x1={L} x2={W - R} y1={base} y2={base} stroke={M.heavy} />
      </svg>
    </div>
  );
}

// ------------------------------------------------------------------ tables in the modern style

const th = (left = false, tint?: string): React.CSSProperties => ({ textAlign: left ? "left" : "right", padding: "4px 5px 5px", fontWeight: 600, color: M.ink, borderBottom: `1.5px solid ${M.heavy}`, verticalAlign: "bottom", background: tint });
const td = (left = false, tint?: string): React.CSSProperties => ({ textAlign: left ? "left" : "right", padding: "4px 5px", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", background: tint, overflow: "hidden", textOverflow: "ellipsis" });

// figures short enough for a month column: £306K, 88.2%, 3.13:1, 9 days
const trendFig = (unit: string, v?: number) => (v === undefined ? "–" : unit === "money" ? short(v) : unit === "percent" ? `${v.toFixed(1)}%` : formatKpi(unit as never, v));
/** Every KPI month by month: the latest month shaded. */
export function KpiTrendView({ b, c }: { b: B<"kpitrend">; c: Ctx }) {
  const n = Math.max(3, Math.min(12, b.months || 12));
  const months = Array.from({ length: n }, (_, i) => addMonths(c.anchor, i - n + 1)).filter((m) => c.d.months.includes(m));
  if (!months.length) return none("There are no figures for this table yet.");
  const per = months.map((m) => computeKpis(c.d, "month", m, c.endMonth, c.kpi));
  const defs = per[per.length - 1];
  const size = months.length > 9 ? 7.8 : 9;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: size, color: M.ink, tableLayout: "fixed" }}>
      <thead><tr><th style={{ ...th(true), width: "21%" }}>KPI Trends</th>{months.map((m, j) => <th key={m} style={th(false, j === months.length - 1 ? M.lilac : undefined)}>{monthLong(m)}</th>)}</tr></thead>
      <tbody>{defs.map((k, i) => (
        <tr key={k.def.id} style={{ borderBottom: `1px solid ${M.rule}` }}>
          <td style={td(true)}>{k.def.name}</td>
          {per.map((row, j) => <td key={j} style={td(false, j === months.length - 1 ? M.lilac : undefined)}>{trendFig(k.def.unit, row[i].value)}</td>)}
        </tr>
      ))}</tbody>
    </table>
  );
}

/** The top accounts as a table, with a pale bar behind each row in proportion to its amount. */
export function TopTableView({ b, c }: { b: B<"top">; c: Ctx }) {
  const rows = topAccounts(c.d, b.group, periodMonths(b.period || c.kind, c.anchor, c.endMonth), b.n, b.order, b.hideNil);
  if (!rows.length) return none("No accounts have a balance for this period.");
  const hi = Math.max(1, ...rows.map((r) => Math.abs(r.amount)));
  return (
    <div>{rows.map((r) => (
      <div key={r.name} style={{ position: "relative", display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12, fontWeight: 300, color: M.text, padding: "7px 8px", borderBottom: "1px solid #e6e6e6" }}>
        <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.max(2, (Math.abs(r.amount) / hi) * 100)}%`, background: b.color || M.lav }} />
        <span style={{ position: "relative", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
        <span style={{ position: "relative", color: "#555", fontVariantNumeric: "tabular-nums" }}>{money(r.amount)}</span>
      </div>
    ))}</div>
  );
}

// ------------------------------------------------------------------ KPIs

const LETTER = ["#4fb3e8", "#a0be66", "#f5a623", "#8e59a8", "#dc232b", "#26ade4", "#5056a4"];
/** The KPIs grouped by perspective, lettered A, B, C…, with result, target and a tick or cross. */
export function KpiScorecard({ c }: { c: Ctx }) {
  const res = computeKpis(c.d, c.kind, c.anchor, c.endMonth, c.kpi);
  const cats = CATEGORIES.filter((k) => res.some((r) => r.def.category === k));
  const cell = (extra: React.CSSProperties = {}): React.CSSProperties => ({ padding: "4px 6px", textAlign: "center", borderLeft: "1px solid #ccc", fontVariantNumeric: "tabular-nums", ...extra });
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10, color: "#222" }}>
      <thead><tr style={{ borderTop: `1px solid ${M.heavy}`, borderBottom: `1.5px solid ${M.heavy}` }}>
        <th style={{ width: "40%" }} /><th style={cell({ fontWeight: 600 })}>RESULT</th><th style={cell({ fontWeight: 600 })}>TARGET</th><th style={cell({ fontWeight: 600, width: 64 })}>STATUS</th>
      </tr></thead>
      <tbody>{cats.map((cat, gi) => (
        <Fragment key={cat}>
          <tr style={{ background: "#f4f4f4", borderBottom: `1.5px solid ${M.heavy}`, fontWeight: 600 }}>
            <td style={{ padding: "4px 6px" }}><span style={{ display: "inline-grid", placeItems: "center", width: 15, height: 15, background: LETTER[gi % LETTER.length], color: "#fff", fontSize: 9, fontWeight: 400, marginRight: 8 }}>{String.fromCharCode(65 + gi)}</span>{cat.toUpperCase()}</td>
            <td colSpan={3} style={{ textAlign: "center" }}>{gi === 0 ? monthLong(c.anchor).toUpperCase() : ""}</td>
          </tr>
          {res.filter((r) => r.def.category === cat).map((r) => (
            <tr key={r.def.id} style={{ borderBottom: `1px solid ${M.rule}` }}>
              <td style={{ padding: "4px 6px 4px 14px" }}>{r.def.name}</td>
              <td style={cell()}>{r.value === undefined ? "–" : formatKpi(r.def.unit, r.value)}</td>
              <td style={cell()}>{r.hasTarget ? formatKpi(r.def.unit, r.target) : "not set"}</td>
              <td style={cell({ color: r.onTrack === undefined ? "#9aa5b1" : r.onTrack ? M.up : M.cross, fontSize: 12 })} aria-label={r.onTrack === undefined ? "No result" : r.onTrack ? "On track" : "Off track"}>{r.onTrack === undefined ? "–" : r.onTrack ? "✔" : "✘"}</td>
            </tr>
          ))}
        </Fragment>
      ))}</tbody>
    </table>
  );
}

/** Every KPI round a wheel by perspective, green ring for on track and red cross for off, with the share on track in the middle. */
export function KpiWheel({ c }: { c: Ctx }) {
  const res = computeKpis(c.d, c.kind, c.anchor, c.endMonth, c.kpi);
  const { items, groups } = wheelLayout(res, "perspective", c.kpi.importance);
  const on = items.filter((x) => x.status === "on").length, off = items.filter((x) => x.status === "off").length, scored = on + off;
  const W = 600, H = 470, cx = W / 2, cy = H / 2, R = 150;
  const pos = (deg: number, r: number) => { const t = ((deg - 90) * Math.PI) / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)] as const; };
  const C = 2 * Math.PI * 40, share = scored ? on / scored : 0;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`${on} of ${scored} KPIs on track`}>
      <circle cx={cx} cy={cy} r={R - 20} fill="none" stroke="#f4f4f4" strokeWidth={10} />
      {items.map((x) => {
        const [px, py] = pos(x.angle, R), [lx, ly] = pos(x.angle, R + 18), flip = x.angle > 180;
        const col = x.status === "on" ? M.tick : x.status === "off" ? M.cross : "#c8c8c8";
        const rot = x.angle - 90 + (flip ? 180 : 0);
        return (
          <g key={x.id}>
            <g transform={`translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${x.angle.toFixed(1)})`}><rect x={-10} y={-10} width={20} height={20} fill={col} /></g>
            {x.status === "on" ? <circle cx={px} cy={py} r={4.2} fill="none" stroke="#fff" strokeWidth={1.6} /> : x.status === "off" ? <path d={`M${px - 4},${py - 4} L${px + 4},${py + 4} M${px + 4},${py - 4} L${px - 4},${py + 4}`} stroke="#fff" strokeWidth={1.8} /> : null}
            <text x={lx} y={ly} fontSize={9} fill="#333" textAnchor={flip ? "end" : "start"} dominantBaseline="middle" transform={`rotate(${rot.toFixed(1)} ${lx.toFixed(1)} ${ly.toFixed(1)})`}>{x.name}</text>
          </g>
        );
      })}
      {groups.map((g) => { const [gx, gy] = pos(g.angle, R - 34); const up = g.angle > 90 && g.angle < 270; return <text key={g.category} x={gx} y={gy} fontSize={7.5} fontWeight={700} fill="#111" textAnchor="middle" dominantBaseline="middle" transform={`rotate(${(g.angle + (up ? 180 : 0)).toFixed(1)} ${gx.toFixed(1)} ${gy.toFixed(1)})`}>{g.category.toUpperCase()}</text>; })}
      <text x={cx} y={cy - 54} fontSize={16} fill="#111" textAnchor="middle">{monthLong(c.anchor)}</text>
      <circle cx={cx} cy={cy + 6} r={40} fill="none" stroke={scored ? M.tick : "#ddd"} strokeWidth={4} />
      {scored > 0 && off > 0 && <circle cx={cx} cy={cy + 6} r={40} fill="none" stroke={M.cross} strokeWidth={4} strokeDasharray={`${(C * (1 - share)).toFixed(1)} ${C.toFixed(1)}`} transform={`rotate(-90 ${cx} ${cy + 6})`} />}
      <text x={cx} y={cy + 13} fontSize={18} fill="#111" textAnchor="middle">{Math.round(share * 100)}<tspan fontSize={10}>%</tspan></text>
      <text x={cx - 82} y={cy + 2} fontSize={13} fill="#111" textAnchor="middle">{off}</text><text x={cx - 82} y={cy + 15} fontSize={7} fontWeight={700} fill="#111" textAnchor="middle">OFF TRACK</text>
      <text x={cx + 82} y={cy + 2} fontSize={13} fill="#111" textAnchor="middle">{on}</text><text x={cx + 82} y={cy + 15} fontSize={7} fontWeight={700} fill="#111" textAnchor="middle">ON TRACK</text>
      <text x={cx} y={cy + 66} fontSize={9.5} fill="#111" textAnchor="middle">{items.length} KPIs</text>
    </svg>
  );
}

// ------------------------------------------------------------------ cash flow waterfall

export function CashWaterfall({ c }: { c: Ctx }) {
  const cf = cashFlow(c.d, c.kind, c.anchor, c.endMonth);
  if (!cf) return none("The cash flow needs the balance sheet for this period and the month before it.");
  type Row = { k: "line"; tag: string; label: string; amount: number; gap?: boolean } | { k: "total"; label: string; amount: number };
  const rows: Row[] = [];
  cf.lines.forEach((l, i) => {
    rows.push({ k: "line", tag: l.tag.toLowerCase(), label: l.label, amount: l.amount, gap: !!(l as { gapBefore?: boolean }).gapBefore });
    cf.totals.filter((t) => t.after === i).forEach((t) => rows.push({ k: "total", label: t.total.label, amount: t.total.amount }));
  });
  // the running total, and the widest point it reaches, set the scale
  let run = 0, lo = 0, hi = 0;
  for (const r of rows) if (r.k === "line") { run += r.amount; lo = Math.min(lo, run, run - r.amount); hi = Math.max(hi, run, run - r.amount); }
  const W = 700, LX = 290, RX = W - 70, rh = 16, gapH = 8;
  const sx = (v: number) => LX + ((v - lo) / (hi - lo || 1)) * (RX - LX);
  let y = 22; run = 0;
  const out: ReactElement[] = [];
  rows.forEach((r, i) => {
    if (r.k === "line" && r.gap) y += gapH;
    if (r.k === "total") {
      const x = sx(r.amount);
      out.push(<g key={i}>
        <path d={`M0,${y} H140 L148,${y + rh / 2 - 1} L140,${y + rh - 2} H0 Z`} fill="#7a7a7a" />
        <path d={`M148,${y} H${Math.max(156, x - 8)} L${Math.max(156, x)},${y + rh / 2 - 1} L${Math.max(156, x - 8)},${y + rh - 2} H148 Z`} fill="#e2e2e2" />
        <text x={6} y={y + 11} fontSize={8.6} letterSpacing={0.6} fill="#fff">{r.label}</text>
        <text x={Math.max(156, x) + 6} y={y + 12} fontSize={12} fill="#111">{money(r.amount)}</text>
      </g>);
    } else {
      const a = run; run += r.amount;
      const x0 = sx(Math.min(a, run)), bw = Math.max(1, Math.abs(sx(run) - sx(a)));
      const big = bw > 70, col = r.amount > 0 ? M.tick : r.amount < 0 ? M.cross : "#cccccc";
      out.push(<g key={i}>
        <text x={0} y={y + 10.5} fontSize={8} fill="#aaa">{r.tag}:</text>
        <text x={28} y={y + 10.5} fontSize={9.4} fill="#222">{r.label.length > 46 ? `${r.label.slice(0, 45)}…` : r.label}</text>
        <rect x={x0} y={y + 2} width={bw} height={rh - 4} fill={col} />
        {big ? <text x={x0 + bw / 2} y={y + 10.5} fontSize={9} fill="#fff" textAnchor="middle">{money(r.amount)}</text>
          : <text x={r.amount >= 0 ? x0 + bw + 4 : x0 - 4} y={y + 10.5} fontSize={9} fill="#333" textAnchor={r.amount >= 0 ? "start" : "end"}>{money(r.amount)}</text>}
      </g>);
    }
    y += rh;
  });
  const H = y + 6;
  return (
    <div>
      <div style={{ display: "flex", gap: 24, margin: "0 0 14px" }}>
        {([["OPERATING CASH FLOW", cf.operating], ["FREE CASH FLOW", cf.free], ["NET CASH FLOW", cf.net]] as const).map(([l, v]) => (
          <div key={l} style={{ flex: 1, display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, borderBottom: "1.5px solid #cfcfcf", paddingBottom: 4 }}>
            <span style={{ fontSize: 9, letterSpacing: 0.6, color: "#8a8a8a" }}>{l}</span><span style={{ fontSize: 19, fontWeight: 300, color: M.text }}>{money(v)}</span>
          </div>
        ))}
      </div>
      {legend([["Cash received", M.tick], ["Cash spent", M.cross]])}
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`Cash flow: operating ${money(cf.operating)}, free ${money(cf.free)}, net ${money(cf.net)}`}>
        {lo < 0 && <line x1={sx(0)} x2={sx(0)} y1={16} y2={H} stroke="#dddddd" />}
        {out}
      </svg>
      {cf.unexplainedBig && <p style={{ margin: "6px 0", fontSize: 9.5, color: M.bad }}>£{Math.abs(Math.round(cf.unexplained)).toLocaleString("en-GB")} of the movement in cash isn't explained by the figures (the unexplained difference above).</p>}
    </div>
  );
}

// ------------------------------------------------------------------ aged split bar and table

const AGE: Record<AgedKind, string[]> = { rec: ["#cfe9f7", "#ffeadf", "#fee3cf", "#fdb77c", "#fd8320"], pay: ["#5e9726", "#ffded5", "#f0957f", "#ff6a3f", "#ff4a1f"] };
const DARK = new Set(["#fd8320", "#5e9726", "#ff4a1f", "#ff6a3f"]);
export function AgedModern({ data, kind, limit = 12 }: { data: AgedData; kind: AgedKind; limit?: number }) {
  const book = agedBook(kind === "rec" ? data.rec : data.pay, data.asAt);
  const who = kind === "rec" ? "customers with accounts receivable" : "suppliers with accounts payable";
  if (!book.count) return none(`Nothing is ${kind === "rec" ? "owed by customers" : "owed to suppliers"} at ${data.asAt}.`);
  const tot = book.totals.total || 1, shades = AGE[kind];
  const shown = book.contacts.slice(0, limit), rest = book.contacts.slice(shown.length);
  const asAt = monthLong(data.asAt.slice(0, 7));
  return (
    <div>
      <div style={{ fontSize: 10.5, color: "#8a8a8a", marginBottom: 8 }}>All {who} of <b style={{ color: "#555" }}>{money(book.totals.total)}</b> as at <b style={{ color: "#555" }}>{asAt}</b></div>
      <div style={{ display: "flex", gap: 2, height: 38 }} role="img" aria-label={AGED_BUCKETS.map(([k, l]) => `${l} ${money(book.totals[k])}`).join(", ")}>
        {AGED_BUCKETS.map(([k, l], i) => book.totals[k] > 0 && <span key={k} style={{ flex: `${book.totals[k] / tot} 0 0`, background: shades[i], display: "flex", alignItems: "flex-end", padding: "0 0 7px 10px", fontSize: 10.5, color: DARK.has(shades[i]) ? "#fff" : "#c46a1c", overflow: "hidden", whiteSpace: "nowrap" }}>{l}</span>)}
      </div>
      <div style={{ display: "flex", gap: 2, marginBottom: 14 }}>
        {AGED_BUCKETS.map(([k], i) => <span key={k} style={{ flex: `${Math.max(book.totals[k] / tot, 0.001)} 0 0`, minWidth: 40, borderLeft: `1px solid ${book.totals[k] ? shades[i] : "#f0c9a5"}`, padding: "3px 0 0 3px" }}>
          <span style={{ fontSize: 16, color: book.totals[k] ? M.text : M.faint }}>{Math.round((book.totals[k] / tot) * 100)}%</span><br /><span style={{ fontSize: 8.6, color: M.faint }}>{money(book.totals[k])}</span>
        </span>)}
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 9.6, color: "#2f2f2f", tableLayout: "fixed" }}>
        <thead><tr><th style={{ ...th(true), width: "28%" }}>{kind === "rec" ? "Customer" : "Supplier"}</th>{AGED_BUCKETS.map(([k, l], i) => <th key={k} style={th(false, i === 0 ? M.peach : undefined)}>{l}</th>)}<th style={th()}>Total</th></tr></thead>
        <tbody>
          {shown.map((x) => <tr key={x.contact} style={{ borderBottom: `1px solid ${M.rule}` }}><td style={td(true)}>{x.contact}</td>{AGED_BUCKETS.map(([k], i) => <td key={k} style={td(false, i === 0 ? M.peach : undefined)}>{x[k] ? money(x[k]) : "-"}</td>)}<td style={td()}>{money(x.total)}</td></tr>)}
          {rest.length > 0 && <tr style={{ borderBottom: `1px solid ${M.rule}` }}><td style={td(true)}>{rest.length} other {kind === "rec" ? "customers" : "suppliers"}</td>{AGED_BUCKETS.map(([k], i) => <td key={k} style={td(false, i === 0 ? M.peach : undefined)}>{money(rest.reduce((a, r) => a + r[k], 0))}</td>)}<td style={td()}>{money(rest.reduce((a, r) => a + r.total, 0))}</td></tr>}
          <tr style={{ borderBottom: `1.5px solid ${M.heavy}`, fontWeight: 600 }}><td style={td(true)}>Total</td>{AGED_BUCKETS.map(([k], i) => <td key={k} style={td(false, i === 0 ? M.peach : undefined)}>{money(book.totals[k])}</td>)}<td style={td()}>{money(book.totals.total)}</td></tr>
          <tr style={{ borderBottom: `1.5px solid ${M.heavy}`, fontWeight: 600 }}><td style={td(true)}>Total (%)</td>{AGED_BUCKETS.map(([k], i) => <td key={k} style={td(false, i === 0 ? M.peach : undefined)}>{((book.totals[k] / tot) * 100).toFixed(2)}%</td>)}<td style={td()}>100.00%</td></tr>
        </tbody>
      </table>
    </div>
  );
}
