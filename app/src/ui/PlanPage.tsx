// The planning board: a working week of days with capacity, and a tray of unplanned
// work. Drag cards between days (or back to the tray); click a card to edit it.
// On a phone the week becomes a strip of days: tap one to see it, or drag a card onto it.
import { TasksPage } from "./TasksPage";
import { PayrollCalendarPage } from "./PayrollCalendar";
import { TaskInbox } from "./TaskInbox";
import { Unblock } from "./Unblock";
import { WorkOverview } from "./WorkOverview";
import { WorkReports } from "./WorkReports";
import { MonthView } from "./MonthView";
import React, { PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { Job, Task, fmtDate, fmtHours, holdAlert, holdLabel, isOnHold, jobState, resumePatch, todayIso } from "../lib/domain";
import { addDays, latestInTime, mondayOf, plannedLate, weekday } from "../lib/planning";
import { dayHours, usualTypeKey } from "../lib/dayTypes";
import { Icon, PlanSection, PlanTabs, useRoute } from "./bits";
import { elementsUrl } from "../lib/elements";
import { DoneView } from "./DoneView";
import { TodayView } from "./TodayView";
import { PlanningHistory } from "./PlanningHistory";
import { Timesheet } from "./Timesheet";
import { TimeFinance } from "./TimeFinance";
import { RoutineBar } from "./Routines";
import { ConflictCard, useMakeClientDay } from "./Conflicts";
import { useTodayModel } from "./useTodayModel";
import { findConflicts } from "../lib/today";
import { ProjectsView } from "./ProjectsView";
import { categoryOf, isBusinessTask } from "../lib/projects";
import { DeadlinesView } from "./DeadlinesView";
import { MonthsView } from "./MonthsView";
import { useData, useIndex } from "./data";
import { taskAsJob, useEditor } from "./Editors";
import { useBoardDrag } from "./useBoardDrag";
import { TypeFilter, TypeOption, useRememberedTypes } from "./TypeFilter";
import { useCalendar } from "./Calendar";
import { svcClass } from "../lib/serviceColour";
import { readSetting } from "./data";
import { useRisk } from "./riskKit";
import { assess } from "../lib/work/readiness";
import { plannable } from "../lib/work/planning";
import { readTask } from "../lib/work/model";
import { Candidate, DEFAULT_FILL, LOOK_AHEAD_DAYS, Skipped, Suggestion, suggestPlan } from "../lib/autoplan";
import { waitingForRecords } from "../lib/chase";
import { stageLabel } from "../lib/stages";
import { Row } from "../lib/schema";
import { compareInDay, placeInDay } from "../lib/dayOrder";
import { HourCard, HoursView } from "./HoursView";
import { hhmm } from "../lib/calendar";
import { progress, readSubtasks } from "../lib/subtasks";
import { inFinalise, planHours, waitState, waitingForClient } from "../lib/waiting";
import { CardField, CardOptions, useCardFields } from "./CardOptions";
import { DragProps, Item, PlanCard, UnplannedStrip, UnplannedTray, state, usePlanItems, usePlanTray } from "./PlanTray";
import { createPortal } from "react-dom";
import { useMenuExtraSlot } from "./StripSlot";
import { useSideFolded } from "./RailExtras";
import { useMedia } from "./PageMenu";
import { Switch } from "./JobsPage";
import { PlanMenu, TrayCard } from "./PlanMenu";
import { PlanQuick, firstFreeDay, readQuick } from "../lib/work/planMenu";
import { Horizon } from "../lib/trayFilter";
import { CombinedInbox } from "./CombinedInbox";

function useNarrow(query = "(max-width: 720px)"): boolean {
  const get = () => typeof matchMedia === "function" && matchMedia(query).matches;
  const [narrow, setNarrow] = useState(get);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return narrow;
}

type Show = "all" | "compliance" | "other";

export function PlanPage() {
  const { parts } = useRoute();
  if (parts[1] === "today" || parts[1] === "inbox" || parts[1] === "unblock") return (
    <>
      <TodayView />
      <div className="page" style={{ paddingTop: 0 }}>
        <PlanSection id="inbox" title="Inbox: everything that needs you" open={parts[1] === "inbox"} key={`i${parts[1]}`}><CombinedInbox /><h3 className="ci-file-h">Tasks to file</h3><TaskInbox /></PlanSection>
        <PlanSection id="unblock" title="What can I unblock?" open={parts[1] === "unblock"} key={`u${parts[1]}`}><Unblock /></PlanSection>
      </div>
    </>
  );
  if (parts[1] === "payroll") return <PayrollCalendarPage clientKey={parts[2]} />;
  if (parts[1] === "overview") return <WorkOverview />;
  if (parts[1] === "reports") return <WorkReports />;
  if (parts[1] === "month") return <MonthView />;
  if (parts[1] === "rolling") return <MonthView rolling />;
  if (parts[1] === "months") return <MonthsView />;
  if (parts[1] === "deadlines") return <DeadlinesView />;
  if (parts[1] === "tasks") return <TasksPage />;
  if (parts[1] === "done" || parts[1] === "history") return (
    <>
      <DoneView />
      <div className="page" style={{ paddingTop: 0 }}><PlanSection id="history" title="Planning history" open={parts[1] === "history"} key={`h${parts[1]}`}><PlanningHistory /></PlanSection></div>
    </>
  );
  if (parts[1] === "projects") return <ProjectsView />;
  if (parts[1] === "chase") { window.location.hash = "#/chase"; return null; }
  if (parts[1] === "timesheet") return <Timesheet />;
  if (parts[1] === "time") return <TimeFinance tab={parts[2] || ""} />;
  return <WeekView />;
}

function WeekView() {
  const { data, settings, update, updateMany, saveSetting } = useData();
  const idx = useIndex();
  const { open } = useEditor();
  const today = todayIso();
  // opened from a day in the Month view: start on that day's week
  const [week, setWeek] = useState(() => { try { const j = sessionStorage.getItem("pp.plan.jump"); if (j) { sessionStorage.removeItem("pp.plan.jump"); return mondayOf(j); } } catch { /* ignore */ } return mondayOf(today); });
  const [show, setShow] = useState<Show>("all");
  const [error, setError] = useState<string>();
  const [toast, setToast] = useState<{ text: string; undo?: () => void }>();
  const toastTimer = useRef(0);
  const narrow = useNarrow();
  const [plan, setPlan] = useState<{ week: string; suggestions: Suggestion[]; skipped: Skipped[]; includeWaiting: boolean } | null>(null);
  const [accepting, setAccepting] = useState(false);
  const fillPct = (readSetting<number>(data.settings, "planFill") ?? DEFAULT_FILL) / 100;

  const days = [0, 1, 2, 3, 4].map((i) => addDays(week, i));
  const [picked, setPicked] = useState<string>();
  const [view, setViewState] = useState<"hours" | "cards">(() => {
    try {
      return localStorage.getItem("pp.plan.view") === "cards" ? "cards" : "hours";
    } catch {
      return "hours";
    }
  });
  const setView = (v: "hours" | "cards") => {
    setViewState(v);
    try {
      localStorage.setItem("pp.plan.view", v);
    } catch {
      /* this visit only */
    }
  };
  // "Fit to screen": the hours are squeezed so a whole day fits without scrolling the page (on by default; the choice is remembered)
  const [fit, setFitState] = useState<boolean>(() => { try { return localStorage.getItem("pp.plan.fit") !== "0"; } catch { return true; } });
  const setFit = (v: boolean) => { setFitState(v); try { localStorage.setItem("pp.plan.fit", v ? "1" : "0"); } catch { /* this visit only */ } };
  const [fields, toggleField, resetFields] = useCardFields();
  const [showDone, setShowDoneState] = useState<boolean>(() => {
    try {
      return localStorage.getItem("pp.plan.done") !== "0";
    } catch {
      return true;
    }
  });
  const setShowDone = (v: boolean) => {
    setShowDoneState(v);
    try {
      localStorage.setItem("pp.plan.done", v ? "1" : "0");
    } catch {
      /* this visit only */
    }
  };
  const [slide, setSlide] = useState<"" | "next" | "prev">("");
  const swipe = useRef<{ x: number; y: number; cancelled: boolean } | null>(null);
  /** Move a week on or back; on a phone the same weekday stays selected. */
  const changeWeek = (by: number) => {
    setWeek((w) => addDays(w, 7 * by));
    setPicked((p) => (p ? addDays(p, 7 * by) : undefined));
    setSlide(by > 0 ? "next" : "prev");
    window.setTimeout(() => setSlide(""), 260);
  };
  // swipe left or right across the days on a phone to change week
  const swipeProps = {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      swipe.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, cancelled: false } : null;
    },
    onTouchMove: () => {
      if (swipe.current && document.body.classList.contains("is-dragging")) swipe.current.cancelled = true;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = swipe.current;
      swipe.current = null;
      if (!s || s.cancelled || document.body.classList.contains("is-dragging")) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) changeWeek(dx < 0 ? 1 : -1);
    },
  };
  const shownDay = picked && days.includes(picked) ? picked : days.includes(today) ? today : days[0];
  // on a phone, once the day strip sticks under the top bar, a small month label hangs below it
  const stripRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!narrow) return setStuck(false);
    const check = () => {
      const el = stripRef.current;
      if (!el) return;
      const top = parseFloat(getComputedStyle(el).top) || 0;
      setStuck(el.getBoundingClientRect().top <= top + 1 && window.scrollY > 0);
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [narrow]);

  const { items, mapJob, mapTask } = usePlanItems();

  const shownKind = items.filter((i) => (show === "all" ? true : show === "compliance" ? i.compliance : !i.compliance));
  const visible = shownKind.filter((i) => !i.held); // on-hold work is off the board
  const byDay = new Map(days.map((d) => [d, visible.filter((i) => i.planned === d).sort(compareInDay)]));
  // finished work stays on its day, ticked off: the day it was planned for, or the day it was finished
  const asDone = (i: Item, day: string, finished?: string): Item => ({ ...i, done: true, doneOn: finished, planned: day, waiting: false, finalise: false, held: false, urgent: false });
  const doneItems: Item[] = [
    ...data.jobs.filter((j) => j.Status === "Complete" && days.includes(String(j.PlannedDate || j.CompletedDate || "")))
      .map((j) => asDone(mapJob(j), String(j.PlannedDate || j.CompletedDate), j.CompletedDate)),
    ...data.tasks.filter((t) => t.Status === "Done" && days.includes(String(t.PlannedDate || t.CompletedDate || "")))
      .map((t) => asDone(mapTask(t), String(t.PlannedDate || t.CompletedDate), t.CompletedDate)),
  ].filter((i) => (show === "all" ? true : show === "compliance" ? i.compliance : !i.compliance));
  const doneOn = (d: string) => doneItems.filter((i) => i.planned === d).sort((a, b) => String(a.row.StartTime || "").localeCompare(String(b.row.StartTime || "")) || a.client.localeCompare(b.client));
  // preparing already done (the job's now with the client, or being finalised), shown on its day
  const preparedOn = (d: string) => items.filter((i) => i.kind === "job" && i.finalise && (i.row as Job).PreparedOn === d);
  const preparedLoad = (d: string) => preparedOn(d).reduce((t, i) => t + (Number((i.row as Job).PreparedHours) || 0), 0);
  const activePlan = plan && plan.week === week ? plan : null;
  const suggestedKeys = new Set(activePlan?.suggestions.map((s) => s.key));
  const suggestedOn = (d: string) =>
    (activePlan?.suggestions || []).filter((s) => s.day === d).map((s) => ({ s, item: items.find((i) => i.key === s.key)! })).filter((x) => x.item);
  const typeKey = (i: Item) => (i.kind === "task" ? "TASK" : (i.row as Job).ServiceKey || "OTHER");
  const inTray = (i: Item) => !i.planned || (i.planned < today && !days.includes(i.planned));
  const tray = usePlanTray({ items: shownKind, today, inTray, suggestedKeys });
  // the unplanned work sits in the secondary menu when it's showing (a wide screen with the menu open), else beside the week
  const menuSlot = useMenuExtraSlot();
  const folded = useSideFolded();
  const wideMenu = useMedia("(min-width: 901px)");
  const inMenu = !!menuSlot && wideMenu && !folded && !narrow;
  const [quick, setQuickState] = useState<PlanQuick>(() => { try { return readQuick(localStorage.getItem("pp.plan.quick")); } catch { return "all"; } });
  const setQuick = (q: PlanQuick) => { setQuickState(q); try { localStorage.setItem("pp.plan.quick", q); } catch { /* this visit only */ } };
  // planned on an earlier day and not finished: still has a day in the planner, so it can be taken back off
  const missed = visible
    .filter((i) => i.planned && i.planned < today)
    .sort((a, b) => String(a.planned).localeCompare(String(b.planned)) || (a.deadline || "9999").localeCompare(b.deadline || "9999"));
  // planned for a day after the deadline, so it would be late
  const lateItems = visible
    .filter((i) => !i.held && !i.done && plannedLate(i.row))
    .sort((a, b) => String(plannedLate(a.row)!.deadline).localeCompare(plannedLate(b.row)!.deadline));
  const [lateOpen, setLateOpen] = useState(true);
  const [missedOpen, setMissedOpen] = useState(true);
  const [unplanning, setUnplanning] = useState(false);

  const cal = useCalendar();
  const usualHours = (d: string) => dayHours(d, settings).client; // the day's type decides how much is for client work
  const capacity = (d: string) => cal.capacityFor(d, usualHours(d)); // less meetings, when the calendar is connected
  // change what kind of day one day is; going back to the usual type for that weekday clears the change
  const setDayType = async (d: string, key: string) => {
    const next = { ...settings.overrides };
    const keep = addDays(today, -30);
    for (const k of Object.keys(next)) if (k < keep) delete next[k]; // old changes no longer matter
    if (key === usualTypeKey(weekday(d), settings)) delete next[d];
    else next[d] = key;
    await saveSetting("dayOverrides", next);
  };
  // client work counts against the day's client hours; business project tasks against its business hours
  const load = (d: string) => (byDay.get(d) || []).filter((i) => !i.business).reduce((t, i) => t + i.hours, 0) + preparedLoad(d) + doneOn(d).filter((i) => !i.business).reduce((t, i) => t + i.hours, 0);
  const bizLoad = (d: string) => (byDay.get(d) || []).filter((i) => i.business).reduce((t, i) => t + i.hours, 0) + doneOn(d).filter((i) => i.business).reduce((t, i) => t + i.hours, 0);
  /** "1h of 7h 30m for the business", shown only when the day has business hours or business work on it. */
  const bizText = (d: string) => {
    const used = bizLoad(d), avail = dayHours(d, settings).business;
    if (!used && !avail) return "";
    return `${fmtHours(used) || "0h"} of ${fmtHours(avail) || "0h"} for the business${used > avail ? ` · ${fmtHours(used - avail)} over` : ""}`;
  };
  const suggestedLoad = (d: string) => suggestedOn(d).reduce((t, x) => t + x.item.hours, 0);
  const weekHours = days.reduce((t, d) => t + load(d), 0);
  const weekCapacity = days.reduce((t, d) => t + capacity(d), 0);
  const overDays = days.filter((d) => load(d) > capacity(d)).length;
  const tightPlanned = days.flatMap((d) => byDay.get(d) || []).filter((i) => ["tight", "overdue"].includes(state(i, today))).length;
  const dueSoonUnplanned = items.filter((i) => !i.held && !i.waiting && !i.planned && i.deadline && i.deadline <= addDays(today, 30)).length;

  const say = (text: string, undo?: () => void) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = window.setTimeout(() => setToast(undefined), 5000);
  };
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  /** Saves DayOrder (and the moved card's day) for a day's new order, jobs and tasks in their own lists. */
  const saveOrder = async (changes: { item: Item; patch: Row }[]) => {
    const jobs = changes.filter((c) => c.item.kind === "job").map((c) => ({ row: c.item.row, patch: c.patch }));
    const tasks = changes.filter((c) => c.item.kind === "task").map((c) => ({ row: c.item.row, patch: c.patch }));
    if (jobs.length) await updateMany("Jobs", jobs);
    if (tasks.length) await updateMany("Tasks", tasks);
  };

  const move = async (key: string, date?: string, quiet = false, at?: number, kind?: "index" | "time") => {
    const item = items.find((i) => i.key === key) || doneItems.find((i) => i.key === key);
    if (!item) return;
    if (date && kind === "time" && at !== undefined) return moveToTime(item, date, at, quiet);
    if (item.done) return; // finished work can be put at a time in the hours view, but isn't re-planned or put back in the tray
    const sameDay = (item.planned || undefined) === date;
    if (sameDay && (!date || at === undefined)) return;
    const before = item.planned;
    const list = item.kind === "job" ? "Jobs" : "Tasks";
    setError(undefined);
    try {
      if (item.held) {
        // dropping something on hold onto the board takes it off hold
        if (!date) return;
        await update(list, item.row, { ...resumePatch(item.row, today), PlannedDate: date });
        say(`${item.client || item.title}: taken off hold and planned for ${fmtDate(date, { weekday: true, year: false })}`);
        return;
      }
      if (!date) {
        await update(list, item.row, { PlannedDate: "", DayOrder: "", StartTime: "" });
      } else {
        // the day's order, with this card where it was dropped (or at the end)
        const dayList = (byDay.get(date) || visible.filter((i) => i.planned === date)).filter((i) => i.key !== key);
        const { changes } = placeInDay(dayList, item, at);
        const undoOrder = changes.map((c) => ({ item: c.item, patch: { DayOrder: c.item.row.DayOrder ?? "", ...(c.item.key === key ? { PlannedDate: before || "", StartTime: c.item.row.StartTime ?? "" } : {}) } }));
        await saveOrder(changes.map((c) => ({ item: c.item, patch: { DayOrder: c.DayOrder, ...(c.item.key === key ? { StartTime: "", ...(!sameDay ? { PlannedDate: date } : {}) } : {}) } })));
        if (!quiet) {
          say(
            sameDay ? `${item.client || item.title}: moved ${at === 0 ? "to the top" : `to number ${(at ?? 0) + 1}`} on ${fmtDate(date, { weekday: true, year: false })}` : `${item.client || item.title}: planned for ${fmtDate(date, { weekday: true, year: false })}`,
            () => saveOrder(undoOrder).then(() => setToast(undefined)),
          );
        }
        return;
      }
      if (!quiet) {
        say(`${item.client || item.title}: back to unplanned`, () => moveRef.current(key, before, true).then(() => setToast(undefined)));
      }
    } catch {
      setError("That move didn't save. It's been put back; try again.");
    }
  };

  /** Takes work off its (past) day and puts it back in Unplanned, ready to be planned again. */
  const unplanAll = async (list: Item[]) => {
    if (!list.length) return;
    const before = list.map((i) => ({ item: i, patch: { PlannedDate: i.planned || "", DayOrder: i.row.DayOrder ?? "", StartTime: (i.row.StartTime as string) || "" } as Row }));
    setError(undefined);
    setUnplanning(true);
    try {
      await saveOrder(list.map((i) => ({ item: i, patch: { PlannedDate: "", DayOrder: "", StartTime: "" } })));
      say(`${list.length} item${list.length === 1 ? "" : "s"} back to unplanned`, () => saveOrder(before).then(() => setToast(undefined)));
    } catch {
      setError("Not everything moved back. Try again.");
    } finally {
      setUnplanning(false);
    }
  };

  /** Dropped on the hours view: planned for that day, set to that time. */
  const moveToTime = async (item: Item, date: string, minutes: number, quiet = false) => {
    const list = item.kind === "job" ? "Jobs" : "Tasks";
    const time = hhmm(minutes);
    const before = { PlannedDate: item.planned || "", StartTime: (item.row.StartTime as string) || "", DayOrder: item.row.DayOrder ?? "" };
    setError(undefined);
    try {
      const patch = { PlannedDate: date, StartTime: time, ...(item.held ? resumePatch(item.row, today) : {}) };
      await update(list, item.row, patch);
      if (!quiet) {
        say(`${item.client || item.title}: ${fmtDate(date, { weekday: true, year: false })} at ${time.replace(/^0/, "")}`,
          item.held ? undefined : () => update(list, item.row, before).then(() => setToast(undefined)));
      }
    } catch {
      setError("That move didn't save. It's been put back; try again.");
    }
  };

  /** A block's edge dragged in the hours view: new length, and maybe a new start time. */
  const resizeItem = async (key: string, change: { hours: number; start?: string }) => {
    const item = items.find((i) => i.key === key) || doneItems.find((i) => i.key === key);
    if (!item) return;
    const list = item.kind === "job" ? "Jobs" : "Tasks";
    // a job being finalised keeps its finalising time; finished work changes the time it took; otherwise it's the job's hours
    const field = item.done ? "ActualHours" : item.kind === "job" && item.finalise ? "FinaliseHours" : "EstimateHours";
    const hours = Math.max(0.25, Math.round(change.hours * 4) / 4);
    const before: Row = { [field]: item.row[field] ?? "", StartTime: (item.row.StartTime as string) || "" };
    setError(undefined);
    try {
      await update(list, item.row, { [field]: hours, ...(change.start ? { StartTime: change.start } : {}) });
      say(
        `${item.client || item.title}: ${fmtHours(hours)}${change.start ? `, from ${change.start.replace(/^0/, "")}` : ""}`,
        () => update(list, item.row, before).then(() => setToast(undefined)),
      );
    } catch {
      setError("That change didn't save. Try again.");
    }
  };

  const rk = useRisk();
  const moveRef = useRef(move);
  moveRef.current = move; // undo runs later, so it needs the latest board

  const { dragKey, target: dropTarget, insertAt, dropKind, cardProps } = useBoardDrag(
    (key, t, at, kind) => move(key, t === "tray" ? undefined : t, false, at, kind),
    (by) => changeWeek(by), // holding a card at the screen edge turns the week
  );

  const runSuggest = (includeWaiting = plan?.includeWaiting ?? false) => {
    const cands: Candidate[] = shownKind.filter((i) => !i.business).map((i) => ({
      key: i.key, kind: i.kind, hours: i.hours, deadline: i.deadline, urgent: i.urgent, held: i.held,
      planned: i.planned, suggestedSlot: i.kind === "job" && !i.finalise ? ((i.row as Job).SuggestedSlot as string | undefined) : undefined,
      waitingForClient: !!i.waiting, notBefore: i.waiting ? i.speakOn : undefined,
      waitingForRecords: !includeWaiting && i.kind === "job" && waitingForRecords(i.row as Job, data.services, data.stageTemplates),
      ...(() => {
        // dependencies: fully blocked work is not offered, a partly ready job only for the hours that can be done now, client-owned work is never our capacity
        const p = plannable(assess(i.kind, i.key, rk.world), i.hours, i.kind === "job" ? rk.facts.get(i.key)?.actionable : undefined, i.kind === "task" ? readTask(i.row) : undefined);
        return { blocked: p.blocked, actionableHours: p.actionableHours };
      })(),
    }));
    const r = suggestPlan(cands, {
      today, days, capacity: Object.fromEntries(days.map((d) => [d, capacity(d)])), load: Object.fromEntries(days.map((d) => [d, load(d)])),
      fillPct, lookAheadDays: LOOK_AHEAD_DAYS,
    });
    setPlan({ week, ...r, includeWaiting });
  };

  const removeSuggestion = (key: string) =>
    setPlan((p) => (p ? { ...p, suggestions: p.suggestions.filter((s) => s.key !== key) } : p));

  const acceptPlan = async () => {
    if (!activePlan) return;
    setAccepting(true);
    setError(undefined);
    const done: { item: Item; before?: string }[] = [];
    try {
      for (const s of activePlan.suggestions) {
        const item = items.find((i) => i.key === s.key);
        if (!item) continue;
        await update(item.kind === "job" ? "Jobs" : "Tasks", item.row, { PlannedDate: s.day, DayOrder: "" });
        done.push({ item, before: item.planned });
      }
      setPlan(null);
      const hours = done.reduce((t, d) => t + d.item.hours, 0);
      say(`Planned ${done.length} item${done.length === 1 ? "" : "s"} (${fmtHours(hours)})`, () => {
        (async () => {
          for (const d of done) await update(d.item.kind === "job" ? "Jobs" : "Tasks", d.item.row, { PlannedDate: d.before || "" });
          setToast(undefined);
        })();
      });
    } catch {
      setError(`Saved ${done.length} of ${activePlan.suggestions.length}. The rest weren't planned; try again.`);
    } finally {
      setAccepting(false);
    }
  };
  const canSuggest = days.some((d) => d >= today);
  const mk = useMakeClientDay();
  const model = useTodayModel();
  const weekConflicts = findConflicts(model.input, model.work.filter((w) => !w.held)).filter((c) => c.deadline <= addDays(days[4], 7));
  const waitingCount = activePlan?.skipped.filter((s) => s.reason === "Waiting for records").length || 0;
  const noRoomCount = activePlan?.skipped.filter((s) => s.reason !== "Waiting for records").length || 0;

  /** A day's work for the hours view: what's been prepared, the plan in your order, then suggestions. */
  const hourCards = (d: string): HourCard[] => {
    const toCard = (i: Item, extra: Partial<HourCard> = {}): HourCard => {
      const st = state(i, today);
      const subs = i.kind === "task" ? progress(readSubtasks(i.row.Subtasks)) : { done: 0, total: 0 };
      return {
        key: i.key, title: i.title, client: i.client, tag: i.tag, hours: i.hours, task: i.kind === "task",
        svc: i.compliance ? svcClass((i.row as Job).ServiceKey) : "task", start: (i.row.StartTime as string) || undefined,
        biz: i.business, cat: i.cat,
        flags: [st === "overdue" ? "late" : st === "tight" ? "tight" : "", i.urgent ? "urgent" : "", !i.done && !i.held && plannedLate(i.row) ? "afterdue" : ""].filter(Boolean),
        subtasks: subs.total ? `${subs.done}/${subs.total} subtasks` : undefined,
        ...extra,
      };
    };
    return [
      ...preparedOn(d).map((i) => toCard(i, { key: `p-${i.key}`, hours: Number((i.row as Job).PreparedHours) || 0.25, prepared: true, start: undefined, flags: [] })),
      ...(byDay.get(d) || []).map((i) => toCard(i)),
      // finished work: where it was put in the hours view, or (with no time set) tagged under the day so the grid stays free for planned work
      ...(showDone ? doneOn(d).map((i) => toCard(i, { done: true, flags: [], hours: Number(i.row.ActualHours) || i.hours, unplaced: !i.row.StartTime })) : []),
      ...suggestedOn(d).map(({ s, item }) => toCard(item, { suggested: s.reason, start: undefined })),
    ];
  };

  /** Pick what kind of day this is (client, business, mixed, off); a change only affects this day. */
  const typePick = (d: string) => (
    <label className="dtype-pick">
      <span className="dtype-dot" aria-hidden="true" />
      <select aria-label={`Type of day for ${fmtDate(d, { weekday: true, year: false })}`} value={dayHours(d, settings).type.key} onChange={(e) => void setDayType(d, e.target.value).catch(() => setError("That didn't save. Try again."))}>
        {settings.dayTypes.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
      </select>
      {settings.overrides[d] !== undefined && <span className="muted" style={{ fontSize: 11 }}>this day only</span>}
    </label>
  );

  const dayHeadFor = (d: string) => {
    const used = load(d), cap = capacity(d);
    const over = used > cap;
    const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : used > 0 ? 100 : 0;
    const [weekdayName, , monthName] = fmtDate(d, { weekday: true, year: false }).split(" ");
    const meet = cal.meetingsOn(d);
    const dh = dayHours(d, settings);
    return (
      <div className={`dhead dtyped${d === today ? " today" : ""}${over ? " over" : ""}`} style={{ ["--dt" as string]: dh.type.colour }}>
        <div className="dhead-date">
          <span className="dhead-num">{Number(d.slice(8))}</span>
          <span className="dhead-names"><strong>{weekdayName}</strong><span>{monthName}</span></span>
        </div>
        <div className="dhead-load">
          <span className="dhead-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
          <span className="dhead-hours">
            {fmtHours(used) || "0h"} of {fmtHours(cap) || "0h"}
            {over ? <strong> · {fmtHours(used - cap)} over</strong> : null}
          </span>
          {meet > 0 && <span className="dhead-meet">{fmtHours(meet)} in meetings</span>}
          {bizText(d) && <span className={`dhead-biz${bizLoad(d) > dh.business ? " over" : ""}`}>{bizText(d)}</span>}
        </div>
        {typePick(d)}
      </div>
    );
  };

  const card = (i: Item, onDay = false) => (
    <PlanCard
      key={i.key}
      onDay={onDay}
      item={i}
      today={today}
      fields={fields}
      dragging={dragKey === i.key}
      onOpen={() => open(i.kind === "job" ? { kind: "job", key: i.key } : { kind: "task", key: i.key })}
      dragProps={cardProps(i.key)}
      onUnplan={onDay && i.planned ? () => void move(i.key, undefined) : undefined}
    />
  );

  // ---- the menu: Arrange and filter, the unplanned cards and "Plan ›" ----
  const meetHours = days.reduce((t, d) => t + cal.meetingsOn(d), 0);
  const planNow = (i: Item) => {
    const d = firstFreeDay(days, today, i.hours, load, capacity, fillPct);
    if (!d) { say("This week has gone. Go to this week to plan it."); return; }
    void move(i.key, d);
  };
  const trayCard = (i: Item) => (
    <TrayCard key={i.key} item={i} today={today} dragging={dragKey === i.key} dragProps={cardProps(i.key)}
      onOpen={() => open(i.kind === "job" ? { kind: "job", key: i.key } : { kind: "task", key: i.key })}
      onPlan={canSuggest ? () => planNow(i) : undefined} planTitle="Put it on the first day this week with room" />
  );
  const HORIZONS: [Horizon, string][] = [["30", "In 30 days"], ["90", "In 90 days"], ["days", "In a number of days…"], ["date", "By a date…"], ["all", "Any time"]];
  const horizonText = tray.horizon === "days" ? `In ${tray.days || 0} days` : tray.horizon === "date" ? (tray.until ? `By ${fmtDate(tray.until, { year: false })}` : "By a date") : HORIZONS.find(([k]) => k === tray.horizon)![1];
  const typeNames = tray.types.map((k) => tray.typeOptions.find((o) => o.key === k)?.name).filter(Boolean) as string[];
  const chips: { key: string; label: string; value: string; clear: () => void }[] = [
    ...(show !== "all" ? [{ key: "show", label: "Show", value: show === "compliance" ? "Compliance" : "Tasks", clear: () => setShow("all") }] : []),
    ...(tray.search ? [{ key: "search", label: "Search", value: `“${tray.search}”`, clear: () => tray.setSearch("") }] : []),
    ...(quick !== "all" ? [{ key: "quick", label: "Unplanned", value: quick === "late" ? "Late" : "Due this week", clear: () => setQuick("all") }] : []),
    ...(tray.horizon !== "90" ? [{ key: "due", label: "Unplanned due", value: horizonText, clear: () => tray.setHorizon("90") }] : []),
    ...(tray.withRecords ? [{ key: "rec", label: "Also", value: "jobs with records in", clear: () => tray.setWithRecords(false) }] : []),
    ...(typeNames.length ? [{ key: "types", label: "Types", value: typeNames.length > 2 ? `${typeNames.length} types` : typeNames.join(", "), clear: () => tray.setTypes([]) }] : []),
  ];
  const clearChips = () => { setShow("all"); tray.setSearch(""); setQuick("all"); tray.setHorizon("90"); tray.setWithRecords(false); tray.setTypes([]); };
  const arrangeChanged = chips.length > 0 || view !== "hours" || !fit || !showDone;
  const arrangeText = [view === "hours" ? "Hours" : "Cards", view === "hours" && !narrow && fit ? "fit to screen" : "", showDone ? "completed shown" : "completed hidden", cal.prefs.enabled ? "meetings from Outlook" : ""].filter(Boolean).join(" · ");
  const arrange = (
    <>
      <div className="jb-field"><span id="pl-show-l">Show</span>
        <div className="jb-seg" role="group" aria-labelledby="pl-show-l">
          {(["all", "compliance", "other"] as Show[]).map((s) => (
            <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)}>{s === "all" ? "All work" : s === "compliance" ? "Compliance" : "Tasks"}</button>
          ))}
        </div>
      </div>
      <div className="jb-field"><span id="pl-view-l">Days as</span>
        <div className="jb-seg jb-seg2" role="group" aria-labelledby="pl-view-l">
          <button type="button" aria-pressed={view === "hours"} onClick={() => setView("hours")}>Hours</button>
          <button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")}>Cards</button>
        </div>
      </div>
      {view === "hours" && !narrow && <Switch label="Fit to screen" on={fit} set={setFit} />}
      <Switch label="Show completed work" on={showDone} set={setShowDone} />
      {view === "cards" && <CardOptions fields={fields} toggle={toggleField} reset={resetFields} />}
      <label className="jb-field"><span>Unplanned work due</span>
        <select className="input" aria-label="Unplanned work due" value={tray.horizon} onChange={(e) => tray.setHorizon(e.target.value as Horizon)}>
          {HORIZONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      {tray.horizon === "days" && <label className="jb-field"><span>Number of days</span><input className="input" type="number" inputMode="numeric" min={0} max={3650} value={tray.days} onChange={(e) => tray.setDays(e.target.value)} /></label>}
      {tray.horizon === "date" && <label className="jb-field"><span>Due on or before</span><input className="input" type="date" value={tray.until} onChange={(e) => tray.setUntil(e.target.value)} /></label>}
      <Switch label="Also jobs with records in, whatever the deadline" on={tray.withRecords} set={tray.setWithRecords} />
      {tray.typeOptions.length > 1 && <div className="jb-field"><span>Types of work</span><TypeFilter options={tray.typeOptions} selected={tray.types} onChange={tray.setTypes} /></div>}
    </>
  );

  return (
    <div className={`plan pl-page${inMenu ? " pl-inmenu" : ""}${fit && view === "hours" && !narrow ? " fit" : ""}`}>
      <PlanTabs current="week" />
      {inMenu && menuSlot ? createPortal(
        <div className="jb-menu pl-menu">
          <PlanMenu tray={tray} quick={quick} setQuick={setQuick} today={today} weekEnd={days[4]} dropOver={dropTarget === "tray"}
            arrange={arrange} arrangeChanged={arrangeChanged} card={trayCard} />
        </div>, menuSlot) : (
        <details className="jb-fold pl-fold">
          <summary><Icon name="sliders" size={16} /> Arrange and filter{arrangeChanged ? <span className="jb-fold-n">changed</span> : null}</summary>
          <div className="jb-fold-body">{arrange}</div>
        </details>
      )}
      <section className="jb-head pl-head" aria-label="This week">
        <div>
          <h1>Plan</h1>
          <div className="pl-weeknav">
            <button type="button" className="iconbtn" aria-label="Previous week" onClick={() => changeWeek(-1)}><Icon name="left" /></button>
            <button type="button" className="btn small" disabled={week === mondayOf(today)} onClick={() => setWeek(mondayOf(today))}>This week</button>
            <button type="button" className="iconbtn" aria-label="Next week" onClick={() => changeWeek(1)}><Icon name="right" /></button>
            <span className="muted week-label">{fmtDate(week, { year: false })} – {fmtDate(addDays(week, 4))}</span>
          </div>
        </div>
        <div className="jb-stats" aria-label="Totals">
          <div className="jb-stat"><b className={weekHours > weekCapacity ? "red" : ""}>{fmtHours(weekHours) || "0h"} / {fmtHours(weekCapacity) || "0h"}</b><span>planned</span></div>
          <div className="jb-stat"><b>{tray.unplanned.length}</b><span>unplanned</span></div>
          <div className="jb-stat"><b className={tightPlanned ? "red" : ""}>{tightPlanned}</b><span>tight or late</span></div>
          {cal.prefs.enabled && <div className="jb-stat"><b>{fmtHours(meetHours) || "0h"}</b><span>in meetings</span></div>}
          <div className="jb-stat"><b className={overDays ? "red" : ""}>{overDays}</b><span>day{overDays === 1 ? "" : "s"} over</span></div>
        </div>
        <div className="jb-actions">
          {cal.prefs.enabled ? (
            <button
              type="button"
              className={`btn cal-refresh${cal.state.syncing ? " spinning" : ""}`}
              onClick={() => void cal.sync()}
              disabled={cal.state.syncing}
              title={cal.state.at ? `Calendar updated ${cal.state.at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "Get the latest from your Outlook calendar"}
            >
              <Icon name="refresh" size={16} />
              <span>{cal.state.syncing ? "Refreshing…" : "Refresh calendar"}</span>
            </button>
          ) : (
            <a className="btn" href="#/settings/calendar" title="Connect Outlook to see your meetings in the planner"><Icon name="refresh" size={16} /><span>Connect calendar</span></a>
          )}
          {canSuggest && (
            <button type="button" className="btn primary" onClick={() => runSuggest()} aria-describedby="suggest-help">
              <Icon name="spark" size={16} /><span>Suggest my week</span>
            </button>
          )}
          <span id="suggest-help" className="sr-only">Fills the days left this week from unplanned work. Nothing is saved until you accept.</span>
        </div>
      </section>
      <div className="jb-active pl-active">
        {chips.map((c) => (
          <span key={c.key} className="jb-ac">{c.label}: <b>{c.value}</b><button type="button" aria-label={`Remove ${c.label.toLowerCase()} filter: ${c.value}`} onClick={c.clear}><Icon name="close" size={10} /></button></span>
        ))}
        {chips.length > 1 && <button type="button" className="linkbtn" onClick={clearChips}>Clear all</button>}
        <span className="jb-arr">{arrangeText}</span>
      </div>
      {error && <p className="error-text" role="alert" style={{ padding: "0 24px" }}>{error}</p>}
      {cal.prefs.enabled && cal.state.error && !cal.state.syncing && (
        <p className="error-text" role="alert" style={{ padding: "0 24px", margin: 0 }}>
          Calendar didn't refresh: {cal.state.error} <a href="#/settings/calendar">Calendar settings</a>
        </p>
      )}
      <RoutineBar from={days[0] < today ? today : days[0]} to={days[4]} onAdded={(n) => say(`Added ${n} routine task${n === 1 ? "" : "s"} to the week`)} />
      {week >= mondayOf(today) && weekConflicts.map((c) => <div key={c.deadline} style={{ padding: "0 24px" }}><ConflictCard c={c} busy={mk.busy} onMake={(d) => void mk.make(d)} /></div>)}
      {mk.note && <p role="status" style={{ padding: "0 24px", margin: 0 }}>{mk.note}</p>}
      {mk.error && <p className="error-text" role="alert" style={{ padding: "0 24px", margin: 0 }}>{mk.error}</p>}
      {activePlan && (
        <section className="suggest-bar" aria-label="Suggested plan">
          <div className="stack" style={{ gap: 2 }}>
            <strong>
              {activePlan.suggestions.length
                ? `Suggested ${activePlan.suggestions.length} item${activePlan.suggestions.length === 1 ? "" : "s"} (${fmtHours(activePlan.suggestions.reduce((t, s) => t + (items.find((i) => i.key === s.key)?.hours || 0), 0))}) for the rest of this week`
                : "Nothing to suggest for the rest of this week"}
            </strong>
            <span style={{ fontSize: 13 }}>
              Late work first, then urgent, then the nearest deadline; each day filled to {Math.round(fillPct * 100)}% of your hours.
              Remove any you don't want, then accept.
              {noRoomCount ? ` ${noRoomCount} didn't fit.` : ""}
            </span>
            {(waitingCount > 0 || activePlan.includeWaiting) && (
              <span style={{ fontSize: 13 }}>
                {activePlan.includeWaiting ? "Including work still waiting for records. " : `${waitingCount} left out because the records aren't in yet. `}
                <button type="button" className="linkbtn" style={{ minHeight: 0, padding: 0 }} onClick={() => runSuggest(!activePlan.includeWaiting)}>
                  {activePlan.includeWaiting ? "Leave them out" : "Include them"}
                </button>
              </span>
            )}
          </div>
          <div className="row-wrap">
            <button type="button" className="btn small" onClick={() => setPlan(null)} disabled={accepting}>Clear</button>
            {activePlan.suggestions.length > 0 && (
              <button type="button" className="btn small primary" onClick={acceptPlan} disabled={accepting}>{accepting ? "Planning…" : "Accept all"}</button>
            )}
          </div>
        </section>
      )}

      <div ref={stripRef} className={`daystrip${slide ? ` slide-${slide}` : ""}${stuck ? " stuck" : ""}`} role="group" aria-label="Days this week" {...swipeProps}>
        <span className="daystrip-month" aria-hidden="true">{monthSpan(days[0], days[days.length - 1])}</span>
        {days.map((d) => {
          const used = load(d), cap = capacity(d);
          const over = used > cap;
          return (
            <button
              key={d}
              type="button"
              data-drop={d}
              className={`daypill${d === today ? " today" : ""}${dropTarget === d ? " drop" : ""}`}
              style={{ ["--dt" as string]: dayHours(d, settings).type.colour }}
              aria-pressed={shownDay === d}
              aria-label={`${fmtDate(d, { weekday: true, year: false })}, ${fmtHours(used) || "0h"} of ${fmtHours(cap) || "0h"} planned${suggestedLoad(d) ? `, ${fmtHours(suggestedLoad(d))} suggested` : ""}`}
              onClick={() => setPicked(d)}
            >
              <span className="dw">{fmtDate(d, { weekday: true, year: false }).split(" ")[0]}</span>
              <span className="dn">{Number(d.slice(8))}</span>
              <span className="dt-bar" aria-hidden="true" />
              <span className="cap" aria-hidden="true"><span className={over ? "over" : ""} style={{ width: `${cap ? Math.min(100, Math.round((used / cap) * 100)) : used > 0 ? 100 : 0}%` }} /></span>
              <span className={`dh${over ? " over" : ""}`}>{fmtHours(used) || "0h"}{suggestedLoad(d) ? `+${fmtHours(suggestedLoad(d))}` : ""}</span>
            </button>
          );
        })}
      </div>

      {missed.length > 0 && (
        <section className="missed-box" aria-labelledby="missed-h">
          <div className="missed-head">
            <button type="button" className="missed-toggle" aria-expanded={missedOpen} onClick={() => setMissedOpen(!missedOpen)}>
              <span aria-hidden="true">{missedOpen ? "▾" : "▸"}</span>
              <span id="missed-h"><strong>{missed.length} planned on an earlier day but not finished</strong></span>
              <span className="muted">{fmtHours(missed.reduce((t, i) => t + i.hours, 0))}</span>
            </button>
            <button type="button" className="btn small" disabled={unplanning} onClick={() => void unplanAll(missed)}>
              {unplanning ? "Moving…" : `Move ${missed.length === 1 ? "it" : "all"} back to unplanned`}
            </button>
          </div>
          {missedOpen && (
            <>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                These still sit on a day that's gone. Put them back in Unplanned to plan them again, or drag one straight onto a new day.
              </p>
              <ul className="missed-list">
                {missed.map((i) => (
                  <li key={i.key}>
                    <button type="button" className="missed-item" onClick={() => open(i.kind === "job" ? { kind: "job", key: i.key } : { kind: "task", key: i.key })}>
                      <span className="missed-when">{fmtDate(String(i.planned), { weekday: true, year: false })}</span>
                      <span className="missed-what"><strong>{i.client || i.title}</strong>{i.client ? <span className="muted"> · {i.title}</span> : null}</span>
                      <span className="missed-meta muted">
                        {fmtHours(i.hours)}{i.deadline ? ` · due ${fmtDate(i.deadline, { year: false })}` : ""}
                      </span>
                    </button>
                    <button type="button" className="linkbtn" disabled={unplanning} onClick={() => void move(i.key, undefined)}>Back to unplanned</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {lateItems.length > 0 && (
        <section className="missed-box late-box" aria-labelledby="late-h">
          <div className="missed-head">
            <button type="button" className="missed-toggle" aria-expanded={lateOpen} onClick={() => setLateOpen(!lateOpen)}>
              <span aria-hidden="true">{lateOpen ? "▾" : "▸"}</span>
              <span id="late-h"><strong><span className="sym-alert" aria-hidden="true"><Icon name="alert" size={13} /></span>{lateItems.length} planned after {lateItems.length === 1 ? "its" : "their"} deadline</strong></span>
            </button>
          </div>
          {lateOpen && (
            <ul className="missed-list">
              {lateItems.map((i) => {
                const l = plannedLate(i.row)!;
                const target = latestInTime(l.deadline, today);
                return (
                  <li key={i.key}>
                    <button type="button" className="missed-item" onClick={() => open(i.kind === "job" ? { kind: "job", key: i.key } : { kind: "task", key: i.key })}>
                      <span className="missed-when">{fmtDate(l.planned, { weekday: true, year: false })}</span>
                      <span className="missed-what"><strong>{i.client || i.title}</strong>{i.client ? <span className="muted"> · {i.title}</span> : null}</span>
                      <span className="missed-meta muted">due {fmtDate(l.deadline, { weekday: true, year: false })} · planned {l.days} day{l.days === 1 ? "" : "s"} after</span>
                    </button>
                    <button type="button" className="linkbtn" onClick={() => void move(i.key, target)}>Move to {fmtDate(target, { weekday: true, year: false })}</button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <div className="plan-body">
        <UnplannedStrip tray={tray} narrow={narrow} dropOver={dropTarget === "tray"} card={(i) => card(i)} />
        {!inMenu && <UnplannedTray tray={tray} today={today} narrow={narrow} dropOver={dropTarget === "tray"} card={(i) => card(i)} />}

        {view === "hours" ? (
          <HoursView
            onUnplan={(k) => void move(k, undefined)}
            days={days}
            today={today}
            shownDay={shownDay}
            narrow={narrow}
            fit={fit}
            prefs={cal.prefs}
            connected={cal.prefs.enabled}
            cardsFor={hourCards}
            eventsOn={cal.eventsOn}
            busyOn={cal.busyOn}
            dragKey={dragKey}
            dragHours={items.find((i) => i.key === dragKey)?.hours ?? (() => { const d = doneItems.find((i) => i.key === dragKey); return d ? Number(d.row.ActualHours) || d.hours : undefined; })()}
            dropTarget={dropTarget}
            insertAt={insertAt}
            dropKind={dropKind}
            cardProps={cardProps as (k: string) => Record<string, unknown>}
            doneMeetings={cal.doneMeetings}
            onToggleMeeting={(id) => void cal.toggleMeetingDone(id).catch(() => setError("That didn't save. Try again."))}
            onOpen={(k) => {
              const it = items.find((i) => i.key === k) || doneItems.find((i) => i.key === k);
              if (it) open(it.kind === "job" ? { kind: "job", key: k } : { kind: "task", key: k });
            }}
            onAdd={(d, time) => open({ kind: "task", plannedDate: d, startTime: time })}
            onPlace={(k, d, time) => { const it = doneItems.find((i) => i.key === k); if (it && /^\d{1,2}:\d{2}$/.test(time)) void moveToTime(it, d, Number(time.split(":")[0]) * 60 + Number(time.split(":")[1])); }}
            onResize={resizeItem}
            head={dayHeadFor}
            className={slide ? `slide-${slide}` : ""}
            swipe={narrow ? swipeProps : undefined}
          />
        ) : (
        <div className={`week${slide ? ` slide-${slide}` : ""}`} role="list" aria-label="Week" {...(narrow ? swipeProps : {})}>
          {days.map((d) => {
            const list = byDay.get(d) || [];
            const used = load(d), cap = capacity(d);
            const over = used > cap;
            const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : used > 0 ? 100 : 0;
            const sugg = suggestedOn(d);
            const sHours = suggestedLoad(d);
            const sPct = cap ? Math.max(0, Math.min(100 - pct, Math.round((sHours / cap) * 100))) : 0;
            return (
              <div
                key={d}
                role="listitem"
                data-drop={d}
                data-order=""
                className={`day dtyped${d === today ? " today" : ""}${dropTarget === d ? " drop" : ""}${d === shownDay ? " shown" : ""}`}
                style={{ ["--dt" as string]: dayHours(d, settings).type.colour }}
              >
                <div className="day-title">
                  <h2 className="sec-h">{fmtDate(d, { weekday: true, year: false })}</h2>
                  <span className="mono" style={{ fontSize: 13, color: over ? "var(--red-ink)" : "var(--ink-2)" }}>
                    {fmtHours(used) || "0h"} / {fmtHours(cap) || "0h"}{over ? ` · ${fmtHours(used - cap)} over` : ""}
                  </span>
                </div>
                <div className="day-head">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                    <span style={{ fontWeight: 700 }}>{fmtDate(d, { weekday: true, year: false })}</span>
                    <span className="mono" style={{ fontSize: 13, color: over ? "var(--red-ink)" : "var(--ink-2)" }}>
                      {fmtHours(used) || "0h"} / {fmtHours(cap) || "0h"}
                    </span>
                  </div>
                  <div className="cap" aria-hidden="true" style={{ display: "flex" }}>
                    <span className={over ? "over" : ""} style={{ width: `${pct}%` }} />
                    {sPct > 0 && <span className="sugg" style={{ width: `${sPct}%` }} />}
                  </div>
                  {over && <span style={{ fontSize: 13, fontWeight: 600, color: "var(--red-ink)" }}>{fmtHours(used - cap)} over</span>}
                  {sHours > 0 && <span style={{ fontSize: 13, color: "var(--blue-ink)" }}>+{fmtHours(sHours)} suggested</span>}
                  {cal.meetingsOn(d) > 0 && <span className="muted" style={{ fontSize: 13 }}>Meetings {fmtHours(cal.meetingsOn(d))}</span>}
                  {bizText(d) && <span className={`dhead-biz${bizLoad(d) > dayHours(d, settings).business ? " over" : ""}`}>{bizText(d)}</span>}
                  {typePick(d)}
                </div>
                {preparedOn(d).map((i) => (
                  <PreparedCard key={`p-${i.key}`} item={i} onOpen={() => open({ kind: "job", key: i.key })} />
                ))}
                {(() => {
                  // a line shows where a dragged card will land among the day's cards
                  let n = 0;
                  const out: React.ReactNode[] = [];
                  for (const i of list) {
                    if (i.key !== dragKey) {
                      if (dropTarget === d && insertAt === n) out.push(<div key="drop-line" className="drop-line" aria-hidden="true" />);
                      n++;
                    }
                    out.push(card(i, true));
                  }
                  if (dropTarget === d && dragKey && insertAt === n && list.some((i) => i.key !== dragKey)) out.push(<div key="drop-line" className="drop-line" aria-hidden="true" />);
                  return out;
                })()}
                {showDone && doneOn(d).map((i) => (
                  <PlanCard key={`done-${i.key}`} item={i} today={today} fields={fields} dragging={false}
                    onOpen={() => open(i.kind === "job" ? { kind: "job", key: i.key } : { kind: "task", key: i.key })} />
                ))}
                {sugg.map(({ s, item }) => (
                  <div key={item.key} className="suggest-wrap">
                    <PlanCard
                      item={item}
                      today={today}
                      fields={fields}
                      dragging={false}
                      suggested={s.reason}
                      onOpen={() => open(item.kind === "job" ? { kind: "job", key: item.key } : { kind: "task", key: item.key })}
                    />
                    <button type="button" className="suggest-remove" aria-label={`Don't suggest ${item.client || item.title}`} onClick={() => removeSuggestion(item.key)}>
                      <Icon name="close" size={14} />
                    </button>
                  </div>
                ))}
                {!list.length && !sugg.length && !preparedOn(d).length && !(showDone && doneOn(d).length) && narrow && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Nothing planned yet.</p>}
                <button type="button" className="day-add" onClick={() => open({ kind: "task", plannedDate: d })}>+ Task</button>
              </div>
            );
          })}
        </div>
        )}
      </div>
      {dragKey && (
        <>
          <div className={`week-edge prev${dropTarget === "week-prev" ? " on" : ""}`} data-drop="week-prev" aria-hidden="true">
            <Icon name="left" size={20} /><span>Previous week</span>
          </div>
          <div className={`week-edge next${dropTarget === "week-next" ? " on" : ""}`} data-drop="week-next" aria-hidden="true">
            <span>Next week</span><Icon name="right" size={20} />
          </div>
        </>
      )}
      <p className="muted legend">
        <span className="chip amber">Tight</span> due within {settings.tightDays} days of when it's planned ·{" "}
        <span className="chip red">Late</span> past its deadline · dashed cards are your own tasks
      </p>
      <div aria-live="polite" className="sr-only">{toast?.text}</div>
      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button type="button" onClick={toast.undo}>Undo</button>}
        </div>
      )}
    </div>
  );
}

/** "October 2026", or "October – November 2026" for a week that crosses months. */
export function monthSpan(from: string, to: string): string {
  const name = (iso: string, year: boolean) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
  if (from.slice(0, 7) === to.slice(0, 7)) return name(from, true);
  return from.slice(0, 4) === to.slice(0, 4) ? `${name(from, false)} – ${name(to, true)}` : `${name(from, true)} – ${name(to, true)}`;
}

/** The preparing part of a job, done on this day; the job itself is with the client or being finalised. */
function PreparedCard({ item: i, onOpen }: { item: Item; onOpen: () => void }) {
  const job = i.row as Job;
  const hours = Number(job.PreparedHours) || 0;
  return (
    <button type="button" className={`pcard prepared ${svcClass(job.ServiceKey)}`} onClick={onOpen}
      aria-label={`Prepared: ${i.title}${i.client ? ", " + i.client : ""}. Open the job.`}>
      <span className="pcard-top">
        <span className="pcard-tag"><Icon name="check" size={12} /> Prepared</span>
        {hours > 0 && <span className="mono" style={{ fontSize: 13, color: "var(--muted)" }}>{fmtHours(hours)}</span>}
      </span>
      <span className="pcard-client">{i.client || i.title}</span>
      <span className="pcard-sub">{i.client ? job.Title : ""}{i.waiting ? `${i.client ? " · " : ""}with the client` : ""}</span>
    </button>
  );
}

