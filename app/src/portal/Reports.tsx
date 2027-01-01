// Reports the practice has published online: read them here, and comment on a part of one (or the whole report).
// The page is shown in a sandboxed frame with no scripts: it can't reach the portal, your sign-in or anything else.
// Comments go to the practice and to the people at your business who can see the report; they never change the report.
import { useEffect, useState } from "react";
import { PxComment, PxReport } from "./api";
import type { Ctx } from "./PortalApp";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const oops = (e: unknown) => (e instanceof Error ? e.message : "That didn't work. Please try again.");

export function Reports({ ctx }: { ctx: Ctx }) {
  const key = ctx.biz.clientKey;
  const [list, setList] = useState<PxReport[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [err, setErr] = useState("");
  const load = () => ctx.api.reports(key).then((r) => { setList(r.reports); setErr(""); }).catch((e) => setErr(oops(e)));
  useEffect(() => { void load(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (openId) return <ReportPage ctx={ctx} id={openId} onBack={() => { setOpenId(""); void load(); }} />;
  return (
    <div className="px-stack">
      <h1 style={{ margin: 0 }}>Reports</h1>
      <p className="px-muted" style={{ margin: 0 }}>Reports {ctx.cfg.practiceName} has prepared for you. Open one to read it, and leave a comment on any part of it if you have a question.</p>
      {err && <p className="px-error" role="alert">{err}</p>}
      {list && !list.length && <section className="px-card"><p style={{ margin: 0 }}>No reports yet.</p></section>}
      {list?.map((r) => (
        <button type="button" key={r.id} className="px-card px-msgrow" onClick={() => setOpenId(r.id)} aria-label={`${r.unread ? "New comments: " : ""}${r.title}`}>
          <span className="px-row"><strong style={{ fontWeight: r.unread ? 800 : 600 }}>{r.unread && <span className="px-dot" aria-hidden="true" />}{r.title}</strong><span className="px-fine">{day(r.publishedAt)}</span></span>
          <span className="px-fine">{r.period}{r.comments ? ` · ${r.comments} comment${r.comments === 1 ? "" : "s"}` : ""}{r.version > 1 ? " · updated" : ""}</span>
        </button>
      ))}
    </div>
  );
}

function ReportPage({ ctx, id, onBack }: { ctx: Ctx; id: string; onBack: () => void }) {
  const key = ctx.biz.clientKey;
  const [data, setData] = useState<{ report: PxReport; html: string; comments: PxComment[] } | null>(null);
  const [err, setErr] = useState("");
  const [about, setAbout] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { ctx.api.openReport(key, id).then(setData).catch((e) => setErr(oops(e))); }, [ctx.api, key, id]);
  const send = async () => {
    if (!text.trim() || !data) return;
    setBusy(true); setErr("");
    try { const r = await ctx.api.commentReport(key, id, { sectionId: about, text }); setData({ ...data, report: r.report, comments: r.comments }); setText(""); }
    catch (e) { setErr(oops(e)); } finally { setBusy(false); }
  };
  const title = (sid: string) => (sid ? data?.report.sections.find((s) => s.id === sid)?.title || "A part of the report" : "The whole report");
  return (
    <div className="px-stack">
      <div className="px-row"><button type="button" className="px-btn ghost small" onClick={onBack}>‹ All reports</button></div>
      {err && <p className="px-error" role="alert">{err}</p>}
      {!data && !err && <p>Loading…</p>}
      {data && (
        <>
          <div><h1 style={{ margin: 0 }}>{data.report.title}</h1><p className="px-muted" style={{ margin: "4px 0 0" }}>{data.report.period} · published {day(data.report.publishedAt)}{data.report.version > 1 ? " (updated)" : ""}</p></div>
          <div className="px-report">
            <iframe className="px-report-page" title={data.report.title} sandbox="" srcDoc={data.html} />
            <aside className="px-card px-report-notes" aria-label="Comments">
              <h2 style={{ margin: 0, fontSize: 17 }}>Comments</h2>
              <p className="px-fine" style={{ margin: 0 }}>Seen by {ctx.cfg.practiceName} and by the people at your business who can see this report.</p>
              {!data.comments.length && <p className="px-muted" style={{ margin: 0 }}>No comments yet.</p>}
              <ol className="px-comments">
                {data.comments.map((c) => (
                  <li key={c.id} className={c.from === "staff" ? "px-comment staff" : "px-comment"}>
                    <span className="px-fine"><strong>{c.from === "staff" ? `${c.name} (${ctx.cfg.practiceName})` : c.name}</strong> · {when(c.at)}</span>
                    <span className="px-fine">On: {title(c.sectionId)}</span>
                    <p style={{ margin: "2px 0 0", whiteSpace: "pre-wrap" }}>{c.text}</p>
                  </li>
                ))}
              </ol>
              <form className="px-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
                <label className="px-field">About
                  <select value={about} onChange={(e) => setAbout(e.target.value)}>
                    <option value="">The whole report</option>
                    {data.report.sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                  </select>
                </label>
                <label className="px-field">Your comment<textarea rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="A question, or something to point out" /></label>
                <button type="submit" className="px-btn" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send comment"}</button>
              </form>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
