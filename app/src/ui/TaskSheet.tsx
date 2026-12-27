// The task panel's top half, laid out like a ClickUp task: where it belongs, then its properties in two columns (status,
// assignee, dates, priority, tags, your own fields), its description, and links to add subtasks, dependencies and a checklist.
// Everything else (who does it, repeats, what's stopping it, hours...) sits under "More details". Every change to the task goes
// through lib/work/tasks (useTaskSave), so it follows the same rules as the lists.
import { ReactNode, useEffect, useMemo, useState } from "react";
import { fmtDate } from "../lib/domain";
import { Row } from "../lib/schema";
import { CORE_STATUSES, EXTERNAL_STATUSES, canMove, readTask, statusLabel } from "../lib/work/model";
import { pickStatus, shownStatus, statusesFor } from "../lib/work/customStatuses";
import { useCustomStatuses } from "./TaskFiles";
import { isFinished } from "../lib/work/model";
import { whoOfValue, whoValue } from "../lib/work/categories";
import { teamFrom } from "../lib/permissions";
import { Icon, IconName } from "./bits";
import { useData } from "./data";
import { DependencyPanel } from "./DependencyPanel";
import { useTaskSave } from "./TaskDetails";
import { QuickAdd, StatusRing, TaskLine, statusTone, useTaskChanges } from "./taskKit";
import { WhoSearch } from "./WhoSearch";

const initials = (s: string) => (s.includes("@") ? s.split("@")[0] : s).split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

function Prop({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  return (
    <div className="tp-prop">
      <span className="tp-label"><Icon name={icon} size={15} />{label}</span>
      <div className="tp-value">{children}</div>
    </div>
  );
}

export function TaskSheet({ task, onFinish, checklist, hasChecklist, fields, more }: {
  task: Row; onFinish: () => void; checklist: ReactNode; hasChecklist: boolean; fields?: ReactNode; more: ReactNode;
}) {
  const { data, update, user } = useData();
  const t = readTask(task);
  const { save, error } = useTaskSave(task);
  const members = teamFrom(data.settings).members;
  const k = useTaskChanges();
  const tone = statusTone(t), open = !isFinished(t.status);
  const statuses = (t.ownerType === "user" ? CORE_STATUSES : EXTERNAL_STATUSES).filter((s) => canMove(t.status, s, t.ownerType));
  const allCustom = useCustomStatuses();
  const mine = statusesFor(allCustom, t);
  const shown = shownStatus(task, allCustom);
  const kids = useMemo(() => (data.tasks as Row[]).filter((r) => String(r.ParentTaskKey || "") === t.key).map(readTask), [data.tasks, t.key]);
  const [show, setShow] = useState({ sub: false, deps: false, list: hasChecklist });
  const [desc, setDesc] = useState(t.description), [tags, setTags] = useState(t.tags.join(", "));
  useEffect(() => setDesc(t.description), [t.description]);
  useEffect(() => setTags(t.tags.join(", ")), [t.tags.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const who = whoValue({ clientKey: t.clientKey, category: t.category });
  const owner = members.find((m) => m.user === t.owner.toLowerCase());
  // moving between a client and a category: the rules move the client; the category is its own column
  const move = (v: string) => {
    if (!v || v === who) return;
    const w = whoOfValue(v);
    if (w.clientKey) void save({ client: w.clientKey }, { Category: "" });
    else void save({ client: null, area: "practice" }, { Category: w.category });
  };
  const planned = String(task.PlannedDate || "").slice(0, 10);
  const plan = (d: string) => update("Tasks", task, { PlannedDate: d, DayOrder: "", StartTime: d ? task.StartTime : "", Version: (Number(task.Version) || 0) + 1, Updated: new Date().toISOString() });

  return (
    <div className="tp">
      <div className="tp-props">
        <Prop icon="check" label="Status">
          <span className={`tp-status st-${tone}`}>
            <StatusRing tone={tone} size={15} />
            <select aria-label="Status" value={shown !== t.status ? `cs:${shown}` : t.status} onChange={(e) => {
              const p = pickStatus(e.target.value, mine); if (!p) return;
              if (p.status === t.status) { if (p.custom !== String(task.CustomStatus || "")) void update("Tasks", task, { CustomStatus: p.custom, Version: (Number(task.Version) || 0) + 1, Updated: new Date().toISOString() }); return; }
              void save({ status: p.status }, { CustomStatus: p.custom });
            }}>
              {!statuses.includes(t.status as never) && <option value={t.status}>{statusLabel(t.status)}</option>}
              {statuses.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
              {mine.length > 0 && <optgroup label="Your statuses">{mine.filter((c) => canMove(t.status, c.means, t.ownerType)).map((c) => <option key={c.name} value={`cs:${c.name}`}>{c.name}</option>)}</optgroup>}
            </select>
          </span>
          {open && <button type="button" className="tp-tick" aria-label="Mark done" title="Mark done" onClick={onFinish}><Icon name="check" size={14} /></button>}
        </Prop>
        <Prop icon="user" label={t.ownerType === "user" ? "Assignee" : "Who chases it"}>
          <span className="tp-pick">
            {t.owner ? <span className="tp-avatar" aria-hidden="true">{initials(owner?.name || t.owner)}</span> : null}
            <select aria-label="Assignee" value={t.owner} onChange={(e) => void save({ owner: e.target.value })}>
              <option value="">Empty</option>
              {user && <option value={user}>Me</option>}
              {members.filter((m) => m.user !== (user || "").toLowerCase()).map((m) => <option key={m.user} value={m.user}>{m.name || m.user}</option>)}
              {t.owner && t.owner !== user && !owner && <option value={t.owner}>{t.owner}</option>}
            </select>
          </span>
        </Prop>
        <Prop icon="cal31" label="Dates">
          <span className="tp-dates">
            <label className={`tp-date${planned ? " set" : ""}`} title="When you plan to do it">
              <Icon name="cal31" size={14} /><span>{planned ? fmtDate(planned, { year: false }) : "Start"}</span>
              <input type="date" aria-label="Start date" value={planned} onChange={(e) => void plan(e.target.value)} onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* typing works */ } }} />
            </label>
            <Icon name="right" size={12} />
            <label className={`tp-date${t.dueDate ? " set" : ""}`} title="When it's due">
              <Icon name="cal31" size={14} /><span>{t.dueDate ? fmtDate(t.dueDate, { year: false }) : "Due"}</span>
              <input type="date" aria-label="Due date" value={t.dueDate} onChange={(e) => void save({ due: e.target.value || null })} onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* typing works */ } }} />
            </label>
          </span>
        </Prop>
        <Prop icon="flag" label="Priority">
          <span className={`tp-pick tl-pri p-${t.priority || "none"}`}>
            <select aria-label="Priority" value={t.priority} onChange={(e) => void save({ priority: e.target.value as "high" })}>
              <option value="">Empty</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
            </select>
          </span>
        </Prop>
        <Prop icon="pin" label="Tags">
          <input className="tp-text" aria-label="Tags" placeholder="Empty" value={tags} onChange={(e) => setTags(e.target.value)}
            onBlur={() => { const next = tags.split(",").map((x) => x.trim()).filter(Boolean); if (next.join(",") !== t.tags.join(",")) void save({ tags: next }); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        </Prop>
        <Prop icon="clients" label="For">
          <WhoSearch label="Client or category for this task" value={who} onChange={move} />
        </Prop>
      </div>
      {fields}
      {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}

      <textarea className="tp-desc" aria-label="Description" placeholder="Add a description" rows={Math.min(14, Math.max(3, desc.split("\n").length + 1))} value={desc}
        onChange={(e) => setDesc(e.target.value)} onBlur={() => { if (desc.trim() !== t.description.trim()) void save({ description: desc }); }} />

      {kids.length > 0 && (
        <section className="tp-section" aria-label="Subtasks">
          <h3>Subtasks <span className="cu-count">{kids.filter((x) => isFinished(x.status)).length}/{kids.length}</span></h3>
          <ul className="plain tl-list" style={{ margin: 0 }}>
            {kids.map((x) => <TaskLine key={x.key} t={{ ...x, parentKey: "" }} onToggle={() => void k.toggle(x)} onPriority={(p) => void k.one(x.key, { priority: p }, "Priority set")} onDue={(d) => void k.one(x.key, { due: d || null }, "Due date set")} />)}
          </ul>
        </section>
      )}
      {show.sub && (t.clientKey || t.category) && <QuickAdd context={{ clientKey: t.clientKey || undefined, category: t.category || undefined, parentKey: t.key }} placeholder="Subtask name, then Enter" />}
      {show.deps && <DependencyPanel kind="task" id={t.key} />}
      {show.list && checklist}

      <div className="tp-actions">
        {(t.clientKey || t.category) && <button type="button" className="tp-act" aria-expanded={show.sub} onClick={() => setShow((s) => ({ ...s, sub: !s.sub }))}><Icon name="branch" size={15} /> Add subtask</button>}
        <button type="button" className="tp-act" aria-expanded={show.deps} onClick={() => setShow((s) => ({ ...s, deps: !s.deps }))}><Icon name="link" size={15} /> Relate items or add dependencies</button>
        <button type="button" className="tp-act" aria-expanded={show.list} onClick={() => setShow((s) => ({ ...s, list: !s.list }))}><Icon name="list" size={15} /> {hasChecklist ? "Checklist" : "Create checklist"}</button>
        {!fields && <a className="tp-act" href="#/settings/fields"><Icon name="edit" size={15} /> Add fields</a>}
      </div>

      <details className="tp-more">
        <summary>More details</summary>
        <div className="stack" style={{ gap: 14, paddingTop: 10 }}>{more}</div>
      </details>
    </div>
  );
}
