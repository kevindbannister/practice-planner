// A test page for a quieter Home (#/home/new), built from the "Today, quieter" mock-up so it can be tried with real work before it
// replaces the Today tab. Home works out every figure and list and passes them in; this only lays them out. Sections are a heading
// and a rule rather than a box, the figures sit in one strip, and colour is kept for meaning: red for late, amber for waiting, the
// service colours beside each decision. Structure does the rest: decisions are grouped by why they need you, and what clients did
// is grouped by day. Today's jobs and tasks are the same cards as on the Today tab, drawn flatter here.
import React from "react";
import { fmtHours } from "../lib/domain";
import { svcClass } from "../lib/serviceColour";
import type { FeedItem } from "../lib/clientFeed";

export type DecisionGroup = "Late" | "On hold" | "With clients" | "Today" | "To check";
export type NewLookDecision = {
  key: string; group: DecisionGroup; client: string; serviceKey?: string; what: string; why: string; tone?: "late" | "wait";
  action: string; href?: string; onOpen?: () => void;
};
export type NewLookDay = { iso: string; label: string; planned: number; meetings: number; capacity: number; today: boolean };
export type NewLookLog = { key: string; client: string; title: string; done: string; onOpen: () => void };

const GROUPS: DecisionGroup[] = ["Late", "On hold", "With clients", "Today", "To check"];

/** A section heading: the name, a count, and a link on the right. */
const Head = ({ id, title, n, plain, children }: { id: string; title: string; n?: number; plain?: boolean; children?: React.ReactNode }) => (
  <div className={`hn-hd${plain ? " plain" : ""}`}><h2 id={id}>{title}{n !== undefined && <span className="hn-n">{n}</span>}</h2>{children}</div>
);

/** One figure in the strip: the number, what it counts, and a note in the colour that says how much it matters. */
const Figure = ({ href, n, label, note, tone }: { href: string; n: number; label: string; note?: string; tone?: "late" | "wait" }) => (
  <a role="listitem" href={href} className={`hn-fig${n && tone ? ` ${tone}` : ""}`}>
    <b>{n}</b><span className="hn-fl">{label}</span>{note ? <span className="hn-fn">{note}</span> : null}
  </a>
);

/** What clients did, in groups: by day for what they sent, signed or finished; records still owed in a group of their own. */
function feedGroups(items: FeedItem[], today: string): { name: string; items: FeedItem[] }[] {
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const dayName = (iso: string) => iso === today ? "Today" : iso === yesterday ? "Yesterday"
    : new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const out: { name: string; items: FeedItem[] }[] = [];
  const add = (name: string, i: FeedItem) => { const g = out.find((x) => x.name === name); if (g) g.items.push(i); else out.push({ name, items: [i] }); };
  for (const i of items.filter((x) => x.tone !== "chase")) add(dayName(String(i.at).slice(0, 10)), i);
  for (const i of items.filter((x) => x.tone === "chase")) add("Records to chase", i);
  return out;
}

export function HomeNewLook(p: {
  today: string; dateTitle: string; plannedToday: number; capacityToday: number; meetingsToday: number;
  late: { count: number; hours: number }; due7: { count: number; unplanned: number }; withClient: { count: number; passed: number };
  week: NewLookDay[]; cards: React.ReactNode[]; decisions: NewLookDecision[]; feed: { items: FeedItem[]; sinceText: string; more: number; when: (i: FeedItem) => string };
  toLog: NewLookLog[]; tabs: React.ReactNode; foot: React.ReactNode;
}) {
  const free = Math.max(0, p.capacityToday - p.plannedToday - p.meetingsToday);
  const sub = p.capacityToday
    ? <>{fmtHours(p.plannedToday) || "Nothing"} planned of {fmtHours(p.capacityToday)}{p.meetingsToday ? ` · ${fmtHours(p.meetingsToday)} of meetings` : ""}
        {" · "}{free ? <span>{fmtHours(free)} free</span> : <span className="hn-amb">fully booked</span>}</>
    : "Not a working day";
  const groups = GROUPS.map((g) => ({ g, rows: p.decisions.filter((d) => d.group === g) })).filter((x) => x.rows.length);
  const feed = feedGroups(p.feed.items, p.today);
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
        <Figure href="#/plan/deadlines" n={p.late.count} label="late" note={p.late.count ? `${fmtHours(p.late.hours)} of work` : ""} tone="late" />
        <Figure href="#/plan/deadlines" n={p.due7.count} label="due in 7 days" note={p.due7.unplanned ? `${p.due7.unplanned} not planned` : ""} tone={p.due7.unplanned ? "wait" : undefined} />
        <Figure href="#/chase" n={p.withClient.count} label="with clients" note={p.withClient.passed ? `${p.withClient.passed} past the chase date` : ""} tone={p.withClient.passed ? "wait" : undefined} />
        <Figure href="#/plan/done" n={p.toLog.length} label="to log" note={p.toLog.length ? "finished without time" : ""} />
      </div>

      <section aria-labelledby="hn-week-h">
        <Head id="hn-week-h" title="This week" plain><a href="#/plan">Open the plan</a></Head>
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
            <Head id="hn-today-h" title="Today" n={p.cards.length}><a href="#/plan/today">Start my day</a></Head>
            {p.cards.length ? <div className="hn-cards">{p.cards}</div> : <p className="hn-empty">Nothing planned for today. <a href="#/plan">Plan the week</a>, or use Suggest a plan.</p>}
          </section>

          <section aria-labelledby="hn-dec-h">
            <Head id="hn-dec-h" title="Needs a decision" n={p.decisions.length} />
            {groups.length ? (
              <table className="hn-table">
                <thead><tr><th scope="col">Client</th><th scope="col">What</th><th scope="col">Why</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
                {groups.map(({ g, rows }) => (
                  <tbody key={g}>
                    <tr className="hn-grp"><th scope="rowgroup" colSpan={4}>{g}<span className="hn-n">{rows.length}</span></th></tr>
                    {rows.map((d) => (
                      <tr key={d.key}>
                        <td className="hn-cl">{d.client}</td>
                        <td><span className="hn-what">{d.serviceKey ? <span className={`svc-dot ${svcClass(d.serviceKey)}`} aria-hidden="true" /> : <span className="hn-nodot" aria-hidden="true" />}{d.what}</span></td>
                        <td className={d.tone === "late" ? "hn-red" : d.tone === "wait" ? "hn-amb" : ""}>{d.why}</td>
                        <td className="r">{d.href ? <a href={d.href}>{d.action}</a> : <button type="button" className="hn-link" onClick={d.onOpen}>{d.action}</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            ) : <p className="hn-empty">Nothing waiting on you.</p>}
          </section>
        </div>

        <aside className="hn-side">
          <section aria-labelledby="hn-feed-h">
            <Head id="hn-feed-h" title="From your clients"><span className="hn-mut">{p.feed.sinceText}</span></Head>
            {feed.length ? feed.map((g) => (
              <div key={g.name} className="hn-fgrp">
                <h3 className="hn-fgh">{g.name}</h3>
                <ul className="hn-feed">
                  {g.items.map((i, n) => {
                    const when = p.feed.when(i);
                    const time = g.name === "Today" ? when.replace(/^Today,?\s*/, "") : g.name === "Records to chase" ? when.replace(/^Needed by\s*/, "due ") : "";
                    return (
                      <li key={n} className={`hn-fe ${i.tone}`}>
                        <span>{i.client ? <><b>{i.client}</b> {i.what}</> : i.what}{time ? <span className="hn-when">{time}</span> : null}</span>
                        <a href={i.link}>{i.action}</a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )) : <p className="hn-empty">Nothing from clients since then.</p>}
            {p.feed.more > 0 && <p className="hn-more">{p.feed.more} more in <a href="#/portal">the portal</a> and <a href="#/chase">records to chase</a></p>}
          </section>
          {p.toLog.length > 0 && (
            <section aria-labelledby="hn-log-h">
              <Head id="hn-log-h" title="Time to log" n={p.toLog.length}><a href="#/plan/done">All completed work</a></Head>
              <ul className="hn-feed">
                {p.toLog.slice(0, 5).map((l) => (
                  <li key={l.key} className="hn-fe">
                    <span><b>{l.client || "No client"}</b> {l.title}<span className="hn-when">finished {l.done}</span></span>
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
