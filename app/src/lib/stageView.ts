// Where each open job is, stage by stage, for one type of work: the strip under a Work by type row on Home, the Stage progress
// widget and the stage cards. Also the Home widgets a person has added, and the Deadlines address that lists the jobs at a stage.
// Nothing here touches SharePoint or the screen.
import type { Row } from "./schema";
import { daysBetween, fmtDate, isOnHold } from "./domain";
import { Scope, inScope } from "./jobBands";
import { isWaitStage } from "./waiting";

/** One stage of a type of work and the open jobs sitting at it. `late`: how many of them are past their deadline. */
export type StageCell = { no: number; title: string; wait: boolean; jobs: Row[]; late: number };
/** `other`: jobs at a stage number the type of work no longer has (a stage was taken out). */
export type StageView = { cells: StageCell[]; other: Row[]; total: number };

const isLate = (job: Row, today: string) => { const d = String(job.Deadline || ""); return !!d && d.slice(0, 10) < today.slice(0, 10); };

/** The jobs of one type of work spread over its stages, in stage order. Held jobs are left out unless asked for. */
export function stageView(jobs: Row[], stages: Row[], today: string, includeHolds = false): StageView {
  const ordered = [...stages].sort((a, b) => Number(a.StageNo) - Number(b.StageNo));
  const cells: StageCell[] = ordered.map((s) => ({ no: Number(s.StageNo), title: String(s.Title || `Stage ${s.StageNo}`), wait: isWaitStage(s), jobs: [], late: 0 }));
  const other: Row[] = [];
  let total = 0;
  for (const j of jobs) {
    if (!includeHolds && isOnHold(j as { Status?: string })) continue;
    total++;
    const no = Number(j.StageNo || 1);
    const cell = cells.find((c) => c.no === no);
    if (!cell) { other.push(j); continue; }
    cell.jobs.push(j);
    if (isLate(j, today)) cell.late++;
  }
  // most pressing first inside each stage: late, then soonest deadline, then no deadline
  const order = (a: Row, b: Row) => String(a.Deadline || "9999").localeCompare(String(b.Deadline || "9999"));
  for (const c of cells) c.jobs.sort(order);
  other.sort(order);
  return { cells, other, total };
}

/** How dark a stage's block is: by how many jobs are at it compared with the busiest stage (0 to 3), or -1 when none are. */
export const countLevel = (count: number, max: number): number => (count > 0 ? Math.min(3, Math.floor((count / Math.max(1, max)) * 3.999)) : -1);
/** How dark a stage's piece of a progress bar is: by how far through the work it comes (0 to 3). */
export const progressLevel = (index: number, of: number): number => (of <= 1 ? 0 : Math.min(3, Math.floor((index / of) * 4)));

/** A job's deadline in a few words, for the lists that open from a number or a stage. */
export function dueText(job: Row, today: string): { text: string; late: boolean } {
  const d = String(job.Deadline || "").slice(0, 10);
  if (!d) return { text: "No deadline", late: false };
  const n = daysBetween(today, d);
  if (n < 0) return { text: `${-n} day${n === -1 ? "" : "s"} late`, late: true };
  if (n === 0) return { text: "Due today", late: false };
  return { text: `Due ${fmtDate(d, { year: false })}`, late: false };
}

/* ---------- the jobs at a stage, listed on Deadlines ---------- */

export type StageQuery = { type: string; stage: number; scope: Scope; holds: boolean };

export function stageLink(q: StageQuery): string {
  const p = new URLSearchParams({ type: q.type, stage: String(q.stage), scope: q.scope });
  if (q.holds) p.set("holds", "1");
  return `#/plan/deadlines?${p.toString()}`;
}

export function readStageQuery(p: URLSearchParams): StageQuery | undefined {
  const type = p.get("type") || "";
  const stage = Math.floor(Number(p.get("stage")));
  if (!type || !p.get("stage") || !Number.isFinite(stage) || stage < 1 || p.get("band")) return undefined;
  const scope = p.get("scope");
  return { type, stage, scope: scope === "jobs" || scope === "mine" ? scope : "everyone", holds: p.get("holds") === "1" };
}

/** The jobs a stage count on Home is made of, worked out the same way, so the list matches the number. */
export function jobsAtStage(q: StageQuery, o: { jobs: Row[]; user: string; clientOf: (clientKey: string) => Row | undefined; stagesFor: (serviceKey: string) => Row[]; clientStages: Row[] }): Row[] {
  const stages = o.stagesFor(q.type);
  return o.jobs.filter((j) => String(j.ServiceKey || "") === q.type && Number(j.StageNo || 1) === q.stage
    && (q.holds || !isOnHold(j as { Status?: string }))
    && inScope(q.scope, o.user, j, o.clientOf(String(j.ClientKey || "")), stages, o.clientStages));
}

/* ---------- the widgets a person has added to Home ---------- */

/** The other Home sections, each now a widget a person adds: in the order they show on the page. */
export const SECTION_WIDGETS = [
  ["today", "Today", "The work planned for today, as cards from the plan."],
  ["decide", "Needs a decision", "Late work, missed plans, clients to speak to, and work on hold that needs a look."],
  ["soon", "Due in the next 14 days", "Deadlines coming up, day by day."],
  ["week", "This week", "Hours planned each day against the time you have."],
  ["months", "Next 6 months", "Work due each month against the time you have."],
  ["types", "Open work by type", "How many open jobs of each type, with how many are late or due within 30 days."],
  ["feed", "From your clients", "What clients have done since the last working day, and records still to come in."],
  ["checklists", "Checklists", "Checklists in progress."],
  ["time", "Time to log", "Days with time still to record."],
  ["projects", "Business projects to look at", "Your own business projects that need attention."],
] as const;
export type SectionWidget = (typeof SECTION_WIDGETS)[number][0];
const SECTION_KEYS: readonly string[] = SECTION_WIDGETS.map(([k]) => k);

/** `bars`: the Stage progress widget and the types of work it shows. `cards`: a stage card for each of these types of work.
 *  `sections`: the other Home sections this person has added. */
export type HomeWidgets = { bars: { on: boolean; services: string[] }; cards: string[]; sections: SectionWidget[] };
export const NO_WIDGETS: HomeWidgets = { bars: { on: false, services: [] }, cards: [], sections: [] };

const keys = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 80))].slice(0, 40) : []);

export function readWidgets(raw: unknown): HomeWidgets {
  if (!raw || typeof raw !== "object") return { bars: { on: false, services: [] }, cards: [], sections: [] };
  const o = raw as Record<string, unknown>;
  const b = (o.bars && typeof o.bars === "object" ? o.bars : {}) as Record<string, unknown>;
  return { bars: { on: b.on === true, services: keys(b.services) }, cards: keys(o.cards), sections: keys(o.sections).filter((k) => SECTION_KEYS.includes(k)) as SectionWidget[] };
}
