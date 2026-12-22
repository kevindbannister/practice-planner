// A test page for a quieter Home (#/home/new), built from the "Today, quieter" mock-up so it can be tried with real work before it
// replaces the Today tab. Home works out every figure and list and passes them in; this only lays them out. Sections are a heading
// and a rule rather than a box, the figures sit in one strip, Needs a decision is a table, and colour is kept for late (red) and
// waiting (amber). Today's jobs and tasks are the same cards as on the Today tab, drawn flatter here.
import React from "react";
import { fmtHours } from "../lib/domain";
import type { FeedItem } from "../lib/clientFeed";

export type NewLookDecision = { key: string; client: string; what: string; why: string; tone?: "late" | "wait"; action: string; href?: string; onOpen?: () => void };
export type NewLookDay = { iso: string; label: string; planned: number; meetings: number; capacity: number; today: boolean };
export type NewLookLog = { key: string; client: string; title: string; done: string; onOpen: () => void };

export function HomeNewLook(p: {
  dateTitle: string; plannedToday: number; capacityToday: number; meetingsToday: number;
  late: { count: number; hours: number }; due7: { count: number; unplanned: number }; withClient: { count: number; passed: number };
  week: NewLookDay[]; cards: React.ReactNode[]; decisions: NewLookDecision[]; feed: { items: FeedItem[]; sinceText: string; more: number; when: (i: FeedItem) => string };
  toLog: NewLookLog[]; tabs: React.ReactNode; foot: React.ReactNode;
}) {
  const sub = p.capacityToday
    ? `${fmtHours(p.plannedToday) || "Nothing"} planned of ${fmtHours(p.capacityToday)} today${p.meetingsToday ? ` · ${fmtHours(p.meetingsToday)} of meetings` : ""}`
    : "Not a working day";
  return (
    <div className="hn">
      <div className="hn-top">
        <div>
          <h1 className="hn-title">{p.dateTitle}</h1>
          <div className="hn-sub">{sub}</div>
        </div>
        {p.tabs}
      </div>

      <div className="hn-strip" role="list" aria-label="Summary">
        <a role="listitem" href="#/plan/deadlines"><b className={p.late.count ? "hn-red" : ""}>{p.late.count}</b>late{p.late.count ? <span className="hn-mut"> · {fmtHours(p.late.hours)} of work</span> : null}</a>
        <a role="listitem" href="#/plan/deadlines"><b>{p.due7.count}</b>due in 7 days{p.due7.unplanned ? <span className="hn-amb"> · {p.due7.unplanned} not planned</span> : null}</a>
        <a role="listitem" href="#/chase"><b>{p.withClient.count}</b>with clients{p.withClient.passed ? <span className="hn-amb"> · {p.withClient.passed} past the chase date</span> : null}</a>
        <a role="listitem" href="#/plan/done"><b>{p.toLog.length}</b>to log{p.toLog.length ? <span className="hn-mut"> · finished without time</span> : null}</a>
      </div>

      <section aria-labelledby="hn-week-h">
        <div className="hn-hd plain"><h2 id="hn-week-h">This week</h2><a href="#/plan">Open the plan</a></div>
        <div className="hn-week">
          {p.week.map((d) => {
            const used = d.planned + d.meetings;
            const label = `${d.label}: ${fmtHours(d.planned) || "0h"} planned${d.meetings ? `, ${fmtHours(d.meetings)} of meetings` : ""}, of ${fmtHours(d.capacity) || "0h"}`;
            return (
              <div key={d.iso} className={`hn-day${d.today ? " now" : ""}`} title={label} aria-label={label}>
                <span className="hn-day-t"><span>{d.label}</span><span className="hn-mut">{d.capacity ? <>{fmtHours(used) || "0h"}<span className="hn-of"> of {fmtHours(d.capacity)}</span></> : "Closed"}</span></span>
                <span className="hn-bar">
                  {d.capacity > 0 && <i className="m" style={{ width: `${Math.min(100, (used / d.capacity) * 100)}%` }} />}
                  {d.capacity > 0 && <i className={used > d.capacity ? "over" : ""} style={{ width: `${Math.min(100, (d.planned / d.capacity) * 100)}%` }} />}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <div className="hn-cols">
        <div className="hn-main">
          <section aria-labelledby="hn-today-h">
            <div className="hn-hd"><h2 id="hn-today-h">Today<span className="hn-n">{p.cards.length}</span></h2><a href="#/plan/today">Start my day</a></div>
            {p.cards.length ? <div className="hn-cards">{p.cards}</div> : <p className="hn-empty">Nothing planned for today. <a href="#/plan">Plan the week</a>, or use Suggest a plan.</p>}
          </section>

          <section aria-labelledby="hn-dec-h">
            <div className="hn-hd"><h2 id="hn-dec-h">Needs a decision<span className="hn-n">{p.decisions.length}</span></h2></div>
            {p.decisions.length ? (
              <table className="hn-table">
                <thead><tr><th scope="col">Client</th><th scope="col">What</th><th scope="col">Why</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {p.decisions.map((d) => (
                    <tr key={d.key}>
                      <td className="hn-cl">{d.client}</td>
                      <td>{d.what}</td>
                      <td className={d.tone === "late" ? "hn-red" : d.tone === "wait" ? "hn-amb" : ""}>{d.why}</td>
                      <td className="r">{d.href ? <a href={d.href}>{d.action}</a> : <button type="button" className="hn-link" onClick={d.onOpen}>{d.action}</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="hn-empty">Nothing waiting on you.</p>}
          </section>
        </div>

        <aside className="hn-side">
          <section aria-labelledby="hn-feed-h">
            <div className="hn-hd"><h2 id="hn-feed-h">From your clients</h2><span className="hn-mut">{p.feed.sinceText}</span></div>
            {p.feed.items.length ? (
              <ul className="hn-feed">
                {p.feed.items.map((i, n) => (
                  <li key={n}>
                    <span className="hn-when">{p.feed.when(i)}</span>
                    <span>{i.client ? <><b>{i.client}</b> {i.what}</> : i.what}</span>
                    <a href={i.link}>{i.action}</a>
                  </li>
                ))}
              </ul>
            ) : <p className="hn-empty">Nothing from clients since then.</p>}
            {p.feed.more > 0 && <p className="hn-more">{p.feed.more} more in <a href="#/portal">the portal</a> and <a href="#/chase">records to chase</a></p>}
          </section>
          {p.toLog.length > 0 && (
            <section aria-labelledby="hn-log-h">
              <div className="hn-hd"><h2 id="hn-log-h">Time to log</h2><a href="#/plan/done">All completed work</a></div>
              <ul className="hn-feed">
                {p.toLog.slice(0, 5).map((l) => (
                  <li key={l.key}>
                    <span className="hn-when">{l.done}</span>
                    <span><b>{l.client || "No client"}</b> {l.title}</span>
                    <button type="button" className="hn-link" onClick={l.onOpen}>Log</button>
                  </li>
                ))}
              </ul>
              {p.toLog.length > 5 && <p className="hn-more">{p.toLog.length - 5} more in <a href="#/plan/done">completed work</a></p>}
            </section>
          )}
        </aside>
      </div>

      <div className="hn-foot">{p.foot}</div>
    </div>
  );
}
