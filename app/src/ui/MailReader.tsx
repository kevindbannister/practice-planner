// One email, read in the mailbox or in a window of its own, with what you can do to it: reply, reply all or forward
// (typed here, kept as an Outlook draft, sent only when you press Send), make it a task (for a client and job, with
// a due date read from what it asks), flag it, mark it unread, delete it, report it as junk, print it, open it in a
// new window. The client it's from is shown alongside: their open jobs with deadlines and stages, and open tasks.
import { useEffect, useMemo, useState } from "react";
import { Body, MailItem, Origin, WHY, bodyDoc, setFlag, setRead } from "../lib/mailbox";
import { BIN_LABEL, Bin, RESPOND_LABEL, Respond, draftResponse, dueFromText, moveTo, parseAddresses, printDoc, replyTo, sendDraft, taskTitle } from "../lib/mailActions";
import { taskFromSuggestion } from "../lib/emailTasks";
import { Job, fmtDate, isOpen, todayIso } from "../lib/domain";
import { addDays, newKey, weekday } from "../lib/planning";
import { addScope } from "../lib/auth";
import { Graph } from "../lib/graph";
import { Row } from "../lib/schema";
import { MAIL_SEND_SCOPE, sendAllowed } from "./commsKit";
import { useData } from "./data";
import { Icon, IconName } from "./bits";
import { initials } from "../lib/mailPrefs";

const whenLong = (iso: string) => {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? "" : t.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const plain = (b?: Body) => (b ? (b.html ? b.content.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ") : b.content).replace(/&nbsp;/g, " ").replace(/\s+/g, " ") : "");
const workday = (d: string) => { let x = d; while (weekday(x) > 5) x = addDays(x, 1); return x; };

// your own address, so reply all can say who else it goes to (asked once a visit)
let mine: Promise<string> | undefined;
const myAddress = (g: Graph) => (mine ||= g.get<{ mail?: string; userPrincipalName?: string }>("/me?$select=mail,userPrincipalName").then((m) => String(m.mail || m.userPrincipalName || "").toLowerCase()).catch(() => ""));

/** An open job's deadline as a chip: late, due within a fortnight, or later. */
export function dueChip(j: Job, today: string): { cls: string; text: string } | undefined {
  const d = String(j.Deadline || "").slice(0, 10);
  if (!d) return undefined;
  if (d < today) return { cls: "overdue", text: `Late · ${fmtDate(d)}` };
  return { cls: d <= addDays(today, 14) ? "soon" : "", text: `Due ${fmtDate(d)}` };
}
/** The client's open jobs, soonest deadline first. */
export const clientJobs = (jobs: Job[], key?: string) =>
  key ? jobs.filter((j) => j.ClientKey === key && isOpen(j)).sort((a, b) => String(a.Deadline || "9999").localeCompare(String(b.Deadline || "9999"))) : [];

const DRAFT_KEY = (id: string) => `pp.mail.reply.${id}`;

export type ReaderProps = {
  m: MailItem;
  body?: { body?: Body; error?: boolean };
  origin?: Origin;
  /** Sent Items, Drafts: show who it went to. */
  outgoing: boolean;
  /** In a window of its own: no "Open in a new window". */
  popout?: boolean;
  taskMade?: boolean;
  onTaskMade?: () => void;
  onBack?: () => void;
  onPatch: (p: Partial<MailItem>) => void;
  onUnread?: (delta: number) => void;
  /** Moved out of this folder (deleted, junk, archived): Outlook's new id for it, for Undo. */
  onMoved: (bin: Bin, newId: string) => void;
};

export function MailReader({ m, body, origin, outgoing, popout, taskMade, onTaskMade, onBack, onPatch, onUnread, onMoved }: ReaderProps) {
  const { data, store, create } = useData();
  const graph = store.graph;
  const [mode, setMode] = useState<Respond | "task" | null>(null);
  const [note, setNote] = useState<{ text: string; link?: string; error?: boolean }>();
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const today = todayIso();
  const clientKey = origin?.clientKey;
  const client = data.clients.find((c) => c.Key === clientKey);
  const jobs = useMemo(() => clientJobs(data.jobs as Job[], clientKey), [data.jobs, clientKey]);
  const openTasks = clientKey ? data.tasks.filter((t) => t.ClientKey === clientKey && t.Status !== "Done" && t.Status !== "Complete").length : 0;

  // a reply typed before signing in again for the send permission comes back
  const [resume] = useState(() => { try { const s = sessionStorage.getItem(DRAFT_KEY(m.id)); if (s) sessionStorage.removeItem(DRAFT_KEY(m.id)); return s ? JSON.parse(s) as { kind: Respond; text: string; to: string } : undefined; } catch { return undefined; } });
  useEffect(() => { if (resume) setMode(resume.kind); }, [resume]);

  const act = async (what: () => Promise<void>, fail: string) => {
    setBusy(true); setNote(undefined);
    try { await what(); } catch { setNote({ text: fail, error: true }); } finally { setBusy(false); }
  };
  const flag = () => act(async () => { onPatch({ flagged: !m.flagged }); try { await setFlag(graph, m.id, !m.flagged); } catch (e) { onPatch({ flagged: m.flagged }); throw e; } }, "Couldn't change the flag in Outlook. Nothing was changed.");
  const read = () => act(async () => {
    onPatch({ isRead: !m.isRead }); onUnread?.(m.isRead ? 1 : -1);
    try { await setRead(graph, m.id, !m.isRead); } catch (e) { onPatch({ isRead: m.isRead }); onUnread?.(m.isRead ? -1 : 1); throw e; }
  }, "Couldn't change that in Outlook. Nothing was changed.");
  const move = (bin: Bin) => act(async () => { const id = await moveTo(graph, m.id, bin); onMoved(bin, id); }, `Couldn't move it to ${BIN_LABEL[bin]}. Nothing was changed.`);

  const print = () => {
    if (!body?.body) return;
    document.getElementById("mail-print")?.remove();
    const f = document.createElement("iframe");
    f.id = "mail-print";
    f.title = "Print";
    // no scripts in the printed copy: the planner calls print on it, nothing inside it runs
    f.setAttribute("sandbox", "allow-same-origin allow-modals");
    f.setAttribute("aria-hidden", "true");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    f.srcdoc = printDoc(m, body.body, whenLong(m.received));
    f.onload = () => { try { f.contentWindow?.focus(); f.contentWindow?.print(); } catch { setNote({ text: "Couldn't print from here. Use Open in Outlook.", error: true }); } };
    document.body.appendChild(f);
  };
  const popOut = () => {
    window.open(`${location.pathname}${location.search}#/comms/read/${encodeURIComponent(m.id)}`, `mail-${m.id}`, "popup,width=980,height=860");
  };

  const iconBtn = (icon: IconName, label: string, onClick: () => void, o: { pressed?: boolean; disabled?: boolean; cls?: string } = {}) => (
    <button type="button" className={`mail-ib mr-ib${o.cls ? ` ${o.cls}` : ""}`} aria-label={label} title={label} aria-pressed={o.pressed} disabled={busy || o.disabled} onClick={onClick}><Icon name={icon} size={16} /></button>
  );

  return (
    <>
      <div className="mail-read-head">
        <div className="mail-read-bar">
          {onBack && <button type="button" className="mail-ib only-phone" onClick={onBack} aria-label="Back to the list"><Icon name="left" size={16} /></button>}
          <div className="mail-actions mr-actions" role="toolbar" aria-label="Message actions">
            <span className="mr-group">
              <button type="button" className={`btn small${mode === "reply" ? " primary" : ""}`} aria-pressed={mode === "reply"} disabled={busy} onClick={() => setMode(mode === "reply" ? null : "reply")}><Icon name="reply" size={14} /> Reply</button>
              <button type="button" className="btn small" aria-pressed={mode === "replyAll"} disabled={busy} onClick={() => setMode(mode === "replyAll" ? null : "replyAll")}><Icon name="replyAll" size={14} /> Reply all</button>
              <button type="button" className="btn small" aria-pressed={mode === "forward"} disabled={busy} onClick={() => setMode(mode === "forward" ? null : "forward")}><Icon name="forward" size={14} /> Forward</button>
            </span>
            <button type="button" className="btn small mr-task-btn" aria-pressed={mode === "task"} disabled={busy || taskMade} onClick={() => setMode(mode === "task" ? null : "task")}><Icon name={taskMade ? "check" : "plus"} size={14} /> {taskMade ? "Task made" : "Make task"}</button>
            <span className="mr-group mr-icons">
              {iconBtn("flag", m.flagged ? "Remove flag" : "Flag", () => void flag(), { pressed: m.flagged, cls: m.flagged ? "on" : "" })}
              {iconBtn("mail", m.isRead ? "Mark unread" : "Mark read", () => void read())}
              {iconBtn("trash", "Delete", () => void move("deleteditems"))}
              {iconBtn("junk", "Report junk", () => void move("junkemail"))}
              {iconBtn("print", "Print", print, { disabled: !body?.body })}
              {!popout && iconBtn("popout", "Open in a new window", popOut)}
              {m.link && (
                <span className="mr-more">
                  {iconBtn("more", "More", () => setMore((v) => !v), { pressed: more })}
                  {more && (
                    <span className="mr-menu" role="menu">
                      <a role="menuitem" href={m.link} target="_blank" rel="noreferrer" onClick={() => setMore(false)}>Open in Outlook</a>
                      <button type="button" role="menuitem" onClick={() => { setMore(false); void move("archive"); }}>Archive</button>
                    </span>
                  )}
                </span>
              )}
            </span>
          </div>
        </div>
        <h2>{m.subject}</h2>
        <div className="mail-sender">
          <span className={`mail-av big${clientKey ? " client" : ""}`} aria-hidden="true">{initials(outgoing ? m.toNames[0] || m.to[0] || "" : m.from || m.address)}</span>
          <div className="mail-sender-text">
            {outgoing
              ? <strong>To {m.toNames.join(", ") || m.to.join(", ") || "nobody yet"}</strong>
              : <><strong>{m.from || m.address}</strong>{m.from !== m.address && m.address ? <span className="muted"> &lt;{m.address}&gt;</span> : null}</>}
            <span className="muted">{whenLong(m.received)}{body?.body?.cc.length ? ` · Cc ${body.body.cc.join(", ")}` : ""}</span>
          </div>
        </div>
        {client && (
          <details className="mr-client" open>
            <summary>
              <span className="mr-client-name"><Icon name="user" size={13} /> {client.Title}</span>
              <span className="muted">{jobs.length} open job{jobs.length === 1 ? "" : "s"}{openTasks ? ` · ${openTasks} open task${openTasks === 1 ? "" : "s"}` : ""} · matched by {WHY[origin?.by || "address"]}</span>
            </summary>
            {jobs.length > 0 && (
              <ul className="mr-jobs">
                {jobs.slice(0, 3).map((j) => {
                  const due = dueChip(j, today);
                  return (
                    <li key={j.Key}>
                      <a className="mr-job" href={`#/jobs/${encodeURIComponent(j.Key)}`}>
                        <span className="mr-job-title ellipsis">{j.Title}</span>
                        <span className="mr-job-meta">
                          {due && <span className={`jb-dl ${due.cls}`}>{due.text}</span>}
                          <span className="muted ellipsis">{j.StageName || "Not started"}{j.RecordsReceived ? ` · records in ${fmtDate(String(j.RecordsReceived).slice(0, 10))}` : ""}</span>
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mr-client-links">
              <a href={`#/clients/${encodeURIComponent(client.Key)}`}>Client page</a>
              {jobs.length > 3 && <a href={`#/clients/${encodeURIComponent(client.Key)}/jobs`}>All {jobs.length} jobs</a>}
            </div>
          </details>
        )}
        {mode && mode !== "task" && <Composer key={`${m.id}-${mode}`} m={m} kind={mode} cc={body?.body?.cc || []} graph={graph} resume={resume?.kind === mode ? resume : undefined} done={(n) => { setMode(null); setNote(n); }} cancel={() => setMode(null)} />}
        {mode === "task" && (
          <TaskBox key={m.id} m={m} text={`${m.subject} ${m.preview} ${plain(body?.body)}`} clientKey={clientKey} who={client?.Title || m.from || m.address}
            cancel={() => setMode(null)}
            make={async (row, archive) => {
              try { await create("Tasks", row); } catch { setNote({ text: "Couldn't make that task. Nothing was changed; try again.", error: true }); return; }
              onTaskMade?.(); setMode(null);
              setNote({ text: `Task made, due ${fmtDate(String(row.DueDate))}. Find it on the plan.` });
              if (archive) await move("archive");
            }} today={today} />
        )}
        {note && <p className={note.error ? "error-text mr-note" : "muted mr-note"} role={note.error ? "alert" : "status"}>{note.text}{note.link && <> · <a href={note.link} target="_blank" rel="noreferrer">Open in Outlook</a></>}</p>}
      </div>
      {!body ? null : body.error ? (
        <p className="error-text" role="alert" style={{ margin: 16 }}>Couldn't load the message. Use Open in Outlook.</p>
      ) : !body.body ? (
        <div className="mail-skel" aria-label="Loading">{[0, 1, 2].map((i) => <span key={i} />)}</div>
      ) : (
        <iframe className="mail-frame" title={`Message: ${m.subject}`} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={bodyDoc(body.body)} />
      )}
    </>
  );
}

/** Reply, reply all or forward: typed here, kept in Outlook's Drafts, sent only with Send. */
function Composer({ m, kind, cc, graph, resume, done, cancel }: { m: MailItem; kind: Respond; cc: string[]; graph: Graph; resume?: { text: string; to: string }; done: (n: { text: string; link?: string; error?: boolean }) => void; cancel: () => void }) {
  const [text, setText] = useState(resume?.text || "");
  const [to, setTo] = useState(resume?.to || "");
  const [busy, setBusy] = useState<"send" | "draft">();
  const [err, setErr] = useState<string>();
  const [me, setMe] = useState("");
  useEffect(() => { void myAddress(graph).then(setMe); }, [graph]);
  const canSend = sendAllowed();
  const addr = parseAddresses(to);
  const toLine = replyTo(kind, m, cc, me);
  const ready = !!text.trim() && (kind !== "forward" || (addr.ok.length > 0 && !addr.bad.length));

  const go = async (send: boolean) => {
    setErr(undefined);
    if (kind === "forward" && addr.bad.length) { setErr(`Not an email address: ${addr.bad.join(", ")}`); return; }
    setBusy(send ? "send" : "draft");
    let d;
    try { d = await draftResponse(graph, m.id, kind, text, addr.ok); } catch { setBusy(undefined); setErr("Couldn't write the draft in Outlook. Nothing was saved; try again."); return; }
    if (!send) { done({ text: "Saved in your Outlook Drafts. Nothing was sent.", link: d.webLink }); return; }
    try { await sendDraft(graph, d.id); done({ text: kind === "forward" ? `Forwarded to ${addr.ok.join(", ")}.` : `Sent to ${toLine}.` }); } catch {
      done({ text: "It's in your Outlook Drafts but couldn't be sent. Open it in Outlook to send it.", link: d.webLink, error: true });
    }
  };
  const allow = () => {
    try { sessionStorage.setItem(DRAFT_KEY(m.id), JSON.stringify({ kind, text, to })); } catch { /* typed words are lost on sign-in */ }
    void addScope(MAIL_SEND_SCOPE, true);
  };

  return (
    <div className="mr-box mr-compose" role="group" aria-label={RESPOND_LABEL[kind]}>
      <div className="mr-box-head">
        <strong><Icon name={kind} size={14} /> {RESPOND_LABEL[kind]}</strong>
        {kind === "forward"
          ? <label className="mr-to"><span className="muted">To</span><input className="input" type="text" inputMode="email" autoComplete="email" placeholder="name@example.com" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Forward to" /></label>
          : <span className="muted ellipsis">To {toLine}</span>}
      </div>
      <textarea className="input" rows={5} value={text} onChange={(e) => setText(e.target.value)} aria-label={`${RESPOND_LABEL[kind]} message`} placeholder={kind === "forward" ? "Add a note (optional words above the forwarded email)" : "Write your reply"} autoFocus />
      {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
      <div className="mr-box-foot">
        {canSend
          ? <button type="button" className="btn small primary" disabled={!ready || !!busy} onClick={() => void go(true)}>{busy === "send" ? "Sending…" : "Send"}</button>
          : <button type="button" className="btn small primary" title="Sign in again to let the planner send email for you" onClick={allow}>Allow sending from here</button>}
        <button type="button" className="btn small" disabled={!text.trim() || !!busy || (kind === "forward" && addr.bad.length > 0)} onClick={() => void go(false)}>{busy === "draft" ? "Saving…" : "Save as draft"}</button>
        <button type="button" className="btn small ghost" disabled={!!busy} onClick={cancel}>Cancel</button>
        <span className="muted mr-hint">Outlook adds the email {kind === "forward" ? "and its attachments" : "you're replying to"} below your words.</span>
      </div>
    </div>
  );
}

/** Make the email a task: for a client and one of their jobs, due when it asks. */
function TaskBox({ m, text, clientKey, who, today, cancel, make }: { m: MailItem; text: string; clientKey?: string; who: string; today: string; cancel: () => void; make: (row: Row, archive: boolean) => Promise<void> }) {
  const { data } = useData();
  const read = useMemo(() => dueFromText(text, today), [text, today]);
  const [title, setTitle] = useState(() => taskTitle(who, m.subject));
  const [ck, setCk] = useState(clientKey || "");
  const jobs = useMemo(() => clientJobs(data.jobs as Job[], ck), [data.jobs, ck]);
  const [job, setJob] = useState("");
  const [due, setDue] = useState(read.date);
  const [busy, setBusy] = useState(false);
  const clients = useMemo(() => [...data.clients].sort((a, b) => String(a.Title).localeCompare(String(b.Title))), [data.clients]);
  const go = async (archive: boolean) => {
    setBusy(true);
    const planned = workday(today) > due ? due : workday(today);
    const row = taskFromSuggestion({ mail: m, kind: ck ? "client" : "other", clientKey: ck || undefined, title: title.trim() || taskTitle(who, m.subject), why: "", score: 0, due }, data.clients, planned, newKey("T"), { area: "inbox" });
    if (job) row.JobKey = job;
    await make(row, archive);
    setBusy(false);
  };
  return (
    <div className="mr-box mr-taskbox" role="group" aria-label="Make it a task">
      <div className="mr-box-head"><strong><Icon name="plus" size={14} /> Make it a task</strong></div>
      <label className="mr-field mr-wide"><span>Task</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Task" /></label>
      <label className="mr-field"><span>Client</span>
        <select className="input" value={ck} onChange={(e) => { setCk(e.target.value); setJob(""); }} aria-label="Client">
          <option value="">No client</option>
          {clients.map((c) => <option key={c.Key} value={c.Key}>{c.Title}</option>)}
        </select>
      </label>
      <label className="mr-field"><span>Job</span>
        <select className="input" value={job} onChange={(e) => setJob(e.target.value)} disabled={!ck || !jobs.length} aria-label="Job">
          <option value="">{!ck ? "Choose a client first" : jobs.length ? "No job" : "No open jobs"}</option>
          {jobs.map((j) => <option key={j.Key} value={j.Key}>{j.Title}{j.Deadline ? ` · due ${fmtDate(String(j.Deadline).slice(0, 10))}` : ""}</option>)}
        </select>
      </label>
      <label className="mr-field"><span>Due</span>
        <input className="input" type="date" value={due} min={today} onChange={(e) => setDue(e.target.value || read.date)} aria-label="Due" />
        {read.from && due === read.date && <small className="muted">From “{read.from}” in the email</small>}
      </label>
      <div className="mr-box-foot mr-wide">
        <button type="button" className="btn small primary" disabled={busy} onClick={() => void go(false)}>Make task</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => void go(true)}>Make task and archive</button>
        <button type="button" className="btn small ghost" disabled={busy} onClick={cancel}>Cancel</button>
      </div>
    </div>
  );
}
