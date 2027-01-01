// Reporting › Reports: build a report for a client from sections of text, charts, tables, KPIs and cash flow, for a month, quarter or year,
// then publish it as a finished page that can be opened or printed to PDF. Drafts save themselves; the figures are the client's monthly figures
// read from Xero, so a draft is always up to date and a published report is a frozen copy.
import { Fragment, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cashFlow, measureById, monthlySeries } from "../lib/analysis";
import { r2 } from "../lib/xero";
import { AgedData } from "../lib/aged";
import { KpiSettings, computeKpis, formatKpi } from "../lib/kpis";
import { keyData } from "../lib/reportComponents";
import {
  Block, CHART_BLOCKS, LAYOUTS, TEMPLATES, TERMS, Terms, fromTemplate, chartH, spanOf, Orientation, PALETTES, Pick, ReportDoc, Section, TABLE_BLOCKS, TEXT_BLOCKS, anchorFor, copyReport, nextCopy, asTemplate, upgradeLook, copyTemplate, customise, fromSaved, moveItem, newReport, periodWords, uid, sectionOrientation, safeImage,
} from "../lib/reportBuilder";
import { PeriodKind, REPORT_FOLDER, ReportData, bsStatement, monthLabel, monthLong, periodCols, plStatement } from "../lib/reportData";
import { todayIso } from "../lib/domain";
import { Icon, IconName, href } from "./bits";
import { readSetting, useData } from "./data";
import { pdfName, reportPdf, saveBytes } from "./reportPdf";
import { usePortal } from "./portalKit";
import { OnlineComments } from "./ReportOnline";
import type { StaffReport } from "../lib/portalAdmin";
import { brandOf, readBranding } from "../lib/docBranding";
import { AgedView, useAgedData } from "./ReportingAged";
import { workbook, XLSX_TYPE } from "../lib/xlsx";
import { cleanCommentary, commentaryPack } from "../lib/reportCommentary";
import { AiError } from "../lib/ai";
import { useAi } from "./commsKit";
import { ChartView, ComponentEditor, Ctx, tableRows, KeyView, LINE, MovementsView, NAVY, ObservationView, Swatch, T, TableView, TopView, modern, observationHidden, pal } from "./ReportingComponents";
import { AgedModern, CashWaterfall, KpiScorecard, KpiTrendView, KpiWheel, M, MixView, RevExpView } from "./ReportingModern";
import { Seg, useReportData } from "./reportingKit";
import { Thumb } from "./ReportingThumbs";
import { RichBody, RichEdit } from "./ReportText";
import { FILE_MAX, REPORT_MEDIA_MAX, attachedExcel, imagePaths, keepFile, keepImage, mediaBytes, openPdf, pageList, pdfPageImage, readImage, sizeWords, withAttachedPdfs } from "./reportMedia";

type Tenant = { tenantId: string; tenantName: string };
type Props = { clientKey: string; clientName: string; yearEnd?: string; tenant: Tenant; id?: string };
const endMonthOf = (yearEnd?: string) => Number((/^(\d{2})-/.exec(yearEnd || "") || [])[1]) || 12;
const gbp = (n?: number) => (n === undefined ? "" : n === 0 ? "–" : n < 0 ? `(${Math.abs(Math.round(n)).toLocaleString("en-GB")})` : Math.round(n).toLocaleString("en-GB"));
const money = (n?: number) => (n === undefined ? "–" : `${n < 0 ? "-" : ""}£${Math.abs(Math.round(n)).toLocaleString("en-GB")}`);
const short = (n: number) => { const a = Math.abs(n), s = n < 0 ? "-" : ""; return a >= 1e6 ? `${s}£${+(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${s}£${+(a / 1e3).toFixed(1)}K` : `${s}£${Math.round(a)}`; };
const GREEN = "#6f9a3a";
const fileOf = (clientKey: string, id: string) => `/me/drive/root:/${encodeURIComponent(REPORT_FOLDER)}/${encodeURIComponent(clientKey)}/reports/${encodeURIComponent(id)}.html`;
const withP = (c: Ctx, p?: PeriodKind): Ctx => (p ? { ...c, kind: p } : c);
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

// ------------------------------------------------------------------ drawing the report (used on screen and in the published copy)

function KpiView({ c }: { c: Ctx }) {
  const res = computeKpis(c.d, c.kind, c.anchor, c.endMonth, c.kpi);
  const on = res.filter((r) => r.onTrack === true).length, off = res.filter((r) => r.onTrack === false).length;
  let last = "";
  return (
    <div>
      <p style={T.p}><strong>{on}</strong> of {on + off} KPIs are on track{off ? `, ${off} off track` : ""}.</p>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 8.8 }}>
        <thead><tr><th style={{ ...T.th, textAlign: "left" }}>KPI</th><th style={T.th}>Result</th><th style={T.th}>Target</th><th style={{ ...T.th, textAlign: "center" }}>Status</th></tr></thead>
        <tbody>
          {res.map((r) => {
            const head = r.def.category !== last; last = r.def.category;
            return (
              <Fragment key={r.def.id}>
                {head && <tr style={{ borderBottom: "1px solid #111" }}><td colSpan={4} style={{ padding: "8px 4px 3px", fontWeight: 700, fontSize: 8.8, letterSpacing: 0.3, color: "#111" }}>{r.def.category.toUpperCase()}</td></tr>}
                <tr style={{ borderBottom: "1px solid #e6e6ea" }}>
                  <td style={{ ...T.td, textAlign: "left", paddingLeft: 14 }}>{r.def.name}</td><td style={T.td}>{r.note && r.value === undefined ? "–" : formatKpi(r.def.unit, r.value)}</td><td style={T.td}>{r.hasTarget ? formatKpi(r.def.unit, r.target) : "not set"}</td>
                  <td style={{ ...T.td, textAlign: "center", color: r.onTrack === undefined ? "#9aa5b1" : r.onTrack ? "#5b8a2d" : "#d4300f", fontWeight: 700 }}>{r.onTrack === undefined ? "–" : r.onTrack ? "On track" : "Off track"}</td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CashFlowView({ c }: { c: Ctx }) {
  const cf = cashFlow(c.d, c.kind, c.anchor, c.endMonth);
  if (!cf) return <p style={{ ...T.p, color: "#7a8591" }}>The cash flow needs the balance sheet for this period and the month before it.</p>;
  return (
    <>
    {cf.unexplainedBig && <p style={{ ...T.p, color: "#d4300f" }}>Note: £{Math.abs(Math.round(cf.unexplained)).toLocaleString("en-GB")} of the movement in cash isn't explained by the figures (see the unexplained difference below).</p>}
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 8.8 }}>
      <tbody>
        {cf.lines.map((l, i) => (
          <Fragment key={l.label}>
            <tr style={{ borderBottom: "1px solid #e6e6ea" }}><td style={{ ...T.td, textAlign: "left", color: "#7a8591", width: 44, fontSize: 10 }}>{l.tag}</td><td style={{ ...T.td, textAlign: "left" }}>{l.label}</td><td style={{ ...T.td, color: l.amount < 0 ? "#d4300f" : undefined }}>{gbp(l.amount)}</td></tr>
            {cf.totals.filter((t) => t.after === i).map((t) => <tr key={t.total.label} style={{ borderTop: "1px solid #111", borderBottom: "1px solid #111", fontWeight: 700 }}><td colSpan={2} style={{ ...T.td, textAlign: "left" }}>{t.total.label}</td><td style={T.td}>{gbp(t.total.amount)}</td></tr>)}
          </Fragment>
        ))}
        {/* from the net cash flow to the bank: opening cash, the cash flow, money borrowed or repaid, closing cash */}
        {(() => {
          const debt = r2(cf.debt.close - cf.debt.open), r = (label: string, v: number, strong = false) => (
            <tr key={label} style={strong ? { borderTop: "1px solid #111", borderBottom: "1px solid #111", fontWeight: 700 } : { borderBottom: "1px solid #e6e6ea" }}><td colSpan={2} style={{ ...T.td, textAlign: "left" }}>{label}</td><td style={T.td}>{gbp(v)}</td></tr>);
          return [<tr key="gap"><td colSpan={3} style={{ height: 10 }} /></tr>, r("Cash at bank at the start", cf.cash.open), r("Net cash flow", cf.net), r(debt >= 0 ? "Borrowing drawn" : "Borrowing repaid", debt), r("Cash at bank at the end", cf.cash.close, true)];
        })()}
      </tbody>
    </table>
    </>
  );
}

type Edit = { change: (b: Block) => void };
function BlockView({ b, c, edit, tone }: { b: Block; c?: Ctx; edit?: Edit; tone?: number }) {
  // formatted text: edited where it sits, with a toolbar; figures typed in with @ are worked out for the report's period
  const field = (value: string, set: (v: string) => void, _rows = 4, label = "Text") => (edit
    ? <RichEdit value={value} onChange={set} c={c} label={label} />
    : <RichBody text={value} c={c} />);
  if (b.type === "line") return <hr style={{ border: 0, borderTop: "1px solid #cbd5e1", margin: "16px 0" }} />;
  if (b.type === "page") return edit ? <div style={{ borderTop: "2px dashed #b8c2cc", margin: "18px 0", textAlign: "center", fontSize: 11, color: "#7a8591" }}>Page break</div> : <div style={{ pageBreakAfter: "always", breakAfter: "page" }} />;
  if (b.type === "columns") return <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>{field(b.left, (v) => edit?.change({ ...b, left: v }), 5, "Left column")}{field(b.right, (v) => edit?.change({ ...b, right: v }), 5, "Right column")}</div>;
  if (b.type === "text") {
    if (b.style === "heading") return edit ? <input aria-label="Heading" value={b.text} placeholder="Heading" onChange={(e) => edit.change({ ...b, text: e.target.value })} style={{ width: "100%", boxSizing: "border-box", fontSize: 16, fontWeight: 600, border: "1px dashed #cbd5e1", padding: 6 }} /> : <h3 style={{ margin: "16px 0 6px", fontSize: 14, fontWeight: 500, color: "#111" }}>{b.text}</h3>;
    const box = b.style === "observation" || b.style === "summary";
    return (
      <div style={box ? { margin: "18px 0" } : undefined}>
        {box && b.title !== undefined && <div style={{ fontSize: 10.7, letterSpacing: 0.3, textTransform: "uppercase", color: "#8a8d94", marginBottom: 4 }}>{edit ? <input aria-label="Title" value={b.title} onChange={(e) => edit.change({ ...b, title: e.target.value })} style={{ font: "inherit", textTransform: "inherit", border: 0, background: "transparent", width: "100%" }} /> : b.title}</div>}
        {field(b.text, (v) => edit?.change({ ...b, text: v }), box ? 4 : 5)}
      </div>
    );
  }
  if (b.type === "file") return (
    <div className="rp-file" style={{ display: "flex", alignItems: "center", gap: 10, margin: "8px 0", padding: "10px 12px", border: "1px solid #e1e4e8", borderRadius: 6, fontSize: 10.7 }}>
      <span style={{ flex: "none", width: 30, height: 36, borderRadius: 4, background: b.kind === "pdf" ? "#d4300f" : "#1d7a45", color: "#fff", fontSize: 8.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{b.kind === "pdf" ? "PDF" : "XLSX"}</span>
      <span style={{ flex: 1, minWidth: 0 }}><strong style={{ fontWeight: 600 }}>{b.name}</strong><br /><span style={{ color: "#6b6f7a" }}>{b.kind === "pdf" ? "Its pages follow at the end of this report's PDF." : "Shared with this report on the client portal."}</span></span>
    </div>
  );
  if (b.type === "image") {
    const src = safeImage(b.src) || (b.path ? safeImage(c?.media?.[b.path]) : "");
    return (
      <figure style={{ margin: "10px 0" }}>
        {src ? <img src={src} alt={b.alt} style={{ display: "block", maxWidth: "100%", height: "auto", margin: "0 auto" }} /> : <p style={{ ...T.p, color: "#7a8591" }}>{b.path && c && !c.media?.[b.path] ? "Loading the picture…" : "This image can't be shown."}</p>}
        {edit ? <input aria-label="Caption" value={b.caption || ""} placeholder="Add a caption (optional)" onChange={(e) => edit.change({ ...b, caption: e.target.value })} style={{ width: "100%", boxSizing: "border-box", marginTop: 6, fontSize: 10.7, color: "#59606d", border: "1px dashed #cbd5e1", padding: 4, textAlign: "center" }} />
          : b.caption ? <figcaption style={{ ...T.p, color: "#59606d", textAlign: "center" }}>{b.caption}</figcaption> : null}
      </figure>
    );
  }
  const tagOf = (cx: Ctx, p?: PeriodKind) => periodCols(p || cx.kind, cx.anchor, cx.endMonth, "none")[0]?.label;
  // the modern look titles a component in plain 15px type rather than a small grey caption
  const cap: React.CSSProperties = modern(c) ? { margin: "14px 0 8px", fontSize: 14, fontWeight: 400, color: M.text } : T.cap;
  const title = (t: string, suffix?: string) => (edit
    ? <input aria-label="Block title" value={t} onChange={(e) => edit.change({ ...b, title: e.target.value } as Block)} style={{ ...cap, width: "100%", boxSizing: "border-box", border: 0, background: "transparent" }} />
    : <div style={cap}>{t}{suffix && <span style={{ color: "#a5a8b0" }}> ({suffix})</span>}</div>);
  if (!c) return null;
  // "hide when empty": in the finished report a part with nothing to show is left out rather than shown with a placeholder
  if (!edit && "hideEmpty" in b && b.hideEmpty) {
    const cx = b.type === "key" ? withP(c, b.period) : c;
    if (b.type === "key" && keyData(cx.d, b.measure, cx.kind, cx.anchor, cx.endMonth, "none").value === undefined) return null;
    if (b.type === "aged" && !c.aged) return null;
    if (b.type === "cashflow" && !cashFlow(c.d, c.kind, c.anchor, c.endMonth)) return null;
  }
  const hidden = b.type === "observation" && observationHidden(b, c);
  if (hidden && !edit) return null;
  return (
    <div style={{ margin: "6px 0", pageBreakInside: "avoid", breakInside: "avoid", opacity: hidden ? 0.45 : 1 }} title={hidden ? "Hidden in the published report by its extra condition" : undefined}>
      {b.type !== "observation" && b.type !== "key" && title(b.title, b.type === "top" ? tagOf(c, b.period) : undefined)}
      {b.type === "key" ? <KeyView b={b} c={c} tone={tone} label={edit ? <input aria-label="Block title" value={b.title} onChange={(e) => edit.change({ ...b, title: e.target.value })} style={{ font: "inherit", textTransform: "inherit", color: "inherit", letterSpacing: "inherit", border: 0, background: "transparent", width: "70%" }} /> : undefined} />
        : b.type === "observation" ? <ObservationView b={b} c={c} /> : b.type === "top" ? <TopView b={b} c={c} />
        : b.type === "aged" ? (c.aged ? (modern(c) ? <AgedModern data={c.aged} kind={b.which} /> : <AgedView data={c.aged} kind={b.which} limit={15} />) : <p style={{ ...T.p, color: "#7a8591" }}>The unpaid invoices and bills haven't been read from Xero yet (Reporting › Receivables).</p>)
        : b.type === "chart" ? <ChartView b={b} c={c} /> : b.type === "table" ? <TableView b={b} c={c} />
        : b.type === "kpis" ? (b.view === "scorecard" ? <KpiScorecard c={c} /> : b.view === "wheel" ? <KpiWheel c={c} /> : <KpiView c={c} />)
        : b.type === "movements" ? <MovementsView b={b} c={c} onNotes={edit ? (notes) => edit.change({ ...b, notes }) : undefined} />
        : b.type === "mix" ? <MixView b={b} c={c} /> : b.type === "revexp" ? <RevExpView b={b} c={c} /> : b.type === "kpitrend" ? <KpiTrendView b={b} c={c} />
        : b.view === "waterfall" ? <CashWaterfall c={c} /> : <CashFlowView c={c} />}
    </div>
  );
}

// the report's look (the print rules in publishedHtml are written "html body …" so they win over these): a cover page, then one page per section, in a restrained navy / red / amber palette
const REPORT_CSS = `@import url('https://fonts.googleapis.com/css2?family=Figtree:wght@300;400;500;600;700;800&family=Inter:wght@300;400;500;600;700&display=swap');
.rp.rp-modern{font-family:Inter,"Segoe UI",system-ui,-apple-system,Arial,sans-serif;font-feature-settings:"tnum" 1;color:#1a1a1a}
.rp-modern .rp-band{background:#0e2044}.rp-modern .rp-logo{letter-spacing:-.03em}.rp-modern .rp-title{font-weight:400}
.rp{font-family:Figtree,"Avenir Next","Segoe UI",system-ui,-apple-system,Arial,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.rp *{box-sizing:border-box}
.rp{container-type:inline-size;--ph:141.42cqw}
.rp-cover{position:relative;container-type:inline-size;aspect-ratio:210/297;background:#fff;overflow:hidden;page:cover;box-shadow:0 1px 3px rgba(0,0,0,.12),0 6px 20px rgba(0,0,0,.08)}
.rp-cover.L{aspect-ratio:297/210}
.rp-cover-body{position:absolute;left:17%;right:17%;top:24%}
.rp-cover.L .rp-cover-body{top:14%}
.rp-logo-img{display:block;max-height:10cqw;max-width:55%;object-fit:contain;margin-bottom:9cqw}.rp-cover.L .rp-logo-img{max-height:7cqw;margin-bottom:4cqw}.rp-logo-gap{height:5cqw;margin-bottom:9cqw}
.rp-logo{font-size:5.2cqw;font-weight:800;letter-spacing:-.045em;line-height:1;color:#111;margin-bottom:9cqw}
.rp-cover.L .rp-logo{font-size:3.8cqw;margin-bottom:4cqw}
.rp-rule{border:0;border-top:1px solid #333;margin:0}
.rp-prep{display:flex;align-items:center;gap:2cqw;margin-top:4cqw;font-size:1.6cqw;color:#59606d}.rp-prep img{max-height:5cqw;max-width:18cqw;object-fit:contain}
.rp-title{font-size:3cqw;font-weight:500;margin:0;padding:2.6cqw 0;letter-spacing:-.01em}
.rp-sub{font-size:2.35cqw;font-weight:300;line-height:1.5;margin-top:2.6cqw}
.rp-band{position:absolute;left:0;right:0;bottom:0;height:33%;background:#141b2f}
.rp-cover.L .rp-band{height:28%}
.rp-band svg{width:100%;height:100%;display:block}
.rp-in{padding:0 9%}
.rp-sec.L .rp-in{padding:0 4.04%}
.rp-sec{position:relative;padding:40px 0 40px;background:#fff;aspect-ratio:210/297;box-shadow:0 1px 3px rgba(0,0,0,.12),0 6px 20px rgba(0,0,0,.08);background-image:repeating-linear-gradient(to bottom,transparent 0,transparent calc(var(--ph) - 2px),#b9c9e0 calc(var(--ph) - 2px),#b9c9e0 var(--ph))}
.rp-sec.L{aspect-ratio:297/210;page:pl}.rp-sec.P{page:pp}
.rp-mix .rp-sec.P,.rp-mix .rp-cover.P{width:70.71%;margin-left:auto;margin-right:auto}
.rp{counter-reset:pg 1}.rp-sec{counter-increment:pg}
.rp-sec::after{content:"Page " counter(pg);position:absolute;right:4%;top:calc(var(--ph) - 24px);font-size:10px;color:#9aa4b2}
.rp-break{display:flex;align-items:center;gap:12px;height:44px;color:#8a95a1;font-size:11px;letter-spacing:.08em;text-transform:uppercase}
.rp-break::before,.rp-break::after{content:"";flex:1;border-top:1px dashed #aab4c2}
.rp-grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));column-gap:3%;align-items:start}
.rp-outline .rp-grid,.rp-shade .rp-grid{row-gap:12px}
.rp-outline .rb-block:not(.k-page):not(.k-line){border:1px solid #e1e4e8;border-radius:6px;padding:2px 12px 10px}
.rp-shade .rb-block:not(.k-page):not(.k-line){background:#f6f7f9;border-radius:6px;padding:2px 12px 10px}
.rp-foot{font-size:8.4px;color:#8a8d94;border-top:1px solid #dcdde1;padding-top:10px;margin:30px 0 20px}`;

const NET = (() => {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pts = Array.from({ length: 64 }, () => [rnd() * 1000, 30 + rnd() * 260] as [number, number]);
  const edges: [number, number][] = [];
  pts.forEach((p, i) => {
    pts.map((q, j) => ({ j, d: (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 })).filter((x) => x.j !== i).sort((x, y) => x.d - y.d).slice(0, 3).forEach((x) => edges.push([i, x.j]));
  });
  for (let k = 0; k < 26; k++) edges.push([Math.floor(rnd() * pts.length), Math.floor(rnd() * pts.length)]);
  return { pts, edges };
})();
function Network() {
  return (
    <svg viewBox="0 0 1000 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {NET.edges.map(([i, j], k) => <line key={k} x1={NET.pts[i][0]} y1={NET.pts[i][1]} x2={NET.pts[j][0]} y2={NET.pts[j][1]} stroke="#3a4157" strokeWidth={1.2} />)}
      {NET.pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 4.6 : 3.2} fill="#3a4157" />)}
    </svg>
  );
}

export type BlockProps = { className?: string; onDragOver?: React.DragEventHandler<HTMLDivElement>; onDrop?: React.DragEventHandler<HTMLDivElement> };
export function ReportView({ doc, c, clientName, edit, sectionTools, blockTools, addButtons, selectedId, onSelect, blockProps }: {
  doc: ReportDoc; c?: Ctx; clientName: string; edit?: (s: Section, b: Block) => Edit; selectedId?: string; onSelect?: (b: Block, how: "click" | "double", e: React.MouseEvent) => void; blockProps?: (s: Section, b: Block, i: number) => BlockProps;
  sectionTools?: (s: Section, i: number) => ReactNode; blockTools?: (s: Section, b: Block, i: number) => ReactNode; addButtons?: (s: Section) => ReactNode;
}) {
  const words = periodWords(doc.kind, c?.anchor || doc.anchor);
  const baseC = c && { ...c, palette: doc.palette ?? c.palette, look: doc.look, client: clientName, terms: doc.terms };
  // the cover: the client's name in words (or a logo, or nothing) at the top, and the band at the foot in a colour or a picture
  const cov = doc.cover || {};
  const clientLogo = cov.logo === "client" && cov.clientLogo ? safeImage(c?.media?.[cov.clientLogo]) : "";
  const practiceLogo = cov.logo === "practice" && c?.brand?.logo ? c.brand.logo : "";
  const bandImage = cov.bandImage ? safeImage(c?.media?.[cov.bandImage]) : "";
  const mo = doc.look === "modern";
  // a report with both kinds of page is drawn as wide as its landscape pages, the portrait ones narrower and centred
  const lands = doc.sections.map((s) => sectionOrientation(doc, s) === "landscape");
  const coverL = doc.orientation === "landscape";
  const mixed = [coverL, ...lands].some(Boolean) && [coverL, ...lands].some((x) => !x); // the cover counts: a landscape cover with portrait pages is mixed too
  return (
    <div className={`rp${mixed ? " rp-mix" : ""}${mo ? " rp-modern" : ""}`}>
      <style>{REPORT_CSS}</style>
      <div className={`rp-cover ${coverL ? "L" : "P"}`}>
        <div className="rp-cover-body">
          {cov.logo === "none" ? <div className="rp-logo-gap" /> : clientLogo || practiceLogo ? <img className="rp-logo-img" src={clientLogo || practiceLogo} alt={clientLogo ? clientName : c?.brand?.name || ""} /> : <div className="rp-logo">{clientName}</div>}
          <hr className="rp-rule" />
          <h1 className="rp-title">{doc.name}</h1>
          <hr className="rp-rule" />
          <div className="rp-sub">{clientName}<br />{words}</div>
          {c?.brand && (c.brand.name || c.brand.logo) && <div className="rp-prep">{c.brand.logo && <img src={c.brand.logo} alt="" />}{c.brand.name && <span>Prepared by {c.brand.name}</span>}</div>}
        </div>
        <div className="rp-band" style={{ ...(cov.band && /^#[0-9a-f]{6}$/i.test(cov.band) ? { background: cov.band } : {}), ...(bandImage ? { backgroundImage: `url("${bandImage}")`, backgroundSize: "cover", backgroundPosition: "center" } : {}) }}>{!bandImage && <Network />}</div>
      </div>
      {doc.sections.map((s, si) => {
        let ki = 0;
        const land = lands[si], c = baseC && { ...baseC, land };
        const items = s.blocks.map((b, bi) => {
          const bp = blockProps?.(s, b, bi), tone = b.type === "key" ? ki++ : undefined;
          return (
            <div key={b.id} data-bid={b.id} className={`rb-block k-${b.type}${selectedId === b.id ? " sel" : ""}${onSelect ? " pick" : ""}${bp?.className ? ` ${bp.className}` : ""}`} style={{ gridColumn: b.row ? `1 / span ${spanOf(b)}` : `span ${spanOf(b)}` }}
              onDragOver={bp?.onDragOver} onDrop={bp?.onDrop}
              onClick={onSelect ? (e) => { if (!(e.target as HTMLElement).closest("input,textarea,button,select,a,label,[contenteditable],.rt-edit")) onSelect(b, "click", e); } : undefined}
              onDoubleClick={onSelect ? (e) => { if (!(e.target as HTMLElement).closest("input,textarea,button,select,a,label,[contenteditable],.rt-edit")) onSelect(b, "double", e); } : undefined}>
              {blockTools?.(s, b, bi)}
              <BlockView b={b} c={c} edit={edit?.(s, b)} tone={tone} />
            </div>
          );
        });
        return (
          <Fragment key={s.id}>
            <div className="rp-break" aria-hidden="true"><span>Page break</span></div>
            <section className={`rp-sec rb-section ${land ? "L" : "P"}${s.outline ? " rp-outline" : ""}${s.shade ? " rp-shade" : ""}`} style={{ "--ph": land ? "70.71cqw" : mixed ? "100cqw" : "141.42cqw" } as React.CSSProperties}>
              <div className="rp-in">
                {sectionTools ? sectionTools(s, si) : <h2 style={doc.look === "management" ? { ...T.h2, color: NAVY, fontWeight: 600, fontSize: 21, borderBottom: `2px solid ${NAVY}` } : mo ? { ...T.h2, fontWeight: 400, fontSize: 22, color: M.text, borderBottom: "1px solid #e6e6e6" } : T.h2}>{s.title}{doc.look === "management" && words && <span style={{ fontWeight: 400, color: "#6b6f7a", fontSize: 15 }}> · {words}</span>}</h2>}
                <div className="rp-grid">{items}</div>
                {addButtons?.(s)}
                {doc.disclaimer && si === doc.sections.length - 1 && <p className="rp-foot">{doc.disclaimerText}</p>}
              </div>
            </section>
          </Fragment>
        );
      })}
    </div>
  );
}

/** The whole published page: the report, drawn with the figures as they are now, with its own print settings. */
export function publishedHtml(doc: ReportDoc, c: Ctx, clientName: string): string {
  const body = renderToStaticMarkup(<ReportView doc={doc} c={c} clientName={clientName} />);
  const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch] as string));
  const land = doc.orientation === "landscape";
  const wide = land || doc.sections.some((s) => s.orientation === "landscape");
  const css = (t: string) => t.replace(/[\\"]/g, "\\$&").replace(/[<>\n\r]/g, " ");
  const foot = `@bottom-right{content:"Page " counter(page);font:9px Figtree,Arial,sans-serif;color:#9aa4b2;padding-right:12mm}@bottom-left{content:"${css(clientName)} · ${css(doc.name)}";font:9px Figtree,Arial,sans-serif;color:#9aa4b2;padding-left:12mm}`;
  const pages = `@page{size:A4 ${doc.orientation};margin:${land ? "12mm 0 14mm" : "19mm 0"};${foot}}@page pl{size:A4 landscape;margin:12mm 0 14mm;${foot}}@page pp{size:A4 portrait;margin:19mm 0;${foot}}@page cover{size:A4 ${doc.orientation};margin:0;@bottom-right{content:none}@bottom-left{content:none}}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(doc.name)} – ${esc(clientName)}</title>
<style>${pages}body{margin:0;background:#e9ecef}main{max-width:${wide ? 1123 : 794}px;margin:0 auto;padding-bottom:40px}.noprint{max-width:${wide ? 1123 : 794}px;margin:12px auto;text-align:right;font-family:system-ui,sans-serif}button{font:inherit;padding:6px 14px}@media print{body{background:#fff}main{max-width:none}.noprint{display:none}html body .rp .rp-cover{aspect-ratio:auto;width:100%!important;margin:0!important;height:${land ? 209 : 296}mm;box-shadow:none}html body .rp .rp-sec{break-before:page;padding:0;border:0;aspect-ratio:auto;width:100%!important;margin:0!important;box-shadow:none;background:none}html body .rp .rp-sec::after,html body .rp .rp-break{display:none}html body .rp .rp-sec.L .rp-in{padding:0 12mm}html body .rp .rp-sec.P .rp-in{padding:0 19mm}.rb-block,.rp-keys{break-inside:avoid}}</style></head>
<body><div class="noprint"><button onclick="window.print()">Print or save as PDF</button></div><main>${body}</main></body></html>`;
}

/** A report page shown inside the planner with a Print button of ours: the page's own button can't run here (the site's security
 *  policy blocks scripts that aren't the planner's own), and a blob window would inherit that. Print offers "Save as PDF". */
function PrintViewer({ name, url, onClose }: { name: string; url: string; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <div role="dialog" aria-modal="true" aria-label={name} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", flexDirection: "column", zIndex: 50, padding: 16, gap: 8 }}>
      <div className="row-wrap" style={{ gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
        <strong style={{ color: "#fff", marginRight: "auto" }}>{name}</strong>
        <button type="button" className="btn primary" onClick={() => { frame.current?.contentWindow?.focus(); frame.current?.contentWindow?.print(); }}>Print or save as PDF</button>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
      <iframe ref={frame} title={name} src={url} style={{ flex: 1, width: "100%", border: 0, background: "#fff", borderRadius: 6 }} />
    </div>
  );
}
const hideButton = (html: string) => html.replace('<div class="noprint">', '<div class="noprint" style="display:none">');

// ------------------------------------------------------------------ the list and the editor

export function ReportsScreen({ clientKey, clientName, yearEnd, tenant, id }: Props) {
  const { data: app, saveSetting, remove, store } = useData();
  const r = useReportData(clientKey, tenant);
  const ag = useAgedData(clientKey, tenant);
  const tried = useRef("");
  useEffect(() => {
    if (r.checked && !r.data && !r.busy && !r.error && tried.current !== clientKey) { tried.current = clientKey; void r.refresh(); }
  }, [r.checked, r.data, r.busy, r.error, clientKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each report is saved as a setting of its own (a setting holds about 60,000 characters, which a few full reports would use up).
  // Reports saved the old way, all together under reports.<client>, are moved across the first time anything is saved.
  const legacyKey = `reports.${clientKey}`, prefix = `report.${clientKey}.`;
  // reports made before the modern look are shown in it, and saved that way the next time they change
  const own = app.settings.filter((s) => String(s.Key).startsWith(prefix)).map((s) => readSetting<ReportDoc>(app.settings, String(s.Key))).filter((x): x is ReportDoc => !!x && !!x.id).map(upgradeLook);
  const old = (readSetting<ReportDoc[]>(app.settings, legacyKey) || []).filter((x) => !own.some((o) => o.id === x.id)).map(upgradeLook);
  const list = [...own, ...old];
  const listRef = useRef(list); listRef.current = list;
  const save = async (next: ReportDoc[]) => {
    const now = listRef.current;
    for (const d of next) {
      const have = own.find((o) => o.id === d.id);
      if (!have || JSON.stringify(have) !== JSON.stringify(d)) await saveSetting(prefix + d.id, d);
    }
    for (const gone of now.filter((x) => !next.some((n) => n.id === x.id))) {
      const row = app.settings.find((s) => s.Key === prefix + gone.id);
      if (row) await remove("Settings", row);
      if (gone.file) { try { await store.graph.delete(gone.file); } catch { /* the published copy was already gone */ } }
    }
    if (readSetting<ReportDoc[]>(app.settings, legacyKey)?.length) await saveSetting(legacyKey, []);
  };
  // Templates are kept for the whole practice, one setting each.
  const tprefix = "report.template.";
  const tpls = app.settings.filter((s) => String(s.Key).startsWith(tprefix)).map((s) => readSetting<ReportDoc>(app.settings, String(s.Key))).filter((x): x is ReportDoc => !!x && !!x.id).map(upgradeLook);
  const tplsRef = useRef(tpls); tplsRef.current = tpls;
  const saveTpls = async (next: ReportDoc[]) => {
    for (const t of next) {
      const have = tplsRef.current.find((o) => o.id === t.id);
      if (!have || JSON.stringify(have) !== JSON.stringify(t)) await saveSetting(tprefix + t.id, t);
    }
    for (const gone of tplsRef.current.filter((x) => !next.some((n) => n.id === x.id))) {
      const row = app.settings.find((s) => s.Key === tprefix + gone.id);
      if (row) await remove("Settings", row);
    }
  };
  const kpi = readSetting<KpiSettings>(app.settings, `reporting.kpi.${clientKey}`) || {};
  const endMonth = endMonthOf(yearEnd);
  const d = r.data;
  const doc = id ? list.find((x) => x.id === id) || tpls.find((x) => x.id === id) : undefined;

  if (id && !doc) return <div className="alert amber"><strong>That report isn't there</strong><span><a href={href("reporting", clientKey, "reports")}>Back to the reports</a></span></div>;
  if (doc) return <Editor key={doc.id} doc={doc} d={d} busy={r.busy} clientKey={clientKey} clientName={clientName} endMonth={endMonth} kpi={kpi} aged={ag.data} listRef={doc.template ? tplsRef : listRef} save={doc.template ? saveTpls : save} store={store} refresh={r.refresh} />;
  return <List list={list} tpls={tpls} saveTpls={saveTpls} d={d} busy={r.busy} error={r.error} clientKey={clientKey} clientName={clientName} endMonth={endMonth} kpi={kpi} save={save} store={store} refresh={r.refresh} />;
}

/** The headings the built-in templates are listed under, in the order they first appear. */
const TPL_GROUPS = [...new Set(TEMPLATES.map((t) => t.group || "Templates"))];

type Common = { d?: ReportData; busy: string; clientKey: string; clientName: string; endMonth: number; kpi: KpiSettings; save: (l: ReportDoc[]) => Promise<void>; store: ReturnType<typeof useData>["store"]; refresh: () => Promise<void> };

function TemplateRows({ tpls, saveTpls, use, go }: { tpls: ReportDoc[]; saveTpls: (l: ReportDoc[]) => Promise<void>; use: (v: string) => void; go: (id: string) => void }) {
  const [confirm, setConfirm] = useState("");
  const now = () => new Date().toISOString();
  const change = (t: ReportDoc, o: Orientation) => saveTpls(tpls.map((x) => (x.id === t.id ? { ...x, orientation: o, updatedAt: now() } : x)));
  return (
    <>
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>A template is a layout to start reports from. Your own can be edited, duplicated and changed between portrait and landscape; a built-in one is customised into a copy of your own first.</p>
      {TPL_GROUPS.map((g) => (
        <Fragment key={g}>
          <h4 style={{ margin: "8px 0 0", fontSize: 13, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em" }}>{g}</h4>
          {TEMPLATES.filter((t) => t.group === g).map((t) => (
        <div key={t.name} className="card pad row-wrap" style={{ gap: 12, alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ flex: "1 1 260px", minWidth: 0 }}><strong>{t.name}</strong> <span className="muted" style={{ fontSize: 12 }}>· built in · {t.sections().length} {t.sections().length === 1 ? "page" : "pages"} · {t.kind === "month" ? "monthly" : t.kind === "quarter" ? "quarterly" : "yearly"} · {t.orientation}</span><div className="muted" style={{ fontSize: 12 }}>{t.note}</div></div>
          <div className="row-wrap" style={{ gap: 8 }}>
            <button type="button" className="btn small primary" onClick={() => use(`b:${t.name}`)}>Use</button>
            <button type="button" className="btn small" onClick={() => { const c = customise(t, now()); void saveTpls([...tpls, c]).then(() => go(c.id)); }}>Customise</button>
          </div>
        </div>
          ))}
        </Fragment>
      ))}
      {tpls.length > 0 && <h4 style={{ margin: "8px 0 0", fontSize: 13, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em" }}>Your practice's own</h4>}
      {tpls.map((t) => (
        <div key={t.id} className="card pad row-wrap" style={{ gap: 12, alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ flex: "1 1 260px", minWidth: 0 }}><strong>{t.name}</strong> <span className="muted" style={{ fontSize: 12 }}>· {t.sections.length} {t.sections.length === 1 ? "page" : "pages"}</span>{t.note && <div className="muted" style={{ fontSize: 12 }}>{t.note}</div>}</div>
          <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
            <Seg value={t.orientation} set={(o) => void change(t, o)} opts={[["portrait", "Portrait"], ["landscape", "Landscape"]]} label={`Orientation of ${t.name}`} />
            <button type="button" className="btn small primary" onClick={() => use(`c:${t.id}`)}>Use</button>
            <button type="button" className="btn small" onClick={() => go(t.id)}>Edit</button>
            <button type="button" className="btn small" onClick={() => void saveTpls([...tpls, copyTemplate(t, now())])}>Duplicate</button>
            {confirm === t.id
              ? <><button type="button" className="btn small danger" onClick={() => { setConfirm(""); void saveTpls(tpls.filter((x) => x.id !== t.id)); }}>Delete it</button><button type="button" className="btn small" onClick={() => setConfirm("")}>Keep</button></>
              : <button type="button" className="btn small" onClick={() => setConfirm(t.id)}>Delete</button>}
          </div>
        </div>
      ))}
    </>
  );
}

function List({ list, tpls, saveTpls, d, busy, error, clientKey, clientName, save, store }: Common & { list: ReportDoc[]; tpls: ReportDoc[]; saveTpls: (l: ReportDoc[]) => Promise<void>; error?: string }) {
  const [tab, setTab] = useState<"draft" | "published" | "templates">("draft");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState(""), [kind, setKind] = useState<PeriodKind>("month"), [anchor, setAnchor] = useState(""), [orient, setOrient] = useState<Orientation>("portrait");
  const [confirm, setConfirm] = useState(""), [note, setNote] = useState("");
  const [tpl, setTpl] = useState("");
  // `tpl` is "b:<name>" for a built-in template and "c:<id>" for one the practice has saved
  const builtIn = tpl.startsWith("b:") ? TEMPLATES.find((t) => t.name === tpl.slice(2)) : undefined;
  const saved = tpl.startsWith("c:") ? tpls.find((t) => t.id === tpl.slice(2)) : undefined;
  const template = builtIn || saved;
  const tplName = builtIn?.name || saved?.name || "", tplNote = builtIn?.note || saved?.note || "";
  const pickTpl = (v: string) => {
    setTpl(v);
    const t = v.startsWith("b:") ? TEMPLATES.find((x) => x.name === v.slice(2)) : tpls.find((x) => x.id === v.slice(2));
    if (t) { setKind(t.kind); setOrient(t.orientation); }
  };
  const months = d?.months || [];
  const at = anchor && months.includes(anchor) ? anchor : months[months.length - 1] || "";
  const shown = list.filter((x) => x.status === tab).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  const create = async () => {
    const now = new Date().toISOString();
    const doc = builtIn ? { ...fromTemplate(builtIn, name.trim(), at, now), orientation: orient } : saved ? fromSaved(saved, name.trim(), at, orient, now) : newReport(name, kind, at, orient, now);
    await save([...list, doc]);
    window.location.hash = href("reporting", clientKey, "reports", doc.id);
  };
  // The published page is shown inside the planner, with a Print button of ours: the page's own button can't run here (the site's security
  // policy blocks scripts that aren't the planner's own), and a blob window would inherit that.
  const [viewing, setViewing] = useState<{ name: string; url: string } | undefined>();
  const close = () => { if (viewing) URL.revokeObjectURL(viewing.url); setViewing(undefined); };
  const open = async (x: ReportDoc) => {
    try {
      const bytes = await store.graph.download(fileOf(clientKey, x.id));
      const html = hideButton(new TextDecoder().decode(bytes));
      setViewing({ name: x.name, url: URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" })) });
    } catch { setNote("The published copy couldn't be opened from OneDrive."); }
  };
  // A published report as a PDF file: to download, or to put on the client's portal.
  const portal = usePortal();
  const [pdf, setPdf] = useState<{ id: string; text: string } | undefined>();
  const [sharing, setSharing] = useState("");
  const makePdf = async (x: ReportDoc) => {
    const html = new TextDecoder().decode(await store.graph.download(fileOf(clientKey, x.id)));
    const bytes = await reportPdf(html, { clientName, name: x.name, step: (m) => setPdf({ id: x.id, text: m }) });
    return withAttachedPdfs(bytes, x, store.graph);
  };
  const downloadPdf = async (x: ReportDoc) => {
    setPdf({ id: x.id, text: "Making the PDF…" }); setNote("");
    try { saveBytes(await makePdf(x), pdfName(clientName, x.name)); } catch { setNote("The PDF couldn't be made. Open the report with View and use Print or save as PDF instead."); }
    setPdf(undefined);
  };
  // the report online in the portal too, where the client can comment on it; one email either way
  const [alsoOnline, setAlsoOnline] = useState(true);
  const [online, setOnline] = useState<StaffReport[]>([]);
  const [onlineOpen, setOnlineOpen] = useState("");
  const loadOnline = () => { if (portal.status?.configured) void portal.run((a) => a.reports(clientKey)).then(setOnline, () => undefined); };
  useEffect(loadOnline, [portal.status?.configured, clientKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const onlineOf = (x: ReportDoc) => online.find((o) => o.plannerId === x.id && o.status === "published");
  const share = async (x: ReportDoc, notify: boolean) => {
    setSharing(""); setPdf({ id: x.id, text: "Making the PDF…" }); setNote("");
    const web = alsoOnline;
    let told = -1;
    try {
      const bytes = await makePdf(x);
      if (bytes.length > 9.5 * 1024 * 1024) throw new Error("The PDF is too big for the portal (over 10 MB). Download it and send it another way.");
      setPdf({ id: x.id, text: "Sending to the portal…" });
      let t = ""; for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const cats = await portal.run((a) => a.documents(clientKey));
      const category = cats.categories.find((k) => /report|management|accounts/i.test(k)) || cats.categories.find((k) => /other/i.test(k)) || cats.categories[0] || "Other";
      await portal.run((a) => a.addDocument({ clientKey, title: x.name, category, fileName: pdfName(clientName, x.name), content: btoa(t), publish: true, notify: notify && !web, assignedTo: [], requiresApproval: false }));
      if (web) {
        setPdf({ id: x.id, text: "Publishing it online…" });
        const html = hideButton(new TextDecoder().decode(await store.graph.download(fileOf(clientKey, x.id))));
        told = (await portal.run((a) => a.publishReport({ clientKey, reportId: x.id, title: x.name, period: periodWords(x.kind, x.anchor || months[months.length - 1] || ""), html, sections: x.sections.map((s) => ({ id: s.id, title: s.title || "Untitled" })), notify }))).told;
        loadOnline();
      }
      // attached Excel files go beside it, without a second email
      for (const f of await attachedExcel(x, store.graph)) await portal.run((a) => a.addDocument({ clientKey, title: `${x.name}: ${f.name.replace(/\.[a-z]+$/i, "")}`, category, fileName: f.name, content: f.content, publish: true, notify: false, assignedTo: [], requiresApproval: false }));
      setNote(`“${x.name}” is on ${clientName}'s portal under ${category}${web ? ", and online where they can comment on it" : ""}${!notify ? "" : told === 0 ? ". Nobody was emailed: no one at the business has signed in to the portal yet" : told > 0 ? `. ${told === 1 ? "1 person has" : `${told} people have`} been emailed` : ". They have been emailed"}.`);
    } catch (e) { setNote(e instanceof Error && e.message ? e.message : "The report couldn't be put on the portal."); }
    setPdf(undefined);
  };
  return (
    <section className="stack" style={{ gap: 12, minWidth: 0 }} aria-label="Reports">
      <div className="row-wrap" style={{ gap: 10, alignItems: "center", justifyContent: "space-between" }}>
        <div className="row-wrap" style={{ gap: 10, alignItems: "center" }}><h2 className="sec-h">Reports</h2><span className="muted" style={{ fontSize: 13 }}>{clientName}</span></div>
        <button type="button" className="btn primary" disabled={!d} onClick={() => setCreating(true)}>Create report</button>
      </div>
      {error && <div className="alert red"><strong>Couldn't read the figures</strong><span>{error}</span></div>}
      {busy && <p className="muted" style={{ margin: 0, fontSize: 12 }} aria-live="polite">{busy}</p>}
      {note && <div className="alert amber"><span>{note}</span></div>}
      <Seg value={tab} set={setTab} opts={[["draft", `Drafts (${list.filter((x) => x.status === "draft").length})`], ["published", `Published (${list.filter((x) => x.status === "published").length})`], ["templates", `Templates (${TEMPLATES.length + tpls.length})`]]} label="Reports" />
      {tab === "templates" && <TemplateRows tpls={tpls} saveTpls={saveTpls} use={(v) => { pickTpl(v); setCreating(true); }} go={(id) => { window.location.hash = href("reporting", clientKey, "reports", id); }} />}
      {tab !== "templates" && !shown.length && <div className="card pad"><p style={{ margin: 0 }}>{tab === "draft" ? "No draft reports. Create one and build it from sections of text, charts and tables." : "Nothing published yet. Publish a draft to keep a finished copy you can open, print or save as a PDF."}</p></div>}
      {tab !== "templates" && shown.map((x) => (
        <div key={x.id} className="card pad row-wrap" style={{ gap: 12, alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <strong>{x.name}</strong>
            <div className="muted" style={{ fontSize: 12 }}>{periodWords(x.kind, x.anchor || months[months.length - 1] || "")} · {x.orientation} · {x.status === "published" ? `published ${when(x.publishedAt)}` : `edited ${when(x.updatedAt)}`}</div>
          </div>
          <div className="row-wrap" style={{ gap: 8 }}>
            {x.status === "draft"
              ? <a className="btn small" href={href("reporting", clientKey, "reports", x.id)}>Edit</a>
              : <button type="button" className="btn small" onClick={() => void open(x)}>View</button>}
            {x.status === "published" && <button type="button" className="btn small" disabled={!!pdf} onClick={() => void downloadPdf(x)}>{pdf?.id === x.id && sharing !== x.id ? pdf.text : "Download PDF"}</button>}
            {x.status === "published" && portal.status?.configured && (sharing === x.id
              ? <><button type="button" className="btn small primary" disabled={!!pdf} onClick={() => void share(x, true)}>Share and email the client</button><button type="button" className="btn small" disabled={!!pdf} onClick={() => void share(x, false)}>Share without an email</button><button type="button" className="btn small" onClick={() => setSharing("")}>Cancel</button><label className="row" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={alsoOnline} onChange={(e) => setAlsoOnline(e.target.checked)} />Also online, where they can comment</label></>
              : <button type="button" className="btn small" disabled={!!pdf} title="Put a PDF of this report in the client's portal documents" onClick={() => setSharing(x.id)}>Share on the portal</button>)}
            <button type="button" className="btn small" title="The same layout, one period on, with the commentary cleared" onClick={() => void save([...list, nextCopy(x, new Date().toISOString(), months[months.length - 1] || "")])}>Next period's copy</button>
            <button type="button" className="btn small" onClick={() => void save([...list, copyReport(x, new Date().toISOString())])}>{x.status === "published" ? "Make a draft copy" : "Duplicate"}</button>
            <button type="button" className="btn small" title="Keep this layout, with the commentary cleared, to start other reports from" onClick={() => void saveTpls([...tpls, asTemplate(x, new Date().toISOString())]).then(() => { setTab("templates"); setNote(`Saved “${x.name} template” under Templates.`); })}>Save as template</button>
            {onlineOf(x) && <button type="button" className={`btn small${onlineOf(x)!.unread ? " primary" : ""}`} aria-expanded={onlineOpen === x.id} onClick={() => setOnlineOpen(onlineOpen === x.id ? "" : x.id)}>Online · {onlineOf(x)!.comments ? `${onlineOf(x)!.comments} comment${onlineOf(x)!.comments === 1 ? "" : "s"}${onlineOf(x)!.unread ? " (new)" : ""}` : "no comments"}</button>}
            {confirm === x.id
              ? <><button type="button" className="btn small danger" onClick={() => { setConfirm(""); void save(list.filter((y) => y.id !== x.id)); }}>Delete it</button><button type="button" className="btn small" onClick={() => setConfirm("")}>Keep</button></>
              : <button type="button" className="btn small" onClick={() => setConfirm(x.id)}>Delete</button>}
          </div>
          {onlineOpen === x.id && onlineOf(x) && <div style={{ flexBasis: "100%" }}><OnlineComments id={onlineOf(x)!.id} clientName={clientName} onChange={loadOnline} /></div>}
        </div>
      ))}
      {viewing && <PrintViewer name={viewing.name} url={viewing.url} onClose={close} />}
      {creating && (
        <div role="dialog" aria-modal="true" aria-label="Create report" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", display: "grid", placeItems: "center", zIndex: 50 }}>
          <div className="card pad stack" style={{ gap: 12, width: 420, maxWidth: "92vw", background: "var(--card, #fff)" }}>
            <h3 style={{ margin: 0 }}>Create report</h3>
            <label className="stack" style={{ gap: 4, fontSize: 13 }}>Start from
              <select aria-label="Start from" value={tpl} onChange={(e) => pickTpl(e.target.value)}>
                <option value="">A blank report</option>
                {TPL_GROUPS.map((g) => <optgroup key={g} label={g}>{TEMPLATES.filter((t) => t.group === g).map((t) => <option key={t.name} value={`b:${t.name}`}>{t.name}</option>)}</optgroup>)}
                {tpls.length > 0 && <optgroup label="Your practice's own">{tpls.map((t) => <option key={t.id} value={`c:${t.id}`}>{t.name}</option>)}</optgroup>}
              </select>
              {template && tplNote && <span className="muted" style={{ fontSize: 12 }}>{tplNote.replace(/\.$/, "")}.</span>}
            </label>
            <input aria-label="Report name" autoFocus placeholder={template ? tplName : "Report name"} value={name} onChange={(e) => setName(e.target.value)} />
            <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
              <span className="muted" style={{ fontSize: 13 }}>Reporting period: for the</span>
              {template ? <strong style={{ fontSize: 13 }}>{kind}</strong> : <Seg value={kind} set={setKind} opts={[["month", "Month"], ["quarter", "Quarter"], ["year", "Year"]]} label="Period" />}
              <span className="muted" style={{ fontSize: 13 }}>of</span>
              <select aria-label="Month" value={at} onChange={(e) => setAnchor(e.target.value)}>{[...months].reverse().map((m) => <option key={m} value={m}>{monthLong(m)}</option>)}</select>
            </div>
            <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}><span className="muted" style={{ fontSize: 13 }}>Orientation</span><Seg value={orient} set={setOrient} opts={[["portrait", "Portrait"], ["landscape", "Landscape"]]} label="Orientation" /></div>
            <div className="row-wrap" style={{ gap: 8, justifyContent: "flex-end" }}><button type="button" className="btn" onClick={() => setCreating(false)}>Cancel</button><button type="button" className="btn primary" onClick={() => void create()}>Create</button></div>
          </div>
        </div>
      )}
    </section>
  );
}

type PanelId = "outline" | "text" | "charts" | "tables" | "media" | "layouts" | "settings";
const PANELS: [PanelId, string][] = [["outline", "Outline"], ["text", "Text"], ["charts", "Charts"], ["tables", "Tables & financials"], ["media", "Files & media"], ["layouts", "Layouts"], ["settings", "Report settings"]];

/** "just now", "2 minutes ago", "at 14:05" */
export function agoWords(at: number, now = Date.now()): string {
  if (!at) return "";
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? "a minute ago" : `${m} minutes ago`;
  return `at ${new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

/** An image file as PNG, JPEG or WebP data, made smaller (at most 1600 pixels across, then lower quality) until it fits what a report keeps. */
async function imageData(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const png = file.type === "image/png" || file.type === "image/svg+xml"; // an SVG is drawn as a picture (its scripts never run), kept as PNG
    for (const [max, q] of [[1600, 0.86], [1200, 0.8], [900, 0.72], [700, 0.62], [500, 0.55]] as [number, number][]) {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = cv.getContext("2d"); if (!g) break;
      if (!png) { g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); }
      g.drawImage(img, 0, 0, cv.width, cv.height);
      for (const out of png ? [cv.toDataURL("image/png"), cv.toDataURL("image/webp", q)] : [cv.toDataURL("image/jpeg", q)]) if (safeImage(out)) return out;
    }
    throw new Error("too big");
  } finally { URL.revokeObjectURL(url); }
}

type KebabItem = "sep" | { label: string; on: () => void; off?: boolean; toggle?: boolean };
/** A small ⋮ (or other icon) button that opens a menu below it. */
function Kebab({ label, items, icon }: { label: string; items: KebabItem[]; icon?: IconName }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <span ref={ref} className={`rb-kebab${open ? " open" : ""}`}>
      <button type="button" className="rb-ico" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={icon || "more"} size={14} /></button>
      {open && <span className="rb-menu" role="menu">
        {items.map((it, k) => it === "sep" ? <hr key={k} /> : (
          <button key={k} type="button" role={it.toggle === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={it.toggle} disabled={it.off} onClick={() => { setOpen(false); it.on(); }}>
            <span>{it.label}</span>{it.toggle !== undefined && <i className={`rb-switch${it.toggle ? " on" : ""}`} aria-hidden="true" />}
          </button>
        ))}
      </span>}
    </span>
  );
}

/** Press "/" in the editor: search every component and layout by name, and add the one picked to the chosen section. */
function Finder({ close, add, target, media }: { close: () => void; add: (b: Block[]) => void; target: string; media: () => void }) {
  const [q, setQ] = useState(""), [at, setAt] = useState(0);
  type Hit = { group: string; name: string; note: string; make?: () => Block[] };
  const all: Hit[] = [
    ...TEXT_BLOCKS.map((p) => ({ group: "Text", name: p.name, note: p.note, make: () => [p.make()] })),
    ...CHART_BLOCKS.map((p) => ({ group: "Charts", name: p.name, note: p.note, make: () => [p.make()] })),
    ...TABLE_BLOCKS.map((p) => ({ group: "Tables & financials", name: p.name, note: p.note, make: () => [p.make()] })),
    { group: "Files & media", name: "Image", note: "A logo, photo or picture of a document" },
    ...LAYOUTS.map((l) => ({ group: "Layouts", name: l.name, note: l.note, make: l.make })),
  ];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = all.filter((h) => words.every((w) => `${h.name} ${h.note} ${h.group}`.toLowerCase().includes(w))).slice(0, 40);
  const pick = (h?: Hit) => { if (!h) return; if (h.make) add(h.make()); else media(); };
  return (
    <div className="rb-finder-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="rb-finder" role="dialog" aria-modal="true" aria-label="Search the components">
        <input autoFocus aria-label="Search the components" placeholder={`Search components to add to “${target}”`} value={q}
          onChange={(e) => { setQ(e.target.value); setAt(0); }}
          onKeyDown={(e) => { if (e.key === "Escape") close(); else if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(hits.length - 1, at + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(0, at - 1)); } else if (e.key === "Enter") { e.preventDefault(); pick(hits[at]); } }} />
        <div className="rb-finder-list" role="listbox" aria-label="Components">
          {hits.map((h, k) => <button key={h.group + h.name} type="button" role="option" aria-selected={k === at} className={k === at ? "on" : ""} onMouseEnter={() => setAt(k)} onClick={() => pick(h)}><strong>{h.name}</strong><span>{h.group} · {h.note}</span></button>)}
          {!hits.length && <p className="muted" style={{ margin: 8 }}>Nothing matches “{q}”.</p>}
        </div>
      </div>
    </div>
  );
}

export function Editor({ doc: initial, d, busy, clientKey, clientName, endMonth, kpi, aged, listRef, save, store, refresh }: Common & { doc: ReportDoc; aged?: AgedData; listRef: { current: ReportDoc[] } }) {
  const [doc, setDoc] = useState<ReportDoc>(initial);
  const [panel, setPanel] = useState<PanelId>("outline");
  const [target, setTarget] = useState(initial.sections[initial.sections.length - 1]?.id || "");
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const [publishing, setPublishing] = useState(""), [problem, setProblem] = useState("");
  const [editId, setEditId] = useState("");
  const [draft, setDraft] = useState<Block | undefined>();
  const [over, setOver] = useState<{ id: string; after: boolean; horiz: boolean } | undefined>();
  const [dragging, setDragging] = useState(false);
  const dragId = useRef("");
  const [picked, setPicked] = useState<string[]>([]);
  const [finding, setFinding] = useState(false);
  // the side panel can be closed with its ×, leaving the icons, so the page gets the room; it stays as it was left next time
  const [panelOpen, setPanelOpenState] = useState(() => { try { return localStorage.getItem("pp.rb.panel") !== "closed"; } catch { return true; } });
  const setPanelOpen = (v: boolean) => { setPanelOpenState(v); try { localStorage.setItem("pp.rb.panel", v ? "open" : "closed"); } catch { /* private window */ } };
  const [previewing, setPreviewing] = useState(false);
  /** a component being dragged in from the side panel: what it makes when dropped */
  const newDrag = useRef<(() => Block[]) | null>(null);
  const secDrag = useRef("");
  const [overSec, setOverSec] = useState<{ id: string; after: boolean } | undefined>();
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | undefined>();
  const dirty = useRef(false), docRef = useRef(doc); docRef.current = doc;
  const [savedAt, setSavedAt] = useState(0), [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 20000); return () => clearInterval(t); }, []);
  const persist = async (x: ReportDoc) => { dirty.current = false; setState("saving"); try { await save(listRef.current.map((y) => (y.id === x.id ? x : y))); setState("saved"); setSavedAt(Date.now()); } catch { setState(""); setProblem("The change couldn't be saved. Try again."); } };
  // undo and redo: a change is one step, and changes made within a moment of each other (typing, dragging an edge) count as one
  const past = useRef<ReportDoc[]>([]), future = useRef<ReportDoc[]>([]), lastStep = useRef(0);
  const [, setSteps] = useState(0);
  const update = (fn: (x: ReportDoc) => ReportDoc) => {
    const now = Date.now();
    if (now - lastStep.current > 800) { past.current = [...past.current.slice(-49), docRef.current]; future.current = []; setSteps((n) => n + 1); }
    lastStep.current = now;
    dirty.current = true; setState(""); setDoc((x) => ({ ...fn(x), updatedAt: new Date().toISOString() }));
  };
  const travel = (back: boolean) => {
    const from = back ? past : future, to = back ? future : past;
    const prev = from.current[from.current.length - 1]; if (!prev) return;
    from.current = from.current.slice(0, -1); to.current = [...to.current, docRef.current]; lastStep.current = 0;
    setEditId(""); dirty.current = true; setState(""); setDoc({ ...prev, updatedAt: new Date().toISOString() }); setSteps((n) => n + 1);
  };
  useEffect(() => { if (!dirty.current) return; const t = setTimeout(() => void persist(doc), 900); return () => clearTimeout(t); }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (dirty.current) void persist(docRef.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = !!(e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable]");
      if (typing) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); travel(!e.shiftKey); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") { e.preventDefault(); travel(false); }
      else if (e.key === "/" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setFinding(true); }
      else if (e.key === "Escape") { setPicked([]); setPreviewing(false); }
    };
    // a picture pasted anywhere in the editor is added to the chosen section
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/"));
      if (f && !previewing) { e.preventDefault(); void addImage(f); }
    };
    // caught before the app's own shortcuts (where "/" is the app-wide search), which leave a key that has been handled alone
    window.addEventListener("keydown", onKey, true); window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKey, true); window.removeEventListener("paste", onPaste); };
  });

  const months = d?.months || [];
  const anchor = anchorFor(doc, months);
  const { data: app } = useData();
  const brand = useMemo(() => { const b = brandOf(readBranding(app.settings)); return b ? { name: b.tradingName || b.practiceName, logo: b.logo } : undefined; }, [app.settings]);
  const brandColours = useMemo(() => { const b = brandOf(readBranding(app.settings)); return b ? [b.primary, b.secondary] : []; }, [app.settings]);
  // pictures kept on OneDrive, read back once each
  const [media, setMedia] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const paths = imagePaths(doc).join("|");
  useEffect(() => {
    for (const p of paths ? paths.split("|") : []) {
      if (asked.current.has(p)) continue;
      asked.current.add(p);
      void readImage(store.graph, p).then((u) => { if (u) setMedia((m) => ({ ...m, [p]: u })); }).catch(() => { /* shown as "can't be shown" */ });
    }
  }, [paths]); // eslint-disable-line react-hooks/exhaustive-deps
  const c: Ctx | undefined = d && anchor ? { d, kind: doc.kind, anchor, endMonth, kpi, aged, palette: doc.palette, brand, look: doc.look, media } : undefined;
  const shown: ReportDoc = draft ? { ...doc, sections: doc.sections.map((s) => ({ ...s, blocks: s.blocks.map((x) => (x.id === draft.id ? draft : x)) })) } : doc;
  const EDITABLE = ["key", "observation", "top", "chart", "table", "kpis", "cashflow", "aged", "mix", "revexp", "kpitrend"];
  const WIDTHS: [number, string][] = [[3, "¼"], [4, "⅓"], [6, "½"], [8, "⅔"], [9, "¾"], [12, "Full"]];
  const sec = (id: string, fn: (s: Section) => Section) => update((x) => ({ ...x, sections: x.sections.map((s) => (s.id === id ? fn(s) : s)) }));
  const add = (blocks: Block[]) => {
    const id = doc.sections.some((s) => s.id === target) ? target : doc.sections[doc.sections.length - 1]?.id;
    if (id) sec(id, (s) => ({ ...s, blocks: [...s.blocks, ...blocks] }));
  };
  const copyBlock = (secId: string, id: string) => sec(secId, (x) => { const i = x.blocks.findIndex((y) => y.id === id); return i < 0 ? x : { ...x, blocks: [...x.blocks.slice(0, i + 1), { ...JSON.parse(JSON.stringify(x.blocks[i])), id: uid() }, ...x.blocks.slice(i + 1)] }; });
  const copySection = (id: string) => {
    const copy = (s: Section): Section => ({ ...JSON.parse(JSON.stringify(s)), id: uid("s"), title: `${s.title} (copy)`, blocks: s.blocks.map((b) => ({ ...JSON.parse(JSON.stringify(b)), id: uid() })) });
    const src = docRef.current.sections.find((y) => y.id === id); if (!src) return;
    const c = copy(src);
    update((x) => { const i = x.sections.findIndex((y) => y.id === id); return i < 0 ? x : { ...x, sections: [...x.sections.slice(0, i + 1), c, ...x.sections.slice(i + 1)] }; });
    setTarget(c.id);
  };
  const patchBlock = (secId: string, id: string, patch: Partial<Block>) => sec(secId, (x) => ({ ...x, blocks: x.blocks.map((y) => (y.id === id ? ({ ...y, ...patch } as Block) : y)) }));
  /** Move a block next to another (before or after it), or to the end of a section, in this section or another. */
  const moveBlock = (id: string, toSec: string, beside: string | null, after: boolean) => update((x) => {
    const mover = x.sections.flatMap((s) => s.blocks).find((y) => y.id === id);
    if (!mover) return x;
    const stripped = x.sections.map((s) => ({ ...s, blocks: s.blocks.filter((y) => y.id !== id) }));
    return { ...x, sections: stripped.map((s) => {
      if (s.id !== toSec) return s;
      const at = beside ? s.blocks.findIndex((y) => y.id === beside) : -1;
      const i = at < 0 ? s.blocks.length : at + (after ? 1 : 0);
      return { ...s, blocks: [...s.blocks.slice(0, i), mover, ...s.blocks.slice(i)] };
    }) };
  });
  const endDrag = () => { dragId.current = ""; newDrag.current = null; setDragging(false); setOver(undefined); };
  const dragOn = () => !!dragId.current || !!newDrag.current;
  /** Put new components next to another (before or after it), or at the end of a section. */
  const insertAt = (blocks: Block[], toSec: string, beside: string | null, after: boolean) => sec(toSec, (s) => {
    const at = beside ? s.blocks.findIndex((y) => y.id === beside) : -1;
    const i = at < 0 ? s.blocks.length : at + (after ? 1 : 0);
    return { ...s, blocks: [...s.blocks.slice(0, i), ...blocks, ...s.blocks.slice(i)] };
  });
  /** What is dropped: a component dragged in from the side panel, or one moved from elsewhere on the page. */
  const dropHere = (toSec: string, beside: string | null, after: boolean) => {
    if (newDrag.current) { const made = newDrag.current(); insertAt(made, toSec, beside, after); setTarget(toSec); }
    else if (dragId.current && dragId.current !== beside) moveBlock(dragId.current, toSec, beside, after);
    endDrag();
  };
  const endZone = (secId: string) => ({
    onDragOver: (e: React.DragEvent) => { if (dragOn()) { e.preventDefault(); e.dataTransfer.dropEffect = newDrag.current ? "copy" : "move"; } },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); dropHere(secId, null, false); },
  });
  /** Drag a component in from the side panel (or click it to add it to the chosen section). */
  const dragNew = (make: () => Block[]) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => { newDrag.current = make; e.dataTransfer.setData("text/plain", "new component"); e.dataTransfer.effectAllowed = "copy"; setTimeout(() => setDragging(true), 0); },
    onDragEnd: endDrag,
  });
  /** Drag an edge of a block: the right edge changes how many of the 12 columns it takes, the bottom edge of a chart its height. */
  const startResize = (e: React.PointerEvent, secId: string, b: Block, axis: "w" | "h") => {
    e.preventDefault(); e.stopPropagation();
    const el = (e.currentTarget as HTMLElement).closest(".rb-block") as HTMLElement, grid = el.parentElement as HTMLElement;
    const gw = grid.getBoundingClientRect().width, unit = (gw * 1.03) / 12, shown = el.getBoundingClientRect().width;
    const x0 = e.clientX, y0 = e.clientY, w0 = spanOf(b), h0 = chartH(b);
    const move = (ev: PointerEvent) => {
      if (axis === "w") patchBlock(secId, b.id, { w: Math.max(2, Math.min(12, Math.round(w0 + (ev.clientX - x0) / unit))) });
      else patchBlock(secId, b.id, { h: Math.max(160, Math.min(700, Math.round(h0 + (ev.clientY - y0) * (760 / shown)))) });
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const removeBlocks = (ids: string[]) => { update((x) => ({ ...x, sections: x.sections.map((s) => ({ ...s, blocks: s.blocks.filter((y) => !ids.includes(y.id)) })) })); setPicked([]); };
  const copyBlocks = (ids: string[]) => update((x) => ({ ...x, sections: x.sections.map((s) => ({ ...s, blocks: s.blocks.flatMap((y) => (ids.includes(y.id) ? [y, { ...JSON.parse(JSON.stringify(y)), id: uid() } as Block] : [y])) })) }));
  const copyBlocksTo = (ids: string[], toSec: string) => update((x) => {
    const copies = x.sections.flatMap((s) => s.blocks).filter((y) => ids.includes(y.id)).map((y) => ({ ...JSON.parse(JSON.stringify(y)), id: uid() }) as Block);
    return { ...x, sections: x.sections.map((s) => (s.id === toSec ? { ...s, blocks: [...s.blocks, ...copies] } : s)) };
  });
  /** Pick a component: Shift picks everything between it and the last one picked, Ctrl (⌘) adds or takes away one. */
  const pickWith = (id: string, e: React.MouseEvent) => {
    const order = docRef.current.sections.flatMap((s) => s.blocks.map((b) => b.id));
    if (e.shiftKey && picked.length) {
      const a = order.indexOf(picked[picked.length - 1]), b = order.indexOf(id);
      const span = order.slice(Math.min(a, b), Math.max(a, b) + 1);
      setPicked((p) => [...p.filter((x) => !span.includes(x)), ...span]);
      return true;
    }
    if (e.metaKey || e.ctrlKey) { setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); return true; }
    return false;
  };
  /** Drag across empty space on the page to draw a box: the components it touches are picked. */
  const startBox = (e: React.PointerEvent) => {
    if (e.button !== 0 || previewing) return;
    const t = e.target as HTMLElement;
    if (t.closest(".rb-block,input,textarea,select,button,a,label,[contenteditable],.rb-bulk,.rb-sechead,.rb-tiles,.rb-add,.rb-end,.rt-edit")) return;
    const x0 = e.clientX, y0 = e.clientY, keep = e.shiftKey ? picked : [];
    let on = false;
    document.body.style.userSelect = "none"; // a box, not a text selection
    const move = (ev: PointerEvent) => {
      const r = { x: Math.min(x0, ev.clientX), y: Math.min(y0, ev.clientY), w: Math.abs(ev.clientX - x0), h: Math.abs(ev.clientY - y0) };
      if (!on && r.w + r.h < 8) return;
      on = true; ev.preventDefault(); setBox(r);
      const hit = [...document.querySelectorAll<HTMLElement>(".rb-canvas .rb-block[data-bid]")].filter((el) => {
        const b = el.getBoundingClientRect();
        return b.right > r.x && b.left < r.x + r.w && b.bottom > r.y && b.top < r.y + r.h;
      }).map((el) => el.dataset.bid as string);
      setPicked([...new Set([...keep, ...hit])]);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); setBox(undefined); document.body.style.userSelect = ""; };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const toSection = (id: string) => { setTarget(id); (document.querySelector(`[data-sec="${id}"]`)?.closest("section") as HTMLElement | null)?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const moveBlocksTo = (ids: string[], toSec: string) => update((x) => {
    const movers = x.sections.flatMap((s) => s.blocks).filter((y) => ids.includes(y.id));
    return { ...x, sections: x.sections.map((s) => ({ ...s, blocks: [...s.blocks.filter((y) => !ids.includes(y.id)), ...(s.id === toSec ? movers : [])] })) };
  });
  const [uploading, setUploading] = useState("");
  const used = mediaBytes(doc);
  /** A picture: made small, kept on OneDrive, shown straight away. */
  const keep = async (file: File) => { const src = await imageData(file); const k = await keepImage(store.graph, src); setMedia((m) => ({ ...m, [k.path]: src })); asked.current.add(k.path); return { ...k, src }; };
  const addImage = async (file?: File | null) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) { setProblem("Choose a PNG, JPEG, WebP or SVG image."); return; }
    if (file.size > FILE_MAX) { setProblem("That image is over 10 MB."); return; }
    setUploading("Adding the image…"); setProblem("");
    try { const k = await keep(file); add([{ id: uid(), type: "image", src: "", path: k.path, bytes: k.bytes, alt: file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 120), w: 12 }]); }
    catch { setProblem("That image couldn't be added. Try a smaller one."); }
    setUploading("");
  };
  /** Pages of a PDF, each as a picture on the page (Fathom's "embedded"), with a page break between. */
  const [pdfFile, setPdfFile] = useState<{ file: File; pages: number } | undefined>();
  const [pageText, setPageText] = useState("");
  const choosePdf = async (file?: File | null) => {
    if (!file) return;
    if (file.size > FILE_MAX) { setProblem("That PDF is over 10 MB."); return; }
    setProblem("");
    try { const pdf = await openPdf(new Uint8Array(await file.arrayBuffer())); setPdfFile({ file, pages: pdf.numPages }); setPageText(""); }
    catch { setProblem("That PDF couldn't be read. If it has a password, save a copy without one."); }
  };
  const embedPdf = async () => {
    if (!pdfFile) return;
    try {
      const pdf = await openPdf(new Uint8Array(await pdfFile.file.arrayBuffer()));
      const pages = pageList(pageText, pdf.numPages);
      if (!pages.length) { setProblem("Those pages aren't in the PDF."); return; }
      const blocks: Block[] = [];
      for (const [k, n] of pages.entries()) {
        setUploading(`Adding page ${k + 1} of ${pages.length}…`);
        const src = await pdfPageImage(pdf, n);
        const kept = await keepImage(store.graph, src);
        setMedia((m) => ({ ...m, [kept.path]: src })); asked.current.add(kept.path);
        if (k > 0) blocks.push({ id: uid(), type: "page" });
        blocks.push({ id: uid(), type: "image", src: "", path: kept.path, bytes: kept.bytes, alt: `${pdfFile.file.name}, page ${n}`, w: 12 });
      }
      add(blocks); setPdfFile(undefined);
    } catch { setProblem("The PDF's pages couldn't be added."); }
    setUploading("");
  };
  /** A PDF or Excel file kept with the report (Fathom's "attached"). */
  const attach = async (file?: File | null) => {
    if (!file) return;
    if (!/\.(pdf|xlsx|xls)$/i.test(file.name)) { setProblem("Attach a PDF or an Excel file (.xlsx or .xls)."); return; }
    if (file.size > FILE_MAX) { setProblem("That file is over 10 MB."); return; }
    if (used + file.size > REPORT_MEDIA_MAX) { setProblem("The report's pictures and files would come to more than 50 MB."); return; }
    setUploading("Attaching the file…"); setProblem("");
    try { const k = await keepFile(store.graph, file); add([{ id: uid(), type: "file", name: file.name.slice(0, 160), size: file.size, kind: k.kind, path: k.path }]); }
    catch { setProblem("That file couldn't be attached."); }
    setUploading("");
  };
  const setCover = (p: Partial<NonNullable<ReportDoc["cover"]>>) => update((x) => ({ ...x, cover: { ...(x.cover || {}), ...p } }));
  const coverImage = async (file: File | undefined | null, which: "clientLogo" | "bandImage") => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) { setProblem("Choose a PNG, JPEG, WebP or SVG image."); return; }
    setProblem("");
    try { const k = await keep(file); setCover(which === "clientLogo" ? { clientLogo: k.path, logo: "client" } : { bandImage: k.path }); }
    catch { setProblem("That image couldn't be added. Try a smaller one."); }
  };
  const addSection = () => { const s: Section = { id: uid("s"), title: "New section", blocks: [] }; update((x) => ({ ...x, sections: [...x.sections, s] })); setTarget(s.id); };
  const editing = doc.sections.flatMap((s) => s.blocks.map((b) => ({ s, b }))).find((x) => x.b.id === editId);
  const targetTitle = doc.sections.find((s) => s.id === target)?.title;

  // The page is drawn at its printed width (A4 at 96 dpi) and scaled down to fit the window as a whole, so text sits as it will in the PDF.
  const canvas = useRef<HTMLElement>(null);
  const [avail, setAvail] = useState(0);
  useEffect(() => {
    const el = canvas.current; if (!el) return;
    const measure = () => { const cs = getComputedStyle(el); setAvail(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)); };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // the published page, the PDF and printing carry the pictures, so they wait until every one has been read back
  const mediaReady = imagePaths(doc).every((p) => media[p]);
  const [printing, setPrinting] = useState<string>("");
  const openPrint = () => { if (!c || !mediaReady) return; if (printing) URL.revokeObjectURL(printing); setPrinting(URL.createObjectURL(new Blob([hideButton(publishedHtml(shown, c, clientName))], { type: "text/html;charset=utf-8" }))); };
  const [pdfBusy, setPdfBusy] = useState("");
  const downloadPdf = async () => {
    if (!c || pdfBusy || !mediaReady) return;
    setPdfBusy("Making the PDF…"); setProblem("");
    try { saveBytes(await withAttachedPdfs(await reportPdf(publishedHtml(shown, c, clientName), { clientName, name: doc.name, step: setPdfBusy }), doc, store.graph), pdfName(clientName, doc.name)); }
    catch { setProblem("The PDF couldn't be made. Use Print / PDF and choose Save as PDF instead."); }
    setPdfBusy("");
  };
  /** The report's tables (or one of them) as an Excel workbook: a sheet saying what it is, then one sheet per table, amounts as numbers. */
  const tables = doc.sections.flatMap((s) => s.blocks).filter((b): b is Extract<Block, { type: "table" }> => b.type === "table");
  const downloadExcel = async (only?: Extract<Block, { type: "table" }>) => {
    if (!c) return;
    setProblem("");
    try {
      const cx: Ctx = { ...c, terms: doc.terms, client: clientName };
      const list = only ? [only] : tables;
      const about = [["Report", doc.name], ["Client", clientName], ["Period", periodWords(doc.kind, anchor)], ["Made", new Date().toLocaleString("en-GB")], [], ["Figures from Xero, as they stood when this file was made."]];
      const bytes = await workbook([{ name: "About", rows: about }, ...list.map((b) => ({ name: (b.title || "Table").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Table", rows: tableRows(b, cx) }))]);
      saveBytes(bytes, pdfName(clientName, only ? `${doc.name} - ${only.title || "Table"}` : doc.name).replace(/\.pdf$/i, ".xlsx"), XLSX_TYPE);
    } catch { setProblem("The Excel file couldn't be made."); }
  };
  const closePrint = () => { URL.revokeObjectURL(printing); setPrinting(""); };
  // ---- AI commentary: figures only go (see lib/reportCommentary), and what comes back is a draft until someone marks it as checked
  const ai = useAi();
  const [aiFor, setAiFor] = useState<{ sec: string; block?: string } | null>(null);
  const [aiLen, setAiLen] = useState<"short" | "medium">("short");
  const [aiAccounts, setAiAccounts] = useState(false);
  const [aiPlace, setAiPlace] = useState<"replace" | "after">("replace");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiProblem, setAiProblem] = useState("");
  const aiSec = aiFor ? doc.sections.find((s) => s.id === aiFor.sec) : undefined;
  const aiBlock = aiFor?.block ? aiSec?.blocks.find((b) => b.id === aiFor.block) : undefined;
  const aiPack = aiSec && c ? commentaryPack(aiSec, c.d, doc.kind, anchor, c.endMonth, { accounts: aiAccounts, length: aiLen }) : undefined;
  const openAi = (sec: string, block?: string) => { setAiFor({ sec, block }); setAiProblem(""); setAiPlace("replace"); };
  const draftAi = async () => {
    if (!aiFor || !aiPack || aiBusy) return;
    setAiBusy(true); setAiProblem("");
    try {
      const r = await ai.commentary(aiPack);
      const text = cleanCommentary(r.text, aiPack.figures.map((f) => f.key));
      if (!text) throw new AiError("bad-answer", "The AI didn't write anything. Try again.");
      sec(aiFor.sec, (x) => {
        const old = aiFor.block ? x.blocks.find((y) => y.id === aiFor.block) : undefined;
        if (old && old.type === "text") return { ...x, blocks: x.blocks.map((y) => (y.id === old.id ? { ...old, text: aiPlace === "after" && old.text.trim() ? `${old.text.trim()}\n\n${text}` : text, ai: true } : y)) };
        return { ...x, blocks: [{ id: uid(), type: "text", style: "paragraph", text, ai: true } as Block, ...x.blocks] };
      });
      setAiFor(null);
    } catch (e) { setAiProblem(e instanceof AiError ? e.message : "The AI couldn't write the commentary. Try again."); }
    setAiBusy(false);
  };
  const unchecked = doc.sections.flatMap((s) => s.blocks).filter((b) => b.type === "text" && b.ai).length;
  const [askPublish, setAskPublish] = useState(false);

  const publish = async (anyway = false) => {
    if (!c || !mediaReady) return;
    if (unchecked && !anyway) { setAskPublish(true); return; }
    setAskPublish(false);
    setPublishing("Publishing…"); setProblem("");
    try {
      const now = new Date().toISOString();
      const done: ReportDoc = { ...doc, status: "published", publishedAt: now, updatedAt: now, file: fileOf(clientKey, doc.id) };
      await store.graph.put(`${fileOf(clientKey, doc.id)}:/content`, new TextEncoder().encode(publishedHtml(done, c, clientName)), "text/html");
      dirty.current = false;
      await save(listRef.current.map((y) => (y.id === done.id ? done : y)));
      window.location.hash = href("reporting", clientKey, "reports");
    } catch { setPublishing(""); setProblem("The report couldn't be published. Nothing has changed; try again."); }
  };

  const picks = (items: Pick[], group: "text" | "charts" | "tables") => (
    <div className="rb-list">
      <p className="rb-hint">Adds to “{targetTitle || "the last section"}”.</p>
      <p className="rb-hint rb-hint-2">Click to add, or drag onto the page.</p>
      {items.map((p) => <button key={p.name} type="button" className="rb-pick" onClick={() => add([p.make()])} {...dragNew(() => [p.make()])}><Thumb name={p.name} group={group} /><span className="rb-pick-t"><strong>{p.name}</strong><span>{p.note}</span></span></button>)}
    </div>
  );
  const ICO: Record<string, ReactNode> = {
    up: <path d="M3.5 9.5 8 5l4.5 4.5" />, down: <path d="M3.5 6.5 8 11l4.5-4.5" />,
    del: <path d="M3.5 4.5h9M6.5 4.5V3h3v1.5M5 4.5l.5 8h5l.5-8" />, dup: <path d="M5.5 5.5h7v7h-7zM3.5 10.5v-7h7" />, edit: <path d="M3 13l.6-2.6 7-7 2 2-7 7L3 13Z" />,
  };
  const mini = (label: string, onClick: () => void, off = false) => {
    const k = label.startsWith("Move up") ? "up" : label.startsWith("Move down") ? "down" : label.startsWith("Duplicate") ? "dup" : "del";
    return <button type="button" className="rb-ico" aria-label={label} title={label} disabled={off} onClick={onClick}><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICO[k]}</svg></button>;
  };
  const mg = doc.look === "management";
  const width = doc.orientation === "landscape" || doc.sections.some((x) => x.orientation === "landscape") ? 1123 : 794;
  const RAIL: [PanelId, string, IconName][] = [["outline", "Outline", "list"], ["text", "Text", "letter"], ["charts", "Charts", "chart"], ["tables", "Tables", "calc"], ["media", "Media", "folder"], ["layouts", "Layouts", "layout"], ["settings", "Settings", "cog"]];
  const go = (s: Section, pn: PanelId) => { setTarget(s.id); setEditId(""); setPanel(pn); };
  const panelTitle = PANELS.find(([k]) => k === panel)?.[1];
  const words = periodWords(doc.kind, anchor);

  return (
    <div className="rb" aria-label="Report editor">
      {aiFor && aiSec && (
        <div role="dialog" aria-modal="true" aria-label="Draft commentary with AI" className="rb-modal" onKeyDown={(e) => { if (e.key === "Escape" && !aiBusy) setAiFor(null); }}>
          <div className="card pad stack rb-aibox">
            <h3 style={{ margin: 0 }}>Draft commentary with AI</h3>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>For “{aiSec.title || "this section"}”, {periodWords(doc.kind, anchor)}. The AI writes a draft; you check it before the report is published.</p>
            <Seg value={aiLen} set={setAiLen} opts={[["short", "Short"], ["medium", "Longer"]]} label="Length" />
            {aiBlock && aiBlock.type === "text" && aiBlock.text.trim() && <Seg value={aiPlace} set={setAiPlace} opts={[["replace", "Replace the text"], ["after", "Add after the text"]]} label="Where" />}
            <label className="row" style={{ gap: 8, fontSize: 13 }}><input type="checkbox" checked={aiAccounts} onChange={(e) => setAiAccounts(e.target.checked)} />Include the names of the biggest revenue and expense accounts</label>
            <details className="rb-aisent"><summary>What is sent to the AI</summary>
              <p>Figures only, with standard names, for this period, the period before and a year earlier: {aiPack?.figures.map((f) => f.label).join(", ") || "none"}.{aiAccounts ? ` Also the ${aiPack?.lines?.length || 0} biggest accounts by name.` : ""} The client's name is not sent.</p>
              <p>Figures in the draft are written as live figures, so the report works them out itself.</p>
            </details>
            {aiProblem && <p className="rb-problem" role="alert" style={{ margin: 0 }}>{aiProblem}</p>}
            <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn small" disabled={aiBusy} onClick={() => setAiFor(null)}>Cancel</button>
              <button type="button" className="btn primary small" disabled={aiBusy || !aiPack?.figures.length} onClick={() => void draftAi()}>{aiBusy ? "Writing…" : "Draft it"}</button>
            </div>
          </div>
        </div>
      )}
      {askPublish && (
        <div role="dialog" aria-modal="true" aria-label="Unchecked AI drafts" className="rb-modal">
          <div className="card pad stack rb-aibox">
            <h3 style={{ margin: 0 }}>Commentary not yet checked</h3>
            <p style={{ margin: 0, fontSize: 14 }}>{unchecked === 1 ? "One piece of commentary was drafted by AI and hasn't" : `${unchecked} pieces of commentary were drafted by AI and haven't`} been marked as checked. The client will see it as it stands.</p>
            <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn primary small" autoFocus onClick={() => { setAskPublish(false); const el = document.querySelector(".rb-aidraft"); el?.scrollIntoView({ block: "center", behavior: "smooth" }); }}>Check it first</button>
              <button type="button" className="btn small" onClick={() => void publish(true)}>Publish anyway</button>
            </div>
          </div>
        </div>
      )}
      {/* the practice's colours, offered in every colour picker in the editor */}
      <datalist id="rb-brand">{[...new Set([...(brandColours || []), ...pal(doc)].filter((k) => /^#[0-9a-f]{6}$/i.test(k)))].map((k) => <option key={k} value={k} />)}</datalist>
      <header className="rb-bar">
        <a className="rb-back" href={href("reporting", clientKey, "reports")}><Icon name="left" size={14} /> Reports</a>
        <span className="rb-sep" aria-hidden="true" />
        <input className="rb-title" aria-label="Report name" value={doc.name} onChange={(e) => update((x) => ({ ...x, name: e.target.value }))} />
        <span className="rb-state" aria-live="polite">{state === "saving" ? "Saving…" : state === "saved" ? `Saved ${agoWords(savedAt)}` : dirty.current ? "Unsaved changes" : "Draft"}</span>
        <span className="rb-undo">
          <button type="button" className="rb-ico" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!past.current.length} onClick={() => travel(true)}><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 3 2 6l3 3" /><path d="M2 6h7.5a4 4 0 0 1 0 8H7" /></svg></button>
          <button type="button" className="rb-ico" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!future.current.length} onClick={() => travel(false)}><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 3l3 3-3 3" /><path d="M14 6H6.5a4 4 0 0 0 0 8H9" /></svg></button>
        </span>
        <div className="rb-actions">
          <span className="rb-meta">{doc.template ? "Template" : `${clientName}${words ? ` · ${words}` : ""}`} · {doc.orientation}</span>
          {!d && <button type="button" className="btn small" disabled={!!busy} onClick={() => void refresh()}>Read from Xero</button>}
          <button type="button" className={`btn small${previewing ? " primary" : ""}`} aria-pressed={previewing} title={previewing ? "Back to editing (Esc)" : "See the report as it will look once published"} onClick={() => { setPreviewing(!previewing); setPicked([]); setEditId(""); }}><Icon name={previewing ? "edit" : "eye"} size={14} /> {previewing ? "Back to editing" : "Preview"}</button>
          <button type="button" className="btn small" disabled={!c || !mediaReady} title="See the report as it prints, and save it as a PDF, without publishing" onClick={() => c && openPrint()}>Print / PDF</button>
          {tables.length > 0 && <button type="button" className="btn small" disabled={!c} title="Download every table in the report as an Excel workbook, one sheet each" onClick={() => void downloadExcel()}>Excel</button>}
          <button type="button" className="btn small" disabled={!c || !!pdfBusy || !mediaReady} title="Download the report as a PDF file, as it stands now, without publishing" onClick={() => void downloadPdf()}>{pdfBusy || "Download PDF"}</button>
          {!doc.template && <button type="button" className="btn primary small" disabled={!c || !!publishing || !mediaReady} onClick={() => void publish()}>{publishing || "Publish"}</button>}
        </div>
      </header>
      {(problem || !d) && <div className="rb-notes">
        {problem && <div className="alert red"><span>{problem}</span></div>}
        {!d && <div className="alert amber"><span>{busy || "The figures haven't been read from Xero yet, so charts and tables can't be drawn."}</span></div>}
      </div>}
      {printing && <PrintViewer name={doc.name} url={printing} onClose={closePrint} />}
      <div className={`rb-body${previewing ? " rb-previewing" : ""}`}>
        {!previewing && <nav className="rb-rail" aria-label="Add to the report">
          {RAIL.map(([k, l, ic]) => (
            <button key={k} type="button" className={`rb-tab${panel === k && panelOpen ? " on" : ""}`} aria-pressed={panel === k && panelOpen} title={l}
              onClick={() => { if (panel === k && panelOpen) setPanelOpen(false); else { setPanel(k); setPanelOpen(true); } }}>
              <Icon name={ic} size={18} /><span>{l}</span>
            </button>
          ))}
          <button type="button" className="rb-tab" title="Search the components (press /)" onClick={() => setFinding(true)}><Icon name="search" size={18} /><span>Search</span></button>
        </nav>}
        {!previewing && panelOpen && <aside className="rb-panel" aria-label={panelTitle}>
          <div className="rb-panel-head"><h3 className="rb-panel-title">{panelTitle}</h3><button type="button" className="rb-x" aria-label="Close the panel" title="Close the panel" onClick={() => setPanelOpen(false)}>×</button></div>
          {panel === "outline" && (
            <div className="rb-list" role="list" aria-label="Sections">
              {doc.sections.map((s, i) => (
                <div key={s.id} role="listitem" className={`rb-out${s.id === target ? " on" : ""}${overSec?.id === s.id ? (overSec.after ? " drop-after" : " drop-before") : ""}`}
                  onDragOver={(e) => { if (!secDrag.current || secDrag.current === s.id) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2; if (overSec?.id !== s.id || overSec.after !== after) setOverSec({ id: s.id, after }); }}
                  onDrop={(e) => { e.preventDefault(); const from = docRef.current.sections.findIndex((y) => y.id === secDrag.current); if (from >= 0) { const to = i + (overSec?.after ? 1 : 0) - (from < i ? 1 : 0); update((x) => ({ ...x, sections: moveItem(x.sections, from, to) })); } secDrag.current = ""; setOverSec(undefined); }}>
                  <span className="rb-out-grip" draggable aria-label={`Drag to move ${s.title || "this section"}`} title="Drag to reorder"
                    onDragStart={(e) => { secDrag.current = s.id; e.dataTransfer.setData("text/plain", s.id); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { secDrag.current = ""; setOverSec(undefined); }}>
                    <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">{[3, 8, 13].map((y) => <g key={y}><circle cx="2.5" cy={y} r="1.2" /><circle cx="7.5" cy={y} r="1.2" /></g>)}</svg>
                  </span>
                  <button type="button" className="rb-out-name" onClick={() => toSection(s.id)}><strong>{s.title || "Untitled section"}</strong><span>{sectionOrientation(doc, s) === "landscape" ? "Landscape section" : "Section"}</span></button>
                  <span className="rb-out-tools">
                    {mini("Duplicate section", () => copySection(s.id))}
                    {doc.sections.length > 1 && mini("Delete section", () => update((x) => ({ ...x, sections: x.sections.filter((y) => y.id !== s.id) })))}
                    <Kebab label={`More for ${s.title || "this section"}`} items={[
                      { label: "Rename", on: () => { toSection(s.id); setTimeout(() => (document.querySelector(`[data-sec="${s.id}"]`) as HTMLInputElement | null)?.select(), 350); } },
                      { label: `Change to ${sectionOrientation(doc, s) === "landscape" ? "portrait" : "landscape"}`, on: () => { const o: Orientation = sectionOrientation(doc, s) === "landscape" ? "portrait" : "landscape"; sec(s.id, (x) => ({ ...x, orientation: o === doc.orientation ? undefined : o })); } },
                      { label: "Move up", on: () => update((x) => ({ ...x, sections: moveItem(x.sections, i, i - 1) })), off: i === 0 },
                      { label: "Move down", on: () => update((x) => ({ ...x, sections: moveItem(x.sections, i, i + 1) })), off: i === doc.sections.length - 1 },
                      "sep",
                      { label: "Outline components", toggle: !!s.outline, on: () => sec(s.id, (x) => ({ ...x, outline: !x.outline || undefined })) },
                      { label: "Shade background", toggle: !!s.shade, on: () => sec(s.id, (x) => ({ ...x, shade: !x.shade || undefined })) },
                    ]} />
                  </span>
                </div>
              ))}
              <button type="button" className="rb-newsec" onClick={addSection}><Icon name="plus" size={14} /> New section</button>
            </div>
          )}
          {panel === "text" && picks(TEXT_BLOCKS, "text")}
          {panel === "charts" && picks(CHART_BLOCKS, "charts")}
          {panel === "tables" && picks(TABLE_BLOCKS, "tables")}
          {panel === "media" && (
            <div className="rb-list rb-media">
              <p className="rb-hint">Adds to “{targetTitle || "the last section"}”. You can also paste a picture, or drop one onto the page.</p>
              <h4>Insert image</h4>
              <label className="rb-drop">
                <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Choose an image" onChange={(e) => { void addImage(e.target.files?.[0]); e.target.value = ""; }} />
                <Icon name="plus" size={20} /><strong>Choose an image</strong><span>PNG, JPEG, WebP or SVG. Large ones are made smaller.</span>
              </label>
              <h4>Insert pages of a PDF</h4>
              {pdfFile ? (
                <div className="rb-pdfpick">
                  <span><strong>{pdfFile.file.name}</strong> · {pdfFile.pages} page{pdfFile.pages === 1 ? "" : "s"}</span>
                  <label>Pages<input aria-label="Pages to add" placeholder={`All (up to 20), or e.g. 1-3, 5`} value={pageText} onChange={(e) => setPageText(e.target.value)} /></label>
                  <div className="row-wrap" style={{ gap: 6 }}><button type="button" className="btn primary small" disabled={!!uploading} onClick={() => void embedPdf()}>Add the pages</button><button type="button" className="btn small" onClick={() => setPdfFile(undefined)}>Cancel</button></div>
                </div>
              ) : (
                <label className="rb-drop">
                  <input type="file" accept="application/pdf,.pdf" aria-label="Choose a PDF to show" onChange={(e) => { void choosePdf(e.target.files?.[0]); e.target.value = ""; }} />
                  <Icon name="file" size={20} /><strong>Choose a PDF</strong><span>Its pages are shown in the report, as pictures.</span>
                </label>
              )}
              <h4>Attach a file</h4>
              <label className="rb-drop">
                <input type="file" accept="application/pdf,.pdf,.xlsx,.xls" aria-label="Choose a file to attach" onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ""; }} />
                <Icon name="link" size={20} /><strong>Choose a PDF or Excel file</strong><span>A PDF's pages go at the end of the report's PDF; an Excel file goes on the portal with the report.</span>
              </label>
              {uploading && <p className="rb-hint" role="status">{uploading}</p>}
              <p className="rb-hint rb-total">Pictures and files in this report: {sizeWords(used)} of 50 MB</p>
            </div>
          )}
          {panel === "layouts" && (
            <div className="rb-list">
              <p className="rb-hint">A ready-made set of components, added to “{targetTitle || "the last section"}”.</p>
              {LAYOUTS.map((l) => <button key={l.name} type="button" className="rb-pick" onClick={() => add(l.make())} {...dragNew(l.make)}><Thumb name={l.name} group="layouts" /><span className="rb-pick-t"><strong>{l.name}</strong><span>{l.note}</span></span></button>)}
            </div>
          )}
          {panel === "settings" && (
            <div className="rb-form">
              {doc.template && <label>What it is for<textarea aria-label="What this template is for" rows={3} value={doc.note || ""} onChange={(e) => update((x) => ({ ...x, note: e.target.value }))} /></label>}
              <label>Period<Seg value={doc.kind} set={(k) => update((x) => ({ ...x, kind: k }))} opts={[["month", "Month"], ["quarter", "Quarter"], ["year", "Year"]]} label="Period" /></label>
              <label>Ending in<select aria-label="Month" value={anchor} onChange={(e) => update((x) => ({ ...x, anchor: e.target.value }))}>{[...months].reverse().map((m) => <option key={m} value={m}>{monthLong(m)}</option>)}</select></label>
              <label>Look<Seg value={doc.look || "standard"} set={(l) => update((x) => ({ ...x, look: l, lookV: 2 }))} opts={[["modern", "Modern"], ["standard", "Standard"], ["management", "Management"]]} label="Look" /></label>
              <label>Orientation<Seg value={doc.orientation} set={(o) => update((x) => ({ ...x, orientation: o }))} opts={[["portrait", "Portrait"], ["landscape", "Landscape"]]} label="Orientation" /></label>
              <label>Statements are called<select aria-label="Statements are called" value={doc.terms || "uk"} onChange={(e) => update((x) => ({ ...x, terms: e.target.value === "uk" ? undefined : (e.target.value as Terms) }))}>{(Object.keys(TERMS) as Terms[]).map((k) => <option key={k} value={k}>{TERMS[k].label}</option>)}</select></label>
              <div className="rb-colours">
                <span>Cover</span>
                <label>At the top<select aria-label="At the top of the cover" value={doc.cover?.logo || "name"} onChange={(e) => setCover({ logo: e.target.value as "name" })}>
                  <option value="name">The client's name</option>
                  <option value="client">The client's logo</option>
                  <option value="practice" disabled={!brand?.logo}>Your practice's logo{brand?.logo ? "" : " (add it in Settings › Branding)"}</option>
                  <option value="none">Nothing</option>
                </select></label>
                {doc.cover?.logo === "client" && <label className="rb-drop rb-drop-s"><input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Choose the client's logo" onChange={(e) => { void coverImage(e.target.files?.[0], "clientLogo"); e.target.value = ""; }} /><strong>{doc.cover?.clientLogo ? "Change the client's logo" : "Choose the client's logo"}</strong></label>}
                <Swatch label="Band at the foot" value={doc.cover?.band} fallback={doc.look === "modern" ? "#0e2044" : "#141b2f"} set={(band) => setCover({ band })} />
                <label className="rb-drop rb-drop-s"><input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Choose a picture for the band" onChange={(e) => { void coverImage(e.target.files?.[0], "bandImage"); e.target.value = ""; }} /><strong>{doc.cover?.bandImage ? "Change the band's picture" : "Use a picture for the band"}</strong><span>About 1500 × 500 pixels works well.</span></label>
                {doc.cover?.bandImage && <button type="button" className="linkbtn" style={{ alignSelf: "flex-start" }} onClick={() => setCover({ bandImage: undefined })}>Remove the band's picture</button>}
              </div>
              <div className="rb-colours">
                <span>Colours</span>
                <div className="rb-presets">{PALETTES.map((p) => <button key={p.name} type="button" className={`rb-preset${pal(doc).join() === p.colors.join() ? " on" : ""}`} title={p.name} aria-label={p.name} onClick={() => update((x) => ({ ...x, palette: p.colors.join() === pal({ look: x.look }).join() ? undefined : p.colors }))}>{p.colors.slice(0, 4).map((k) => <i key={k} style={{ background: k }} />)}</button>)}</div>
                {pal(doc).slice(0, 6).map((k, i) => <Swatch key={i} label={`Colour ${i + 1}`} value={doc.palette?.[i]} fallback={k} set={(v) => update((x) => { const def = pal({ look: x.look }), base = [...(x.palette || def)]; base[i] = v || def[i]; return { ...x, palette: base.join() === def.join() ? undefined : base }; })} />)}
              </div>
              <label className="rb-check"><input type="checkbox" checked={doc.disclaimer} onChange={(e) => update((x) => ({ ...x, disclaimer: e.target.checked }))} /> Include a disclaimer at the end</label>
              {doc.disclaimer && <textarea aria-label="Disclaimer" rows={6} value={doc.disclaimerText} onChange={(e) => update((x) => ({ ...x, disclaimerText: e.target.value }))} />}
            </div>
          )}
        </aside>}
        <main className="rb-canvas" ref={canvas} onPointerDown={startBox}
          onDragOver={(e) => { if (!dragOn() && e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
          onDrop={(e) => { if (dragOn()) return; const f = [...e.dataTransfer.files]; if (!f.length) return; e.preventDefault(); const img = f.find((x) => x.type.startsWith("image/")); if (img) void addImage(img); else if (/\.(pdf|xlsx|xls)$/i.test(f[0].name)) void attach(f[0]); }} onMouseDown={(e) => { if (e.shiftKey && !(e.target as HTMLElement).closest("input,textarea,select,[contenteditable]")) e.preventDefault(); /* Shift-click picks, without selecting the text between */ }}>
          {picked.length > 0 && !previewing && (
            <div className="rb-bulk" role="toolbar" aria-label="Selected components">
              <strong>{picked.length} selected</strong>
              <button type="button" className="btn small" onClick={() => copyBlocks(picked)}>Duplicate</button>
              <select className="rb-w" aria-label="Move the selected components to" value="" onChange={(e) => { if (e.target.value) { moveBlocksTo(picked, e.target.value); setPicked([]); } }}>
                <option value="">Move to…</option>
                {doc.sections.map((x) => <option key={x.id} value={x.id}>{x.title || "Untitled"}</option>)}
              </select>
              <select className="rb-w" aria-label="Copy the selected components to" value="" onChange={(e) => { if (e.target.value) { copyBlocksTo(picked, e.target.value); setPicked([]); } }}>
                <option value="">Copy to…</option>
                {doc.sections.map((x) => <option key={x.id} value={x.id}>{x.title || "Untitled"}</option>)}
              </select>
              <button type="button" className="btn small" onClick={() => removeBlocks(picked)}>Delete</button>
              <button type="button" className="linkbtn" onClick={() => setPicked([])}>Deselect all</button>
            </div>
          )}
          {box && <div className="rb-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden="true" />}
          {previewing && (
            <div className="rb-page" style={{ width, maxWidth: "none", ...(avail > 0 && avail < width ? { zoom: avail / width } : {}) }}>
              <p className="rb-previewnote">Preview: the report as it will look once published. <button type="button" className="linkbtn" onClick={() => setPreviewing(false)}>Back to editing</button></p>
              <ReportView doc={shown} c={c} clientName={clientName} />
            </div>
          )}
          {!previewing && <div className={`rb-page${dragging ? " rb-dragging" : ""}`} style={{ width, maxWidth: "none", ...(avail > 0 && avail < width ? { zoom: avail / width } : {}) }}>
            <ReportView
              doc={shown} c={c} clientName={clientName} selectedId={editId}
              onSelect={(b, how, e) => {
                if (pickWith(b.id, e)) return;
                // double-click opens a component's settings, as in Fathom; while they are open, one click moves them to another component
                if (EDITABLE.includes(b.type) && (how === "double" || editId)) setEditId(b.id);
              }}
              edit={(s, b) => ({ change: (nb) => sec(s.id, (x) => ({ ...x, blocks: x.blocks.map((y) => (y.id === b.id ? nb : y)) })) })}
              sectionTools={(s, i) => (
                <div className={`rb-sechead${s.id === target ? " on" : ""}`} style={{ marginBottom: 24, paddingBottom: 7, borderBottom: mg ? `2px solid ${NAVY}` : "1px solid #8a8d94" }}>
                  <input aria-label="Section title" data-sec={s.id} value={s.title} style={{ fontSize: mg ? 21 : 24, fontWeight: mg ? 600 : 500, letterSpacing: -0.25, color: mg ? NAVY : "#111", flex: mg && words ? "0 1 auto" : 1, width: mg && words ? `${Math.max(4, Math.round(s.title.length * 0.75) + 1)}ch` : undefined }} onFocus={() => setTarget(s.id)} onChange={(e) => sec(s.id, (x) => ({ ...x, title: e.target.value }))} />
                  {mg && words && <span style={{ fontWeight: 400, color: "#6b6f7a", fontSize: 15, marginRight: "auto" }}> · {words}</span>}
                  <span className="rb-tools">
                    <span className="rb-seclabel"><Icon name="file" size={13} />{sectionOrientation(doc, s) === "landscape" ? "Landscape" : "Portrait"} section</span>
                    <Kebab label={`Section options for ${s.title || "this section"}`} items={[
                      { label: `Change to ${sectionOrientation(doc, s) === "landscape" ? "portrait" : "landscape"}`, on: () => { const o: Orientation = sectionOrientation(doc, s) === "landscape" ? "portrait" : "landscape"; sec(s.id, (x) => ({ ...x, orientation: o === doc.orientation ? undefined : o })); } },
                      { label: "Rename", on: () => (document.querySelector(`[data-sec="${s.id}"]`) as HTMLInputElement | null)?.select() },
                      { label: "Draft commentary with AI…", on: () => openAi(s.id), off: !c },
                      { label: "Duplicate", on: () => copySection(s.id) },
                      { label: "Move up", on: () => update((x) => ({ ...x, sections: moveItem(x.sections, i, i - 1) })), off: i === 0 },
                      { label: "Move down", on: () => update((x) => ({ ...x, sections: moveItem(x.sections, i, i + 1) })), off: i === doc.sections.length - 1 },
                      "sep",
                      { label: "Outline components", toggle: !!s.outline, on: () => sec(s.id, (x) => ({ ...x, outline: !x.outline || undefined })) },
                      { label: "Shade background", toggle: !!s.shade, on: () => sec(s.id, (x) => ({ ...x, shade: !x.shade || undefined })) },
                      ...(doc.sections.length > 1 ? ["sep" as const, { label: "Delete section", on: () => update((x) => ({ ...x, sections: x.sections.filter((y) => y.id !== s.id) })) }] : []),
                    ]} />
                  </span>
                </div>
              )}
              blockTools={(s, b, i) => (
                <>
                  {b.type === "text" && b.ai && (
                    <div className="rb-aidraft" role="note"><Icon name="spark" size={13} /><span>Drafted by AI. Check the wording and the figures before publishing.</span>
                      <button type="button" className="btn small" onClick={() => patchBlock(s.id, b.id, { ai: undefined })}>Mark as checked</button></div>
                  )}
                  <label className={`rb-tick${picked.length ? " show" : ""}`} title="Select, to move, duplicate or delete several at once"><input type="checkbox" aria-label={`Select ${"title" in b && b.title ? b.title : "this component"}`} checked={picked.includes(b.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, b.id] : p.filter((x) => x !== b.id)))} /></label>
                  <div className="rb-tools rb-blocktools">
                    <select className="rb-w" aria-label="Width" title="Width" value={spanOf(b)} onChange={(e) => patchBlock(s.id, b.id, { w: Number(e.target.value) })}>
                      {([[3, "¼"], [4, "⅓"], [6, "½"], [8, "⅔"], [9, "¾"], [12, "Full"]] as [number, string][]).concat(WIDTHS.some(([n]) => n === spanOf(b)) ? [] : [[spanOf(b), `${spanOf(b)}/12`]]).map(([n, l]) => <option key={n} value={n}>{l}</option>)}
                    </select>
                    {EDITABLE.includes(b.type) && <button type="button" className="rb-ico wide" aria-label="Edit component" title="Edit component" onClick={() => setEditId(b.id)}><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICO.edit}</svg>Edit</button>}
                    {mini("Duplicate", () => copyBlock(s.id, b.id))}
                    {doc.sections.length > 1 && <Kebab label="Move to another section" icon="forward" items={doc.sections.filter((x) => x.id !== s.id).map((x) => ({ label: x.title || "Untitled", on: () => moveBlocksTo([b.id], x.id) }))} />}
                    <Kebab label="More" items={[
                      ...(b.type === "page" || b.type === "line" ? [] : [
                        { label: "Start on a new row", toggle: !!b.row, on: () => patchBlock(s.id, b.id, { row: !b.row || undefined }) },
                        { label: "Start on a new page", toggle: s.blocks[i - 1]?.type === "page", off: i === 0, on: () => sec(s.id, (x) => {
                          const at = x.blocks.findIndex((y) => y.id === b.id), prev = x.blocks[at - 1];
                          return { ...x, blocks: prev?.type === "page" ? x.blocks.filter((y) => y.id !== prev.id) : [...x.blocks.slice(0, at), { id: uid(), type: "page" } as Block, ...x.blocks.slice(at)] };
                        }) },
                        "sep" as const,
                      ]),
                      ...(b.type === "table" ? [{ label: "Download as Excel", on: () => void downloadExcel(b), off: !c }, "sep" as const] : []),
                      ...(b.type === "text" ? [{ label: "Draft with AI…", on: () => openAi(s.id, b.id), off: !c }, "sep" as const] : []),
                      { label: "Move up", on: () => sec(s.id, (x) => ({ ...x, blocks: moveItem(x.blocks, i, i - 1) })), off: i === 0 },
                      { label: "Move down", on: () => sec(s.id, (x) => ({ ...x, blocks: moveItem(x.blocks, i, i + 1) })), off: i === s.blocks.length - 1 },
                      "sep",
                      { label: "Delete", on: () => sec(s.id, (x) => ({ ...x, blocks: x.blocks.filter((y) => y.id !== b.id) })) },
                    ]} />
                  </div>
                  <button type="button" className="rb-grip" draggable aria-label="Drag to move" title="Drag to move this component"
                    onDragStart={(e) => { const el = (e.currentTarget as HTMLElement).closest(".rb-block") as HTMLElement; e.dataTransfer.setData("text/plain", b.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setDragImage(el, 16, 16); dragId.current = b.id; setTimeout(() => setDragging(true), 0); }}
                    onDragEnd={endDrag}>
                    <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">{[3, 8, 13].map((y) => <g key={y}><circle cx="3" cy={y} r="1.3" /><circle cx="9" cy={y} r="1.3" /></g>)}</svg>
                  </button>
                  {spanOf(b) < 12 || b.type !== "line" ? <span className="rb-rz rb-rz-r" role="separator" aria-label="Resize width" title="Drag to change the width" onPointerDown={(e) => startResize(e, s.id, b, "w")} /> : null}
                  {b.type === "chart" && <span className="rb-rz rb-rz-b" role="separator" aria-label="Resize height" title="Drag to change the height" onPointerDown={(e) => startResize(e, s.id, b, "h")} />}
                </>
              )}
              blockProps={(s, b) => ({
                className: over?.id === b.id ? `${over.after ? "drop-after" : "drop-before"}${over.horiz ? " h" : ""}` : "",
                onDragOver: (e) => {
                  if (!dragOn() || dragId.current === b.id) return;
                  e.preventDefault(); e.dataTransfer.dropEffect = newDrag.current ? "copy" : "move";
                  const r = e.currentTarget.getBoundingClientRect(), horiz = spanOf(b) < 12;
                  const after = horiz ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
                  if (over?.id !== b.id || over.after !== after) setOver({ id: b.id, after, horiz });
                },
                onDrop: (e) => { e.preventDefault(); dropHere(s.id, b.id, over?.after ?? false); },
              })}
              addButtons={(s) => !s.blocks.length ? (
                <div className="rb-tiles" {...endZone(s.id)}>
                  <div className="rb-tile-row">
                    {([["Add Text", "text", "letter"], ["Add Charts", "charts", "chart"], ["Add Tables & Financials", "tables", "calc"], ["Add Files & Media", "media", "folder"]] as [string, PanelId, IconName][]).map(([l, pn, ic]) => <button key={l} type="button" className="rb-tile" onClick={() => go(s, pn)}><Icon name={ic} size={26} /><span>{l}</span></button>)}
                  </div>
                  <p>Shortcut: press / to search the components.</p>
                </div>
              ) : (
                <div className="rb-add" {...endZone(s.id)}>
                  <span>Add</span>
                  {([["Text", "text"], ["Charts", "charts"], ["Tables", "tables"], ["Media", "media"], ["Layout", "layouts"]] as [string, PanelId][]).map(([l, pn]) => <button key={l} type="button" onClick={() => go(s, pn)}>{l}</button>)}
                </div>
              )}
            />
            <div className="rb-end"><button type="button" className="btn small" onClick={addSection}>Add another section</button><p>Double-click a component to change it. Drag across empty space, or Shift-click, to pick several. Press / to search the components.</p></div>
          </div>}
        </main>
        {editing && !previewing && (
          <aside className="rb-drawer" aria-label="Edit component panel">
            <ComponentEditor key={editing.b.id} block={editing.b} c={c} onDraft={setDraft} onCancel={() => setEditId("")} onSave={(nb) => { sec(editing.s.id, (x) => ({ ...x, blocks: x.blocks.map((y) => (y.id === nb.id ? nb : y)) })); setEditId(""); }} />
          </aside>
        )}
        {finding && !previewing && <Finder close={() => setFinding(false)} target={targetTitle || "the last section"} add={(bl) => { add(bl); setFinding(false); }} media={() => { setFinding(false); setEditId(""); setPanel("media"); }} />}
      </div>
    </div>
  );
}
