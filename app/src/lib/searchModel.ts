// The search box's rules, kept apart from the screen so they can be tested: which style each person uses,
// the filter chips, how results are grouped (a client's open jobs sit under it), recent items and highlighting.
import { fmtDate } from "./domain";

/** Spotlight: a centred box with the results. Preview: a wider box that also shows the selected result's details. */
export type SearchStyle = "spotlight" | "preview";
export const SEARCH_STYLES: [SearchStyle, string, string][] = [
  ["preview", "With a preview", "A wider box. The right side shows the selected client, job or task, with buttons, so you often don't need to open it."],
  ["spotlight", "Spotlight", "A smaller box with just the results. Quick to jump somewhere."],
];
export const searchStyleKeyFor = (me: string) => `search.style.${me.trim().toLowerCase()}`;
export const readSearchStyle = (v: unknown): SearchStyle => (v === "spotlight" ? "spotlight" : "preview");

export type Filter = "all" | "clients" | "jobs" | "tasks" | "comms" | "meetings" | "commands";
export const FILTERS: [Filter, string][] = [
  ["all", "All"], ["clients", "Clients"], ["jobs", "Jobs"], ["tasks", "Tasks"], ["comms", "Emails & letters"], ["meetings", "Meetings"], ["commands", "Commands"],
];
/** Tab moves to the next chip, Shift+Tab the one before; both wrap round. */
export function nextFilter(f: Filter, back = false): Filter {
  const i = FILTERS.findIndex(([k]) => k === f);
  const n = FILTERS.length;
  return FILTERS[(i + (back ? n - 1 : 1)) % n][0];
}

export type Kind = "client" | "job" | "task" | "comm" | "meeting" | "command";
export const FILTER_OF: Record<Kind, Exclude<Filter, "all">> = { client: "clients", job: "jobs", task: "tasks", comm: "comms", meeting: "meetings", command: "commands" };
const TITLE: Record<Exclude<Filter, "all">, string> = { clients: "Clients", jobs: "Jobs", tasks: "Tasks", comms: "Emails & letters", meetings: "Meetings", commands: "Commands" };
const ORDER: Exclude<Filter, "all">[] = ["commands", "clients", "jobs", "tasks", "comms", "meetings"];

export type Tone = "late" | "warn" | "ok" | "";
export interface Found {
  kind: Kind; key: string; title: string; sub: string; score: number;
  clientKey?: string;
  /** a deadline or due date, for the late / due-soon chip and for ordering a client's jobs */
  due?: string;
  /** a shorter name, when shown under its client (e.g. "VAT · 31 Oct 2026") */
  short?: string;
}
export type Line =
  | { type: "hit"; id: string; found: Found; child?: boolean }
  | { type: "more"; id: string; clientKey: string; count: number };
export interface Section { filter: Exclude<Filter, "all">; title: string; total: number; lines: Line[]; seeAll: boolean }

/** A chip for a date: "12d late", "due 3 Jan" within a week, or just the date. */
export function dueChip(due: string | undefined, today: string): { text: string; tone: Tone } | null {
  if (!due) return null;
  const d = String(due).slice(0, 10);
  const days = Math.round((Date.parse(d) - Date.parse(today)) / 86400000);
  if (Number.isNaN(days)) return null;
  if (days < 0) return { text: `${-days}d late`, tone: "late" };
  if (days === 0) return { text: "due today", tone: "warn" };
  if (days <= 7) return { text: `due ${fmtDate(d)}`, tone: "warn" };
  return { text: fmtDate(d), tone: "" };
}

const byDue = (a: Found, b: Found) => String(a.due || "9999").localeCompare(String(b.due || "9999")) || a.title.localeCompare(b.title);
const byScore = (a: Found, b: Found) => b.score - a.score || a.title.localeCompare(b.title);

/**
 * Put the matches into sections. With All: a few of each, and under each matching client its open jobs
 * (soonest first, three at most, then "Show all"); jobs already shown under their client aren't repeated.
 * With one filter: up to 50 of that kind.
 */
export function arrange(found: Found[], filter: Filter, jobsOf: (clientKey: string) => Found[]): { sections: Section[]; counts: Record<Filter, number> } {
  const counts = { all: found.length } as Record<Filter, number>;
  for (const f of ORDER) counts[f] = found.filter((x) => FILTER_OF[x.kind] === f).length;
  const sections: Section[] = [];
  if (filter !== "all") {
    const list = found.filter((x) => FILTER_OF[x.kind] === filter).sort(filter === "commands" ? () => 0 : byScore);
    if (list.length) sections.push({ filter, title: TITLE[filter], total: list.length, seeAll: false, lines: list.slice(0, 50).map((f) => ({ type: "hit", id: `${f.kind}:${f.key}`, found: f })) });
    return { sections, counts };
  }
  const shownJobs = new Set<string>();
  for (const f of ORDER) {
    const list = found.filter((x) => FILTER_OF[x.kind] === f).sort(f === "commands" ? () => 0 : byScore);
    if (!list.length) continue;
    const lines: Line[] = [];
    if (f === "clients") {
      for (const c of list.slice(0, 4)) {
        lines.push({ type: "hit", id: `client:${c.key}`, found: c });
        const jobs = jobsOf(c.key).slice().sort(byDue);
        for (const j of jobs.slice(0, 3)) { lines.push({ type: "hit", id: `job:${j.key}`, found: j, child: true }); shownJobs.add(j.key); }
        if (jobs.length > 3) lines.push({ type: "more", id: `more:${c.key}`, clientKey: c.key, count: jobs.length });
      }
      sections.push({ filter: f, title: TITLE[f], total: list.length, seeAll: list.length > 4, lines });
      continue;
    }
    const rest = f === "jobs" ? list.filter((j) => !shownJobs.has(j.key)) : list;
    if (!rest.length) continue;
    const cap = f === "commands" ? 5 : 4;
    sections.push({ filter: f, title: TITLE[f], total: list.length, seeAll: rest.length > cap, lines: rest.slice(0, cap).map((x) => ({ type: "hit", id: `${x.kind}:${x.key}`, found: x })) });
  }
  return { sections, counts };
}

/** Recent things opened from search, newest first, no repeats. */
export type Recent = { kind: Kind; key: string };
export const RECENT_KEY = "pp.search.recent";
export function pushRecent(list: Recent[], item: Recent, max = 8): Recent[] {
  if (item.kind === "command") return list;
  return [item, ...list.filter((r) => !(r.kind === item.kind && r.key === item.key))].slice(0, max);
}
export function readRecent(raw: string | null): Recent[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((r) => r && typeof r.key === "string" && r.kind in FILTER_OF && r.kind !== "command").slice(0, 8) : [];
  } catch { return []; }
}

/** Split a title so the words typed can be shown in bold. Plain text pieces only: never markup. */
export function highlight(title: string, words: string[]): { text: string; hit: boolean }[] {
  const ws = words.map((w) => w.toLowerCase()).filter(Boolean);
  if (!ws.length) return [{ text: title, hit: false }];
  const lower = title.toLowerCase();
  const on = new Array<boolean>(title.length).fill(false);
  for (const w of ws) {
    let i = lower.indexOf(w);
    while (i >= 0) { for (let k = i; k < i + w.length; k++) on[k] = true; i = lower.indexOf(w, i + w.length); }
  }
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < title.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === on[i]) last.text += title[i]; else out.push({ text: title[i], hit: on[i] });
  }
  return out;
}

/** The first part of some long text, cut at a word, for the preview. */
export function snippet(text: string, max = 220): string {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30))}…`;
}
