// The planner's hours view: each day as a column of hours. Outside your working day and
// lunch is shaded; your Outlook meetings show in their own colour; planned work is laid out
// in your free time in the order you've set (or at the time you dropped it). Drag work to a
// time to pin it there; drag its top or bottom edge to change how long it takes (the top edge
// also sets its start time); click an empty time to add a task there.
import { PointerEvent as ReactPointerEvent, ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CalEvent, CalendarPrefs, hhmm, mins } from "../lib/calendar";
import { clock, gridRange, layoutDay, offHours } from "../lib/dayGrid";
import { fmtHours } from "../lib/domain";
import { Icon } from "./bits";

export type HourCard = {
  key: string; title: string; client: string; tag: string; hours: number; svc: string; start?: string; biz?: boolean; cat?: string;
  flags: string[]; // "late", "tight", "urgent", "held", "afterdue" (planned after its deadline)
  suggested?: string; prepared?: boolean; subtasks?: string; task?: boolean; done?: boolean;
  /** Finished work with no time set: not laid out in the grid, listed under the day to be put at a time. */
  unplaced?: boolean;
};

type Props = {
  days: string[];
  today: string;
  shownDay: string;
  narrow: boolean;
  /** Squeeze the hours so the whole day fits in the window without scrolling the page. */
  fit?: boolean;
  prefs: CalendarPrefs;
  cardsFor: (day: string) => HourCard[];
  eventsOn: (day: string) => CalEvent[];
  busyOn: (day: string) => [number, number][];
  doneMeetings: Set<string>;
  onToggleMeeting: (id: string) => void;
  dragKey?: string;
  dropTarget?: string;
  insertAt?: number;
  dropKind?: "index" | "time";
  dragHours?: number;
  cardProps: (key: string) => Record<string, unknown>;
  onOpen: (key: string) => void;
  /** Put a planned card back in Unplanned. */
  onUnplan?: (key: string) => void;
  onAdd: (day: string, time: string) => void;
  /** Finished work put at a time from the list under the day (as an alternative to dragging it). */
  onPlace?: (key: string, day: string, time: string) => void;
  /** A block's edge was dragged: the new length, and (top edge) the new start time. */
  onResize: (key: string, change: { hours: number; start?: string }) => void;
  head: (day: string) => ReactNode;
  className?: string;
  swipe?: Record<string, unknown>;
  connected: boolean;
};

const PPM = 1.3; // pixels a minute (78px an hour, so half hours are easy to hit)
const PPM_PHONE = 1.5;

function minutesIn(e: CalEvent, day: string): [number, number] {
  const start = new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)).getTime();
  const s = Math.max(0, Math.round((e.start.getTime() - start) / 60000));
  const f = Math.min(1440, Math.round((e.end.getTime() - start) / 60000));
  return [s, f];
}

/** Side-by-side lanes for meetings that overlap. */
function lanes(list: { s: number; e: number }[]): { lane: number; of: number }[] {
  const order = list.map((x, i) => ({ ...x, i })).sort((a, b) => a.s - b.s || b.e - a.e);
  const out: { lane: number; of: number }[] = new Array(list.length);
  let group: typeof order = [];
  let groupEnd = -1;
  const flush = () => {
    const ends: number[] = [];
    for (const x of group) {
      let l = ends.findIndex((end) => end <= x.s);
      if (l < 0) l = ends.length;
      ends[l] = x.e;
      out[x.i] = { lane: l, of: 0 };
    }
    for (const x of group) out[x.i].of = ends.length;
    group = [];
  };
  for (const x of order) {
    if (group.length && x.s >= groupEnd) flush();
    group.push(x);
    groupEnd = Math.max(groupEnd, x.e);
  }
  if (group.length) flush();
  return out;
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

type Resize = { key: string; day: string; edge: "top" | "bottom"; y0: number; delta: number; start: number; hours: number };

const PPM_MIN = 0.6; // the smallest the hours are squeezed to when fitting (36px an hour)

export function HoursView(p: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [fitPpm, setFitPpm] = useState<number | null>(null);
  const fitting = !!p.fit && !p.narrow;
  const ppm = p.narrow ? PPM_PHONE : fitting && fitPpm ? fitPpm : PPM;
  const [resize, setResize] = useState<Resize | null>(null);
  const resizeRef = useRef<Resize | null>(null);
  const justResized = useRef(false);
  const downOnEmpty = useRef(false); // a click only adds a task if it started on an empty time

  /** Drag a block's top or bottom edge, a quarter hour at a time. */
  const startResize = (e: ReactPointerEvent<HTMLElement>, r: Omit<Resize, "y0" | "delta">) => {
    e.preventDefault();
    e.stopPropagation(); // not a drag of the whole block
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* fine without */
    }
    const first: Resize = { ...r, y0: e.clientY, delta: 0 };
    resizeRef.current = first;
    setResize(first);
    document.body.classList.add("is-resizing");
    const move = (ev: PointerEvent) => {
      const cur = resizeRef.current;
      if (!cur) return;
      let delta = Math.round((ev.clientY - cur.y0) / ppm / 15) * 15;
      const mins = Math.round(cur.hours * 60);
      if (cur.edge === "bottom") delta = Math.max(15 - mins, delta); // at least 15 minutes
      else delta = Math.min(mins - 15, Math.max(-cur.start, delta));
      if (delta !== cur.delta) {
        resizeRef.current = { ...cur, delta };
        setResize(resizeRef.current);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.body.classList.remove("is-resizing");
      const cur = resizeRef.current;
      resizeRef.current = null;
      setResize(null);
      if (!cur) return;
      justResized.current = true;
      window.setTimeout(() => (justResized.current = false), 80);
      if (!cur.delta) return;
      const mins = Math.round(cur.hours * 60);
      if (cur.edge === "bottom") p.onResize(cur.key, { hours: (mins + cur.delta) / 60 });
      else p.onResize(cur.key, { hours: (mins - cur.delta) / 60, start: hhmm(cur.start + cur.delta) });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const now = useNow();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const shownDays = p.narrow ? [p.shownDay] : p.days;

  // one layout per day, and the hours to show (stretched for early or late meetings or work)
  const perDay = shownDays.map((d) => {
    const cards = p.cardsFor(d).map((c) => {
      if (!resize || resize.key !== c.key || resize.day !== d || !resize.delta) return c;
      const mins = Math.round(resize.hours * 60);
      return resize.edge === "bottom"
        ? { ...c, hours: (mins + resize.delta) / 60, start: c.start }
        : { ...c, hours: (mins - resize.delta) / 60, start: hhmm(resize.start + resize.delta) };
    });
    const events = p.eventsOn(d);
    const timed = events.filter((e) => !e.allDay);
    const layout = layoutDay(cards.filter((c) => !c.unplaced).map((c) => ({ key: c.key, hours: c.hours, start: c.start })), p.prefs, p.busyOn(d));
    return { d, cards, events, timed, allDay: events.filter((e) => e.allDay), layout };
  });
  const extra: [number, number][] = perDay.flatMap((x) => [
    ...x.timed.filter((e) => e.showAs !== "free").map((e) => minutesIn(e, x.d)),
    ...x.layout.placed.flatMap((pl) => pl.segments),
  ]);
  const range = gridRange(p.prefs, extra);
  const height = (range[1] - range[0]) * ppm;
  const y = (m: number) => (m - range[0]) * ppm;
  const hours: number[] = [];
  for (let m = range[0]; m < range[1]; m += 60) hours.push(m);
  const shade = offHours(p.prefs, range);

  // fit to screen: the room left under the page header and above whatever sits below the grid, shared out over the hours shown
  const unfitSig = perDay.map((x) => x.layout.unfitted.length + x.cards.filter((c) => c.unplaced).length).join(",");
  useLayoutEffect(() => {
    if (!fitting) { setFitPpm(null); return; }
    const measure = () => {
      const root = rootRef.current;
      const body = root?.querySelector<HTMLElement>(".hours-body");
      if (!root || !body) return;
      const foot = root.querySelector<HTMLElement>(".hours-foot");
      const legend = root.querySelector<HTMLElement>(".hours-legend");
      const docTop = body.getBoundingClientRect().top + window.scrollY; // where the grid starts with the page scrolled to the top
      // on a fold or small tablet the unplanned cards sit in a row under the days: leave room for the heading and that row
      const pb = root.parentElement;
      const tray = pb && getComputedStyle(pb).flexDirection === "column" ? pb.querySelector<HTMLElement>(":scope > .tray") : null;
      const trayRow = tray?.querySelector<HTMLElement>(".tray-list");
      const trayRoom = tray && trayRow ? Math.min(trayRow.getBoundingClientRect().bottom - tray.getBoundingClientRect().top, 260) + 16 : 0;
      const below = (foot ? foot.offsetHeight + 8 : 0) + (legend && getComputedStyle(legend).display !== "none" ? legend.offsetHeight + 10 : 0) + trayRoom;
      // with the cards row underneath, stop above the recent-pages bar too, so the row is in view
      const frame = tray ? document.querySelector<HTMLElement>(".page-frame") : null;
      const frameBottom = frame ? frame.getBoundingClientRect().bottom : 0;
      const bottom = frameBottom > 0 ? Math.min(window.innerHeight, frameBottom) : window.innerHeight;
      const room = bottom - docTop - below - 16;
      const next = Math.round(Math.min(PPM, Math.max(PPM_MIN, room / (range[1] - range[0]))) * 100) / 100;
      setFitPpm((cur) => (cur !== null && Math.abs(cur - next) < 0.01 ? cur : next));
    };
    measure();
    window.addEventListener("resize", measure);
    // the header above can change height (a notice appears, a box opens): measure again
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    watch?.observe(document.body);
    return () => { window.removeEventListener("resize", measure); watch?.disconnect(); };
  }, [fitting, range[0], range[1], unfitSig, p.shownDay]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={rootRef} className={`hours${p.narrow ? " one" : ""}${p.className ? ` ${p.className}` : ""}`} style={{ ["--hour-px" as string]: `${60 * ppm}px` }} {...(p.swipe || {})}>
      <div className="hours-head">
        <div className="hours-corner" aria-hidden="true" />
        {perDay.map((x) => (
          <div key={x.d} className={`hours-dayhead${x.d === p.today ? " today" : ""}`}>
            {p.head(x.d)}
            {x.allDay.map((e) => <div key={e.id} className="allday" title={e.subject}>{e.subject || "All day"}</div>)}
          </div>
        ))}
      </div>
      <div className="hours-body">
        <div className="hours-gutter" style={{ height }} aria-hidden="true">
          {hours.map((m) => <span key={m} style={{ top: y(m) }}>{hhmm(m)}</span>)}
          {hours.map((m) => <span key={`h${m}`} className="half" style={{ top: y(m + 30) }}>{hhmm(m + 30)}</span>)}
        </div>
        {perDay.map((x) => {
          const byKey = new Map(x.cards.map((c) => [c.key, c]));
          const meetLanes = lanes(x.timed.map((e) => {
            const [s, f] = minutesIn(e, x.d);
            return { s, e: f };
          }));
          const ghostH = Math.max(15, Math.round((p.dragHours || 1) * 60)) * ppm;
          return (
            <div
              key={x.d}
              className={`hours-col${x.d === p.today ? " today" : ""}${p.dropTarget === x.d ? " drop" : ""}`}
              style={{ height }}
              data-drop={x.d}
              data-time=""
              data-from={range[0]}
              data-ppm={ppm}
              role="group"
              aria-label={`Hours on ${x.d}`}
              onPointerDownCapture={(e) => {
                downOnEmpty.current = e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("off");
              }}
              onClick={(e) => {
                if (!downOnEmpty.current) return;
                if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains("off")) return;
                const r = e.currentTarget.getBoundingClientRect();
                const m = Math.floor((range[0] + (e.clientY - r.top) / ppm) / 15) * 15;
                p.onAdd(x.d, hhmm(m));
              }}
            >
              {shade.map(([s, f]) => {
                const lunch = p.prefs.lunchMins > 0 && s === mins(p.prefs.lunchStart);
                return (
                  <div key={`o${s}`} className={`off${lunch ? " lunch" : ""}`} style={{ top: y(s), height: (f - s) * ppm }}>
                    {lunch && (f - s) * ppm >= 28 && <span>Lunch</span>}
                  </div>
                );
              })}
              {x.timed.map((e, i) => {
                const [s, f] = minutesIn(e, x.d);
                const l = meetLanes[i];
                const w = 100 / (l?.of || 1);
                return (
                  <div
                    key={e.id}
                    className={`meet ${e.showAs}${p.doneMeetings.has(e.id) ? " done" : ""}`}
                    style={{ top: y(s), height: Math.max(14, (f - s) * ppm - 2), left: `calc(${w * (l?.lane || 0)}% + 2px)`, width: `calc(${w}% - 4px)` }}
                    title={`${e.subject || "Busy"} · ${clock(s)}–${clock(f)}`}
                  >
                    <button type="button" className="meet-done" aria-pressed={p.doneMeetings.has(e.id)}
                      aria-label={`${p.doneMeetings.has(e.id) ? "Mark meeting not done" : "Mark meeting done"}: ${e.subject || "Busy"}`}
                      title={p.doneMeetings.has(e.id) ? "Done (click to undo). This stays in the planner; Outlook isn't changed." : "Mark this meeting as done (Outlook isn't changed)"}
                      onClick={(ev) => { ev.stopPropagation(); p.onToggleMeeting(e.id); }}>
                      <Icon name="check" size={11} />
                    </button>
                    <strong>{e.subject || "Busy"}</strong>
                    {(f - s) * ppm > 30 && <span>{clock(s)}–{clock(f)}{e.showAs === "tentative" ? " · tentative" : ""}</span>}
                  </div>
                );
              })}
              {x.layout.placed.flatMap((pl) => {
                const c = byKey.get(pl.key)!;
                const canEdit = c.suggested === undefined && !c.prepared; // finished work too: it can be dragged to a time and resized
                const original = p.cardsFor(x.d).find((cc) => cc.key === c.key);
                return pl.segments.map(([s, f], n) => {
                  const h = (f - s) * ppm;
                  const small = h < 34;
                  const isFirst = n === 0, isLast = n === pl.segments.length - 1;
                  const resizing = resize?.key === c.key;
                  return (
                    <button
                      key={`${pl.key}-${n}`}
                      type="button"
                      className={`hblock ${c.svc}${c.task ? " task" : ""}${c.biz ? " biz" : ""}${c.suggested !== undefined ? " suggested" : ""}${c.prepared ? " prepared" : ""}${c.done ? " done" : ""}${pl.clash ? " clash" : ""}${p.dragKey === c.key ? " dragging" : ""}${small ? " small" : ""}${resizing ? " resizing" : ""}`}
                      style={{ top: y(s) + 1, height: Math.max(16, h - 2), ["--cat" as string]: c.cat }}
                      {...(canEdit ? p.cardProps(c.key) : {})}
                      onClick={() => !justResized.current && p.onOpen(c.key)}
                      aria-label={`${c.client ? `${c.client}: ` : ""}${c.title}, ${clock(s)} to ${clock(f)}${pl.pinned ? ", set time" : ""}${c.suggested !== undefined ? ", suggested" : ""}. Open.`}
                    >
                      <span className="hb-top">
                        <strong>{c.prepared || c.done ? <span className="sym-ok" aria-hidden="true"><Icon name="check" size={13} /></span> : null}{c.flags.includes("afterdue") ? <span className="sym-alert" aria-hidden="true"><Icon name="alert" size={13} /></span> : null}{c.client || c.title}</strong>
                        {pl.pinned && <span className="hb-pin" title="Set to this time"><Icon name="clock" size={11} /></span>}
                      </span>
                      {!small && <span className="hb-sub">{c.client ? c.title : c.tag}{n > 0 ? " (continued)" : ""}</span>}
                      {!small && h > 52 && (
                        <span className="hb-time">
                          {clock(s)}–{clock(f)}
                          {pl.segments.length > 1 && n === 0 ? ` · ${fmtHours(c.hours)} in all` : ""}
                          {c.subtasks ? ` · ${c.subtasks}` : ""}
                        </span>
                      )}
                      {!small && h > 70 && c.flags.length > 0 && (
                        <span className="hb-flags">
                          {c.flags.map((fl) => <span key={fl} className={`chip ${fl === "tight" ? "amber" : fl === "held" ? "hold" : "red"}`}>{fl === "late" ? "Late" : fl === "tight" ? "Tight" : fl === "urgent" ? "Urgent" : fl === "afterdue" ? "Planned after deadline" : "On hold"}</span>)}
                        </span>
                      )}
                      {c.suggested !== undefined && !small && <span className="hb-time">Suggested{c.suggested ? `: ${c.suggested}` : ""}</span>}
                      {p.onUnplan && canEdit && !c.done && (
                        <span role="button" tabIndex={0} className="hb-unplan" title="Move back to unplanned" aria-label={`Move ${c.client || c.title} back to unplanned`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => { e.stopPropagation(); p.onUnplan!(c.key); }}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); e.preventDefault(); p.onUnplan!(c.key); } }}>{small ? "×" : "Unplan"}</span>
                      )}
                      {resizing && isLast && <span className="hb-size">{fmtHours(c.hours)}</span>}
                      {canEdit && isFirst && (
                        <span className="hb-edge top" aria-hidden="true" title="Drag to change the start time and length"
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => startResize(e, { key: c.key, day: x.d, edge: "top", start: s, hours: original?.hours ?? c.hours })} />
                      )}
                      {canEdit && isLast && (
                        <span className="hb-edge bottom" aria-hidden="true" title="Drag to change how long it takes"
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => startResize(e, { key: c.key, day: x.d, edge: "bottom", start: s, hours: original?.hours ?? c.hours })} />
                      )}
                    </button>
                  );
                });
              })}
              {p.dropTarget === x.d && p.dropKind === "time" && p.insertAt !== undefined && (
                <div className="hdrop" style={{ top: y(p.insertAt), height: ghostH }} aria-hidden="true"><span>{clock(p.insertAt)}</span></div>
              )}
              {x.d === p.today && nowMins >= range[0] && nowMins <= range[1] && <div className="now-line" style={{ top: y(nowMins) }} aria-hidden="true" />}
            </div>
          );
        })}
      </div>
      {perDay.some((x) => x.layout.unfitted.length || x.cards.some((c) => c.unplaced)) && (
        <div className="hours-foot">
          <div className="hours-corner" aria-hidden="true" />
          {perDay.map((x) => (
            <div key={x.d} className="hours-unfit">
              {x.cards.some((c) => c.unplaced) && (
                <>
                  <span className="hours-unfit-h" title="Finished work with no time set. Drag it into the day, or pick a time, to show it in the hours.">Completed, not in the hours view</span>
                  {x.cards.filter((c) => c.unplaced).map((c) => (
                    <div key={c.key} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <button type="button" style={{ ["--cat" as string]: c.cat }} className={`hblock unfit done ${c.svc}${c.task ? " task" : ""}${c.biz ? " biz" : ""}`}
                        {...p.cardProps(c.key)} onClick={() => p.onOpen(c.key)}>
                        <span className="hb-top"><strong><span className="sym-ok" aria-hidden="true"><Icon name="check" size={13} /></span>{c.client || c.title}</strong><span className="mono">{fmtHours(c.hours)}</span></span>
                        <span className="hb-sub">{c.client ? c.title : c.tag}</span>
                      </button>
                      {p.onPlace && <label className="muted" style={{ fontSize: 11, display: "flex", gap: 4, alignItems: "center" }}>Put at <input type="time" step={900} aria-label={`Put ${c.client || c.title} at a time`} onChange={(e) => { if (e.target.value) p.onPlace!(c.key, x.d, e.target.value); }} style={{ font: "inherit", maxWidth: 96 }} /></label>}
                    </div>
                  ))}
                </>
              )}
              {x.layout.unfitted.length > 0 && (
                <>
                  <span className="hours-unfit-h">Doesn't fit in the day</span>
                  {x.layout.unfitted.map((k) => {
                    const c = x.cards.find((cc) => cc.key === k)!;
                    return (
                      <button key={k} type="button" style={{ ["--cat" as string]: c.cat }} className={`hblock unfit ${c.svc}${c.task ? " task" : ""}${c.biz ? " biz" : ""}${c.suggested !== undefined ? " suggested" : ""}`}
                        {...(c.suggested === undefined && !c.prepared && !c.done ? p.cardProps(c.key) : {})} onClick={() => p.onOpen(c.key)}>
                        <span className="hb-top"><strong>{c.client || c.title}</strong><span className="mono">{fmtHours(c.hours)}</span></span>
                        <span className="hb-sub">{c.client ? c.title : c.tag}</span>
                        {p.onUnplan && c.suggested === undefined && !c.prepared && !c.done && (
                          <span role="button" tabIndex={0} className="hb-unplan" title="Move back to unplanned" aria-label={`Move ${c.client || c.title} back to unplanned`}
                            onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); p.onUnplan!(c.key); }}
                            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); e.preventDefault(); p.onUnplan!(c.key); } }}>Unplan</span>
                        )}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="hours-legend muted">
        <span><i className="lg off" />Outside your working hours and lunch</span>
        <span><i className="lg lg-meet" />{p.connected ? "Meetings from Outlook" : "Meetings (connect Outlook in Settings › Calendar)"}</span>
        <span><Icon name="check" size={11} /> completed work and meetings you've ticked off</span>
        <span><Icon name="clock" size={11} /> set to a time (drag it to a time; clear it in the job or task)</span>
      </div>
    </div>
  );
}
