// Settings › Azure settings: every connection's settings on the live server, with what's missing or looks wrong
// highlighted and a link to the steps for each. Names and states only: the values never leave the server.
import { useEffect, useState } from "react";
import { GroupState, NEED_LABEL, SETUP_GUIDE, STATE_CHIP, STATE_LABEL, SettingState, SetupError, SetupGroup, SetupReport, fetchSetup, guideLink, setupLink, sortGroups, todo } from "../lib/azureSettings";
import { Icon } from "./bits";

export function AzureSettings() {
  const [report, setReport] = useState<SetupReport | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true); setError("");
    try { setReport(await fetchSetup()); } catch (e) { setError(e instanceof SetupError ? e.message : "The check didn't work. Try again."); } finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, []);

  const parts = report ? sortGroups(report.groups) : null;
  const titleOf = (k: string) => report?.groups.find((g) => g.key === k)?.title || k;
  const missingCount = report ? report.groups.filter((g) => g.state !== "later").reduce((a, g) => a + todo(g).missing.length, 0) : 0;

  return (
    <div className="stack az-page">
      <section className="card pad stack" aria-label="Summary">
        <p className="muted tip" style={{ margin: 0 }}>
          This checks the settings on the live server: which connections are set up, which are half done, and which settings are missing or look wrong. It reads names only. The values never leave the server, so nothing secret is shown here.
        </p>
        {parts && (
          <div className="az-tally" role="status">
            <span><strong>{parts.ready.length + parts.first.filter((g) => g.state === "ready").length}</strong> set up</span>
            {parts.first.length > 0 && <span className="bad"><strong>{parts.first.length}</strong> to finish or check</span>}
            <span><strong>{parts.off.length}</strong> not set up</span>
            {missingCount > 0 && <span className="muted">{missingCount} required setting{missingCount === 1 ? "" : "s"} missing in all</span>}
          </div>
        )}
        <div className="row-wrap" style={{ gap: 8 }}>
          <button type="button" className="btn small" disabled={busy} onClick={() => void load()}><Icon name="refresh" size={14} /> {busy ? "Checking…" : "Check again"}</button>
          <a className="btn small" href={guideLink()} target="_blank" rel="noreferrer"><Icon name="book" size={14} /> Guide to every setting</a>
          <a className="btn small" href={SETUP_GUIDE} target="_blank" rel="noreferrer"><Icon name="list" size={14} /> Set-up instructions</a>
          {report && <span className="muted" style={{ fontSize: 13, alignSelf: "center" }}>Checked {new Date(report.checkedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>}
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>To add a setting: portal.azure.com › the Static Web App › Settings › Environment variables › Production › Add, then Apply. Then press Check again.</p>
      </section>

      {error && <p className="cd-msg bad" role="alert">{error}</p>}
      {busy && !report && <p className="muted">Checking the server's settings…</p>}

      {parts && (
        <>
          {parts.first.length > 0 && (
            <section className="stack" aria-labelledby="az-first">
              <h2 id="az-first" className="az-h">Finish these first</h2>
              <p className="muted az-sub">Started but not working yet, or a value looks wrong.</p>
              {parts.first.map((g) => <Group key={g.key} g={g} titleOf={titleOf} open />)}
            </section>
          )}
          {parts.off.length > 0 && (
            <section className="stack" aria-labelledby="az-off">
              <h2 id="az-off" className="az-h">Not set up yet</h2>
              <p className="muted az-sub">Set these up when you want what they do. Each lists the settings it needs.</p>
              {parts.off.map((g) => <Group key={g.key} g={g} titleOf={titleOf} />)}
            </section>
          )}
          {parts.ready.length > 0 && (
            <section className="stack" aria-labelledby="az-ready">
              <h2 id="az-ready" className="az-h">Set up</h2>
              {parts.ready.map((g) => <Group key={g.key} g={g} titleOf={titleOf} />)}
            </section>
          )}
          <section className="card pad stack" aria-labelledby="az-gh">
            <h2 id="az-gh" className="az-h" style={{ margin: 0 }}>GitHub secrets: check by hand</h2>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>The timed jobs read these from GitHub (the repository › Settings › Secrets and variables › Actions). The app can't see them.</p>
            <ul className="az-gh">
              {report!.githubSecrets.map((s) => {
                const g = report!.groups.find((x) => x.key === s.group);
                const on = g && g.state !== "off" && g.state !== "later";
                return <li key={s.name} className={on ? "" : "muted"}><code>{s.name}</code> for {titleOf(s.group)}: {s.about}{on ? "" : " (not needed until that's set up)"}</li>;
              })}
            </ul>
          </section>
          {parts.later.map((g) => (
            <p key={g.key} className="muted" style={{ fontSize: 13, margin: 0 }}>{g.title}: {g.what} <a href={setupLink(g)} target="_blank" rel="noreferrer">More</a></p>
          ))}
        </>
      )}
    </div>
  );
}

function Group({ g, titleOf, open }: { g: SetupGroup; titleOf: (k: string) => string; open?: boolean }) {
  const t = todo(g);
  const [showAll, setShowAll] = useState(false);
  // a connection not started shows what it needs; the rest are a click away
  const rows = g.settings.filter((s) => s.need !== "advanced" || s.set);
  const shown = showAll || g.state !== "off" ? rows : rows.filter((s) => s.need === "required" || s.need === "recommended");
  const summary = g.state === "partial" ? `${t.missing.length} required missing`
    : g.state === "check" ? `${t.wrong.length} to check`
    : g.state === "ready" && g.waitingFor.length ? `needs ${g.waitingFor.map(titleOf).join(", ")}`
    : g.state === "ready" && t.suggested.length ? `${t.suggested.length} recommended not set`
    : g.state === "off" ? `${t.missing.length} to add` : "";
  return (
    <details className={`card az-group az-${g.state}`} open={open}>
      <summary>
        <span className="az-title"><strong>{g.title}</strong><span className={`chip ${STATE_CHIP[g.state as GroupState]}`}>{STATE_LABEL[g.state]}</span></span>
        {summary && <span className="az-sum">{summary}</span>}
      </summary>
      <div className="stack az-body">
        <p className="muted" style={{ margin: 0 }}>{g.what}{g.usedBy ? ` Used by: ${g.usedBy}` : ""}</p>
        {g.waitingFor.length > 0 && g.state !== "off" && (
          <p className="az-warn" style={{ margin: 0 }}><Icon name="alert" size={14} /> Won't work until {g.waitingFor.map(titleOf).join(" and ")} is set up.</p>
        )}
        <div className="az-links row-wrap">
          <a href={setupLink(g)} target="_blank" rel="noreferrer">How to set it up <Icon name="right" size={12} /></a>
          <a href={guideLink(g)} target="_blank" rel="noreferrer">What each setting is <Icon name="right" size={12} /></a>
        </div>
        <ul className="az-rows">
          {shown.map((s) => <Row key={s.name} s={s} />)}
        </ul>
        {!showAll && shown.length < rows.length && <button type="button" className="linklike" style={{ alignSelf: "flex-start", fontSize: 13 }} onClick={() => setShowAll(true)}>Show {rows.length - shown.length} optional setting{rows.length - shown.length === 1 ? "" : "s"}</button>}
      </div>
    </details>
  );
}

function Row({ s }: { s: SettingState }) {
  const state = s.set ? (s.problem ? "wrong" : "ok") : s.need === "required" ? "missing" : "unset";
  const icon = state === "ok" ? "check" : state === "unset" ? null : "alert";
  const word = state === "ok" ? "Set" : state === "wrong" ? "Looks wrong" : state === "missing" ? "Missing" : "Not set";
  return (
    <li className={`az-row ${state}`}>
      <span className="az-state">{icon && <Icon name={icon} size={14} />}{word}</span>
      <span className="az-name"><code>{s.name}</code><span className="az-need">{NEED_LABEL[s.need]}</span></span>
      <span className="az-about">
        {s.problem && <strong className="az-problem">{s.problem} </strong>}
        {s.about}
        {s.never && <em> Never change it once set.</em>}
        {s.github && <em> Also a GitHub secret.</em>}
      </span>
    </li>
  );
}
