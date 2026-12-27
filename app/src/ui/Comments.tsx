// The comment thread on a task or a job (lib/comments.ts). Staff only: never shown in the client portal. Text is shown as plain text,
// with @mentions highlighted. Opening a thread marks the comments in it as seen by you.
import { KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Row } from "../lib/schema";
import { newKey } from "../lib/planning";
import { fmtDate } from "../lib/domain";
import { Comment, CommentKind, MAX_BODY, commentRow, filesOf, pieces, resolvePatch, seenPatch, threadFor, withdrawPatch } from "../lib/comments";
import { useData } from "./data";
import { useStaff } from "./staffKit";
import { teamFrom } from "../lib/permissions";

const say = (e: unknown) => (e instanceof Error && e.message ? e.message : "That didn't save. Try again.");
const same = (a: string, b: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const when = (iso: string) => { if (!iso) return ""; const x = new Date(iso); if (isNaN(x.getTime())) return iso; const p = (n: number) => String(n).padStart(2, "0"); return `${fmtDate(`${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`)} ${p(x.getHours())}:${p(x.getMinutes())}`; };
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("") || "?";

export function CommentThread({ kind, entityKey, clientKey }: { kind: CommentKind; entityKey: string; clientKey: string }) {
  const { data, create, update, updateMany, user } = useData();
  const staff = useStaff();
  const me = user || "";
  // everyone who can be mentioned: the staff list, the team in Settings, and the people named on stages and as client managers or partners
  const people = useMemo(() => {
    const seen = new Map<string, string>();
    const add = (v: unknown) => { const n = String(v || "").trim(); if (n && !seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n); };
    [...staff.names, me, ...teamFrom(data.settings).members.map((m) => m.name)].forEach(add);
    for (const r of data.stageTemplates as Row[]) add(r.DefaultWho);
    for (const r of data.clientStages as Row[]) add(r.Who);
    for (const c of data.clients as Row[]) { add(c.Manager); add(c.Partner); }
    return [...seen.values()].sort((x, y) => x.localeCompare(y));
  }, [staff.names, me, data.settings, data.stageTemplates, data.clientStages, data.clients]);
  const thread = useMemo(() => threadFor(data.comments as Row[], kind, entityKey), [data.comments, kind, entityKey]);
  const [body, setBody] = useState("");
  const [assign, setAssign] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [caret, setCaret] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);

  // seeing the thread marks what's in it as seen (quietly, once per comment)
  const marked = useRef(new Set<string>());
  useEffect(() => {
    if (!me) return;
    const todo = thread.filter((c) => !c.withdrawn && !marked.current.has(c.key)).map((c) => ({ c, p: seenPatch(c, me) })).filter((x) => x.p);
    if (!todo.length) return;
    for (const x of todo) marked.current.add(x.c.key);
    void updateMany("Comments", todo.map((x) => ({ row: x.c.row, patch: x.p! }))).catch(() => { for (const x of todo) marked.current.delete(x.c.key); });
  }, [thread, me]); // eslint-disable-line react-hooks/exhaustive-deps

  // "@" then letters: suggest colleagues
  const before = body.slice(0, caret);
  const at = /(^|\s)@([\w'’-]*(?: [\w'’-]*)?)$/.exec(before);
  const suggest = at ? people.filter((p) => !same(p, me) && p.toLowerCase().startsWith(at[2].toLowerCase())).slice(0, 5) : [];
  const pick = (name: string) => {
    if (!at) return;
    const start = before.length - at[2].length - 1;
    const next = `${body.slice(0, start)}@${name} ${body.slice(caret)}`;
    setBody(next);
    const pos = start + name.length + 2;
    window.requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(pos, pos); setCaret(pos); });
  };

  const post = async () => {
    setErr("");
    const row = commentRow({ kind, entityKey, clientKey, body, people, assignTo: assign || undefined }, { user: me, now: new Date().toISOString(), key: newKey("CM") });
    if ("error" in row) return setErr(String(row.error));
    setBusy(true);
    try { await create("Comments", row); setBody(""); setAssign(""); } catch (e) { setErr(say(e)); } finally { setBusy(false); }
  };
  const patch = async (c: Comment, p: Row | { error: string } | null) => {
    if (!p) return; if ("error" in p) return setErr(String(p.error));
    setErr(""); try { await update("Comments", c.row, p); } catch (e) { setErr(say(e)); }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggest.length && (e.key === "Tab" || e.key === "Enter") && !e.shiftKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); pick(suggest[0]); return; }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void post(); }
  };

  return (
    <section className="cmt" aria-label="Comments">
      <h3 className="cmt-h">Comments{thread.length ? <span className="cmt-n">{thread.filter((c) => !c.withdrawn).length}</span> : null}<span className="cmt-note">Staff only, never shown to the client</span></h3>
      {thread.length > 0 && (
        <ol className="cmt-list">
          {thread.map((c) => (
            <li key={c.key} className={`cmt-item${c.withdrawn ? " gone" : ""}${c.assignedTo && !c.resolved ? " open" : ""}`}>
              <span className="cmt-av" aria-hidden="true">{initials(c.createdBy)}</span>
              <div className="cmt-main">
                <div className="cmt-meta"><strong>{c.createdBy || "Someone"}</strong><span>{when(c.created)}</span>
                  {c.assignedTo && <span className={`cmt-chip ${c.resolved ? "done" : "asg"}`}>{c.resolved ? `Done by ${c.resolvedBy}` : `For ${same(c.assignedTo, me) ? "you" : c.assignedTo}`}</span>}
                </div>
                {c.withdrawn ? <p className="cmt-body muted">Withdrawn by {c.createdBy}.</p> : (
                  <p className="cmt-body">{pieces(c.body, c.mentions).map((p, i) => (p.mention ? <mark key={i} className="cmt-at">{p.text}</mark> : <span key={i}>{p.text}</span>))}</p>
                )}
                {!c.withdrawn && filesOf(c).length > 0 && <ul className="cmt-files">{filesOf(c).map((f) => <li key={f.url}><a href={f.url} target="_blank" rel="noopener noreferrer">{f.name}</a></li>)}</ul>}
                {!c.withdrawn && (
                  <div className="cmt-acts">
                    {c.assignedTo && !c.resolved && <button type="button" className="cmt-btn main" onClick={() => void patch(c, resolvePatch(c, me, new Date().toISOString()))}>Done</button>}
                    {c.assignedTo && c.resolved && <button type="button" className="cmt-btn" onClick={() => void patch(c, resolvePatch(c, me, "", false))}>Reopen</button>}
                    <button type="button" className="cmt-btn" onClick={() => { const v = `@${c.createdBy} `; setBody((b) => (b.includes(v) ? b : v + b)); box.current?.focus(); }}>Reply</button>
                    {same(c.createdBy, me) && <button type="button" className="cmt-btn" onClick={() => void patch(c, withdrawPatch(c, me, new Date().toISOString()))}>Withdraw</button>}
                    {c.seenBy.filter((x) => !same(x, c.createdBy)).length > 0 && <span className="cmt-seen" title={c.seenBy.join(", ")}>Seen by {c.seenBy.filter((x) => !same(x, c.createdBy)).join(", ")}</span>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      <div className="cmt-new">
        <div className="cmt-box">
          <textarea ref={box} className="input" rows={2} aria-label="Write a comment" placeholder="Write a comment. Type @ to mention someone." value={body} maxLength={MAX_BODY}
            onChange={(e) => { setBody(e.target.value); setCaret(e.target.selectionStart || 0); }} onKeyUp={(e) => setCaret(e.currentTarget.selectionStart || 0)} onClick={(e) => setCaret(e.currentTarget.selectionStart || 0)} onKeyDown={onKey} />
          {suggest.length > 0 && (
            <ul className="cmt-suggest" role="listbox" aria-label="Mention someone">
              {suggest.map((p, i) => <li key={p} role="option" aria-selected={i === 0}><button type="button" onMouseDown={(e) => { e.preventDefault(); pick(p); }}>@{p}</button></li>)}
            </ul>
          )}
        </div>
        <div className="cmt-row">
          <label className="cmt-assign">Ask someone to do it <select className="input" value={assign} onChange={(e) => setAssign(e.target.value)}><option value="">No one</option>{people.filter((p) => !same(p, me)).map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
          <button type="button" className="btn primary small" disabled={busy || !body.trim()} onClick={() => void post()}>{busy ? "Posting…" : "Post"}</button>
        </div>
        {err && <p className="cmt-err" role="alert">{err}</p>}
      </div>
    </section>
  );
}
