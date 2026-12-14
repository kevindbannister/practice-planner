// The Plan week's secondary menu: search with an Arrange button, then the unplanned work as Jobs-style cards
// with quick filters. Cards drag onto a day of the week, or "Plan ›" puts one on the first day with room.
import { ReactNode, useRef, useState } from "react";
import { Job, Task, fmtDate, fmtHours, jobState } from "../lib/domain";
import { taskAsJob } from "./Editors";
import { Icon } from "./bits";
import { DragProps, Item, Tray } from "./PlanTray";
import { PLAN_QUICK, PlanQuick, quickCounts, quickMatch, trayTotal } from "../lib/work/planMenu";
import { useDismiss } from "./JobsPage";

/** An unplanned job or task, drawn the same way as a card on the Jobs page. */
export function TrayCard({ item: i, today, onOpen, onPlan, planTitle, dragProps, dragging }: {
  item: Item; today: string; onOpen: () => void; onPlan?: () => void; planTitle?: string; dragProps?: DragProps; dragging?: boolean;
}) {
  const st = jobState(i.kind === "task" ? taskAsJob(i.row as Task) : (i.row as Job), today);
  const tone = i.held ? "hold" : st.state === "overdue" ? "overdue" : st.state === "tight" ? "soon" : "";
  const days = st.days;
  const when = i.held ? "on hold" : days === undefined ? "" : days < 0 ? `${-days} day${days === -1 ? "" : "s"} late` : days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`;
  const head = i.client || i.title;
  const sub = i.client ? `${i.tag} · ${i.title}` : i.tag;
  const pct = i.stageCount ? Math.max(4, Math.round(((i.stageNo || 1) / i.stageCount) * 100)) : 0;
  return (
    <article
      className={`jb-card pl-card${i.urgent || tone === "overdue" ? " urgent" : ""}${i.kind === "task" ? " task" : ""}${dragging ? " dragging" : ""}`}
      {...(dragProps || {})}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, a, input, select, textarea, label")) return;
        if (window.getSelection()?.toString()) return;
        onOpen();
      }}
    >
      <div className="jb-c1">
        <div className="jb-who">
          <button type="button" className="jb-cn" onClick={onOpen} aria-label={`${head}${i.client ? `, ${i.title}` : ""}. Open it.`}>{head}</button>
          <div className="jb-jl">{sub}</div>
        </div>
        <span className="pl-grip" aria-hidden="true" title="Drag onto a day"><Icon name="grip" size={14} /></span>
      </div>
      <div className="jb-c2">
        {i.deadline ? (
          <span className={`jb-dl ${tone}`}>
            <Icon name={tone === "overdue" ? "alert" : "clock"} size={12} />
            <b>{fmtDate(i.deadline, { year: i.deadline.slice(0, 4) !== today.slice(0, 4) })}</b>
            {when && <span>{when}</span>}
          </span>
        ) : <span className="jb-dl none">No deadline</span>}
        {i.urgent && <span className="jb-urgent"><Icon name="flag" size={11} />Urgent</span>}
        {i.kind === "job" && !i.held && !i.waiting && !i.finalise && !i.recordsIn && <span className="jb-rec no pl-norec">No records yet</span>}
      </div>
      {i.stage && (
        <div className="jb-stage">
          <div className="jb-stage-t"><span>{i.stage}</span>{i.stageCount ? <span className="muted">{i.stageNo}/{i.stageCount}</span> : null}</div>
          {i.stageCount ? <span className="jb-bar" role="img" aria-label={`Stage ${i.stageNo} of ${i.stageCount}`}><i style={{ width: `${pct}%` }} /></span> : null}
        </div>
      )}
      <div className="jb-c3">
        <span className="jb-rec pl-rec" title={`About ${fmtHours(i.hours) || "0h"} of work`}><Icon name="clock" size={12} />About {fmtHours(i.hours) || "0h"}</span>
        {onPlan && (
          <button type="button" className="pl-plan" title={planTitle} onPointerDown={(e) => e.stopPropagation()} onClick={onPlan}>
            Plan <span aria-hidden="true">›</span>
          </button>
        )}
      </div>
    </article>
  );
}

export function PlanMenu({ tray, quick, setQuick, today, weekEnd, dropOver, arrange, arrangeChanged, card }: {
  tray: Tray; quick: PlanQuick; setQuick: (q: PlanQuick) => void; today: string; weekEnd: string; dropOver: boolean;
  arrange: ReactNode; arrangeChanged: boolean; card: (i: Item) => ReactNode;
}) {
  const [arranging, setArranging] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  useDismiss(topRef, arranging, () => setArranging(false));
  const counts = quickCounts(tray.unplanned, today, weekEnd);
  const list = tray.unplanned.filter((i) => quickMatch(i, quick, today, weekEnd));
  const hours = list.reduce((t, i) => t + i.hours, 0);
  return (
    <div className="jb-ctl pl-ctl">
      <div className="jb-top" ref={topRef}>
        <div className="jb-toprow">
          <label className="jb-search"><Icon name="search" size={14} />
            <input className="input" aria-label="Search unplanned work" type="search" value={tray.search} onChange={(e) => tray.setSearch(e.target.value)} placeholder="Search" title="Search clients or jobs" />
          </label>
          <button type="button" className={`jb-arrbtn${arrangeChanged ? " changed" : ""}`} aria-label="Arrange and filter" aria-expanded={arranging} aria-controls="pl-arrp" title="Arrange and filter" onClick={() => setArranging(!arranging)}><Icon name="sliders" size={16} /></button>
        </div>
        {arranging && (
          <div className="jb-arrp" id="pl-arrp" role="group" aria-label="Arrange and filter">
            <div className="jb-arrh"><b>Arrange and filter</b><button type="button" className="jb-x" aria-label="Close arrange" onClick={() => setArranging(false)}><Icon name="close" size={11} /></button></div>
            {arrange}
          </div>
        )}
      </div>
      <section className={`pl-un${dropOver ? " drop" : ""}`} aria-labelledby="pl-un-h" data-drop="tray">
        <h2 className="pl-h" id="pl-un-h">Unplanned <small title={trayTotal(list.length, fmtHours(hours))}>{fmtHours(hours) || "0h"}</small></h2>
        <div className="jb-quick pl-quick" role="group" aria-label="Quick filters">
          {PLAN_QUICK.map((q) => (
            <button key={q.key} type="button" className="jb-qf" aria-pressed={quick === q.key} title={q.title} aria-label={`${q.label}, ${counts[q.key]}`} onClick={() => setQuick(q.key)}>
              <span>{q.label}</span><b>{counts[q.key]}</b>
            </button>
          ))}
        </div>
        <div className="pl-cards">
          {list.slice(0, 60).map((i) => card(i))}
          {list.length > 60 && <p className="muted pl-note">{list.length - 60} more. Search, or narrow the dates under Arrange.</p>}
          {!list.length && <p className="muted pl-note">{tray.unplanned.length ? "Nothing here with this filter." : "Nothing waiting to be planned."}</p>}
        </div>
        {tray.withClient.length > 0 && (
          <details className="pl-more" open={tray.speakDue > 0}>
            <summary>With the client <b>{tray.withClient.length}</b>{tray.speakDue > 0 && <span className="chip amber">{tray.speakDue} to speak to</span>}</summary>
            <div className="pl-cards">{tray.withClient.map((i) => card(i))}</div>
          </details>
        )}
        {tray.held.length > 0 && (
          <details className="pl-more">
            <summary>On hold <b>{tray.held.length}</b></summary>
            <p className="muted pl-note">Drag one onto a day to take it off hold and plan it.</p>
            <div className="pl-cards">{tray.held.map((i) => card(i))}</div>
          </details>
        )}
        <p className="muted pl-note">Drag a card onto a day, or press Plan › to put it on the first day with room.</p>
      </section>
    </div>
  );
}
