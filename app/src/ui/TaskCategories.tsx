// Settings > Task categories: the practice's own places for tasks that aren't for a client (Admin, Marketing, Sales...).
// They're offered in every "New task" and "Add task" search under "Not for a client", and the Tasks page can group and filter by them.
import { useState } from "react";
import { Row } from "../lib/schema";
import { CATEGORIES_KEY, categoryProblem, tidyCategory } from "../lib/work/categories";
import { useData } from "./data";
import { useCategories } from "./WhoSearch";

export function TaskCategorySettings() {
  const { data, saveSetting, update } = useData();
  const cats = useCategories();
  const [name, setName] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const [editing, setEditing] = useState<{ was: string; text: string }>();
  const tasks = data.tasks as Row[];
  const using = (n: string) => tasks.filter((t) => !t.ClientKey && String(t.Category || "").toLowerCase() === n.toLowerCase());
  const save = async (next: string[], done = "") => {
    setBusy(true); setErr(""); setNote("");
    try { await saveSetting(CATEGORIES_KEY, next); setNote(done); return true; } catch { setErr("That didn't save. Try again."); return false; } finally { setBusy(false); }
  };
  const add = async () => {
    const p = categoryProblem(name, cats); if (p) return setErr(p);
    const n = tidyCategory(name);
    if (await save([...cats, n], `${n} added.`)) setName("");
  };
  const rename = async () => {
    if (!editing) return;
    const { was, text } = editing, n = tidyCategory(text);
    if (n === was) return setEditing(undefined);
    const p = categoryProblem(n, cats, was); if (p) return setErr(p);
    if (!(await save(cats.map((c) => (c === was ? n : c))))) return;
    setEditing(undefined);
    // the tasks already in it move with it, so nothing is left under the old name
    const rows = using(was); let moved = 0;
    setBusy(true);
    try {
      for (const r of rows) { await update("Tasks", r, { Category: n, Version: (Number(r.Version) || 0) + 1, Updated: new Date().toISOString() }); moved++; }
      setNote(`Renamed to ${n}${rows.length ? `, and ${moved} task${moved === 1 ? "" : "s"} moved with it` : ""}.`);
    } catch { setErr(`Renamed, but only ${moved} of ${rows.length} tasks moved to ${n}. Rename it again to move the rest.`); } finally { setBusy(false); }
  };
  const remove = (n: string) => {
    const k = using(n).length;
    if (!window.confirm(`Remove "${n}"?${k ? ` Its ${k} task${k === 1 ? " keeps" : "s keep"} the name, so nothing is lost, but it won't be offered for new tasks.` : ""}`)) return;
    void save(cats.filter((c) => c !== n), `${n} removed.`);
  };
  const move = (i: number, d: number) => { const next = [...cats]; const [x] = next.splice(i, 1); next.splice(i + d, 0, x); void save(next); };
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <section className="card pad stack" aria-labelledby="tc-h">
        <h2 id="tc-h" style={{ margin: 0 }}>Task categories</h2>
        <p className="muted" style={{ margin: 0 }}>For tasks that aren't for a client, such as admin, marketing or sales. When you add a task, start typing in the client box and they're listed under "Not for a client". On the Tasks page they group and filter like clients.</p>
        {cats.length === 0 ? <p className="muted" style={{ margin: 0 }}>No categories yet, so every task needs a client.</p> : (
          <ul className="tc-list" aria-label="Categories">
            {cats.map((c, i) => (
              <li key={c} className="tc-row">
                {editing?.was === c ? (
                  <form className="tc-edit" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
                    <input className="input" aria-label={`New name for ${c}`} value={editing.text} autoFocus onChange={(e) => setEditing({ was: c, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setEditing(undefined); }} />
                    <button type="submit" className="btn small primary" disabled={busy}>Save</button>
                    <button type="button" className="btn small" onClick={() => setEditing(undefined)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <strong>{c}</strong>
                    <span className="muted">{using(c).length} task{using(c).length === 1 ? "" : "s"}</span>
                    <span className="tc-acts">
                      <button type="button" className="linkbtn" disabled={busy || i === 0} aria-label={`Move ${c} up`} onClick={() => move(i, -1)}>↑</button>
                      <button type="button" className="linkbtn" disabled={busy || i === cats.length - 1} aria-label={`Move ${c} down`} onClick={() => move(i, 1)}>↓</button>
                      <button type="button" className="linkbtn" disabled={busy} aria-label={`Rename ${c}`} onClick={() => { setErr(""); setEditing({ was: c, text: c }); }}>Rename</button>
                      <button type="button" className="linkbtn danger-link" disabled={busy} aria-label={`Remove ${c}`} onClick={() => remove(c)}>Remove</button>
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <form className="tc-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input className="input" aria-label="New category" placeholder="e.g. Training, IT, Recruitment" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn primary" disabled={busy || !name.trim()}>Add category</button>
        </form>
        {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
        {note && <p className="muted" role="status" style={{ margin: 0 }}>{note}</p>}
      </section>
    </div>
  );
}
