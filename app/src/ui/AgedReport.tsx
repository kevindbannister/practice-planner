// The aged debtors (or creditors) report, worked out from the invoices read from the accounts software. On the debtors
// report each invoice can be ticked as a bad debt (written off, or provided for); every change rewrites the bad debt
// journal in Journals, so the final trial balance always carries it. Nothing is changed in the client's software.
import { Fragment, ReactNode, useMemo, useState } from "react";
import { fmtDate } from "../lib/domain";
import { Line, Setup, acctKey, linesFor, money, priorPeriod, setupKey, setupOf } from "../lib/papers";
import { BUCKETS, BadPick, OpenItem, Picks, agedRows, badDebtJournal, bucketOf, itemKey, pickFor, provisionFrom, vatReliefFrom } from "../lib/agedDebts";
import { Mapping, mappedWithout } from "../lib/tbMap";
import { Icon, href } from "./bits";
import { useData } from "./data";
import { useChart, useMapWriter, useWriter } from "./PaperSchedules";

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown) => (typeof v === "string" ? v : "");
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A saved line back to the invoice it came from. */
export function itemOf(l: Line): OpenItem {
  return {
    contact: l.Detail || "(no contact)", number: l.Code || "", date: str(l.f.date), due: str(l.f.due) || undefined, total: num(l.f.total), left: num(l.Amount),
    vat: num(l.f.vat), after: num(l.f.after), afterOn: str(l.f.afterOn) || undefined, id: str(l.f.id) || undefined, credit: !!l.f.credit,
  };
}

const picksOf = (s: Setup): Picks => (s.bad && typeof s.bad === "object" ? (s.bad as Picks) : {});

/** The accounts the journal uses: from the trial balance where there is one, else new ones (named, to be mapped). */
function accountsFrom(maps: Mapping[]) {
  const find = (test: (m: Mapping) => boolean) => {
    const m = maps.filter(test).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance))[0];
    return m ? { code: m.acct.code, name: m.acct.account || m.acct.code } : undefined;
  };
  const name = (m: Mapping) => (m.acct.account || "").toLowerCase();
  return {
    debtors: find((m) => m.dest === "debtors/trade" && !/provision|doubtful/.test(name(m))),
    badDebts: find((m) => m.dest.startsWith("expenditure/") && /bad debt|doubtful/.test(name(m))),
    provision: find((m) => m.dest.startsWith("debtors/") && /provision|doubtful/.test(name(m))),
    vat: find((m) => /\bvat\b/.test(name(m)) && !m.dest.startsWith("expenditure/") && !m.dest.startsWith("income/")),
    customersInCredit: find((m) => /customers? in credit|customer credits?/.test(name(m))),
  };
}

export function AgedReport({ kind, lines, s, fallback }: { kind: "debtors" | "creditors"; lines: Line[]; s: Setup; fallback: ReactNode }) {
  const { data } = useData();
  const w = useWriter();
  const chart = useChart();
  const writeMaps = useMapWriter();
  const at = w.period;
  const itemSetup = setupKey(kind, "aged");
  const items = useMemo(() => lines.map(itemOf), [lines]);
  const picks = picksOf(s);
  const isDebtors = kind === "debtors";
  const cashVat = !!s.cashVat, moveCredits = !!s.moveCredits;
  const [open, setOpen] = useState<string[] | "all">(() => (items.length <= 40 ? "all" : []));
  const [saving, setSaving] = useState("");

  // last year's provision, from last year's report, is released this year
  const prior = priorPeriod(at);
  const priorProvision = useMemo(() => {
    if (!isDebtors) return 0;
    const pl = linesFor(data.paperLines, w.client.Key, prior, "debtors", "aged").map(itemOf);
    return provisionFrom(pl, picksOf(setupOf(data.papers, w.client.Key, prior, itemSetup)), prior);
  }, [data.paperLines, data.papers, w.client.Key, prior, isDebtors, itemSetup]);

  // the trial balance without the bad debt journal itself: the accounts to use, and what the report should agree to
  const maps = useMemo(() => mappedWithout(data.paperLines, data.papers, w.client.Key, at, chart, "bad"), [data.paperLines, data.papers, w.client.Key, at, chart]);
  const accts = useMemo(() => accountsFrom(maps), [maps]);
  const tbTotal = maps.length ? r2(maps.filter((m) => m.dest === `${kind}/trade`).reduce((a, m) => a + m.balance, 0) * (isDebtors ? 1 : -1)) : undefined;

  const journalLines = linesFor(data.paperLines, w.client.Key, at, "journals", "bad");
  const plan = (p: Picks, opts: { cashVat: boolean; moveCredits: boolean }) => badDebtJournal({
    items, picks: p, at, cashVat: opts.cashVat, priorProvision, moveCredits: opts.moveCredits, accounts: accts, dateText: fmtDate(at),
  });
  const now = plan(picks, { cashVat, moveCredits });

  /** Save the ticks and rewrite the journal to match. */
  const apply = async (patch: { bad?: Picks; cashVat?: boolean; moveCredits?: boolean }, what: string) => {
    if (!isDebtors) return;
    setSaving(what);
    try {
      const p = patch.bad ?? picks;
      const next = plan(p, { cashVat: patch.cashVat ?? cashVat, moveCredits: patch.moveCredits ?? moveCredits });
      await w.writeSetup(itemSetup, { bad: Object.keys(p).length ? p : undefined, cashVat: patch.cashVat ?? (cashVat || undefined), moveCredits: patch.moveCredits ?? (moveCredits || undefined) });
      const others = ["obd", "main", "dep", "review", "final"].flatMap((k) => linesFor(data.paperLines, w.client.Key, at, "journals", k));
      const no = num(journalLines[0]?.f.no) || others.reduce((m, l) => Math.max(m, num(l.f.no)), 0) + 1;
      for (const l of journalLines) await w.removeLine(l);
      if (next.lines.length) {
        await w.addLines("journals", "bad", next.lines.map((l) => ({ Code: l.Code, Detail: l.Detail, Remark: l.Remark, f: { no, dr: l.dr || undefined, cr: l.cr || undefined } })));
        if (next.newAccounts.length) await writeMaps(next.newAccounts.map((a) => ({ key: acctKey(a.code, a.name), iris: a.code || undefined, dest: a.dest })));
      }
    } finally { setSaving(""); }
  };
  const setPick = (i: OpenItem, p: BadPick | undefined) => {
    const next = { ...picks };
    if (p) next[itemKey(i)] = p; else delete next[itemKey(i)];
    void apply({ bad: next }, itemKey(i));
  };
  const ask = (i: OpenItem) => w.addLines("queries", "main", [{ Detail: `Is ${i.contact} going to pay ${i.number} (${money(i.left)}, dated ${fmtDate(i.date)})? If not, we'll write it off as a bad debt in the accounts.` }]);

  if (!items.length) {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Use <strong>Refresh from Xero</strong> (with "Debtors and creditors" ticked) and this report is worked out from the {isDebtors ? "sales invoices" : "bills"}, with how overdue each one was at the year end and what's been paid since{isDebtors ? ". Tick an invoice as a bad debt and the journal is made for you" : ""}. Not on Xero? Paste the report below.
        </p>
        {fallback}
      </div>
    );
  }

  const { rows, totals, total, after } = agedRows(items, at);
  const isOpen = (c: string) => open === "all" || open.includes(c);
  const toggle = (c: string) => setOpen((o) => { const l = o === "all" ? rows.map((r) => r.contact) : o; return l.includes(c) ? l.filter((x) => x !== c) : [...l, c]; });
  const inCredit = rows.filter((r) => r.total < 0);
  const who = isDebtors ? "Customer" : "Supplier";
  const old = totals["91"] || 0;

  return (
    <div className="stack aged" style={{ gap: 12 }}>
      <div className="aged-stats">
        <span><span className="muted">Owed at {fmtDate(at)}</span><strong>{money(total) || "0.00"}</strong></span>
        <span><span className="muted">Over 90 days</span><strong className={old > 0 ? "warn-text" : undefined}>{money(old) || "0.00"}</strong></span>
        <span><span className="muted">Paid since the year end</span><strong>{money(after) || "0.00"}</strong></span>
        {tbTotal !== undefined && <span><span className="muted">Per trial balance</span><strong>{money(tbTotal) || "0.00"}</strong></span>}
        {tbTotal !== undefined && <span><span className="muted">Difference</span><strong className={Math.abs(total - tbTotal) > 0.004 ? "warn-text" : "ok-text"}>{Math.abs(total - tbTotal) > 0.004 ? money(r2(total - tbTotal)) : "✔ agrees"}</strong></span>}
      </div>
      <div className="row-wrap" style={{ gap: 8 }}>
        <button type="button" className="btn small" onClick={() => setOpen(open === "all" ? [] : "all")}>{open === "all" ? "Hide the invoices" : "Show every invoice"}</button>
        <span className="muted" style={{ fontSize: 13 }}>Days overdue at the year end, from each {isDebtors ? "invoice's" : "bill's"} due date.</span>
      </div>
      <div className="table-wrap">
        <table className="grid aged-table">
          <thead>
            <tr>
              <th scope="col">{who}</th>
              {BUCKETS.map((b) => <th key={b.key} scope="col" className="num"><abbr title={b.label}>{b.short}</abbr></th>)}
              <th scope="col" className="num">Total</th>
              <th scope="col" className="num">Paid since</th>
              {isDebtors && <th scope="col" className="aged-bad-h">Bad debt</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.contact}>
                <tr className="aged-contact">
                  <td><button type="button" className="lead-toggle" aria-expanded={isOpen(r.contact)} onClick={() => toggle(r.contact)}><span className="lead-chev" aria-hidden="true">{isOpen(r.contact) ? "▾" : "▸"}</span>{r.contact}</button></td>
                  {BUCKETS.map((b) => <td key={b.key} className="num mono">{money(r.buckets[b.key]) || ""}</td>)}
                  <td className="num mono"><strong>{money(r.total) || "0.00"}</strong></td>
                  <td className="num mono">{money(r.after) || ""}</td>
                  {isDebtors && <td>{r.total < 0 ? <span className="chip">In credit</span> : null}</td>}
                </tr>
                {isOpen(r.contact) && r.items.map((i) => {
                  const k = itemKey(i), p = picks[k], f = pickFor(i, p, at, cashVat);
                  const bucket = BUCKETS.findIndex((b) => b.key === bucketOf(i, at));
                  const relief = vatReliefFrom(i);
                  return (
                    <Fragment key={k}>
                    <tr className={`aged-item${p ? " is-bad" : ""}`}>
                      <td>
                        <span className="aged-inv"><span className="mono">{i.number || "–"}</span><span className="muted">{fmtDate(i.date)}{i.due ? ` · due ${fmtDate(i.due)}` : ""}{i.credit ? " · credit" : ""}</span></span>
                      </td>
                      {BUCKETS.map((b, n) => <td key={b.key} className="num mono">{n === bucket ? money(i.left) : ""}</td>)}
                      <td className="num mono">{money(i.left)}</td>
                      <td className="num mono">{i.after ? <span title={i.afterOn ? `Last paid ${fmtDate(i.afterOn)}` : undefined}>{money(i.after)}{i.after >= i.left - 0.004 ? " ✔" : ""}</span> : ""}</td>
                      {isDebtors && (
                        <td className="aged-bad">
                          {i.left > 0 && (
                            <div className="aged-bad-row">
                              <label className="aged-tick">
                                <input type="checkbox" checked={!!p} disabled={!!saving} aria-label={`Bad debt: ${i.number} ${i.contact}`}
                                  onChange={(e) => setPick(i, e.target.checked ? { amount: r2(i.left - i.after) > 0 ? r2(i.left - i.after) : i.left, mode: "write", vat: false } : undefined)} />
                              </label>
                              {!p && i.after < i.left - 0.004 && <button type="button" className="linkbtn aged-ask" onClick={() => void ask(i)} title="Add a question to Queries for principal">Ask</button>}
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                    {isDebtors && p && (
                      <tr className="aged-detail">
                        <td colSpan={BUCKETS.length + 4}>
                          <div className="aged-bad-row">
                            <select className="input" value={p.mode} aria-label={`How to treat ${i.number}`} disabled={!!saving} onChange={(e) => setPick(i, { ...p, mode: e.target.value === "provide" ? "provide" : "write", vat: e.target.value === "provide" ? false : p.vat })}>
                              <option value="write">Write off</option>
                              <option value="provide">Provide for</option>
                            </select>
                            <label className="aged-amt-l">Amount
                              <input className="input num aged-amt" inputMode="decimal" aria-label={`Amount for ${i.number}`} defaultValue={(f?.amount ?? i.left).toFixed(2)} key={`${k}-${p.amount}`} disabled={!!saving}
                                onBlur={(e) => { const v = r2(Number(e.target.value.replace(/[£,]/g, ""))); if (Number.isFinite(v) && v > 0 && v !== p.amount) setPick(i, { ...p, amount: Math.min(v, i.left) }); }} />
                            </label>
                            {p.mode === "write" && i.vat > 0 && (
                              <label className="aged-vat" title={cashVat ? "No bad debt relief under the VAT cash accounting scheme" : f?.reliefOk ? "Reclaim the VAT on this invoice from HMRC" : `Bad debt relief is due from ${fmtDate(relief)} (six months after the due date)`}>
                                <input type="checkbox" aria-label={`VAT relief on ${i.number}`} checked={!!p.vat && !!f?.reliefOk} disabled={!f?.reliefOk || !!saving} onChange={(e) => setPick(i, { ...p, vat: e.target.checked })} />
                                VAT relief{f?.reliefOk ? ` (${money(r2((i.vat * (f?.amount || 0)) / i.left))})` : cashVat ? " (cash accounting)" : ` from ${fmtDate(relief)}`}
                              </label>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                  );
                })}
              </Fragment>
            ))}
            <tr className="lead-total">
              <td>Total</td>
              {BUCKETS.map((b) => <td key={b.key} className="num mono">{money(totals[b.key]) || ""}</td>)}
              <td className="num mono">{money(total) || "0.00"}</td>
              <td className="num mono">{money(after) || ""}</td>
              {isDebtors && <td />}
            </tr>
          </tbody>
        </table>
      </div>

      {isDebtors && (
        <section className="aged-journal stack" aria-label="Bad debt journal">
          <h4 style={{ margin: 0 }}>Bad debt journal</h4>
          <div className="stack" style={{ gap: 6 }}>
            <label className="check-row"><input type="checkbox" checked={cashVat} disabled={!!saving} onChange={(e) => void apply({ cashVat: e.target.checked }, "cash")} /> The client uses the VAT cash accounting scheme (no bad debt relief)</label>
            {inCredit.length > 0 && (
              <label className="check-row"><input type="checkbox" checked={moveCredits} disabled={!!saving} onChange={(e) => void apply({ moveCredits: e.target.checked }, "credits")} /> Show {inCredit.length === 1 ? "the customer" : `the ${inCredit.length} customers`} in credit ({money(-inCredit.reduce((a, r) => a + r.total, 0))}) as creditors</label>
            )}
            {priorProvision > 0 && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Last year's provision of {money(priorProvision)} is released; tick "Provide for" on anything still doubtful to provide for it again.</p>}
          </div>
          {now.lines.length ? (
            <>
              <div className="table-wrap">
                <table className="grid">
                  <thead><tr><th scope="col">Account</th><th scope="col">Narrative</th><th scope="col" className="num">Debit</th><th scope="col" className="num">Credit</th></tr></thead>
                  <tbody>
                    {now.lines.map((l, n) => <tr key={n}><td>{[l.Code, l.Detail].filter(Boolean).join(" ")}</td><td className="muted">{l.Remark || ""}</td><td className="num mono">{money(l.dr) || ""}</td><td className="num mono">{money(l.cr) || ""}</td></tr>)}
                  </tbody>
                </table>
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {[now.writtenOff && `Written off ${money(now.writtenOff)}`, now.vatRelief && `VAT relief ${money(now.vatRelief)}`, now.provided && `provided for ${money(now.provided)}`, now.released && `last year's provision released ${money(now.released)}`].filter(Boolean).join(", ")}.
                {" "}{saving ? "Updating the journal…" : <>It's in <a href={`${href("papers", String(w.client.Key), at)}?section=journals&sub=bad`}>Journals › Bad debt journal</a> and the final trial balance. Post it in the accounts software yourself: nothing is changed there.</>}
              </p>
              {now.newAccounts.length > 0 && <p className="muted" style={{ margin: 0, fontSize: 13 }}><Icon name="alert" size={13} /> New accounts the journal adds (not on the trial balance): {now.newAccounts.map((a) => a.name).join(", ")}.</p>}
              {now.vatRelief > 0 && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Claim the VAT relief on the next VAT return (box 4), and keep a copy of the invoice and the write-off.</p>}
            </>
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Tick an invoice above as a bad debt and its journal is made here and put in Journals.</p>
          )}
        </section>
      )}
    </div>
  );
}
