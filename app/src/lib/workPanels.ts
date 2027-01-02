// The filters in the Work sections' panels: which rows each one shows, and the link that turns it on. Kept apart from the
// pages so the counts in the panel and the rows on the page always agree.

/** A section's list address with its filters (empty ones left out). */
export function listHref(section: string, q: Record<string, string | number | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return `#/${section}${s ? `?${s}` : ""}`;
}

// ---- Tax: each client's Self Assessment return for the year
export type TaxShow = "" | "not-started" | "in-progress" | "ready" | "submitted" | "overdue";
export const TAX_SHOW: Exclude<TaxShow, "">[] = ["not-started", "in-progress", "ready", "submitted", "overdue"];
export function taxShows(r: { state?: string; late?: boolean }, show: TaxShow): boolean {
  switch (show) {
    case "not-started": return !r.state;
    case "in-progress": return r.state === "draft";
    case "ready": return r.state === "final";
    case "submitted": return r.state === "submitted";
    case "overdue": return !!r.late;
    default: return true;
  }
}

// ---- Working papers: each client's papers for their current period
export type PapersShow = "" | "not-started" | "in-progress" | "finished" | "no-year-end";
export const PAPERS_SHOW: Exclude<PapersShow, "">[] = ["not-started", "in-progress", "finished", "no-year-end"];
export function papersShows(r: { done?: number; total?: number; yearEnd?: string }, show: PapersShow): boolean {
  const done = r.done || 0, total = r.total || 0;
  switch (show) {
    case "not-started": return !!r.yearEnd && done === 0;
    case "in-progress": return done > 0 && done < total;
    case "finished": return total > 0 && done >= total;
    case "no-year-end": return !r.yearEnd;
    default: return true;
  }
}

// ---- Payroll: each PAYE scheme
export type PayrollShow = "" | "problems" | "waiting" | "no-paydays";
export function payrollShows(r: { bad: number; waiting: number; anyPayday: boolean }, show: PayrollShow): boolean {
  switch (show) {
    case "problems": return r.bad > 0;
    case "waiting": return r.waiting > 0;
    case "no-paydays": return !r.anyPayday;
    default: return true;
  }
}

/** How many rows each filter would show. */
export function countShows<R, S extends string>(rows: R[], shows: readonly S[], test: (r: R, s: S) => boolean): Record<S, number> {
  const out = {} as Record<S, number>;
  for (const s of shows) out[s] = rows.filter((r) => test(r, s)).length;
  return out;
}
