// The Sales home page: the headline numbers, the steps from lead to client, what to do next (soonest first), the pipeline
// by stage and what was recently decided. The menu holds whose work to show, this month's counts and where leads come from.
// Nothing on this page changes a record; every row opens the place where the work is done.
import { ReactNode, useMemo, useState } from "react";
import { Icon } from "./bits";
import { useData } from "./data";
import { useSales } from "./salesKit";
import { flowItems } from "../lib/salesFlow";
import { money, salesHome } from "../lib/salesHome";
import { DueChip, JbMenu } from "./JbMenu";

const KEY = "pp.saleshome.mine";

export function SalesHome({ newLead }: { newLead: (close: () => void) => ReactNode }) {
  const s = useSales();
  const { data, reload } = useData();
  const [mine, setMineRaw] = useState<boolean>(() => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } });
  const setMine = (v: boolean) => { setMineRaw(v); try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* this visit only */ } };
  const [adding, setAdding] = useState(false);
  const work = s.can("work");
  const clientName = (k: string) => String(data.clients.find((c) => c.Key === k)?.Title || "");
  const leadName = (k: string) => String(s.leads.find((l) => l.Key === k)?.Title || "");
  const flow = useMemo(() => flowItems({ proposals: data.proposals, versions: data.proposalVersions, engagements: data.engagements, onboardings: data.onboardings, clientName, leadName, today: s.today }),
    [data.proposals, data.proposalVersions, data.engagements, data.onboardings, data.clients, s.leads, s.today]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = useMemo(() => salesHome({ opps: s.opps, leads: s.leads, activities: data.activities, flow, stages: s.stages, today: s.today, nameOf: s.nameOf, me: s.me, mine, versions: data.proposalVersions }),
    [s.opps, s.leads, data.activities, flow, s.stages, s.today, s.me, mine, data.proposalVersions]); // eslint-disable-line react-hooks/exhaustive-deps
  const maxStage = Math.max(1, ...h.byStage.map((x) => x.value || x.n));
  const maxSrc = Math.max(1, ...h.sources.map((x) => x.n));

  return (
    <div className="sh-wrap">
      <JbMenu on={mine ? 1 : 0} label="Whose work, and this month">
        <div className="jb-ctl sh-menu">
          <label className="jb-field"><span>Show work for</span>
            <select className="input" aria-label="Show work for" value={mine ? "me" : "all"} onChange={(e) => setMine(e.target.value === "me")}>
              <option value="all">Everyone</option><option value="me">Me</option>
            </select>
          </label>
          <section className="jb-sec" aria-label="This month">
            <h2 className="jb-sec-t">This month</h2>
            <dl className="sh-month">
              <div><dt>New leads</dt><dd>{h.thisMonth.leads}</dd></div>
              <div><dt>Proposals sent</dt><dd>{h.thisMonth.sent}</dd></div>
              <div><dt>Won</dt><dd>{h.thisMonth.won}{h.thisMonth.wonValue ? ` · ${money(h.thisMonth.wonValue)}` : ""}</dd></div>
              <div><dt>Lost</dt><dd>{h.thisMonth.lost}</dd></div>
            </dl>
          </section>
          <section className="jb-sec" aria-label="Where leads come from">
            <h2 className="jb-sec-t">Where leads come from</h2>
            {h.sources.length ? (
              <ul className="sh-bars sh-src">
                {h.sources.map((x) => (
                  <li key={x.label} title={`${x.label}: ${x.n} lead${x.n === 1 ? "" : "s"} in the last 12 months`}>
                    <span className="sh-bl">{x.label}</span><span className="sh-bar"><i style={{ width: `${Math.max(4, (x.n / maxSrc) * 100)}%` }} /></span><b>{x.n}</b>
                  </li>
                ))}
              </ul>
            ) : <p className="muted sh-none">No leads in the last 12 months.</p>}
          </section>
          {s.pcan("configure") && <a className="sh-link" href="#/settings/services">Services and pricing</a>}
        </div>
      </JbMenu>

      <div className="jb-head">
        <div>
          <h1>Sales</h1>
          <p className="muted jb-sub">{mine ? "Your leads, deals and proposals" : "Everyone's leads, deals and proposals"}</p>
        </div>
        <div className="jb-stats" aria-label="Totals">
          <div className="jb-stat"><b>{h.stats.open}</b><span>{h.stats.open === 1 ? "open deal" : "open deals"}</span></div>
          <div className="jb-stat"><b>{money(h.stats.value) || "£0"}</b><span>in the pipeline</span></div>
          <div className="jb-stat"><b className={h.stats.late ? "red" : ""}>{h.stats.late}</b><span>follow-ups late</span></div>
          <div className="jb-stat"><b>{h.stats.winRate === null ? "—" : `${h.stats.winRate}%`}</b><span>win rate, 12 months</span></div>
          <div className="jb-stat"><b>{h.stats.leadToWon === null ? "—" : `${h.stats.leadToWon} day${h.stats.leadToWon === 1 ? "" : "s"}`}</b><span>lead to won</span></div>
        </div>
        <div className="jb-actions">
          <button type="button" className="btn icon-btn" aria-label="Refresh" title="Refresh" onClick={() => void reload()}><Icon name="refresh" size={16} /></button>
          <a className="btn" href="#/sales/pipeline"><Icon name="layout" size={16} /> Pipeline</a>
          {work && <button type="button" className="btn primary" aria-expanded={adding} onClick={() => setAdding(!adding)}><Icon name="plus" size={16} /> New lead</button>}
        </div>
      </div>
      {adding && <div className="dl-new">{newLead(() => setAdding(false))}</div>}

      <nav className="sh-funnel" aria-label="From lead to client">
        {h.funnel.map((f) => (
          <a key={f.key} className="sh-fs" href={f.href}><span>{f.label}</span><b>{f.n}</b><small>{f.sub}</small></a>
        ))}
      </nav>

      <div className="sh-grid">
        <section className="card sh-card sh-do" aria-label="Do next">
          <div className="sh-ch"><h2>Do next</h2><span className="muted">{h.todo.length ? `${h.todo.length} thing${h.todo.length === 1 ? "" : "s"} · most urgent first` : ""}</span></div>
          {h.todo.length ? (
            <ul className="sh-rows">
              {h.todo.slice(0, 12).map((t) => (
                <li key={t.key} className="sh-row">
                  <span className="sh-rt"><a href={t.href}><b>{t.title}</b></a><small className="muted">{t.detail}</small></span>
                  <DueChip tone={t.tone}>{t.chip}</DueChip>
                  <a className="btn small" href={t.href}>{t.action}</a>
                </li>
              ))}
            </ul>
          ) : <p className="muted sh-none">Nothing is waiting. Follow-ups due in the next week, leads nobody has called, and proposals, letters and onboarding that have sat for a week show here.</p>}
          {h.todo.length > 12 && <p className="muted sh-none">and {h.todo.length - 12} more: open the <a href="#/sales/pipeline">pipeline</a> or <a href="#/sales/proposals">proposals</a>.</p>}
        </section>
        <div className="sh-side">
          <section className="card sh-card" aria-label="Pipeline by stage">
            <div className="sh-ch"><h2>Pipeline by stage</h2></div>
            {h.byStage.length ? (
              <ul className="sh-bars">
                {h.byStage.map((x) => (
                  <li key={x.key} title={`${x.label}: ${x.n} deal${x.n === 1 ? "" : "s"}${x.value ? `, ${money(x.value)}` : ""}`}>
                    <span className="sh-bl">{x.label}</span><span className="sh-bar"><i style={{ width: `${Math.max(4, ((x.value || x.n) / maxStage) * 100)}%` }} /></span><b>{money(x.value) || `${x.n}`}</b>
                  </li>
                ))}
              </ul>
            ) : <p className="muted sh-none">No open deals.</p>}
            <a className="sh-link" href="#/sales/pipeline">Open the pipeline</a>
          </section>
          <section className="card sh-card" aria-label="Recently decided">
            <div className="sh-ch"><h2>Recently decided</h2></div>
            {h.decided.length ? (
              <ul className="sh-rows">
                {h.decided.map((d) => (
                  <li key={d.key} className="sh-row sh-row2"><a className="sh-rt" href={`#/sales/opp/${d.key}`}>{d.title}</a><DueChip tone={d.won ? "done" : "none"}>{d.chip}</DueChip></li>
                ))}
              </ul>
            ) : <p className="muted sh-none">Nothing won or lost yet.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
