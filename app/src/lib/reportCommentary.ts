// AI commentary for a report section: what goes to the AI, and what is kept of its answer.
//
// Only figures go: each measure the section shows (and the usual headline ones) for this period, the period before and the same period a
// year earlier, with standard labels such as "Revenue". The client's name is never sent; the names of the client's own accounts go only
// when the person ticks that box. The answer is a draft in the report's own text markup (see lib/reportText): it may name figures as tags
// such as {{revenue}} so the number is worked out by the app, and stays right when the report is run again. Tags the app doesn't know,
// links and anything else are taken out here before it reaches the page, and the text is marked as an AI draft until someone checks it.
import { measureById } from "./analysis";
import { measureValue, periodMonthsFor, topAccounts } from "./reportComponents";
import { Block, Section, When, periodWords } from "./reportBuilder";
import type { PeriodKind, ReportData } from "./reportData";

/** Shown with each headline, whatever the section holds. */
const CORE = ["revenue", "gross", "gpm", "expenses", "operating", "net", "cash", "debtors", "creditors"];
const WHENS: When[] = ["this", "prior", "lastYear"];

export type CommentFigure = { key: string; label: string; unit: string; this?: number; prior?: number; lastYear?: number };
export type CommentLine = { group: string; name: string; this: number; prior: number };
export type CommentPack = { period: string; periodKind: PeriodKind; section: string; focus: string[]; figures: CommentFigure[]; lines?: CommentLine[]; length: "short" | "medium" };

/** The measures a section's components show, in the order they appear. */
export function sectionMeasures(blocks: Block[]): string[] {
  const out: string[] = [];
  const add = (m?: string) => { if (m && measureById(m) && !out.includes(m)) out.push(m); };
  for (const b of blocks) {
    if (b.type === "chart") b.measures.forEach(add);
    else if (b.type === "key") add(b.measure);
    else if (b.type === "observation") { add(b.left.measure); if ("measure" in b.right) add((b.right as { measure?: string }).measure); }
    else if (b.type === "table") ["revenue", "cos", "gross", "expenses", "operating", "net", ...(b.statement !== "pl" ? ["cash", "debtors", "creditors", "equity"] : [])].forEach(add);
    else if (b.type === "kpis" || b.type === "kpitrend") ["gpm", "opm", "npm", "currentRatio", "ardays", "apdays"].forEach(add);
    else if (b.type === "revexp") ["revenue", "expenses", "net"].forEach(add);
    else if (b.type === "aged") add(b.which === "rec" ? "debtors" : "creditors");
    else if (b.type === "cashflow") add("cash");
    else if ((b.type === "top" || b.type === "mix" || b.type === "movements") && b.group === "income") add("revenue");
    else if ((b.type === "top" || b.type === "mix" || b.type === "movements") && b.group === "expense") add("expenses");
  }
  return out;
}

const round = (v: number | undefined, unit: string) => (v === undefined || !isFinite(v) ? undefined : unit === "money" ? Math.round(v) : Math.round(v * 10) / 10);

/** What is sent for one section. `accounts` adds the biggest revenue and expense accounts by name. */
export function commentaryPack(section: Section, d: ReportData, kind: PeriodKind, anchor: string, endMonth: number, o: { accounts?: boolean; length?: "short" | "medium" } = {}): CommentPack {
  const focus = sectionMeasures(section.blocks);
  const keys = [...focus, ...CORE.filter((k) => !focus.includes(k))];
  const months = (w: When) => periodMonthsFor(kind, anchor, endMonth, w);
  const figures = keys.flatMap((key): CommentFigure[] => {
    const m = measureById(key)!;
    const f: CommentFigure = { key, label: m.label, unit: m.unit };
    for (const w of WHENS) f[w] = round(measureValue(d, key, months(w)), m.unit);
    return f.this === undefined && f.prior === undefined && f.lastYear === undefined ? [] : [f];
  });
  const pack: CommentPack = { period: periodWords(kind, anchor), periodKind: kind, section: (section.title || "").slice(0, 80), focus, figures, length: o.length || "short" };
  if (o.accounts) {
    pack.lines = (["income", "expense"] as const).flatMap((g) => {
      const before = new Map(topAccounts(d, g, months("prior"), 50, "top", false).map((r) => [r.name, r.amount]));
      return topAccounts(d, g, months("this"), 6, "top", true).map((r) => ({ group: g === "income" ? "Revenue" : "Expenses", name: r.name.slice(0, 60), this: Math.round(r.amount), prior: Math.round(before.get(r.name) || 0) }));
    });
  }
  return pack;
}

/** The AI's answer, made safe for the page: known figure tags kept, others shown as a gap to fill, links reduced to their words, and
 *  only the markup the report's text understands. */
export function cleanCommentary(text: string, known: string[]): string {
  const ok = new Set(known);
  return String(text || "")
    .replace(/\r/g, "")
    .replace(/\{\{\s*([a-zA-Z]+)(?::(this|prior|lastYear))?\s*\}\}/g, (_, k: string, w?: string) => (ok.has(k) ? `{{${k}${w && w !== "this" ? `:${w}` : ""}}}` : "[figure]"))
    .replace(/\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1")
    .replace(/<[^>\n]*>/g, "")
    .replace(/^#{3,}\s+/gm, "## ")
    .replace(/^[ \t]*[*•][ \t]+/gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 4000);
}
