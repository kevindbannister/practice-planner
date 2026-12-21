import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Ctx, DEFAULT_PREFS, Prefs, activeFilters, jobLanes, laneText, arrangeText, chipKind, csvTable, filterLines, groupLines, lineOf,
  readPrefs, recordsText, viewOf, picksFor, quickFilters, readyViews, arrangeShort, CLEAR_FILTERS, rangeText, untilDate, sortLines, orderWords, fixPrefs, totals, whenText, workload,
} from "../src/lib/jobsView";
import { Row } from "../src/lib/schema";
import { readDefs } from "../src/lib/customFields";

const today = "2026-12-14"; // a Monday
const stages: Record<string, Row[]> = {
  ACCS_LTD: [1, 2, 3, 4, 5].map((n) => ({ StageNo: n, Title: ["Records in", "Records checked", "Prepare draft", "Manager review", "File"][n - 1] })),
  VAT: [{ StageNo: 1, Title: "Import" }, { StageNo: 2, Title: "Reconcile" }, { StageNo: 3, Title: "Submit" }],
};
const ctx: Ctx = {
  today, tightDays: 21,
  clientName: (k) => ({ C1: "Harbour Joinery Ltd", C2: "Moss Architects", C3: "Calder Bakery" } as Record<string, string>)[k] || "",
  serviceName: (k) => ({ ACCS_LTD: "Accounts", VAT: "VAT return" } as Record<string, string>)[k] || "",
  statutory: () => true, stages: (k) => stages[k] || [], doer: (j) => String(j.Who || ""), owner: (j) => String(j.Owner || ""),
  hours: (j) => Number(j.EstimateHours || 2), waitingForClient: (j) => j.Waiting === true, finalising: () => false,
};
const p = (x: Partial<Prefs> = {}): Prefs => ({ ...DEFAULT_PREFS, ...x });
const job = (o: Row): Row => ({ Key: "J" + Math.random(), Status: "Open", StageNo: 1, ...o });

test("next deadline: internal first unless ignored, statutory label, hold and overdue states", () => {
  const j = job({ ClientKey: "C1", ServiceKey: "ACCS_LTD", InternalDeadline: "2026-12-18", Deadline: "2026-12-31", StageNo: 3, RecordsReceived: "2026-12-02", Who: "Tom" });
  const l = lineOf(j, ctx, p());
  assert.equal(l.date, "2026-12-18");
  assert.equal(l.dateKind, "Internal");
  assert.equal(l.state, "soon");
  assert.equal(whenText(l), "in 4 days");
  assert.equal(l.stageName, "Prepare draft");
  assert.equal(l.lastStage, "Records checked");
  assert.equal(l.status, "progress");
  assert.equal(l.progress, 40);
  const s = lineOf(j, ctx, p({ dateUse: "statutory" }));
  assert.equal(s.date, "2026-12-31");
  assert.equal(s.dateKind, "Statutory");
  const late = lineOf(job({ ClientKey: "C2", ServiceKey: "VAT", Deadline: "2026-12-07" }), ctx, p());
  assert.equal(late.state, "overdue");
  assert.equal(whenText(late), "7 days late");
  assert.equal(late.status, "start");
  const held = lineOf(job({ ClientKey: "C3", ServiceKey: "VAT", Deadline: "2026-12-07", Status: "On hold", HoldKind: "Client", HoldReason: "bank statements" }), ctx, p());
  assert.equal(held.state, "hold");
  assert.equal(held.status, "hold");
  assert.equal(chipKind(held), "Waiting on Client");
  assert.equal(whenText(held), "bank statements");
  assert.equal(filterLines([held], p({ ignoreHolds: true }), today).length, 0); // ignored altogether
  assert.equal(filterLines([held], p(), today).length, 1);
  // an internal date after the statutory one is ignored
  assert.equal(lineOf(job({ InternalDeadline: "2027-02-01", Deadline: "2027-01-31" }), ctx, p()).dateKind, "Statutory");
  // planned day
  assert.equal(lineOf(job({ PlannedDate: "2026-12-16", Deadline: "2027-01-31" }), ctx, p({ dateUse: "planned" })).dateKind, "Planned");
  assert.equal(lineOf(job({ ServiceKey: "VAT", Waiting: true, StageNo: 2 }), ctx, p()).status, "client");
  assert.equal(lineOf(job({ Status: "Complete", CompletedDate: "2026-12-01" }), ctx, p()).state, "done");
});

test("records text", () => {
  assert.equal(recordsText(lineOf(job({ RecordsReceived: "2026-12-02" }), ctx, p())), "Received 2 Dec");
  assert.equal(recordsText(lineOf(job({ ChaseCount: 2 }), ctx, p())), "Chased 2 times");
  assert.equal(recordsText(lineOf(job({}), ctx, p())), "Not received");
});

const sample = () => [
  job({ Key: "a", ClientKey: "C1", ServiceKey: "ACCS_LTD", Deadline: "2026-12-31", Who: "Tom", Fee: 1450, StageNo: 2 }),
  job({ Key: "b", ClientKey: "C2", ServiceKey: "VAT", Deadline: "2026-12-07", Who: "Amy", Fee: 180 }),
  job({ Key: "c", ClientKey: "C3", ServiceKey: "ACCS_LTD", Deadline: "2027-05-31", Who: "Tom", Fee: 1100, Priority: "urgent" }),
  job({ Key: "d", ClientKey: "C3", ServiceKey: "VAT", Deadline: "2026-12-18", Status: "On hold", Who: "Amy" }),
  job({ Key: "e", ClientKey: "C1", ServiceKey: "VAT", Status: "Complete" }),
].map((j) => lineOf(j, ctx, p()));

test("filters: search, types, due, status, person, days ahead, completed", () => {
  const ls = sample();
  assert.deepEqual(filterLines(ls, p(), today).map((l) => l.key), ["a", "b", "c", "d"]);
  assert.deepEqual(filterLines(ls, p({ showDone: true }), today).map((l) => l.key), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(filterLines(ls, p({ search: "calder" }), today).map((l) => l.key), ["c", "d"]);
  assert.deepEqual(filterLines(ls, p({ types: ["VAT"] }), today).map((l) => l.key), ["b", "d"]);
  assert.deepEqual(filterLines(ls, p({ due: "overdue" }), today).map((l) => l.key), ["b"]);
  assert.deepEqual(filterLines(ls, p({ due: "soon" }), today).map((l) => l.key), ["a", "b"]);
  assert.deepEqual(filterLines(ls, p({ due: "hold" }), today).map((l) => l.key), ["d"]);
  assert.deepEqual(filterLines(ls, p({ person: "tom" }), today).map((l) => l.key), ["a", "c"]);
  assert.deepEqual(filterLines(ls, p({ days: 30 }), today).map((l) => l.key), ["a", "b", "d"]);
  assert.deepEqual(filterLines(ls, p({ status: ["hold"] }), today).map((l) => l.key), ["d"]);
});

test("the order is described with its direction and second order", () => {
  assert.equal(orderWords({ order: "deadline", order2: "", desc: false }, true), "deadline");
  assert.equal(orderWords({ order: "client", order2: "deadline", desc: true }, true), "client, z to a, then deadline");
  assert.equal(orderWords({ order: "priority", order2: "", desc: false }, false), "Priority");
  assert.match(arrangeText("list", p({ order: "client", desc: true })), /ordered by client, z to a/);
});

test("new view settings are read safely", () => {
  const r = readPrefs({ cardSize: "huge", hideEmpty: "yes", order: "client", order2: "client", desc: 1 });
  assert.deepEqual([r.cardSize, r.hideEmpty, r.order2, r.desc], ["comfortable", false, "", false]);
  const ok = readPrefs({ cardSize: "compact", hideEmpty: true, order: "client", order2: "deadline", desc: true });
  assert.deepEqual([ok.cardSize, ok.hideEmpty, ok.order2, ok.desc], ["compact", true, "deadline", true]);
});

test("ordering and grouping", () => {
  const ls = filterLines(sample(), p(), today);
  assert.deepEqual(sortLines(ls, "deadline").map((l) => l.key), ["b", "d", "a", "c"]);
  assert.deepEqual(sortLines(ls, "priority").map((l) => l.key), ["c", "b", "a", "d"]);
  assert.deepEqual(sortLines(ls, "client").map((l) => l.client), ["Calder Bakery", "Calder Bakery", "Harbour Joinery Ltd", "Moss Architects"]);
  // the same with the defaults for direction and a second order
  assert.deepEqual(sortLines(ls, "deadline", "", false).map((l) => l.key), ["b", "d", "a", "c"]);
  assert.deepEqual(sortLines(ls, "deadline", "", true).map((l) => l.key), ["c", "a", "d", "b"]);
  assert.deepEqual(sortLines(ls, "client", "", true).map((l) => l.client), ["Moss Architects", "Harbour Joinery Ltd", "Calder Bakery", "Calder Bakery"]);
  // Calder Bakery's two jobs: by deadline normally, by priority when asked
  const calder = (then: Parameters<typeof sortLines>[2]) => sortLines(ls, "client", then).filter((l) => l.client === "Calder Bakery").map((l) => l.key);
  assert.deepEqual(calder("deadline"), ["d", "c"]);
  assert.deepEqual(calder("priority"), ["c", "d"]);
  const byType = groupLines(sortLines(ls, "deadline"), "type", today);
  assert.deepEqual(byType.map((g) => [g.label, g.lines.length, g.fee]), [["Accounts", 2, 2550], ["VAT return", 2, 180]]);
  const byWeek = groupLines(sortLines(ls, "deadline"), "week", today);
  assert.deepEqual(byWeek.map((g) => g.label), ["Overdue", "Week of Monday 14 Dec (this week)", "Week of Monday 28 Dec", "Week of Monday 31 May"]);
  assert.equal(byWeek[0].tone, "overdue");
  assert.deepEqual(groupLines(ls, "status", today).map((g) => g.label), ["Not started", "In progress", "On hold"]);
  assert.deepEqual(groupLines(ls, "person", today).map((g) => g.label), ["Amy", "Tom"]);
  assert.equal(groupLines(ls, "none", today).length, 1);
  assert.deepEqual(groupLines([], "none", today), []);
});

test("totals, filter chips and the arrangement line", () => {
  const ls = filterLines(sample(), p(), today);
  assert.deepEqual(totals(ls), { count: 4, overdue: 1, soon: 1, hold: 1, fee: 2730 });
  const chips = activeFilters(p({ search: " moss ", due: "overdue", types: ["VAT"], person: "Tom", days: 30 }), (k) => (k === "VAT" ? "VAT return" : k), today);
  assert.deepEqual(chips.map((c) => `${c.label}: ${c.value}`), ["Search: moss", "Due: Overdue only", "Job types: VAT return", "Person: Tom", "Days ahead: 30"]);
  assert.deepEqual(chips[0].clear, { search: "" });
  assert.equal(activeFilters(p(), String, today).length, 0);
  assert.deepEqual(activeFilters(p({ until: "xmas", days: 30 }), String, today).map((c) => `${c.label}: ${c.value}`), ["Due by: Xmas (31 Dec 2026)"]);
  assert.equal(arrangeText("board", p({ group: "type" })), "Columns by job type · ordered by deadline");
  assert.equal(arrangeText("board", p({ group: "status", lane: "client", sublane: "type" })), "Columns by status · ordered by deadline · rows by client, then job type");
  // rows are a board thing: the list's wording doesn't change
  assert.equal(arrangeText("list", p({ group: "week", lane: "client" })), "Grouped by week due · ordered by deadline");
  assert.equal(arrangeText("list", p({ group: "none", order: "client" })), "No grouping · ordered by client");
  assert.equal(arrangeText("list", p({ group: "week", compact: true })), "Compact rows · Grouped by week due · ordered by deadline");
  assert.match(arrangeText("workload", p()), /next deadline/);
});

test("saved preferences are read safely", () => {
  assert.deepEqual(readPrefs(null), DEFAULT_PREFS);
  const r = readPrefs({ group: "nonsense", order: "priority", days: -4, types: ["VAT", 3], due: "hold", status: "zzz", show: { fee: true, stage: false }, ignoreHolds: "yes" });
  assert.equal(r.group, "type");
  assert.equal(r.order, "priority");
  assert.equal(r.days, 365);
  assert.deepEqual(r.types, ["VAT"]);
  assert.equal(r.due, "hold");
  assert.deepEqual(r.status, []);
  assert.equal(r.ignoreHolds, false);
  assert.deepEqual(r.show, { stage: false, records: true, status: true, team: true, fee: true });
  assert.equal(readPrefs({ days: 99999 }).days, 3650);
  assert.equal(readPrefs({ compact: true }).compact, true);
  assert.equal(readPrefs({}).compact, false);
});

test("the old Table view is the compact list", () => {
  assert.deepEqual(viewOf("table"), { view: "list", compact: true });
  assert.deepEqual(viewOf("board"), { view: "board" });
  assert.deepEqual(viewOf(undefined), { view: "list" });
  assert.deepEqual(viewOf("nonsense"), { view: "list" });
  // the Calendar view is gone (jobs on a calendar are in Plan › Month): an old address falls back to the list
  assert.deepEqual(viewOf("calendar"), { view: "list" });
});

test("workload: hours by person and week, overdue first, holds and far dates left out", () => {
  const ls = filterLines(sample(), p(), today);
  const w = workload(ls, today, 3, () => 37.5);
  assert.deepEqual(w.columns.map((c) => c.label), ["Overdue", "This week", "w/c 21 Dec", "w/c 28 Dec"]);
  assert.deepEqual(w.rows.map((r) => r.person), ["Amy", "Tom"]);
  const amy = w.rows[0], tom = w.rows[1];
  assert.deepEqual(amy.cells[0].lines.map((l) => l.key), ["b"]);
  assert.equal(amy.cells[0].hours, 2);
  assert.equal(amy.cells[1].lines.length, 0); // on hold isn't counted
  assert.deepEqual(tom.cells[3].lines.map((l) => l.key), ["a"]); // 31 Dec is in the week of 28 Dec
  assert.equal(tom.cells.flatMap((c) => c.lines).length, 1); // May is beyond the grid
  assert.equal(tom.cells[1].capacity, 37.5);
});

test("export table", () => {
  const t = csvTable(filterLines(sample(), p(), today));
  assert.equal(t[0][0], "Client");
  assert.equal(t.length, 5);
  assert.equal(t[1][0], "Harbour Joinery Ltd");
  assert.equal(t[1][9], "2 of 5");
});

test("show jobs due by a date, Xmas (31 Dec) or 31 January instead of days ahead", () => {
  assert.equal(untilDate(p({ days: 10 }), today), "2026-12-24");
  assert.equal(untilDate(p({ until: "xmas" }), today), "2026-12-31");
  assert.equal(untilDate(p({ until: "jan31" }), today), "2027-01-31");
  assert.equal(untilDate(p({ until: "xmas" }), "2026-12-31"), "2026-12-31");
  assert.equal(untilDate(p({ until: "xmas" }), "2027-01-01"), "2027-12-31"); // rolls on once passed
  assert.equal(untilDate(p({ until: "jan31" }), "2027-02-01"), "2028-01-31");
  assert.equal(untilDate(p({ until: "jan31" }), "2027-01-31"), "2027-01-31");
  assert.equal(untilDate(p({ until: "2027-02-20" }), today), "2027-02-20");
  assert.equal(rangeText(p({ days: 30 }), today), "next 30 days");
  assert.equal(rangeText(p({ until: "jan31" }), today), "due by 31 January (31 Jan 2027)");
  assert.equal(rangeText(p({ until: "2027-02-20" }), today), "due by 20 Feb 2027");
  const byDays = filterLines(sample(), p({ days: 30 }), today).map((l) => l.key);
  assert.deepEqual(filterLines(sample(), p({ days: 1, until: "2027-01-13" }), today).map((l) => l.key), byDays);
  assert.equal(readPrefs({ until: "xmas" }).until, "xmas");
  assert.equal(readPrefs({ until: "2027-02-20" }).until, "2027-02-20");
  assert.equal(readPrefs({ until: "soon" }).until, "");
  assert.equal(readPrefs({}).until, "");
});

test("menu helpers: quick filters, due this week, ready-made views, folded summary", () => {
  const q = quickFilters(p(), "Tom");
  assert.deepEqual(q.map((x) => x.label), ["My jobs", "Overdue", "Due this week", "With the client"]);
  assert.deepEqual(q[0].patch, { person: "Tom" });
  const on = quickFilters(p({ person: "tom", due: "week", status: ["client"] }), "Tom");
  assert.deepEqual(on.map((x) => x.on), [true, false, true, true]);
  assert.deepEqual(on[0].patch, { person: "" });
  assert.deepEqual(on[2].patch, { due: "all" });
  assert.deepEqual(on[1].patch, { due: "overdue" });
  assert.deepEqual(quickFilters(p(), "").map((x) => x.key), ["overdue", "week", "client"]);
  // due this week: dated by Sunday, not overdue or on hold
  const week = filterLines(sample(), p({ due: "week" }), today);
  assert.ok(week.every((l) => l.date && l.date <= "2026-12-20" && l.state !== "overdue" && l.state !== "hold"));
  assert.equal(readPrefs({ due: "week" }).due, "week");
  // the old "ignore internal deadlines" switch reads as the statutory deadline
  assert.equal(readPrefs({ ignoreInternal: true }).dateUse, "statutory");
  assert.equal(readPrefs({ ignoreInternal: true, dateUse: "planned" }).dateUse, "planned");
  const r = readyViews("Tom", p({ show: { ...DEFAULT_PREFS.show, fee: true } }));
  assert.deepEqual(r.map((v) => `${v.name}/${v.view}`), ["My week/list", "Waiting on clients/board", "Up to 31 January/list"]);
  assert.equal(r[0].prefs.person, "Tom");
  assert.equal(r[0].prefs.show.fee, true);
  assert.equal(readyViews("", p()).length, 2);
  assert.equal(arrangeShort("list", p({ group: "week" })), "Week due · Deadline");
  assert.equal(arrangeShort("list", p({ group: "none", compact: true, dateUse: "statutory" })), "No grouping · Deadline · Statutory · Compact");
  assert.equal(arrangeShort("workload", p()), "Next deadline");
  assert.equal(CLEAR_FILTERS.until, "");
});

test("the Xmas and 31 January picks show from September until their date", () => {
  const keys = (d: string) => picksFor(d).map((u) => u.short).join("|");
  assert.equal(keys("2026-08-31"), "");
  assert.equal(keys("2026-09-01"), "Xmas|31 Jan");
  assert.equal(keys("2026-12-31"), "Xmas|31 Jan");
  assert.equal(keys("2027-01-01"), "31 Jan");
  assert.equal(keys("2027-01-31"), "31 Jan");
  assert.equal(keys("2027-02-01"), "");
  assert.equal(keys("2027-06-15"), "");
});

test("a due-by date cuts off jobs on hold and jobs with no date too", () => {
  const ls = [
    job({ Key: "sa-hold", ClientKey: "C1", ServiceKey: "VAT", Deadline: "2027-01-31", Status: "On hold", HoldKind: "client" }),
    job({ Key: "sa-open", ClientKey: "C2", ServiceKey: "VAT", Deadline: "2027-01-31" }),
    job({ Key: "dec", ClientKey: "C3", ServiceKey: "VAT", Deadline: "2026-12-20" }),
    job({ Key: "nodate", ClientKey: "C3", ServiceKey: "VAT" }),
  ].map((j) => lineOf(j, ctx, p()));
  assert.equal(ls[0].state, "hold");
  const keys = (x: Partial<Prefs>) => filterLines(ls, p(x), today).map((l) => l.key).sort().join(",");
  assert.equal(keys({ until: "xmas" }), "dec");
  assert.equal(keys({ until: "jan31" }), "dec,sa-hold,sa-open");
  assert.equal(keys({ days: 30 }), "dec,nodate");
  assert.equal(keys({}), "dec,nodate,sa-hold,sa-open");
});

test("board rows: by client, then job type, each row with the same columns", () => {
  const ls = filterLines(sample(), p(), today);
  const by = jobLanes(ls, p({ group: "status", lane: "client", sublane: "type" }), today);
  assert.deepEqual(by.map((l) => `${l.label}:${l.items.map((x) => x.key).sort().join("")}`), ["Calder Bakery:cd", "Harbour Joinery Ltd:a", "Moss Architects:b"]);
  const twoJobs = by.find((l) => l.items.length === 2)!;
  assert.equal(twoJobs.subs.length, 2);
  assert.ok(twoJobs.subs.every((s) => s.key.startsWith(`${twoJobs.key}/`)));
  // no rows, rows the same as the columns, and sub-rows the same as the rows or columns all add nothing
  assert.deepEqual(jobLanes(ls, p({ lane: "none" }), today), []);
  assert.deepEqual(jobLanes(ls, p({ group: "client", lane: "client" }), today), []);
  assert.ok(jobLanes(ls, p({ group: "status", lane: "client", sublane: "client" }), today).every((l) => l.subs.length === 0));
  assert.ok(jobLanes(ls, p({ group: "status", lane: "client", sublane: "status" }), today).every((l) => l.subs.length === 0));
  assert.equal(laneText("client", "person", "status"), "rows by client, then person");
  assert.equal(laneText("status", "person", "status"), "");
});

test("grouping by client, and saved row choices are read safely", () => {
  const g = groupLines(filterLines(sample(), p(), today), "client", today);
  assert.deepEqual(g.map((x) => `${x.label}:${x.lines.length}`), ["Calder Bakery:2", "Harbour Joinery Ltd:1", "Moss Architects:1"]);
  assert.equal(readPrefs({}).lane, "none");
  assert.deepEqual([readPrefs({ lane: "client", sublane: "type" }).lane, readPrefs({ lane: "client", sublane: "type" }).sublane], ["client", "type"]);
  assert.equal(readPrefs({ lane: "nonsense", sublane: "type" }).sublane, "none");
  assert.equal(readPrefs({ lane: "client", sublane: 7 }).sublane, "none");
});

test("jobs grouped, ordered and exported by your own fields", () => {
  const defs = readDefs([{ label: "Complexity", type: "choice", appliesTo: "job", options: ["Simple", "Hard"] }, { label: "Lines", type: "number", appliesTo: "job" }]);
  const vals: Record<string, Record<string, string>> = { A: { complexity: "Hard", lines: "50" }, B: { complexity: "Simple", lines: "900" }, C: { lines: "7" } };
  const c = { ...ctx, custom: (k: string) => vals[k] || {} };
  const ls = ["A", "B", "C"].map((k) => lineOf(job({ Key: k, ClientKey: "C1", ServiceKey: "VAT", Deadline: "2026-12-20" }), c, p()));
  assert.deepEqual(ls[0].custom, { complexity: "Hard", lines: "50" });
  assert.deepEqual(groupLines(ls, "cf:complexity", today, defs).map((g) => [g.label, g.lines.map((l) => l.key).join("")]), [["Simple", "B"], ["Hard", "A"], ["Complexity: not set", "C"]]);
  assert.deepEqual(sortLines(ls, "cf:lines", "", true, defs).map((l) => l.key), ["B", "A", "C"]);
  assert.match(arrangeText("board", p({ group: "cf:complexity", order: "cf:lines", desc: true }), defs), /Columns by Complexity · ordered by Lines, largest first/);
  const csv = csvTable(ls, defs);
  assert.deepEqual(csv[0].slice(-2), ["Complexity", "Lines"]);
  assert.deepEqual(csv[1].slice(-2), ["Hard", "50"]);
  // a saved view naming a field that's since been removed falls back
  const fixed = fixPrefs(p({ group: "cf:gone", lane: "cf:lines", order: "cf:gone", fields: ["lines", "gone"] }), defs, "type");
  assert.deepEqual([fixed.group, fixed.lane, fixed.order, fixed.fields], ["type", "none", "deadline", ["lines"]], "a number field can't make rows either");
  assert.deepEqual(readPrefs({ group: "cf:complexity", order2: "cf:lines", fields: ["lines"], showEmpty: true }).fields, ["lines"]);
  assert.equal(readPrefs({ group: "cf:Not OK" }).group, "type");
});
