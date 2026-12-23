// A test page for a quieter Home (#/home/new), built from the "Today, quieter" mock-up so it can be tried with real work before it
// replaces the Today tab. Home works out every figure and list and passes them in; this only lays them out. Sections are a heading
// and a rule rather than a box, the figures sit in one strip, and colour is kept for meaning: red for late, amber for waiting, the
// service colours beside each decision. Structure does the rest: decisions are grouped by why they need you, and what clients did
// is grouped by day. Today's jobs and tasks are the same cards as on the Today tab, drawn flatter here.
import React from "react";
import { fmtHours } from "../lib/domain";
import { svcClass } from "../lib/serviceColour";
import { Icon, IconName } from "./bits";
import type { FeedItem } from "../lib/clientFeed";

export type DecisionGroup = "Late" | "On hold" | "With clients" | "Today" | "To check";
export type NewLookDecision = {
  key: string; group: DecisionGroup; client: string; serviceKey?: string; service?: string; what: string; why: string; tone?: "late" | "wait";
  action: string; href?: string; onOpen?: () => void;
};
/** The hours planned on a day for one kind of work: a service (in its colour) or tasks. */
export type DaySeg = { key: string; name: string; hours: number; cls: string };
export type NewLookDay = { iso: string; label: string; planned: number; meetings: number; capacity: number; today: boolean; segs: DaySeg[] };
export type NewLookLog = { key: string; client: string; title: string; done: string; onOpen: () => void };

const GROUPS: DecisionGroup[] = ["Late", "On hold", "With clients", "Today", "To check"];

/** A section heading: the name, a count, and a link on the right. */
/** A section heading: an icon (shown in the cards style), the name (a link when it has somewhere to go), a count, and what sits on the right. */
const Head = ({ id, icon, title, to, n, plain, children }: { id: string; icon: IconName; title: string; to?: string; n?: number; plain?: boolean; children?: React.ReactNode }) => (
  <div className={`hn-hd${plain ? " plain" : ""}`}>
    <h2 id={id}><span className="hn-hi" aria-hidden="true"><Icon name={icon} size={18} /></span>{to ? <a href={to} className="hn-ht">{title}</a> : title}{n !== undefined && <span className="hn-cnt">{n}</span>}</h2>
    {children}
  </div>
);

export type PillTone = "red" | "amb" | "yel" | "grn" | "gry" | "wait" | "blu";
const Pill = ({ tone, children }: { tone: PillTone; children: React.ReactNode }) => <span className={`hn-pill ${tone}`}>{children}</span>;

/** One figure in the strip: the number, what it counts, and a note in the colour that says how much it matters. */
/** A summary box at the top of Home: a title, a line under it, and soft pill counts (an icon and big number in the older looks). */
export const Figure = ({ href, n, label, sub, note, tone, icon, pills }: { href: string; n: number; label: string; sub: string; note: string; tone?: "late" | "due" | "wait"; icon: IconName; pills: [PillTone, string][] }) => (
  <a role="listitem" href={href} className={`hn-fig${n ? (tone ? ` ${tone}` : "") : " zero"}`}>
    <span className="hn-fi" aria-hidden="true"><Icon name={icon} size={20} /></span>
    <span className="hn-fl">{label}</span><span className="hn-fs">{sub}</span><b>{n}</b><span className="hn-fn">{note}</span>
    <span className="hn-fp">{pills.map(([t, text]) => <Pill key={text} tone={t}>{text}</Pill>)}</span>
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
  /** "cards" (version 2): a grey page with each part on a white card, line icons, linked titles and soft pill counts. */
  variant?: "cards" | "jobcard";
}) {
  const free = Math.max(0, p.capacityToday - p.plannedToday - p.meetingsToday);
  const sub = p.capacityToday
    ? <>{fmtHours(p.plannedToday) || "Nothing"} planned of {fmtHours(p.capacityToday)}{p.meetingsToday ? ` · ${fmtHours(p.meetingsToday)} of meetings` : ""}
        {" · "}{free ? <span>{fmtHours(free)} free</span> : <span className="hn-amb">fully booked</span>}</>
    : "Not a working day";
  const groups = GROUPS.map((g) => ({ g, rows: p.decisions.filter((d) => d.group === g) })).filter((x) => x.rows.length);
  const feed = feedGroups(p.feed.items, p.today);
  // the key under the week: each kind of work planned this week, once, plus meetings if there are any
  const weekKey: { key: string; name: string; cls: string }[] = [];
  for (const g of p.week.flatMap((d) => d.segs)) if (!weekKey.some((k) => k.key === g.key)) weekKey.push(g);
  if (p.week.some((d) => d.meetings > 0)) weekKey.push({ key: "meet", name: "Meetings", cls: "meet" });
  return (
    <div className={`hn${p.variant ? " hn2" : ""}${p.variant === "jobcard" ? " hn3" : ""}`}>
      <div className="hn-top">
        <div>
          <h1 className="hn-title">{p.dateTitle}</h1>
          <div className="hn-sub">{sub}</div>
        </div>
        {p.tabs}
      </div>

      <div className="hn-strip" role="list" aria-label="Summary">
        <Figure href="#/plan/deadlines" n={p.late.count} label="Late" sub="Past their deadline" note={p.late.count ? `${fmtHours(p.late.hours)} of work` : "Nothing late"} tone="late" icon="clock"
          pills={p.late.count ? [["red", `${p.late.count} overdue`], ["gry", `${fmtHours(p.late.hours)} of work`]] : [["grn", "Nothing late"]]} />
        <Figure href="#/plan/deadlines" n={p.due7.count} label="Due in 7 days" sub="Deadlines this week" note={p.due7.unplanned ? `${p.due7.unplanned} not planned` : p.due7.count ? "All planned" : "Nothing due"} tone="due" icon="calendar"
          pills={p.due7.count ? [["amb", `${p.due7.count} due`], ...(p.due7.unplanned ? [["yel", `${p.due7.unplanned} not planned`] as [PillTone, string]] : [])] : [["grn", "Nothing due"]]} />
        <Figure href="#/chase" n={p.withClient.count} label="With clients" sub="Waiting on records or approval" note={p.withClient.passed ? `${p.withClient.passed} past the chase date` : p.withClient.count ? "None overdue" : "Nothing waiting"} tone={p.withClient.passed ? "wait" : undefined} icon="mail"
          pills={p.withClient.count ? [["amb", `${p.withClient.count} waiting`], ...(p.withClient.passed ? [["red", `${p.withClient.passed} past the chase date`] as [PillTone, string]] : [])] : [["grn", "Nothing waiting"]]} />
        <Figure href="#/plan/done" n={p.toLog.length} label="To log" sub="Finished without time" note={p.toLog.length ? "Finished without time" : "All logged"} icon="clock"
          pills={p.toLog.length ? [["amb", `${p.toLog.length} to log`]] : [["grn", "All logged"]]} />
      </div>

      <section className="hn-sec" aria-labelledby="hn-week-h">
        <Head id="hn-week-h" icon="calendar" title="This week" to="#/plan" plain><a href="#/plan" className="hn-hl">Open the plan →</a></Head>
        <div className="hn-week">
          {p.week.map((d) => {
            const used = d.planned + d.meetings;
            const label = `${d.label}: ${fmtHours(d.planned) || "0h"} planned${d.meetings ? `, ${fmtHours(d.meetings)} of meetings` : ""}, of ${fmtHours(d.capacity) || "0h"}`;
            return (
              <div key={d.iso} className={`hn-day${d.today ? " now" : ""}`} title={label} aria-label={label}>
                <span className="hn-day-t"><span>{d.label}</span><span className="hn-mut">{d.capacity ? <>{fmtHours(used) || "0h"}<span className="hn-of"> of {fmtHours(d.capacity)}</span></> : "Closed"}</span></span>
                <span className={`hn-bar${used > d.capacity ? " over" : ""}`}>
                  {d.capacity > 0 && d.segs.map((g) => <s key={g.key} className={g.cls} style={{ width: `${(g.hours / Math.max(d.capacity, used)) * 100}%` }} title={`${g.name}: ${fmtHours(g.hours)}`} />)}
                  {d.capacity > 0 && d.meetings > 0 && <s className="meet" style={{ width: `${(d.meetings / Math.max(d.capacity, used)) * 100}%` }} title={`Meetings: ${fmtHours(d.meetings)}`} />}
                </span>
              </div>
            );
          })}
        </div>
        {weekKey.length > 0 && (
          <div className="hn-key" aria-label="Key">
            {weekKey.map((g) => <span key={g.key}><i className={g.cls} aria-hidden="true" />{g.name}</span>)}
          </div>
        )}
      </section>

      <div className="hn-cols">
        <div className="hn-main">
          <section className="hn-sec" aria-labelledby="hn-today-h">
            <Head id="hn-today-h" icon="sun" title="Today" to="#/plan/today" n={p.cards.length}><a href="#/plan/today" className="hn-hl">Start my day →</a></Head>
            {p.cards.length ? <div className="hn-cards">{p.cards}</div> : <p className="hn-empty">Nothing planned for today. <a href="#/plan">Plan the week</a>, or use Suggest a plan.</p>}
          </section>

          <section className="hn-sec" aria-labelledby="hn-dec-h">
            <Head id="hn-dec-h" icon="flag" title="Needs a decision" n={p.decisions.length}>
              {groups.length > 0 && (
                <span className="hn-dsum">
                  {groups.map(({ g, rows }) => <Pill key={g} tone={g === "Late" ? "red" : g === "On hold" || g === "With clients" ? "amb" : "gry"}>{rows.length} {g === "Late" ? "late" : g.toLowerCase()}</Pill>)}
                </span>
              )}
            </Head>
            {groups.length ? (
              <div className="hn-list">
              <table className="hn-table">
                <colgroup><col className="c1" /><col /><col className="c3" /><col className="c4" /></colgroup>
                <thead className="sr-only"><tr><th scope="col">Client</th><th scope="col">What</th><th scope="col">Why</th><th scope="col">Action</th></tr></thead>
                {groups.map(({ g, rows }) => (
                  <tbody key={g}>
                    <tr className={`hn-grp ${g === "Late" ? "late" : g === "On hold" ? "hold" : ""}`}><th scope="rowgroup" colSpan={4}>{g} · {rows.length}</th></tr>
                    {rows.map((d) => (
                      <tr key={d.key}>
                        <td className="hn-cl">{d.client}</td>
                        <td>{d.serviceKey && d.service ? <span className={`hn-svc ${svcClass(d.serviceKey)}`} title={d.service}>{d.service}</span> : null}{d.what}</td>
                        <td>{d.tone === "late" ? <span className="hn-chip late">{d.why}</span> : <span className={d.tone === "wait" ? "hn-amb" : "hn-mut"}>{d.why}</span>}</td>
                        <td className="r">{d.href ? <a href={d.href}>{d.action}</a> : <button type="button" className="hn-link" onClick={d.onOpen}>{d.action}</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
              </div>
            ) : <p className="hn-empty">Nothing waiting on you.</p>}
          </section>
        </div>

        <aside className="hn-side">
          <section className="hn-sec" aria-labelledby="hn-feed-h">
            <Head id="hn-feed-h" icon="clients" title="From your clients"><span className="hn-mut">{p.feed.sinceText}</span></Head>
            {feed.length ? feed.map((g) => (
              <div key={g.name} className="hn-fgrp">
                <h3 className={`hn-fgh${g.name === "Records to chase" ? " chase" : ""}`}>{g.name}</h3>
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
            <section className="hn-sec" aria-labelledby="hn-log-h">
              <Head id="hn-log-h" icon="clock" title="Time to log" to="#/plan/done" n={p.toLog.length}><a href="#/plan/done" className="hn-hl">All completed work →</a></Head>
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
