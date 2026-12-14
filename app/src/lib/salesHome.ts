// The Sales home page: the headline numbers, the funnel from lead to client, the "Do next" list (soonest first), the
// pipeline by stage, what was recently won or lost, this month's counts and where leads come from. Nothing here changes a record.
import { Row } from "./schema";
import { Lead, Opp, Stage, outcomeOf } from "./sales";
import { FlowItem, daysBetween } from "./salesFlow";
import { addDays } from "./planning";

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const day = (v: unknown) => str(v).slice(0, 10);
const same = (a: string, b: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export type DoTone = "late" | "soon" | "none";
export type DoItem = { key: string; title: string; detail: string; due: string; chip: string; tone: DoTone; action: string; href: string; sort: string };

/** When a lead was last spoken to: the latest contact on any of its deals, or a call or meeting logged against it. */
export function leadContact(lead: Row, opps: Opp[], activities: Row[]): string {
  let last = "";
  for (const o of opps) if (o.LeadKey === lead.Key && o.LastContact && day(o.LastContact) > last) last = day(o.LastContact);
  for (const a of activities) if (a.LeadKey === lead.Key && (a.Type === "call" || a.Type === "meeting") && day(a.At) > last) last = day(a.At);
  return last;
}

const dueChip = (due: string, today: string): { chip: string; tone: DoTone } => {
  const n = daysBetween(today, due);
  if (n < 0) return { chip: `${-n} day${n === -1 ? "" : "s"} late`, tone: "late" };
  if (n === 0) return { chip: "Today", tone: "soon" };
  if (n === 1) return { chip: "Tomorrow", tone: "soon" };
  const d = new Date(`${due}T00:00:00Z`);
  return { chip: d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }), tone: "none" };
};

export type HomeInput = {
  opps: Opp[]; leads: Lead[]; activities: Row[]; flow: FlowItem[]; stages: Stage[]; today: string;
  nameOf: (o: Row) => string; me: string; mine: boolean; versions: Row[];
};

export function salesHome(i: HomeInput) {
  const mineOk = (owner: unknown) => !i.mine || same(str(owner), i.me);
  const opps = i.opps.filter((o) => mineOk(o.Owner));
  const leads = i.leads.filter((l) => mineOk(l.Owner));
  const flow = i.flow.filter((x) => mineOk(x.owner));
  const open = opps.filter((o) => outcomeOf(o) === "open");
  const late = open.filter((o) => o.FollowUp && day(o.FollowUp) < i.today);
  const yearAgo = addDays(i.today, -365);
  const decidedOn = (o: Opp) => day(o.StageSince || o.Updated);
  const won12 = opps.filter((o) => outcomeOf(o) === "won" && decidedOn(o) >= yearAgo);
  const lost12 = opps.filter((o) => outcomeOf(o) === "lost" && day(o.Updated) >= yearAgo);
  const winRate = won12.length + lost12.length ? Math.round((won12.length / (won12.length + lost12.length)) * 100) : null;
  const spans = won12.map((o) => daysBetween(day(o.Created), decidedOn(o))).filter((n) => n >= 0);
  const leadToWon = spans.length ? Math.round(spans.reduce((a, b) => a + b, 0) / spans.length) : null;

  // the funnel
  const openLeads = leads.filter((l) => str(l.Status || "open") === "open");
  const notContacted = openLeads.filter((l) => !leadContact(l, i.opps, i.activities));
  const col = (c: FlowItem["col"]) => flow.filter((x) => x.col === c);
  const sum = (xs: { value: number }[]) => xs.reduce((t, x) => t + x.value, 0);
  const oldest = (xs: FlowItem[]) => xs.reduce((m, x) => Math.max(m, x.days), 0);
  const sent = col("sent"), letters = col("letter"), onb = col("onboarding"), clients = col("client");
  const funnel = [
    { key: "leads", label: "Leads", n: openLeads.length, sub: notContacted.length ? `${notContacted.length} not contacted` : "all contacted", href: "#/sales/leads" },
    { key: "deals", label: "Open deals", n: open.length, sub: money(open.reduce((t, o) => t + (Number(o.Value) || 0), 0)) || "no value yet", href: "#/sales/pipeline" },
    { key: "sent", label: "Proposals out", n: sent.length, sub: sent.length ? `${money(sum(sent)) || "£0"} · oldest ${oldest(sent)} days` : "none waiting", href: "#/sales/proposals" },
    { key: "letters", label: "Letters to sign", n: letters.length, sub: letters.length ? `oldest ${oldest(letters)} days` : "none out", href: "#/sales/proposals" },
    { key: "onboarding", label: "Onboarding", n: onb.length, sub: onb.filter((x) => x.stuck).length ? `${onb.filter((x) => x.stuck).length} open 7+ days` : onb.length ? "moving" : "nobody", href: "#/sales/proposals" },
    { key: "clients", label: "New clients", n: clients.length, sub: "last 30 days", href: "#/sales/proposals" },
  ];

  // do next, soonest first
  const todo: DoItem[] = [];
  const week = addDays(i.today, 7);
  for (const o of open) {
    const f = day(o.FollowUp);
    if (!f || f > week) continue;
    const c = dueChip(f, i.today);
    todo.push({ key: `fu:${o.Key}`, title: str(o.NextAction) || `Follow up ${i.nameOf(o)}`, detail: [i.nameOf(o), o.Title, money(o.Value)].filter(Boolean).join(" · "), due: f, ...c, action: "Log call", href: `#/sales/opp/${o.Key}`, sort: f });
  }
  for (const l of notContacted) {
    const since = day(l.Received || l.Created);
    const n = Math.max(0, daysBetween(since, i.today));
    if (n < 1) continue;
    const deal = i.opps.find((o) => o.LeadKey === l.Key && outcomeOf(o) === "open");
    todo.push({ key: `nc:${l.Key}`, title: `First contact: ${l.Title}`, detail: [str(l.Source), deal ? str(deal.Title) : "no deal yet"].filter(Boolean).join(" · "), due: since, chip: `Not contacted ${n} day${n === 1 ? "" : "s"}`, tone: n >= 2 ? "late" : "soon", action: deal ? "Log call" : "Open", href: deal ? `#/sales/opp/${deal.Key}` : `#/sales/lead/${l.Key}`, sort: since });
  }
  for (const x of flow) {
    if (!x.stuck && x.col !== "accepted") continue;
    if (x.col === "draft" || x.col === "client") continue;
    const what = x.col === "sent" ? `Chase the proposal: ${x.party}` : x.col === "letter" ? `Letter not signed: ${x.party}` : x.col === "onboarding" ? `Onboarding open: ${x.party}` : `${x.chip}: ${x.party}`;
    todo.push({ key: `fl:${x.key}`, title: what, detail: `${x.title} · ${x.chip}`, due: x.since, chip: `${x.days} day${x.days === 1 ? "" : "s"}`, tone: x.stuck ? "late" : "soon", action: x.action, href: x.href, sort: x.since });
  }
  todo.sort((a, b) => (a.tone === "late" ? 0 : 1) - (b.tone === "late" ? 0 : 1) || a.sort.localeCompare(b.sort) || a.title.localeCompare(b.title));

  // pipeline by stage (open deals) and recent decisions
  const byStage = i.stages.filter((s) => !s.won).map((s) => {
    const xs = open.filter((o) => o.Stage === s.key);
    return { key: s.key, label: s.label, n: xs.length, value: xs.reduce((t, o) => t + (Number(o.Value) || 0), 0) };
  }).filter((x) => x.n);
  const decided = opps.filter((o) => outcomeOf(o) === "won" || outcomeOf(o) === "lost")
    .sort((a, b) => day(b.Updated).localeCompare(day(a.Updated))).slice(0, 5)
    .map((o) => ({ key: str(o.Key), title: `${o.Title} · ${i.nameOf(o)}`, won: outcomeOf(o) === "won", chip: outcomeOf(o) === "won" ? `Won${money(o.Value) ? " " + money(o.Value) : ""}` : `Lost${o.LostReason ? " · " + str(o.LostReason).toLowerCase() : ""}` }));

  // this month, and where leads come from
  const month = i.today.slice(0, 7);
  const inMonth = (v: unknown) => day(v).slice(0, 7) === month;
  const wonM = opps.filter((o) => outcomeOf(o) === "won" && inMonth(decidedOn(o)));
  const thisMonth = {
    leads: leads.filter((l) => inMonth(l.Received || l.Created)).length,
    sent: i.versions.filter((v) => inMonth(v.SentOn) && mineOk(v.SentBy)).length,
    won: wonM.length, wonValue: wonM.reduce((t, o) => t + (Number(o.Value) || 0), 0),
    lost: opps.filter((o) => outcomeOf(o) === "lost" && inMonth(o.Updated)).length,
  };
  const src = new Map<string, number>();
  for (const l of leads) if (day(l.Received || l.Created) >= yearAgo) src.set(str(l.Source) || "Not known", (src.get(str(l.Source) || "Not known") || 0) + 1);
  const sources = [...src].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, 6);

  return {
    stats: { open: open.length, value: open.reduce((t, o) => t + (Number(o.Value) || 0), 0), late: late.length, winRate, leadToWon },
    funnel, todo, byStage, decided, thisMonth, sources,
  };
}

export const money = (v: unknown) => { const n = Number(v) || 0; return n ? "£" + n.toLocaleString("en-GB", { maximumFractionDigits: 0 }) : ""; };
