// The report builder on the reporting centre: a report is a cover and sections, each a list of blocks (text, charts, tables, KPIs, cash flow).
// The blocks only say what to show; the figures come from the client's monthly figures for the report's period when it is drawn or published.
import { Layout as StLayout, PeriodKind, addMonths } from "./reportData";

const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fullMonth = (ym: string) => `${FULL[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

export type Orientation = "portrait" | "landscape";
export type TextStyle = "heading" | "paragraph" | "observation" | "summary";
export type Op = "gt" | "lt" | "gte" | "lte" | "eq";
export type When = "this" | "prior" | "lastYear";
export type Operand = { measure: string; when: When } | { value: number };
export type Icon = "up" | "down" | "none";
export type Fmt = { rounded?: boolean; decimals?: boolean; /** default true */ symbol?: boolean; /** tables: amounts in £000 */ thousands?: boolean };
export type TopGroup = "income" | "cos" | "expense" | "other" | "bank" | "curAsset" | "fixed" | "curLiab" | "ltLiab" | "equity";
export type ChartOpts = { highlight?: boolean; trim?: boolean; stack?: boolean; /** a running total across the periods: from the first one shown ("all"), or restarting each financial year ("year") */ cumulate?: "all" | "year"; zero?: boolean; legend?: boolean; labels?: boolean; /** one colour per series; blank = the report palette */ colors?: string[]; /** bar, line or area (a line shaded down to zero) for each series; blank = the chart's "Show as bars" */ types?: SeriesType[] };
export type SeriesType = "bar" | "line" | "area";
/** Colour sets for a whole report: the series colours in order. */
export const PALETTES: { name: string; colors: string[] }[] = [
  { name: "Navy, red, amber", colors: ["#131b30", "#d4300f", "#f5a30a", "#5b7bb3", "#6f9a3a", "#8a8f9a"] },
  { name: "Ocean", colors: ["#0b3c5d", "#1d8fb5", "#7fcdbb", "#f2a65a", "#8e6bbf", "#8a8f9a"] },
  { name: "Forest", colors: ["#1f3d2b", "#4f8a3c", "#b5c94a", "#d98b2b", "#3b7a8a", "#8a8f9a"] },
  { name: "Plum", colors: ["#3b1f4a", "#a23b72", "#f18f01", "#2e86ab", "#6a994e", "#8a8f9a"] },
  { name: "Greys", colors: ["#1b1f27", "#545b68", "#8b93a1", "#b8bbc4", "#d4300f", "#f5a30a"] },
  { name: "Modern", colors: ["#4da2d9", "#49bfa9", "#0e2044", "#5056a4", "#ee5a5a", "#8f8f8f"] },
];
/** The series colours of the modern look, used when a modern report has no colours of its own. */
export const MODERN_COLORS = PALETTES[PALETTES.length - 1].colors;
/** How a report looks: "standard" (navy, red and amber), "management" (navy section headings with the period beside them) or "modern"
 *  (sky blue, teal and navy in Inter, with light table rules, a tinted current column and open key numbers). */
export type Look = "standard" | "management" | "modern";
/** How some components can be drawn: the top accounts as bars or as a table with a pale bar behind each row; the KPIs as a list, a scorecard
 *  grouped by perspective or a wheel; the cash flow as a table or a waterfall. */
export type TopView = "bars" | "table";
export type KpiView = "list" | "scorecard" | "wheel";
export type CashView = "table" | "waterfall";
export type Freq = "month" | "quarter" | "year";
export type Block =
  | { w?: number; h?: number; row?: boolean; id: string; type: "text"; style: TextStyle; title?: string; text: string; /** drafted by the AI and not yet marked as checked: the editor says so, and Publish asks first */ ai?: boolean }
  | { w?: number; h?: number; row?: boolean; id: string; type: "image"; /** a PNG, JPEG or WebP image as data (only in reports made before pictures were kept as files) */ src: string; /** where the picture is kept on OneDrive */ path?: string; bytes?: number; alt: string; caption?: string }
  /** a PDF or Excel file kept beside the report on OneDrive: PDF pages go on the end of the report's PDF, Excel files go on the portal with it */
  | { w?: number; h?: number; row?: boolean; id: string; type: "file"; name: string; size: number; kind: "pdf" | "xlsx"; path: string }
  | { w?: number; h?: number; row?: boolean; id: string; type: "key"; color?: string; /** shade under the sparkline (default on) */ shade?: boolean; shadeColor?: string; /** draw a line at zero under the sparkline (default on) */ zeroLine?: boolean; title: string; measure: string; compare: "none" | "prior" | "lastYear"; /** a second comparison under the first */ compare2?: "prior" | "lastYear"; spark: boolean; showDesc: boolean; desc: string; fmt: Fmt; period?: PeriodKind; /** left out of the finished report when there is no figure */ hideEmpty?: boolean }
  | { w?: number; h?: number; row?: boolean; id: string; type: "observation"; thenColor?: string; elseColor?: string; title: string; left: { measure: string; when: When }; op: Op; right: Operand; thenIcon: Icon; thenText: string; elseIcon: Icon; elseText: string; hideWhen: "never" | "true" | "false"; period?: PeriodKind }
  | { w?: number; h?: number; row?: boolean; id: string; type: "top"; color?: string; color2?: string; title: string; group: TopGroup; n: number; order: "top" | "bottom"; hideNil: boolean; period?: PeriodKind; view?: TopView }
  /** a pie of what a group of accounts is made of: the biggest few and the rest as Other */
  | { w?: number; h?: number; row?: boolean; id: string; type: "mix"; title: string; group: TopGroup; n: number; period?: PeriodKind; /** a ring rather than a pie, with the total in the middle */ donut?: boolean }
  /** revenue and expenses as bars month by month, with expenses as a share of revenue as a line on its own scale at the right */
  | { w?: number; h?: number; row?: boolean; id: string; type: "revexp"; title: string; months: number }
  /** every KPI month by month, with the latest month shaded */
  | { w?: number; h?: number; row?: boolean; id: string; type: "kpitrend"; title: string; months: number }
  | { w?: number; h?: number; row?: boolean; id: string; type: "columns"; left: string; right: string }
  | { w?: number; h?: number; row?: boolean; id: string; type: "line" }
  | { w?: number; h?: number; row?: boolean; id: string; type: "page" }
  | { w?: number; h?: number; row?: boolean; id: string; type: "chart"; title: string; measures: string[]; months: 13 | 24 | 36; bars?: boolean; freq?: Freq; previous?: number; opts?: ChartOpts; /** add the same months a year earlier as a second, paler series */ lastYear?: boolean; /** instead of measures: the biggest accounts in a group, month by month, stacked, with the rest as Other */ split?: TopGroup }
  | { w?: number; h?: number; row?: boolean; id: string; type: "table"; tint?: string; statement: "pl" | "bs" | "both"; compare: "none" | "prior" | "lastYear" | "months"; detail: "summary" | "detailed"; title: string; cols?: string[]; hidden?: string[]; fmt?: Fmt; hideTitles?: boolean; period?: PeriodKind; /** the management accounts rows (margins, finance costs, trade debtors, net current assets) */ layout?: StLayout; /** variances at least this big in both £ and % are highlighted */ material?: { amount: number; pct: number }; /** leave out lines that are nil in every column (default: on for the management layout) */ hideZero?: boolean; /** one part of the statement on its own, by its heading (Fathom's "snippet"), e.g. "Income" */ snippet?: string }
  | { w?: number; h?: number; row?: boolean; id: string; type: "kpis"; title: string; view?: KpiView }
  | { w?: number; h?: number; row?: boolean; id: string; type: "cashflow"; title: string; hideEmpty?: boolean; view?: CashView }
  | { w?: number; h?: number; row?: boolean; id: string; type: "aged"; which: "rec" | "pay"; title: string; hideEmpty?: boolean }
  | { w?: number; h?: number; row?: boolean; id: string; type: "movements"; title: string; group: TopGroup; n: number; /** shown only when the change is at least this much in £ and in % */ amount: number; pct: number; /** a comment against each account, by name */ notes?: Record<string, string>; period?: PeriodKind };
/** `row`: the block starts on a new row, leaving the rest of the row above it empty (Fathom's "Start on a new row"). */
/** How many of the section's 12 columns a block takes: its own width, else a third for key numbers and the full width for the rest. */
export const spanOf = (b: Block): number => (b.type === "line" || b.type === "page" ? 12 : Math.max(2, Math.min(12, Math.round(b.w || (b.type === "key" ? 4 : b.type === "mix" ? 6 : 12)))));
export const CHART_H = 340;
/** An image the report can show: only PNG, JPEG or WebP data is drawn, anything else is left out. */
export const safeImage = (src: unknown): string => (typeof src === "string" && src.length <= IMAGE_MAX && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src) ? src : "");
export const IMAGE_MAX = 400000;
export const chartH = (b: Block): number => Math.max(160, Math.min(700, Math.round(b.h || CHART_H)));
/** `orientation` is only set when this page differs from the report's own; blank follows the report. */
export type Section = { id: string; title: string; blocks: Block[]; orientation?: Orientation; /** a thin border round each component on the page */ outline?: boolean; /** a pale background behind each component */ shade?: boolean };
/** Which way a page runs: its own setting, else the report's. */
export const sectionOrientation = (doc: { orientation: Orientation }, s: { orientation?: Orientation }): Orientation => s.orientation ?? doc.orientation;
export type ReportDoc = {
  id: string; name: string; kind: PeriodKind; /** the month the period ends in; empty = the latest month read */ anchor: string;
  orientation: Orientation; /** series colours for the whole report; blank = the default set */ palette?: string[]; sections: Section[]; disclaimer: boolean; disclaimerText: string;
  look?: Look; /** 2 once the report has moved to the modern look (or was made after it came in), so a look chosen later is kept */ lookV?: 2;
  status: "draft" | "published"; createdAt: string; updatedAt: string; publishedAt?: string; /** where the published copy is kept on OneDrive */ file?: string;
  /** a saved layout to start reports from (kept for the whole practice, not for one client); `note` says what it is for */ template?: boolean; note?: string;
  /** the cover: which logo, and the band at the foot as a colour or a picture */ cover?: Cover;
  /** what the statements are called */ terms?: Terms;
};
export type Cover = { /** what sits at the top of the cover: the client's name in words (the default), a logo, or nothing */ logo?: "name" | "none" | "practice" | "client"; /** where the client's logo is kept on OneDrive */ clientLogo?: string; /** the band at the foot: a colour, or a picture kept on OneDrive */ band?: string; bandImage?: string };
export type Terms = "uk" | "ifrs" | "us";
export const TERMS: Record<Terms, { label: string; pl: string; bs: string }> = {
  uk: { label: "Profit & Loss and Balance Sheet", pl: "Profit & Loss", bs: "Balance Sheet" },
  ifrs: { label: "Income Statement and Statement of Financial Position", pl: "Income Statement", bs: "Statement of Financial Position" },
  us: { label: "Statement of Activities and Statement of Financial Position", pl: "Statement of Activities", bs: "Statement of Financial Position" },
};

let seq = 0;
export const uid = (p = "b") => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const DISCLAIMER = "This report has been prepared from the accounting records available to us at the date shown and has not been audited or reviewed. It is for the use of the business named above only.";

export function newReport(name: string, kind: PeriodKind, anchor: string, orientation: Orientation, now: string): ReportDoc {
  return { id: uid("r"), name: name.trim() || "Report", kind, anchor, orientation, look: "modern", lookV: 2, sections: [{ id: uid("s"), title: "Introduction", blocks: [] }], disclaimer: false, disclaimerText: DISCLAIMER, status: "draft", createdAt: now, updatedAt: now };
}

/** The period in words: "October 2026", "Quarter to October 2026", "Year to October 2026". */
export function periodWords(kind: PeriodKind, anchor: string): string {
  if (!anchor) return "";
  return kind === "month" ? fullMonth(anchor) : `${kind === "quarter" ? "Quarter" : "Year"} to ${fullMonth(anchor)}`;
}

export const moveItem = <T,>(list: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const out = [...list]; const [x] = out.splice(from, 1); out.splice(to, 0, x); return out;
};

// ------------------------------------------------------------------ what can be added

export type BlockPick = { name: string; note: string; make: () => Block };
export type Pick = BlockPick;
const keyNumber = (title: string, measure: string): Block => ({ id: uid(), type: "key", title, measure, compare: "none", spark: false, showDesc: false, desc: "", fmt: {} });
const observation = (): Block => ({ id: uid(), type: "observation", title: "Revenue", left: { measure: "revenue", when: "this" }, op: "gt", right: { measure: "revenue", when: "lastYear" }, thenIcon: "up", thenText: "Positive trend upwards.", elseIcon: "down", elseText: "Negative trend downwards.", hideWhen: "never" });
const top = (title: string, group: TopGroup): Extract<Block, { type: "top" }> => ({ id: uid(), type: "top", title, group, n: 10, order: "top", hideNil: true });
export const TEXT_BLOCKS: BlockPick[] = [
  { name: "Observation with a rule", note: "Says one thing or another depending on the numbers", make: observation },
  { name: "Text", note: "Write your own commentary", make: () => ({ id: uid(), type: "text", style: "paragraph", text: "" }) },
  { name: "Heading", note: "A heading to introduce what follows", make: () => ({ id: uid(), type: "text", style: "heading", text: "" }) },
  { name: "Two columns of text", note: "Text beside text", make: () => ({ id: uid(), type: "columns", left: "", right: "" }) },
  { name: "Observation", note: "Call out one thing the numbers show", make: () => ({ id: uid(), type: "text", style: "observation", title: "Observation", text: "" }) },
  { name: "Executive summary", note: "The headlines, up front", make: () => ({ id: uid(), type: "text", style: "summary", title: "Executive summary", text: "" }) },
  { name: "Line break", note: "A thin line between parts", make: () => ({ id: uid(), type: "line" }) },
  { name: "Page break", note: "Start a new page when printed", make: () => ({ id: uid(), type: "page" }) },
];
const chart = (title: string, measures: string[], months: 13 | 24 | 36 = 13, bars = false): Block => ({ id: uid(), type: "chart", title, measures, months, bars });
export const CHART_BLOCKS: BlockPick[] = [
  { name: "Revenue", note: "Last 13 months", make: () => chart("Revenue", ["revenue"], 13, true) },
  { name: "Revenue, 24 months", note: "Two years, month by month", make: () => chart("Revenue", ["revenue"], 24) },
  { name: "Revenue and profit", note: "Revenue, gross and operating profit", make: () => chart("Revenue and profit", ["revenue", "gross", "operating"]) },
  { name: "Profit", note: "Gross, operating and net profit", make: () => chart("Profit", ["gross", "operating", "net"]) },
  { name: "Margins", note: "Gross, operating and net margin", make: () => chart("Margins", ["gpm", "opm", "npm"]) },
  { name: "Revenue, area", note: "Revenue as a shaded area, with last year as a line", make: () => ({ ...chart("Revenue, area", ["revenue"], 13, false), lastYear: true, opts: { types: ["area"] } }) as Block },
  { name: "Expenses doughnut", note: "The biggest costs as a ring, with the total in the middle", make: () => ({ id: uid(), type: "mix", title: "Expenses", group: "expense", n: 5, donut: true }) as Block },
  { name: "Costs", note: "Cost of sales and expenses", make: () => chart("Costs", ["cos", "expenses"], 13, true) },
  { name: "Cash on hand", note: "Bank balances month by month", make: () => chart("Cash on hand", ["cash"], 13, true) },
  { name: "Debtors and creditors", note: "What is owed to and by the business", make: () => chart("Debtors and creditors", ["debtors", "creditors"]) },
  { name: "Key number", note: "One figure, with an optional comparison and sparkline", make: () => keyNumber("Total revenue", "revenue") },
  { name: "Top 10 Expense accounts", note: "The biggest costs, as bars", make: () => top("Top 10 Expense Accounts", "expense") },
  { name: "Top 10 Revenue accounts", note: "Where the income comes from", make: () => top("Top 10 Revenue Accounts", "income") },
  { name: "KPI results", note: "Every KPI against its target", make: () => ({ id: uid(), type: "kpis", title: "KPI results" }) },
  { name: "Cash flow", note: "Where the cash came from and went", make: () => ({ id: uid(), type: "cashflow", title: "Cash flow" }) },
  { name: "Revenue v Expenses", note: "Bars month by month, with expenses as a share of revenue", make: () => ({ id: uid(), type: "revexp", title: "Revenue v Expenses", months: 13 }) },
  { name: "Current assets mix", note: "A pie of what the current assets are made of", make: () => ({ id: uid(), type: "mix", title: "Current Assets Mix", group: "curAsset", n: 4 }) },
  { name: "Expenses mix", note: "A pie of the biggest costs", make: () => ({ id: uid(), type: "mix", title: "Expenses Mix", group: "expense", n: 5 }) },
  { name: "Revenue breakdown", note: "Revenue accounts as a table, with a pale bar behind each", make: () => ({ ...top("Revenue breakdown", "income"), n: 6, view: "table" as const, w: 6 }) },
  { name: "Income breakdown", note: "Revenue accounts as bars, the largest picked out", make: () => ({ ...top("Income breakdown", "income"), n: 5, w: 6 }) },
  { name: "KPI scorecard", note: "Every KPI by perspective, with result, target and tick or cross", make: () => ({ id: uid(), type: "kpis", title: "KPI scorecard", view: "scorecard" as const }) },
  { name: "KPI wheel", note: "Every KPI round a wheel, with how many are on track", make: () => ({ id: uid(), type: "kpis", title: "KPI explorer", view: "wheel" as const }) },
  { name: "Cash flow waterfall", note: "The cash flow as bars, with the three totals as headlines", make: () => ({ id: uid(), type: "cashflow", title: "Cash flow", view: "waterfall" as const }) },
  { name: "Revenue by account, stacked", note: "The five biggest revenue accounts stacked, month by month", make: () => ({ id: uid(), type: "chart", title: "Revenue by account", measures: ["revenue"], months: 13, freq: "month", previous: 12, bars: true, split: "income", opts: { stack: true, highlight: true } }) },
];
const table = (title: string, statement: "pl" | "bs", compare: "none" | "prior" | "lastYear" | "months", detail: "summary" | "detailed" = "summary"): Extract<Block, { type: "table" }> => ({ id: uid(), type: "table", title, statement, compare, detail });
export const TABLE_BLOCKS: Pick[] = [
  { name: "Profit & Loss", note: "The period on its own", make: () => table("Profit & Loss", "pl", "none") },
  { name: "Profit & Loss vs last period", note: "With the variance", make: () => table("Profit & Loss vs last period", "pl", "prior") },
  { name: "Profit & Loss vs last year", note: "The same period a year earlier", make: () => table("Profit & Loss vs last year", "pl", "lastYear") },
  { name: "Profit & Loss by month", note: "Every month of the year", make: () => table("Profit & Loss by month", "pl", "months") },
  { name: "Detailed Profit & Loss", note: "Every account", make: () => table("Detailed Profit & Loss", "pl", "prior", "detailed") },
  { name: "Both statements", note: "Profit & Loss and Balance Sheet, with last year", make: () => ({ ...table("Financials", "pl", "lastYear"), statement: "both" as const, cols: ["this", "lastYear", "varPct"] }) },
  { name: "Balance Sheet", note: "At the end of the period", make: () => table("Balance Sheet", "bs", "none") },
  { name: "Balance Sheet vs last period", note: "With the movement", make: () => table("Balance Sheet vs last period", "bs", "prior") },
  { name: "Balance Sheet, common size", note: "Against last month, with the change and each line's share of total assets", make: () => ({ ...table("Balance Sheet", "bs", "prior"), cols: ["this", "prior", "var", "varPct", "pctRev"] }) },
  { name: "Profit & Loss vs budget", note: "The month against its budget, with the year to date and its budget beside", make: () => ({ ...table("Profit & Loss", "pl", "none"), cols: ["this", "budget", "var", "varPct", "ytd", "ytdBudget"] }) },
  { name: "KPI trends", note: "Every KPI month by month, the latest shaded", make: () => ({ id: uid(), type: "kpitrend", title: "KPI trends", months: 12 }) },
];

const aged = (which: "rec" | "pay"): Block => ({ id: uid(), type: "aged", which, title: which === "rec" ? "Aged Receivables" : "Aged Payables" });
/** The default materiality for management accounts: a variance or movement of more than £1,000 and 10%. */
export const MATERIAL = { amount: 1000, pct: 10 };
const movements = (): Block => ({ id: uid(), type: "movements", title: "Largest overhead movements", group: "expense", n: 10, ...MATERIAL });
TABLE_BLOCKS.push(
  { name: "Aged Receivables", note: "Who owes the business, by how late", make: () => aged("rec") },
  { name: "Aged Payables", note: "Who the business owes, by how late", make: () => aged("pay") },
  { name: "Significant movements", note: "The biggest changes in overheads on the period before, with a comment against each", make: movements },
);

const tableNamed = (name: string): Pick => TABLE_BLOCKS.find((p) => p.name === name) as Pick;
const chartNamed = (name: string): Pick => CHART_BLOCKS.find((p) => p.name === name) as Pick;

export type Layout = { name: string; note: string; make: () => Block[] };
export const LAYOUTS: Layout[] = [
  { name: "Monthly summary", note: "Summary, profit and loss, revenue and margins", make: () => [
    { id: uid(), type: "text", style: "summary", title: "Executive summary", text: "" }, TABLE_BLOCKS[1].make(), CHART_BLOCKS[0].make(), CHART_BLOCKS[4].make()] },
  { name: "KPI summary", note: "KPI results with a comment", make: () => [chartNamed("KPI results").make(), { id: uid(), type: "text", style: "observation", title: "Observation", text: "" }] },
  { name: "Cash flow analysis", note: "Cash flow, cash on hand and the balance sheet", make: () => [chartNamed("Cash flow").make(), CHART_BLOCKS[6].make(), tableNamed("Balance Sheet vs last period").make()] },
  { name: "Aged Accounts Receivable", note: "Ageing bar and table of customers", make: () => [aged("rec"), { id: uid(), type: "text", style: "observation", title: "Observation", text: "" }] },
  { name: "Aged Accounts Payable", note: "Ageing bar and table of suppliers", make: () => [aged("pay"), { id: uid(), type: "text", style: "observation", title: "Observation", text: "" }] },
  { name: "Revenue charts", note: "Revenue over 13 and 24 months and profit", make: () => [CHART_BLOCKS[0].make(), CHART_BLOCKS[1].make(), CHART_BLOCKS[3].make()] },
  { name: "Full month pack", note: "Everything above, in order", make: () => [
    { id: uid(), type: "text", style: "summary", title: "Executive summary", text: "" }, TABLE_BLOCKS[1].make(), CHART_BLOCKS[2].make(), chartNamed("KPI results").make(), { id: uid(), type: "page" }, chartNamed("Cash flow").make(), tableNamed("Balance Sheet vs last period").make(), { id: uid(), type: "page" }, TABLE_BLOCKS[3].make()] },
];

// ------------------------------------------------------------------ whole-report templates

/** A ready-made report: its sections (one page each), period and orientation. The figures, dates and headings come from the client's figures
 *  and the chosen month when it is drawn, so nothing in a template names a client, a date or an amount. */
export type Template = { name: string; note: string; kind: PeriodKind; orientation: Orientation; disclaimer: boolean; look?: Look; /** the heading it is listed under */ group?: string; sections: () => Section[] };

const sec = (title: string, blocks: Block[]): Section => ({ id: uid("s"), title, blocks });
const note = (title: string, w = 12): Block => ({ id: uid(), type: "text", style: "summary", title, text: "", w });
const card = (title: string, measure: string, compare: "prior" | "lastYear", compare2?: "prior" | "lastYear", w = 4): Extract<Block, { type: "key" }> =>
  ({ id: uid(), type: "key", title, measure, compare, ...(compare2 ? { compare2 } : {}), spark: true, showDesc: false, desc: "", fmt: {}, w, hideEmpty: true });
const mgmt = (title: string, statement: "pl" | "bs", cols: string[], period?: PeriodKind, detail: "summary" | "detailed" = "summary"): Block =>
  ({ id: uid(), type: "table", title, statement, compare: "none", detail, cols, layout: "management", material: { ...MATERIAL }, hideTitles: true, ...(period ? { period } : {}) });
const roll = (title: string, measures: string[], w: number, h: number, extra: Partial<Extract<Block, { type: "chart" }>> = {}): Block =>
  ({ id: uid(), type: "chart", title, measures, months: 13, freq: "month", previous: 12, bars: true, w, h, opts: { labels: false }, ...extra });

export const TEMPLATES: Template[] = [
  {
    name: "Monthly Management Accounts",
    note: "Eight landscape pages for directors: dashboard, month and year-to-date profit and loss, every month of the year, trends, balance sheet, cash and working capital, and the significant movements, with commentary",
    kind: "month", orientation: "landscape", disclaimer: true,
    sections: () => [
      sec("Executive dashboard", [
        card("Revenue", "revenue", "prior", "lastYear"), card("Gross profit", "gross", "prior"), card("Gross margin", "gpm", "prior"),
        card("Net profit", "net", "prior"), card("Net profit margin", "npm", "prior"), card("Cash at bank", "cash", "prior"),
        roll("Revenue, last 12 months", ["revenue"], 4, 230), roll("Net profit, last 12 months", ["net"], 4, 230), roll("Cash at bank, last 12 months", ["cash"], 4, 230, { bars: false }),
        note("Management commentary"),
      ]),
      sec("Profit and loss for the month", [mgmt("The month, against the same month last year", "pl", ["this", "lastYear", "var", "varPct"], "month")]),
      sec("Profit and loss for the year to date", [mgmt("The financial year to date, against the same months last year", "pl", ["this", "lastYear", "var", "varPct"], "year")]),
      sec("Profit and loss by month", [mgmt("Each month of the financial year, with the total to date", "pl", ["months"], "year", "detailed")]),
      sec("Monthly trends", [
        roll("Revenue by month, with last year", ["revenue"], 6, 220, { lastYear: true }),
        roll("Gross profit margin by month", ["gpm"], 6, 220, { bars: false }),
        roll("Net profit by month", ["net"], 6, 220),
        roll("Overheads by month", ["expenses"], 6, 220, { split: "expense", opts: { labels: false, stack: true } }),
        note("Trends"),
      ]),
      sec("Balance sheet", [mgmt("Balances at the month end, the month before and the last financial year end", "bs", ["this", "prior", "var", "yearEnd"], "month")]),
      sec("Cash and working capital", [
        { id: uid(), type: "cashflow", title: "Cash movements for the month", w: 6, hideEmpty: true },
        roll("Cash at bank, last 12 months", ["cash"], 6, 230, { bars: false }),
        card("Debtors", "debtors", "prior", undefined, 3), card("Debtor days", "ardays", "prior", undefined, 3), card("Creditors", "creditors", "prior", undefined, 3), card("Creditor days", "apdays", "prior", undefined, 3),
        card("Current assets", "wcAssets", "prior", undefined, 3), card("Current liabilities", "wcLiab", "prior", undefined, 3), card("Net working capital", "nwc", "prior", undefined, 3), card("Current ratio", "currentRatio", "prior", undefined, 3),
        { id: uid(), type: "aged", which: "rec", title: "Aged Receivables", w: 6, hideEmpty: true }, { id: uid(), type: "aged", which: "pay", title: "Aged Payables", w: 6, hideEmpty: true },
      ]),
      sec("Significant movements and commentary", [
        movements(),
        note("Trading performance", 6), note("Gross margin changes", 6), note("Overhead movements", 6), note("Cash and working capital", 6),
        note("Risks and opportunities", 6), note("Recommended actions", 6),
      ]),
    ],
  },
];

const pick = (list: Pick[], name: string): Block => (list.find((p) => p.name === name) as Pick).make();
const w = (b: Block, width: number, h?: number): Block => ({ ...b, w: width, ...(h ? { h } : {}) });
TEMPLATES.push({
  name: "Monthly report, modern",
  note: "Eight portrait pages in the modern look: headline numbers and charts, debtors and creditors, the cash flow waterfall, profit and loss against budget, the year month by month, the KPI wheel and scorecard, and the balance sheet",
  kind: "month", orientation: "portrait", disclaimer: true, look: "modern",
  sections: () => [
    sec("Overview", [
      w(pick(CHART_BLOCKS, "Revenue v Expenses"), 8, 300), { ...card("Total revenue", "revenue", "prior", undefined, 4), showDesc: true, desc: "The money received for goods sold or services provided in the period." },
      w(pick(CHART_BLOCKS, "Current assets mix"), 6), w(chart("Revenue this financial year", ["revenue"], 13), 6, 250),
      pick(CHART_BLOCKS, "Income breakdown"), pick(CHART_BLOCKS, "Revenue breakdown"),
    ]),
    sec("Debtors and creditors", [aged("rec"), aged("pay")]),
    sec("Cash flow", [pick(CHART_BLOCKS, "Cash flow waterfall"), pick(CHART_BLOCKS, "Revenue by account, stacked")]),
    sec("Profit and loss", [pick(TABLE_BLOCKS, "Profit & Loss vs budget"), note("Commentary")]),
    sec("The year month by month", [table("Profit & Loss by month", "pl", "months"), pick(TABLE_BLOCKS, "KPI trends")]),
    sec("KPIs", [pick(CHART_BLOCKS, "KPI wheel"), note("What the KPIs show")]),
    sec("KPI scorecard", [pick(CHART_BLOCKS, "KPI scorecard")]),
    sec("Balance sheet", [pick(TABLE_BLOCKS, "Balance Sheet, common size"), note("Commentary")]),
  ],
});


// ------------------------------------------------------------------ the standard set: performance reports, analyses and variance reports
// Modelled on the kinds of ready-made report an advisory reporting tool offers. Every page is built from the components above, so each one can be edited after.

type Cmp = "prior" | "lastYear";
const words: Record<"month" | "quarter" | "year", { one: string; Cap: string }> = { month: { one: "month", Cap: "Monthly" }, quarter: { one: "quarter", Cap: "Quarterly" }, year: { one: "year", Cap: "Annual" } };
/** A variance table: the period beside the one it is compared with, the difference in £ and %. */
const vtable = (title: string, statement: "pl" | "bs", cmp: Cmp, period?: PeriodKind, detail: "summary" | "detailed" = "summary"): Block =>
  ({ ...table(title, statement, cmp, detail), cols: ["this", cmp, "var", "varPct"], ...(period ? { period } : {}) });
const kpiCards = (cmp: Cmp, ids: [string, string][], width = 4): Block[] => ids.map(([t, m]) => card(t, m, cmp, undefined, width));

function performance(kind: "month" | "quarter" | "year"): Template {
  const { one, Cap } = words[kind];
  const cmp: Cmp = kind === "year" ? "lastYear" : "prior";
  return {
    name: `${Cap} Performance Report`, group: "Performance reports", kind, orientation: "portrait", disclaimer: true, look: "modern",
    note: `Fifteen pages for the ${one}: the headlines, revenue, profitability, costs, cash flow, working capital, debtors and creditors, profit and loss against ${kind === "year" ? "last year" : `last ${one}`} and budget, the year month by month, the balance sheet and the KPIs`,
    sections: () => [
      sec("Executive summary", [
        { id: uid(), type: "text", style: "summary", title: "Executive summary", text: "" },
        ...kpiCards(cmp, [["Revenue", "revenue"], ["Gross profit", "gross"], ["Net profit", "net"], ["Gross profit margin", "gpm"], ["Net profit margin", "npm"], ["Cash on hand", "cash"]]),
      ]),
      sec("Revenue", [w(pick(CHART_BLOCKS, "Revenue v Expenses"), 12, 280), pick(CHART_BLOCKS, "Income breakdown"), pick(CHART_BLOCKS, "Revenue breakdown"), note("What drove revenue")]),
      sec("Revenue trend", [w(chart("Revenue, two years", ["revenue"], 24), 12, 260), pick(CHART_BLOCKS, "Revenue by account, stacked")]),
      sec("Profitability", [...kpiCards(cmp, [["Gross profit", "gross"], ["Operating profit", "operating"], ["Net profit", "net"]]), w(pick(CHART_BLOCKS, "Profit"), 12, 260), w(pick(CHART_BLOCKS, "Margins"), 12, 240)]),
      sec("Costs", [w(pick(CHART_BLOCKS, "Costs"), 12, 250), w(pick(CHART_BLOCKS, "Expenses mix"), 6), w(pick(CHART_BLOCKS, "Top 10 Expense accounts"), 6), movements()]),
      sec("Cash flow", [pick(CHART_BLOCKS, "Cash flow waterfall"), w(pick(CHART_BLOCKS, "Cash on hand"), 12, 230)]),
      sec("Working capital", [
        ...kpiCards(cmp, [["Debtor days", "ardays"], ["Creditor days", "apdays"], ["Current ratio", "currentRatio"], ["Debtors", "debtors"], ["Creditors", "creditors"], ["Net working capital", "nwc"]]),
        w(pick(CHART_BLOCKS, "Debtors and creditors"), 12, 240),
      ]),
      sec("Aged receivables", [aged("rec"), note("Who to chase")]),
      sec("Aged payables", [aged("pay"), note("What is due")]),
      sec("Profit and loss", [vtable(`Profit & Loss vs ${kind === "year" ? "last year" : `last ${one}`}`, "pl", cmp), note("Commentary")]),
      sec("Profit and loss against budget", [{ ...table("Profit & Loss vs budget", "pl", "none"), cols: ["this", "budget", "var", "varPct", "ytd", "ytdBudget"] }, note("Commentary")]),
      sec("The year month by month", [table("Profit & Loss by month", "pl", "months")]),
      sec("Balance sheet", [pick(TABLE_BLOCKS, "Balance Sheet, common size"), note("Commentary")]),
      sec("KPIs", [pick(CHART_BLOCKS, "KPI scorecard")]),
      sec("KPI trends", [pick(TABLE_BLOCKS, "KPI trends"), note("What the KPIs show")]),
    ],
  };
}
TEMPLATES.push(performance("month"), performance("quarter"), performance("year"));

TEMPLATES.push(
  {
    name: "KPI Analysis", group: "Analysis", kind: "month", orientation: "portrait", disclaimer: true, look: "modern",
    note: "Five pages on the KPIs: the wheel, the scorecard, twelve months of trends, margins and working capital",
    sections: () => [
      sec("KPI overview", [pick(CHART_BLOCKS, "KPI wheel"), note("Summary")]),
      sec("KPI scorecard", [pick(CHART_BLOCKS, "KPI scorecard")]),
      sec("KPI trends", [pick(TABLE_BLOCKS, "KPI trends")]),
      sec("Margins", [...kpiCards("prior", [["Gross profit margin", "gpm"], ["Operating profit margin", "opm"], ["Net profit margin", "npm"]]), w(pick(CHART_BLOCKS, "Margins"), 12, 260), note("Commentary")]),
      sec("Working capital", [...kpiCards("prior", [["Debtor days", "ardays"], ["Creditor days", "apdays"], ["Current ratio", "currentRatio"]]), w(pick(CHART_BLOCKS, "Debtors and creditors"), 12, 240), note("Commentary")]),
    ],
  },
  {
    name: "Revenue Analysis", group: "Analysis", kind: "month", orientation: "portrait", disclaimer: true, look: "modern",
    note: "Three pages on revenue: the headline against last month and last year, two years month by month, and where it comes from",
    sections: () => [
      sec("Revenue", [
        { ...card("Revenue", "revenue", "prior", "lastYear", 6), showDesc: true, desc: "The money received for goods sold or services provided in the period." }, { ...card("Revenue, year to date", "revenue", "lastYear", undefined, 6), period: "year" as const },
        w(roll("Revenue by month, with last year", ["revenue"], 12, 260, { lastYear: true, opts: { labels: false } }), 12), note("Commentary"),
      ]),
      sec("Revenue by account", [pick(CHART_BLOCKS, "Revenue by account, stacked"), pick(CHART_BLOCKS, "Income breakdown"), pick(CHART_BLOCKS, "Revenue breakdown")]),
      sec("Revenue and expenses", [w(pick(CHART_BLOCKS, "Revenue v Expenses"), 12, 300), w(chart("Revenue, two years", ["revenue"], 24), 12, 240)]),
    ],
  },
  {
    name: "Profitability Analysis", group: "Analysis", kind: "month", orientation: "portrait", disclaimer: true, look: "modern",
    note: "Four pages on profit: the headline profits, margins, profit and loss against last year, and the costs behind them",
    sections: () => [
      sec("Profitability", [...kpiCards("prior", [["Gross profit", "gross"], ["Operating profit", "operating"], ["Net profit", "net"]]), w(pick(CHART_BLOCKS, "Revenue and profit"), 12, 280), note("Commentary")]),
      sec("Margins", [...kpiCards("prior", [["Gross profit margin", "gpm"], ["Operating profit margin", "opm"], ["Net profit margin", "npm"]]), w(pick(CHART_BLOCKS, "Margins"), 12, 280)]),
      sec("Profit and loss", [vtable("Profit & Loss vs last year", "pl", "lastYear"), note("Commentary")]),
      sec("Costs", [w(pick(CHART_BLOCKS, "Expenses mix"), 6), w(pick(CHART_BLOCKS, "Top 10 Expense accounts"), 6), movements()]),
    ],
  },
  {
    name: "Cash Flow Analysis", group: "Analysis", kind: "month", orientation: "portrait", disclaimer: true, look: "modern",
    note: "Three pages on cash: where it came from and went, cash on hand, and the balance sheet movements behind it",
    sections: () => [
      sec("Cash flow", [pick(CHART_BLOCKS, "Cash flow waterfall"), note("Commentary")]),
      sec("Cash on hand", [...kpiCards("prior", [["Cash on hand", "cash"], ["Net working capital", "nwc"], ["Current ratio", "currentRatio"]]), w(pick(CHART_BLOCKS, "Cash on hand"), 12, 260), w(pick(CHART_BLOCKS, "Debtors and creditors"), 12, 240)]),
      sec("Balance sheet movements", [vtable("Balance Sheet vs last month", "bs", "prior"), note("Commentary")]),
    ],
  },
  {
    name: "Aged Receivables and Payables", group: "Analysis", kind: "month", orientation: "portrait", disclaimer: true, look: "modern",
    note: "Two pages: who owes the business and who it owes, by how late, with a comment on each",
    sections: () => [
      sec("Aged receivables", [card("Debtor days", "ardays", "prior", undefined, 6), card("Debtors", "debtors", "prior", undefined, 6), aged("rec"), note("Who to chase")]),
      sec("Aged payables", [card("Creditor days", "apdays", "prior", undefined, 6), card("Creditors", "creditors", "prior", undefined, 6), aged("pay"), note("What is due")]),
    ],
  },
);

/** A variance report: profit and loss and the balance sheet, each beside what it is compared with, and a page of commentary. */
const variance = (name: string, note_: string, kind: PeriodKind, pl: Block, bs: Block): Template => ({
  name, group: "Variance reports", kind, orientation: "portrait", disclaimer: true, look: "modern", note: note_,
  sections: () => [sec("Profit and loss", [pl, note("Commentary")]), sec("Balance sheet", [bs, note("Commentary")])],
});
TEMPLATES.push(
  variance("This month vs Budget", "Two pages: the month's profit and loss against its budget, with the year to date against its own, then the balance sheet against last month", "month",
    { ...table("Profit & Loss vs budget", "pl", "none", "detailed"), cols: ["this", "budget", "var", "varPct", "ytd", "ytdBudget"] }, vtable("Balance Sheet vs last month", "bs", "prior")),
  variance("This month vs Last month", "Two pages: the month's profit and loss and balance sheet against the month before, account by account", "month",
    vtable("Profit & Loss vs last month", "pl", "prior", undefined, "detailed"), vtable("Balance Sheet vs last month", "bs", "prior", undefined, "detailed")),
  variance("This quarter vs Last quarter", "Two pages: the quarter's profit and loss and balance sheet against the quarter before", "quarter",
    vtable("Profit & Loss vs last quarter", "pl", "prior", undefined, "detailed"), vtable("Balance Sheet vs last quarter", "bs", "prior", undefined, "detailed")),
  variance("This year vs Last year", "Two pages: the financial year's profit and loss and balance sheet against the year before", "year",
    vtable("Profit & Loss vs last year", "pl", "lastYear", undefined, "detailed"), vtable("Balance Sheet vs last year", "bs", "lastYear", undefined, "detailed")),
  variance("Rolling 12 months vs Last year", "Two pages: the 12 months to the report's month against the 12 months before, and the balance sheet against a year earlier", "month",
    vtable("Profit & Loss, 12 months vs the 12 before", "pl", "lastYear", "rolling", "detailed"), vtable("Balance Sheet vs a year earlier", "bs", "lastYear", undefined, "detailed")),
);
for (const t of TEMPLATES) t.group ||= t.name === "Monthly Management Accounts" ? "Management accounts" : "Performance reports";

/** A new draft from a template, for a month (empty = the latest month read). */
export function fromTemplate(t: Template, name: string, anchor: string, now: string): ReportDoc {
  return { ...newReport(name || t.name, t.kind, anchor, t.orientation, now), sections: t.sections(), disclaimer: t.disclaimer, look: t.look || "management" };
}

/** Reports and saved templates made before the modern look move to it once; after that the look chosen in Report settings is kept. */
export function upgradeLook(r: ReportDoc): ReportDoc {
  return r.lookV === 2 ? r : { ...r, look: "modern", lookV: 2 };
}

/** A copy to work on from a published report: new ids, back to a draft. */
export function copyReport(r: ReportDoc, now: string): ReportDoc {
  return { ...JSON.parse(JSON.stringify(r)), id: uid("r"), name: `${r.name} (copy)`, status: "draft", createdAt: now, updatedAt: now, publishedAt: undefined, file: undefined };
}

/** Clears the written commentary (paragraphs and summaries), for new words. */
function clearWords(c: ReportDoc): ReportDoc {
  for (const s of c.sections) for (const b of s.blocks) {
    if (b.type === "text" && (b.style === "paragraph" || b.style === "summary" || b.style === "observation")) b.text = "";
    if (b.type === "movements") delete b.notes;
  }
  return c;
}
const fresh = (c: ReportDoc, now: string): ReportDoc => ({ ...c, id: uid("r"), status: "draft", createdAt: now, updatedAt: now, publishedAt: undefined, file: undefined });

/** A built-in template as a saved one, to change: the person's own copy, which they can edit and duplicate. */
export function customise(t: Template, now: string): ReportDoc {
  return { ...fromTemplate(t, `${t.name} (custom)`, "", now), template: true, note: t.note };
}
/** A saved template from a report: the same layout, with its commentary cleared. */
export function asTemplate(r: ReportDoc, now: string): ReportDoc {
  return { ...fresh(clearWords(JSON.parse(JSON.stringify(r)) as ReportDoc), now), name: `${r.name} template`, anchor: "", template: true, note: r.note || "" };
}
/** A copy of a saved template. */
export function copyTemplate(t: ReportDoc, now: string): ReportDoc {
  return { ...fresh(JSON.parse(JSON.stringify(t)) as ReportDoc, now), name: `${t.name} (copy)`, template: true };
}
/** A new draft report from a saved template, for a month and orientation. */
export function fromSaved(t: ReportDoc, name: string, anchor: string, orientation: Orientation, now: string): ReportDoc {
  return { ...fresh(JSON.parse(JSON.stringify(t)) as ReportDoc, now), name: name || t.name, anchor, orientation, template: undefined, note: undefined };
}

/** Next period's report from this one: the same layout, one period on, with the written commentary (paragraphs and summaries) cleared for new words. */
export function nextCopy(r: ReportDoc, now: string, latest: string): ReportDoc {
  const base = r.anchor || latest;
  const step = r.kind === "month" ? 1 : r.kind === "quarter" ? 3 : 12;
  const moved = base ? addMonths(base, step) : "";
  const anchor = moved && latest && moved <= latest ? moved : "";
  const was = periodWords(r.kind, base), will = periodWords(r.kind, anchor || latest);
  const c = clearWords(JSON.parse(JSON.stringify(r)) as ReportDoc);
  return { ...c, id: uid("r"), name: was && r.name.includes(was) ? r.name.replace(was, will) : `${r.name} (next)`, anchor, status: "draft", createdAt: now, updatedAt: now, publishedAt: undefined, file: undefined };
}

/** The latest month figures exist for, unless the report names one. */
export const anchorFor = (r: { anchor?: ReportDoc["anchor"] }, months: string[]) => (r.anchor && months.includes(r.anchor) ? r.anchor : months[months.length - 1] || "");
export const shiftAnchor = (m: string, n: number) => addMonths(m, n);
