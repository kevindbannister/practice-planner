// Settings › Client details: what's missing or looks wrong on each client's record, with boxes to fill it in there and then.
// Choose one item (Year end, say) to go down the list filling just that in; Enter saves and moves to the next client.
import { KeyboardEvent, useMemo, useRef, useState } from "react";
import { Row } from "../lib/schema";
import { ABOUT, CHECKS, ClientGaps, DetailPrefs, Gap, PREFS_KEY, blocks, checkByKey, completeness, isOn, patchFor, problemWith, readPrefs, review, yearEndWords } from "../lib/clientDetails";
import { KIND_LABEL } from "../lib/domain";
import { stagesFor } from "../lib/clientStage";
import { readConfig } from "../lib/checklist";
import { readSetting, useData, useIndex } from "./data";
import { Icon, href } from "./bits";
import { AddressField } from "./AddressField";

type Scope = "active" | "prospects";
const PAGE = 30;
const id = (client: string, check: string) => `${client}|${check}`;

export function ClientDetailsSettings() {
  const { data, update, saveSetting } = useData();
  const idx = useIndex();
  const prefs = readPrefs(readSetting<DetailPrefs>(data.settings, PREFS_KEY));
  const staff = readConfig(data.settings).staff.map((s) => s.name);
  const [only, setOnly] = useState("");
  const [scope, setScope] = useState<Scope>("active");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const stages = useMemo(() => stagesFor(data.clients, { onboardings: data.onboardings, opportunities: data.opportunities, jobs: data.jobs, clientServices: data.clientServices }), [data.clients, data.onboardings, data.opportunities, data.jobs, data.clientServices]);
  const inScope = data.clients.filter((c) => { const st = stages.get(String(c.Key)); return st === "active" || st === "onboarding" || (scope === "prospects" && st === "prospect"); });
  const servicesOf = (k: string) => new Set([...(idx.servicesByClient.get(k) || [])].filter((s) => !idx.servicesOff.has(`${k}|${s}`)));
  const { rows, counts, checked } = review(inScope, servicesOf, prefs);
  const f = q.trim().toLowerCase();
  const visible = rows
    .map((r) => (only ? { ...r, gaps: r.gaps.filter((g) => g.key === only) } : r))
    .filter((r) => r.gaps.length && (!f || String(r.client.Title || "").toLowerCase().includes(f)));
  const onScreen = visible.slice(0, shown);
  const savePrefs = (p: DetailPrefs) => saveSetting(PREFS_KEY, p).catch(() => setMsg({ text: "Couldn't save that setting. Try again.", bad: true }));

  const valueOf = (c: Row, g: Gap) => drafts[id(String(c.Key), g.key)] ?? (g.state === "wrong" ? g.value : "");
  const typed = (c: Row, g: Gap) => { const v = drafts[id(String(c.Key), g.key)]; return v !== undefined && v.trim() !== (g.state === "wrong" ? g.value : ""); };
  const stopper = (c: Row, g: Gap) => { const v = valueOf(c, g); return blocks(g.key) && v.trim() ? problemWith(g.key, v) : ""; };

  async function save(r: ClientGaps, focusNext?: boolean) {
    const c = r.client;
    const ready = r.gaps.filter((g) => typed(c, g) && valueOf(c, g).trim() && !stopper(c, g));
    if (!ready.length) return;
    const patch = Object.assign({}, ...ready.map((g) => patchFor(g.key, c, valueOf(c, g))));
    setBusy(String(c.Key)); setMsg(null);
    try {
      await update("Clients", c, patch);
      setDrafts((d) => { const n = { ...d }; for (const g of ready) delete n[id(String(c.Key), g.key)]; return n; });
      setMsg({ text: `Saved ${ready.map((g) => g.label.toLowerCase()).join(", ")} for ${c.Title}.` });
      if (focusNext) {
        // the saved client drops off the list when nothing's left, so the next one is now at the same place
        const at = onScreen.findIndex((x) => x.client.Key === c.Key);
        window.setTimeout(() => { const boxes = list.current?.querySelectorAll<HTMLElement>("[data-first]"); boxes?.[Math.min(at + 1, boxes.length - 1)]?.focus(); }, 60);
      }
    } catch { setMsg({ text: `Couldn't save ${c.Title}. Try again.`, bad: true }); } finally { setBusy(""); }
  }
  const notNeeded = (c: Row, g: Gap) => {
    const k = String(c.Key);
    void savePrefs({ ...prefs, notNeeded: { ...prefs.notNeeded, [k]: [...(prefs.notNeeded[k] || []), g.key] } });
    setMsg({ text: `${g.label} won't be asked for ${c.Title} again. Turn it back on under What's checked.` });
  };
  const toggle = (key: string, on: boolean) => {
    const d = checkByKey(key)!;
    const p = d.optional ? { ...prefs, on: on ? [...prefs.on, key] : prefs.on.filter((x) => x !== key) } : { ...prefs, off: on ? prefs.off.filter((x) => x !== key) : [...prefs.off, key] };
    void savePrefs(p);
    if (!on && only === key) setOnly("");
  };
  const marked = Object.values(prefs.notNeeded).reduce((a, l) => a + l.length, 0);
  const active = CHECKS.filter((d) => isOn(d, prefs));

  return (
    <div className="stack cd-page">
      <section className="card pad stack" aria-label="Client details summary">
        <p className="muted tip" style={{ margin: 0 }}>Every {scope === "prospects" ? "active, onboarding and prospect" : "active and onboarding"} client's record is checked for what's missing or looks wrong. What's asked depends on the kind of client and the work you do for them: a year end for companies and anyone whose accounts you prepare, a UTR for tax return clients, a VAT number if you do their VAT. Fill the boxes in and press Save (or Enter).</p>
        <p className="cd-summary" role="status">
          {rows.length ? <><strong>{rows.length}</strong> of {checked} clients have something to fill in.</> : <><Icon name="check" size={16} /> All {checked} clients have every detail checked here.</>}
        </p>
        <div className="row-wrap cd-chips" role="group" aria-label="Show">
          <button type="button" className="btn small" aria-pressed={!only} onClick={() => { setOnly(""); setShown(PAGE); }}>Everything ({rows.length})</button>
          {active.filter((d) => counts.get(d.key)).map((d) => (
            <button key={d.key} type="button" className="btn small" aria-pressed={only === d.key} onClick={() => { setOnly(d.key); setShown(PAGE); }}>{d.label} <span className="chip amber">{counts.get(d.key)}</span></button>
          ))}
        </div>
        <label className="cd-only-pick"><span className="sr-only">Show</span>
          <select className="input" value={only} onChange={(e) => { setOnly(e.target.value); setShown(PAGE); }}>
            <option value="">Everything ({rows.length} clients)</option>
            {active.filter((d) => counts.get(d.key)).map((d) => <option key={d.key} value={d.key}>{d.label} missing ({counts.get(d.key)})</option>)}
          </select>
        </label>
        <div className="row-wrap" style={{ gap: 8 }}>
          <label className="set-search cd-search"><Icon name="search" size={16} /><span className="sr-only">Find a client</span><input className="input" placeholder="Find a client" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} /></label>
          <label className="row" style={{ gap: 6 }}><span className="sr-only">Which clients</span>
            <select className="input" value={scope} onChange={(e) => setScope(e.target.value as Scope)}><option value="active">Active and onboarding clients</option><option value="prospects">Also prospects</option></select>
          </label>
        </div>
      </section>

      {msg && <p className={`cd-msg${msg.bad ? " bad" : ""}`} role={msg.bad ? "alert" : "status"}>{msg.text}</p>}

      <div className="stack cd-list" ref={list} style={{ gap: 10 }}>
        {onScreen.map((r) => {
          const c = r.client;
          const k = String(c.Key);
          const ready = r.gaps.filter((g) => typed(c, g) && valueOf(c, g).trim() && !stopper(c, g)).length;
          return (
            <section key={k} className={`card pad cd-row${only ? " one" : ""}`} aria-label={String(c.Title)}>
              <div className="cd-client">
                <a href={href("clients", k)}><strong>{String(c.Title)}</strong></a>
                <span className="muted">{KIND_LABEL[String(c.Kind || "")] || String(c.Kind || "Client")}{only ? "" : ` · ${r.gaps.length} to fill in`}</span>
              </div>
              <div className="cd-fields">
                {r.gaps.map((g, i) => (
                  <GapBox key={g.key} gap={g} value={valueOf(c, g)} stop={stopper(c, g)} first={i === 0} staff={staff}
                    onChange={(v) => setDrafts((d) => ({ ...d, [id(k, g.key)]: v }))}
                    onEnter={() => void save(r, true)} onNotNeeded={() => notNeeded(c, g)} />
                ))}
              </div>
              <div className="cd-actions">
                <button type="button" className="btn small primary" disabled={!ready || busy === k} onClick={() => void save(r)}>{busy === k ? "Saving…" : ready > 1 ? `Save ${ready}` : "Save"}</button>
              </div>
            </section>
          );
        })}
        {!visible.length && rows.length > 0 && <p className="muted">No clients match.</p>}
        {visible.length > shown && <button type="button" className="btn" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, visible.length - shown)} more ({visible.length - shown} left)</button>}
      </div>

      <details className="card pad cd-what">
        <summary><strong>What's checked</strong> <span className="muted">· {active.length} of {CHECKS.length} items{marked ? ` · ${marked} marked not needed` : ""}</span></summary>
        <div className="cd-what-grid">
          {CHECKS.map((d) => (
            <label key={d.key} className="row" style={{ gap: 8, alignItems: "flex-start" }}>
              <input type="checkbox" checked={isOn(d, prefs)} onChange={(e) => toggle(d.key, e.target.checked)} />
              <span><strong>{d.label}</strong><br /><span className="muted" style={{ fontSize: 13 }}>{ABOUT[d.key]}</span></span>
            </label>
          ))}
        </div>
        {marked > 0 && <button type="button" className="btn small" onClick={() => { if (window.confirm(`Ask again for the ${marked} item${marked === 1 ? "" : "s"} marked not needed?`)) void savePrefs({ ...prefs, notNeeded: {} }); }}>Ask again for items marked not needed</button>}
      </details>
    </div>
  );
}

export function GapBox({ gap, value, stop, first, staff, onChange, onEnter, onNotNeeded }: {
  gap: Gap; value: string; stop: string; first: boolean; staff: string[];
  onChange: (v: string) => void; onEnter: () => void; onNotNeeded: () => void;
}) {
  const d = checkByKey(gap.key)!;
  const warn = value.trim() ? problemWith(gap.key, value) : "";
  const key = (e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } };
  const common = { "data-first": first ? "" : undefined, "aria-label": gap.label, "aria-invalid": !!warn || undefined, autoComplete: "off" } as const;
  let box;
  if (d.input === "address") box = <AddressField label={gap.label} value={value} onChange={onChange} firstMark={first} />;
  else if ((gap.key === "partner" || gap.key === "manager") && staff.length) {
    box = <select {...common} className="input" value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={key}><option value="">Choose…</option>{staff.map((s) => <option key={s}>{s}</option>)}</select>;
  } else {
    const type = d.input === "email" ? "email" : d.input === "tel" ? "tel" : d.input === "date" ? "date" : "text";
    const ph = d.input === "yearEnd" ? "e.g. 31 March" : d.input === "name" ? "First and last name" : d.input === "email" ? "name@example.com" : "";
    box = <input {...common} className="input" type={type} placeholder={ph} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={key} />;
  }
  return (
    <div className={`cd-gap${gap.state === "wrong" ? " wrong" : ""}${d.input === "address" ? " cd-gap-addr" : ""}`}>
      <div className="cd-gap-head">
        <span className="cd-label" title={gap.why}>{gap.label}{gap.state === "wrong" && <span className="chip amber">Check</span>}</span>
        <button type="button" className="linklike cd-skip" onClick={onNotNeeded} title={`Stop asking for this client's ${gap.label.toLowerCase()}`}>Not needed</button>
      </div>
      {box}
      {d.input === "yearEnd" && value.trim() && !warn && <span className="cd-hint">Year end: {yearEndWords(value)}</span>}
      {warn && <span className={`cd-hint${stop ? " bad" : " warn"}`}>{warn}{stop ? "" : " (you can still save it)"}</span>}
    </div>
  );
}

/**
 * The bar at the top of a client's Details page: how complete their record is and, if anything is
 * missing or looks wrong, a box for each to fill in there and then. Uses the same checks as
 * Settings › Client details, so "Not needed" here is remembered there too.
 */
export function ClientCompleteness({ client: c }: { client: Row }) {
  const { data, update, saveSetting } = useData();
  const idx = useIndex();
  const prefs = readPrefs(readSetting<DetailPrefs>(data.settings, PREFS_KEY));
  const staff = readConfig(data.settings).staff.map((x) => x.name);
  const k = String(c.Key);
  const svc = new Set([...(idx.servicesByClient.get(k) || [])].filter((x) => !idx.servicesOff.has(`${k}|${x}`)));
  const { checked, gaps, pct } = completeness(c, svc, prefs);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  // a long list would push the record off the screen: show the first few, the rest on request
  const [all, setAll] = useState(false);

  const valueOf = (g: Gap) => drafts[g.key] ?? (g.state === "wrong" ? g.value : "");
  const typed = (g: Gap) => { const v = drafts[g.key]; return v !== undefined && v.trim() !== (g.state === "wrong" ? g.value : ""); };
  const stopper = (g: Gap) => { const v = valueOf(g); return blocks(g.key) && v.trim() ? problemWith(g.key, v) : ""; };
  const ready = gaps.filter((g) => typed(g) && valueOf(g).trim() && !stopper(g));

  async function save() {
    if (!ready.length) return;
    const patch = Object.assign({}, ...ready.map((g) => patchFor(g.key, c, valueOf(g))));
    setBusy(true); setMsg(null);
    try {
      await update("Clients", c, patch);
      setDrafts((d) => { const n = { ...d }; for (const g of ready) delete n[g.key]; return n; });
      setMsg({ text: `Saved ${ready.map((g) => g.label.toLowerCase()).join(", ")}.` });
    } catch { setMsg({ text: "Couldn't save. What you typed is still here; try again.", bad: true }); } finally { setBusy(false); }
  }
  const notNeeded = (g: Gap) => {
    saveSetting(PREFS_KEY, { ...prefs, notNeeded: { ...prefs.notNeeded, [k]: [...(prefs.notNeeded[k] || []), g.key] } })
      .then(() => setMsg({ text: `${g.label} won't be asked for again. Turn it back on in Settings › Client details.` }))
      .catch(() => setMsg({ text: "Couldn't save that. Try again.", bad: true }));
  };

  if (!checked) return null;
  if (!gaps.length) {
    return (
      <section className="dt-say ok" aria-label="Record complete">
        <Icon name="check" size={16} /><span><strong>Record complete.</strong> Everything we check for this client is filled in.</span>
        {msg && <span className="muted" role="status" style={{ fontSize: 13 }}>{msg.text}</span>}
      </section>
    );
  }
  const missing = gaps.filter((g) => g.state === "missing").length;
  const wrong = gaps.length - missing;
  const what = [missing ? `${missing} missing` : "", wrong ? `${wrong} to check` : ""].filter(Boolean).join(", ");
  return (
    <section className="dt-say warn" aria-labelledby="dt-say-h">
      <div className="dt-say-head">
        <span id="dt-say-h"><strong>{pct}% complete.</strong> {what}:</span>
        <span className="dt-say-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
        <button type="button" className="btn small primary" disabled={!ready.length || busy} onClick={() => void save()}>{busy ? "Saving…" : ready.length > 1 ? `Save ${ready.length}` : "Save"}</button>
      </div>
      <div className="cd-fields">
        {(all ? gaps : gaps.slice(0, FEW)).map((g, i) => (
          <GapBox key={g.key} gap={g} value={valueOf(g)} stop={stopper(g)} first={i === 0} staff={staff}
            onChange={(v) => setDrafts((d) => ({ ...d, [g.key]: v }))} onEnter={() => void save()} onNotNeeded={() => notNeeded(g)} />
        ))}
      </div>
      {gaps.length > FEW && (
        <button type="button" className="btn small" style={{ alignSelf: "flex-start" }} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${gaps.length}`}
        </button>
      )}
      {msg && <p className={`cd-msg${msg.bad ? " bad" : ""}`} role={msg.bad ? "alert" : "status"} style={{ margin: 0 }}>{msg.text}</p>}
    </section>
  );
}
const FEW = 4;
