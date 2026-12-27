// Duplicate, move and merge, on a task's card (lib/work/taskCopy.ts). Each one says what will happen first, and needs a click.
import { useMemo, useState } from "react";
import { Row } from "../lib/schema";
import { newKey } from "../lib/planning";
import { duplicateRow, mergeCandidates, mergePlan, movePatch } from "../lib/work/taskCopy";
import { useData } from "./data";
import { useCategories } from "./WhoSearch";

type Mode = "" | "copy" | "move" | "merge";
const say = (e: unknown) => (e instanceof Error && e.message ? e.message : "That didn't save. Try again.");

export function TaskTools({ task, save, onOpen, onClose }: { task: Row; save: (patch: Row) => Promise<unknown>; onOpen: (key: string) => void; onClose: () => void }) {
  const { data, user, create, update, updateMany } = useData();
  const categories = useCategories();
  const [mode, setMode] = useState<Mode>("");
  const [withDates, setWithDates] = useState(true);
  const [dest, setDest] = useState("");
  const [into, setInto] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const tasks = data.tasks as Row[];
  const candidates = useMemo(() => (mode === "merge" ? mergeCandidates(task, tasks) : []), [mode, task, tasks]);
  const plan = useMemo(() => { const k = tasks.find((t) => t.Key === into); return k ? mergePlan(k, task, { user: user || "", now: new Date().toISOString() }) : null; }, [into, task, tasks, user]);
  const pick = (m: Mode) => { setMode(mode === m ? "" : m); setErr(""); setDone(""); setDest(""); setInto(""); };
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(""); try { await f(); } catch (e) { setErr(say(e)); } finally { setBusy(false); } };

  const copy = () => run(async () => {
    const row = duplicateRow(task, { user: user || "", now: new Date().toISOString(), key: newKey("T") }, { withDates });
    await create("Tasks", row);
    setMode(""); onOpen(String(row.Key));
  });
  const move = () => run(async () => {
    const to = dest.startsWith("cat:") ? { clientKey: "", category: dest.slice(4) } : { clientKey: dest };
    const p = movePatch(task, to, new Date().toISOString());
    if ("error" in p) { setErr(String(p.error)); return; }
    await save(p); setMode(""); setDone("Moved.");
  });
  const merge = () => run(async () => {
    if (!plan || "error" in plan) return;
    await update("Tasks", plan.keep, plan.keepPatch);
    await save(plan.fromPatch);
    // the comments go with the work
    const moving = (data.comments as Row[]).filter((c) => c.Kind === "task" && c.EntityKey === task.Key);
    if (moving.length) await updateMany("Comments", moving.map((c) => ({ row: c, patch: { EntityKey: plan.keep.Key } })));
    onClose(); onOpen(String(plan.keep.Key));
  });

  const open = !["Done", "Cancelled", "Complete", "Completed"].includes(String(task.Status || ""));
  return (
    <section className="ttools" aria-label="Copy, move or merge">
      <div className="ttools-row">
        <button type="button" className="cmt-btn" aria-pressed={mode === "copy"} onClick={() => pick("copy")}>Duplicate</button>
        {open && <button type="button" className="cmt-btn" aria-pressed={mode === "move"} onClick={() => pick("move")}>Move…</button>}
        {open && <button type="button" className="cmt-btn" aria-pressed={mode === "merge"} onClick={() => pick("merge")}>Merge into…</button>}
        {done && <span className="muted" role="status">{done}</span>}
      </div>
      {mode === "copy" && (
        <div className="ttools-box">
          <p>A new open task with the same details, people and checklist (unticked). Progress, time and history aren't copied.</p>
          <label className="row-wrap" style={{ gap: 6 }}><input type="checkbox" checked={withDates} onChange={(e) => setWithDates(e.target.checked)} /> Keep the dates</label>
          <div className="form-actions"><button type="button" className="btn small" onClick={() => setMode("")}>Cancel</button><button type="button" className="btn small primary" disabled={busy} onClick={() => void copy()}>{busy ? "Copying…" : "Make a copy"}</button></div>
        </div>
      )}
      {mode === "move" && (
        <div className="ttools-box">
          <label>Move to <select className="input" aria-label="Move to" value={dest} onChange={(e) => setDest(e.target.value)}>
            <option value="">Choose…</option>
            <optgroup label="Clients">{(data.clients as Row[]).filter((c) => c.Key !== task.ClientKey).map((c) => <option key={String(c.Key)} value={String(c.Key)}>{String(c.Title)}</option>)}</optgroup>
            {categories.length > 0 && <optgroup label="Practice work">{categories.filter((c) => task.ClientKey || c !== task.Category).map((c) => <option key={c} value={`cat:${c}`}>{c}</option>)}</optgroup>}
          </select></label>
          {task.JobKey && dest ? <p className="muted">It will no longer be linked to its job, which stays with the old client.</p> : null}
          <div className="form-actions"><button type="button" className="btn small" onClick={() => setMode("")}>Cancel</button><button type="button" className="btn small primary" disabled={busy || !dest} onClick={() => void move()}>{busy ? "Moving…" : "Move"}</button></div>
        </div>
      )}
      {mode === "merge" && (
        <div className="ttools-box">
          {candidates.length === 0 ? <p className="muted">There's no other open task for this client to merge it into.</p> : (
            <label>Merge this task into <select className="input" aria-label="Merge into" value={into} onChange={(e) => setInto(e.target.value)}>
              <option value="">Choose…</option>{candidates.slice(0, 40).map((t) => <option key={String(t.Key)} value={String(t.Key)}>{String(t.Title)}{t.DueDate ? ` · due ${String(t.DueDate).slice(0, 10)}` : ""}</option>)}
            </select></label>
          )}
          {plan && ("error" in plan ? <p className="cmt-err">{String(plan.error)}</p> : (
            <ul className="ttools-plan">
              <li>"{String(plan.keep.Title)}" gets this task's description{plan.keepPatch.Subtasks ? ", checklist" : ""}{plan.keepPatch.People ? ", people" : ""}{plan.keepPatch.Watchers ? ", watchers" : ""}{plan.keepPatch.Tags ? ", tags" : ""}{plan.keepPatch.DueDate ? " and the earlier due date" : ""}.</li>
              <li>Its comments move across.</li>
              <li>This task is cancelled with a note saying where it went. Its history stays.</li>
            </ul>
          ))}
          <div className="form-actions"><button type="button" className="btn small" onClick={() => setMode("")}>Cancel</button><button type="button" className="btn small primary" disabled={busy || !plan || "error" in plan} onClick={() => void merge()}>{busy ? "Merging…" : "Merge"}</button></div>
        </div>
      )}
      {err && <p className="cmt-err" role="alert">{err}</p>}
    </section>
  );
}
