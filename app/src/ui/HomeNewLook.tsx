// A test page for a quieter Home (#/home/new), built from the "Today, quieter" mock-up so it can be tried with real work before it
// replaces the Today tab. Home works out every figure and list and passes them in; this only lays them out. Sections are a heading
// and a rule rather than a box, the figures sit in one strip, Needs a decision is a table, and colour is kept for late (red) and
// waiting (amber). Today's jobs and tasks are the same cards as on the Today tab, drawn flatter here.
import React, { useState } from "react";
import { fmtHours } from "../lib/domain";
import { svcClass } from "../lib/serviceColour";
import type { IconName } from "./bits";
import type { FeedItem } from "../lib/clientFeed";

export type NewLookDecision = { key: string; client: string; serviceKey?: string; what: string; why: string; tone?: "late" | "wait"; action: string; href?: string; onOpen?: () => void };
export type NewLookDay = { iso: string; label: string; planned: number; meetings: number; capacity: number; today: boolean };
export type NewLookLog = { key: string; client: string; title: string; done: string; onOpen: () => void };

type Look = "bold" | "print";
const LOOK_KEY = "pp.home.newlook";
const LOOKS: [Look, string][] = [["bold", "Bold"], ["print", "Printed"]];

/** A section heading: an icon, the name, a count, and a link on the right. */
const Head = ({ id, icon, title, n, plain, children }: { id: string; icon: IconName; title: string; n?: number; plain?: boolean; children?: React.ReactNode }) => (
  <div className={`hn-hd${plain ? " plain" : ""}`} data-icon={icon}><h2 id={id}>{title}{n !== undefined && <span className="hn-n">{n}</span>}</h2>{children}</div>
);

/** One figure in the strip: the number, what it counts, and a note in the colour that says how much it matters. */
const Figure = ({ href, n, label, note, tone }: { href: string; icon?: IconName; n: number; label: string; note?: string; tone?: "late" | "wait" }) => (
  <a role="listitem" href={href} className={`hn-fig${n && tone ? ` ${tone}` : ""}`}>
    <span className="hn-fv"><b>{n}</b><span className="hn-fl">{label}</span>{note ? <span className="hn-fn">{note}</span> : null}</span>
  </a>
);

export function HomeNewLook(p: {
  dateTitle: string; plannedToday: number; capacityToday: number; meetingsToday: number;
  late: { count: number; hours: number }; due7: { count: number; unplanned: number }; withClient: { count: number; passed: number };
  week: NewLookDay[]; cards: React.ReactNode[]; decisions: NewLookDecision[]; feed: { items: FeedItem[]; sinceText: string; more: number; when: (i: FeedItem) => string };
  toLog: NewLookLog[]; tabs: React.ReactNode; foot: React.ReactNode;
}) {
  // two styles to compare; the choice is kept in this browser only
  const [look, setLook] = useState<Look>(() => { try { return (localStorage.getItem(LOOK_KEY) as Look) === "print" ? "print" : "bold"; } catch { return "bold"; } });
  const pick = (l: Look) => { setLook(l); try { localStorage.setItem(LOOK_KEY, l); } catch { /* private window: not kept */ } };
  const sub = p.capacityToday
    ? `${fmtHours(p.plannedToday) || "Nothing"} planned of ${fmtHours(p.capacityToday)} today${p.meetingsToday ? ` · ${fmtHours(p.meetingsToday)} of meetings` : ""}`
    : "Not a working day";
  return (
    <div className={`hn look-${look}`}>
      <div className="hn-band">
      <div className="hn-top">
        <div>
          <h1 className="hn-title">{p.dateTitle}</h1>
          <div className="hn-sub">{sub}</div>
        </div>
        <div className="hn-right">
          {p.tabs}
          <div className="hn-looks" role="group" aria-label="Style">
            <span className="hn-mut">Style</span>
            {LOOKS.map(([k, name]) => <button key={k} type="button" aria-pressed={look === k} onClick={() => pick(k)}>{name}</button>)}
          </div>
        </div>
      </div>

      <div className="hn-strip" role="list" aria-label="Summary">
        <Figure href="#/plan/deadlines" icon="alert" n={p.late.count} label="late" note={p.late.count ? `${fmtHours(p.late.hours)} of work` : "Nothing late"} tone="late" />
        <Figure href="#/plan/deadlines" icon="calendar" n={p.due7.count} label="due in 7 days" note={p.due7.unplanned ? `${p.due7.unplanned} not planned` : p.due7.count ? "All planned" : ""} tone={p.due7.unplanned ? "wait" : undefined} />
        <Figure href="#/chase" icon="clients" n={p.withClient.count} label="with clients" note={p.withClient.passed ? `${p.withClient.passed} past the chase date` : ""} tone={p.withClient.passed ? "wait" : undefined} />
        <Figure href="#/plan/done" icon="clock" n={p.toLog.length} label="to log" note={p.toLog.length ? "finished without time" : "All logged"} />
      </div>
      </div>

      <section aria-labelledby="hn-week-h">
        <Head id="hn-week-h" icon="plan" title="This week" plain><a href="#/plan">Open the plan</a></Head>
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
            <Head id="hn-today-h" icon="sun" title="Today" n={p.cards.length}><a href="#/plan/today">Start my day</a></Head>
            {p.cards.length ? <div className="hn-cards">{p.cards}</div> : <p className="hn-empty">Nothing planned for today. <a href="#/plan">Plan the week</a>, or use Suggest a plan.</p>}
          </section>

          <section aria-labelledby="hn-dec-h">
            <Head id="hn-dec-h" icon="flag" title="Needs a decision" n={p.decisions.length} />
            {p.decisions.length ? (
              <table className="hn-table">
                <thead><tr><th scope="col">Client</th><th scope="col">What</th><th scope="col">Why</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {p.decisions.map((d) => (
                    <tr key={d.key}>
                      <td className="hn-cl">{d.client}</td>
                      <td><span className="hn-what">{d.serviceKey ? <span className={`svc-dot ${svcClass(d.serviceKey)}`} aria-hidden="true" /> : <span className="hn-nodot" aria-hidden="true" />}{d.what}</span></td>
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
            <Head id="hn-feed-h" icon="mail" title="From your clients"><span className="hn-mut">{p.feed.sinceText}</span></Head>
            {p.feed.items.length ? (
              <ul className="hn-feed">
                {p.feed.items.map((i, n) => (
                  <li key={n} className={`hn-fe ${i.tone}`}>
                    <span><span>{i.client ? <><b>{i.client}</b> {i.what}</> : i.what}</span><span className="hn-when">{p.feed.when(i)}</span></span>
                    <a href={i.link}>{i.action}</a>
                  </li>
                ))}
              </ul>
            ) : <p className="hn-empty">Nothing from clients since then.</p>}
            {p.feed.more > 0 && <p className="hn-more">{p.feed.more} more in <a href="#/portal">the portal</a> and <a href="#/chase">records to chase</a></p>}
          </section>
          {p.toLog.length > 0 && (
            <section aria-labelledby="hn-log-h">
              <Head id="hn-log-h" icon="clock" title="Time to log"><a href="#/plan/done">All completed work</a></Head>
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
