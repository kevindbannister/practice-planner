// Flagged emails (lib/flaggedMail.ts): every email you have flagged in Outlook, with the client it is from, whether a job
// for it is already set up, and a task made in one step with the email's link in its description. Archive takes the flag
// off, marks it read and moves it to your Outlook Archive folder.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Client, fmtDate, todayIso } from "../lib/domain";
import { FlaggedMail, JobCheck, TOPIC_LABEL, archiveMail, captureKeyOf, checkJobs, defaultTitle, fetchFlagged, findClient, relink, similarTasks, taskFor, taskFromFlagged } from "../lib/flaggedMail";
import { Area } from "../lib/work/model";
import { newKey } from "../lib/planning";
import { Row } from "../lib/schema";
import { addScope } from "../lib/auth";
import { CommsTabs, MAIL_SCOPE, mailAllowed } from "./commsKit";
import { Icon, href } from "./bits";
import { useData } from "./data";

const REFRESH_MS = 120000;
const when = (iso: string) => { const t = new Date(iso); return Number.isNaN(t.getTime()) ? "" : t.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
const OTHER: [Area, string][] = [["practice", "Practice admin"], ["personal", "Personal"], ["inbox", "Inbox (sort later)"]];

export function FlaggedMailPage() {
  const { data, store } = useData();
  const ok = mailAllowed();
  const [mails, setMails] = useState<FlaggedMail[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try { setMails(await fetchFlagged(store.graph)); setError(""); }
    catch { setError("Couldn't read your flagged emails. Check your connection and try again."); }
    finally { setBusy(false); }
  }, [store]);
  useEffect(() => {
    if (!ok) return;
    void load();
    // pick up emails flagged in Outlook while this page is open
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, REFRESH_MS);
    const back = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [ok, load]);

  if (!ok) {
    return (
      <div className="page">
        <CommsTabs current="flagged" />
        <div className="page-head"><h1>Flagged emails</h1></div>
        <section className="card pad stack" style={{ maxWidth: 640 }}>
          <strong>Flagged emails need permission to use your Outlook</strong>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>It lets the planner list the emails you flag, and archive one when you ask (take the flag off, mark it read and move it to your Archive folder). It never sends or deletes anything.</p>
          <div><button type="button" className="btn primary" onClick={() => void addScope(MAIL_SCOPE, true)}>Allow Outlook</button></div>
        </section>
      </div>
    );
  }

  const gone = (id: string) => setMails((list) => (list || []).filter((m) => m.id !== id));
  const clients = [...data.clients].sort((a, b) => String(a.Title).localeCompare(String(b.Title)));
  return (
    <div className="page">
      <CommsTabs current="flagged" />
      <div className="page-head row-wrap" style={{ justifyContent: "space-between", gap: 10 }}>
        <div>
          <h1>Flagged emails</h1>
          <p className="muted" style={{ margin: 0 }}>Flag an email in Outlook and it shows here. Make it a task, then archive it to take the flag off.</p>
        </div>
        <button type="button" className="btn small" disabled={busy} onClick={() => void load()}><Icon name="refresh" size={16} /> {busy ? "Checking…" : "Refresh"}</button>
      </div>
      {error && <p role="alert" style={{ color: "var(--red-ink)" }}>{error}</p>}
      {mails === null ? <div className="card pad muted" role="status">Loading your flagged emails…</div>
        : !mails.length ? <div className="card pad muted">Nothing flagged. Flag an email in Outlook and it will appear here.</div>
        : <div className="fm-list">{mails.map((m) => <FlaggedCard key={m.id} m={m} clients={clients} onGone={gone} />)}</div>}
    </div>
  );
}

const jobText = (j: Row) => `${String(j.Title)}${j.StageName ? ` · ${String(j.StageName)}` : ""}${j.Deadline ? ` · due ${fmtDate(String(j.Deadline))}` : ""}`;
const jobLink = (j: Row) => <a href={href("clients", String(j.ClientKey), "work")}>{jobText(j)}</a>;

function JobLine({ check, client }: { check: JobCheck; client?: Client }) {
  if (check.kind === "no-client") return <p className="fm-job fm-none"><Icon name="user" size={15} /> Not from a client the planner knows. File it under a client below if it's about one.</p>;
  const name = client?.Title || "this client";
  if (check.kind === "match") return (
    <div className="fm-job fm-yes"><Icon name="check" size={15} /> <span>
      <strong>{TOPIC_LABEL[check.topic][0].toUpperCase() + TOPIC_LABEL[check.topic].slice(1)} job already set up:</strong> {jobLink(check.job)}
      {check.why && <span className="muted"> (picked as {check.why})</span>}
      {check.alternatives.length > 0 && <span className="fm-alt">Also open: {check.alternatives.slice(0, 2).map((j, i) => <span key={String(j.Key)}>{i ? ", " : ""}{jobLink(j)}</span>)}</span>}
    </span></div>
  );
  const what = check.topics.map((t) => TOPIC_LABEL[t]).join(" or ");
  const about = what ? `No ${what} job is set up for ${name}.` : `Not sure which job this is about.`;
  if (check.kind === "other-jobs") return (
    <p className="fm-job fm-maybe"><Icon name="alert" size={15} /> <span>{about} Other open jobs: {check.jobs.slice(0, 3).map((j, i) => <span key={String(j.Key)}>{i ? ", " : ""}<a href={href("clients", String(j.ClientKey), "work")}>{String(j.Title)}</a></span>)}{check.jobs.length > 3 ? ` and ${check.jobs.length - 3} more` : ""}.</span></p>
  );
  return <p className="fm-job fm-maybe"><Icon name="alert" size={15} /> <span>{what ? about : `${name} has no open jobs.`}</span></p>;
}

const HOW: Record<string, string> = { forwarded: "from the forwarded sender", name: "named in the email" };

function FlaggedCard({ m, clients, onGone }: { m: FlaggedMail; clients: Client[]; onGone: (id: string) => void }) {
  const { data, store, create, update, user } = useData();
  const how = useMemo(() => findClient(m, data.clients, data.contacts), [m, data.clients, data.contacts]);
  const found = how?.key;
  const [file, setFile] = useState<string>(found ? `c:${found}` : "a:practice");
  const clientKey = file.startsWith("c:") ? file.slice(2) : undefined;
  const client = clientKey ? data.clients.find((c) => c.Key === clientKey) : undefined;
  const check = useMemo(() => checkJobs(m, clientKey, data.jobs, data.services), [m, clientKey, data.jobs, data.services]);
  const openJobs = useMemo(() => (clientKey ? data.jobs.filter((j) => j.ClientKey === clientKey && j.Status !== "Complete" && j.Status !== "Done" && j.Status !== "Cancelled") : []), [clientKey, data.jobs]);
  const [title, setTitle] = useState(() => defaultTitle(m, found ? data.clients.find((c) => c.Key === found) : undefined));
  const [jobKey, setJobKey] = useState<string>("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const existing = taskFor(m, data.tasks as Row[]);
  const similar = useMemo(() => (existing ? [] : similarTasks(m, clientKey, data.tasks as Row[])), [m, clientKey, data.tasks, existing]);
  // the job a task joins: the one this email is about, unless you pick another
  useEffect(() => { setJobKey(check.kind === "match" ? String(check.job.Key) : ""); }, [check.kind === "match" ? String(check.job.Key) : "", clientKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTitle(defaultTitle(m, client)); }, [clientKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = async (work: () => Promise<void>) => { setBusy(true); setProblem(""); try { await work(); } catch (e) { setProblem(e instanceof Error && e.message ? e.message : "That didn't work. Try again."); } finally { setBusy(false); } };
  const makeTask = async (): Promise<Row | undefined> => {
    if (existing) return existing;
    if ((data.tasks as Row[]).some((t) => t.CaptureKey === captureKeyOf(m))) return undefined;
    const area: Area = clientKey ? "client" : (file.slice(2) as Area);
    const made = taskFromFlagged(m, { title, clientKey, area, jobKey: jobKey || undefined, due: due || undefined }, { user: user || "", now: new Date().toISOString(), key: newKey("T") });
    if (!made.row) throw new Error(made.error || "That task couldn't be made.");
    await create("Tasks", made.row);
    return made.row;
  };
  const archive = async (task?: Row) => {
    const moved = await archiveMail(store.graph, m.id);
    const t = task || existing;
    // the email's link changes when it moves: keep the task's link working
    if (t && moved.link && m.link && String(t.Description || "").includes(m.link)) {
      const row = (data.tasks as Row[]).find((x) => x.Key === t.Key);
      if (row) { try { await update("Tasks", row, { Description: relink(String(row.Description || ""), m.link, moved.link), Updated: new Date().toISOString(), Version: (Number(row.Version) || 0) + 1 }); } catch { /* the task is kept; only its link is out of date */ } }
    }
    onGone(m.id);
  };

  return (
    <article className={`card pad fm-card${existing ? " fm-done" : ""}`}>
      <div className="fm-head">
        <div>
          <strong className="fm-subject">{m.subject}</strong>
          <div className="muted fm-meta">{m.from || m.address}{found ? <> · <a href={href("clients", found)}>{data.clients.find((c) => c.Key === found)?.Title}</a>{how && HOW[how.by] ? <span> ({HOW[how.by]})</span> : ""}</> : ""} · {when(m.received)}</div>
        </div>
        {m.link && <a className="btn small" href={m.link} target="_blank" rel="noreferrer noopener">Open in Outlook</a>}
      </div>
      {m.preview && <p className="muted fm-preview">{m.preview}</p>}
      <JobLine check={check} client={client} />
      {similar.length > 0 && <p className="fm-job fm-maybe"><Icon name="alert" size={15} /> <span><strong>Similar open task{similar.length > 1 ? "s" : ""}:</strong> {similar.map((t, i) => <span key={String(t.Key)}>{i ? ", " : ""}<a href={href("clients", String(t.ClientKey), "work")}>{String(t.Title)}</a>{t.DueDate ? ` (due ${fmtDate(String(t.DueDate))})` : ""}</span>)}. Check it isn't the same thing before making another.</span></p>}
      {existing ? (
        <p className="fm-task"><Icon name="check" size={15} /> Task made: <strong>{String(existing.Title)}</strong> ({String(existing.Status || "Open")}){existing.ClientKey ? <> · <a href={href("clients", String(existing.ClientKey), "work")}>open</a></> : ""}</p>
      ) : (
        <div className="fm-form">
          <label className="fm-title">Task <input value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>File under
            <select value={file} onChange={(e) => setFile(e.target.value)}>
              <optgroup label="Not a client">{OTHER.map(([k, l]) => <option key={k} value={`a:${k}`}>{l}</option>)}</optgroup>
              <optgroup label="Client">{clients.map((c) => <option key={c.Key} value={`c:${c.Key}`}>{c.Title}</option>)}</optgroup>
            </select>
          </label>
          {clientKey && (
            <label>Job
              <select value={jobKey} onChange={(e) => setJobKey(e.target.value)}>
                <option value="">No job</option>
                {openJobs.map((j) => <option key={j.Key} value={j.Key}>{j.Title}</option>)}
              </select>
            </label>
          )}
          <label>Due <input type="date" value={due} min={todayIso()} onChange={(e) => setDue(e.target.value)} /></label>
        </div>
      )}
      {problem && <p role="alert" style={{ color: "var(--red-ink)", margin: 0 }}>{problem}</p>}
      <div className="fm-actions">
        {!existing && <button type="button" className="btn primary" disabled={busy || !title.trim()} onClick={() => void go(async () => { const t = await makeTask(); await archive(t); })}>Create task and archive</button>}
        {!existing && <button type="button" className="btn" disabled={busy || !title.trim()} onClick={() => void go(async () => { await makeTask(); })}>Create task</button>}
        <button type="button" className={existing ? "btn primary" : "btn"} disabled={busy} title="Takes the flag off, marks it read and moves it to your Archive folder" onClick={() => void go(() => archive())}>Archive</button>
      </div>
    </article>
  );
}
