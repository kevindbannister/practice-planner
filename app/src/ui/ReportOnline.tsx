// A report published online in the client's portal: the comments the client has left on it, a reply box, and a way to take it off the portal.
// Comments are between the practice and the business's portal users who can see the report; they never change the report.
import { useEffect, useState } from "react";
import type { ReportComment, StaffReport } from "../lib/portalAdmin";
import { usePortal } from "./portalKit";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function OnlineComments({ id, clientName, onChange }: { id: string; clientName: string; onChange: () => void }) {
  const portal = usePortal();
  const [data, setData] = useState<{ report: StaffReport; comments: ReportComment[] } | null>(null);
  const [about, setAbout] = useState("");
  const [text, setText] = useState("");
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
  useEffect(() => { portal.run((a) => a.openReport(id)).then((r) => { setData(r); onChange(); }, (e) => setErr(e instanceof Error ? e.message : "The comments couldn't be read.")); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const reply = async () => {
    if (!text.trim()) return;
    setBusy("Sending…"); setErr("");
    try { const r = await portal.run((a) => a.replyReport(id, { sectionId: about, text, notify })); setData({ report: r.report, comments: r.comments }); setText(""); onChange(); }
    catch (e) { setErr(e instanceof Error ? e.message : "The reply couldn't be sent."); }
    setBusy("");
  };
  const withdraw = async () => {
    setBusy("Taking it off the portal…"); setErr("");
    try { await portal.run((a) => a.withdrawReport(id)); onChange(); } catch (e) { setErr(e instanceof Error ? e.message : "It couldn't be taken off the portal."); }
    setBusy(""); setSure(false);
  };
  const part = (sid: string) => (sid ? data?.report.sections.find((s) => s.id === sid)?.title || "A part of the report" : "The whole report");
  return (
    <div className="stack rp-online" style={{ gap: 10 }} aria-label="Comments on the online report">
      {err && <div className="alert red"><span>{err}</span></div>}
      {!data && !err && <span className="muted">Reading the comments…</span>}
      {data && (
        <>
          <div className="row-wrap" style={{ gap: 8, alignItems: "center", justifyContent: "space-between" }}>
            <span className="muted" style={{ fontSize: 12 }}>Online in {clientName}'s portal since {when(data.report.publishedAt)}{data.report.version > 1 ? ` (version ${data.report.version})` : ""}. Comments are seen by you and by the people at the business who can see the report.</span>
            {data.report.status === "published" && (sure
              ? <span className="row" style={{ gap: 6 }}><button type="button" className="btn small danger" disabled={!!busy} onClick={() => void withdraw()}>Take it off the portal</button><button type="button" className="btn small" onClick={() => setSure(false)}>Keep it</button></span>
              : <button type="button" className="btn small" onClick={() => setSure(true)}>Take off the portal…</button>)}
          </div>
          {!data.comments.length && <span className="muted">No comments yet.</span>}
          <ol className="rp-comments">
            {data.comments.map((c) => (
              <li key={c.id} className={c.from === "staff" ? "us" : ""}>
                <span className="muted" style={{ fontSize: 12 }}><strong style={{ color: "var(--ink)" }}>{c.name}</strong>{c.from === "client" ? " (client)" : ""} · {when(c.at)} · on {part(c.sectionId)}</span>
                <p style={{ margin: "2px 0 0", whiteSpace: "pre-wrap" }}>{c.text}</p>
              </li>
            ))}
          </ol>
          {data.report.status === "published" && (
            <div className="stack" style={{ gap: 6 }}>
              <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
                <label className="row" style={{ gap: 6, fontSize: 13 }}>About
                  <select aria-label="About" value={about} onChange={(e) => setAbout(e.target.value)}>
                    <option value="">The whole report</option>
                    {data.report.sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                  </select>
                </label>
                <label className="row" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />Email the client that there's a reply</label>
              </div>
              <textarea aria-label="Your reply" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Reply to the client" />
              <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn small primary" disabled={!!busy || !text.trim()} onClick={() => void reply()}>{busy || "Send reply"}</button></div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
