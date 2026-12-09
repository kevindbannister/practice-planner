// Email suggestions on the Today screen, and their Settings card. The planner reads your recent
// inbox (read-only; it never changes your mail), picks out emails that look like they need
// action, and offers each as a task to add or dismiss: client tasks (from your clients) in one
// card, other tasks (suppliers, colleagues, anyone else) in another.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AiError } from "../lib/ai";
import { DEFAULT_EMAIL_PREFS, EmailPrefs, Handled, Mail, OtherArea, Suggestion, SuggestionKind, aiPayload, applyVerdicts, fetchInbox, pruneHandled, splitByKind, suggest, taskFromSuggestion } from "../lib/emailTasks";
import { fmtDate, todayIso } from "../lib/domain";
import { addDays, newKey, weekday } from "../lib/planning";
import { Icon } from "./bits";
import { isDemo, useAi, mailAllowed, MAIL_SCOPE } from "./commsKit";
import { readSetting, useData } from "./data";
import { addScope } from "../lib/auth";
import { usePrivacy } from "./Assistant";

export function useEmailPrefs(): EmailPrefs {
  const { data } = useData();
  return { ...DEFAULT_EMAIL_PREFS, ...(readSetting<Partial<EmailPrefs>>(data.settings, "email.prefs") || {}) };
}

const REFRESH_MS = 15 * 60 * 1000;

export function EmailSuggestions() {
  const { data, store, create, saveSetting } = useData();
  const prefs = useEmailPrefs();
  const privacy = usePrivacy();
  const ai = useAi();
  const today = todayIso();
  const handled = useMemo(() => readSetting<Handled>(data.settings, "email.handled") || {}, [data.settings]);
  const handledRef = useRef(handled);
  handledRef.current = handled;
  const [mails, setMails] = useState<Mail[] | null>(null);
  const [verdicts, setVerdicts] = useState<Awaited<ReturnType<typeof ai.emails>>["emails"] | null>(null);
  const [state, setState] = useState<{ busy: boolean; error?: string; at?: Date; aiNote?: string }>({ busy: false });
  const [busyId, setBusyId] = useState<string>();
  const lastAt = useRef(0);

  const ok = prefs.enabled && mailAllowed();
  const kinds = useMemo(() => ({ client: prefs.client, other: prefs.other }), [prefs.client, prefs.other]);
  const base = useMemo(() => (mails ? suggest(mails, data.clients, data.contacts, handled, [], kinds) : []), [mails, data.clients, data.contacts, handled, kinds]);
  const list = useMemo(() => (verdicts ? applyVerdicts(base, verdicts) : base), [base, verdicts]);
  const split = useMemo(() => splitByKind(list), [list]);

  const scan = useCallback(async () => {
    setState((s) => ({ ...s, busy: true, error: undefined }));
    try {
      const inbox = await fetchInbox(store.graph, todayIso(), prefs.days);
      setMails(inbox);
      let v: typeof verdicts = null;
      let aiNote: string | undefined;
      if (prefs.ai) {
        const cands = suggest(inbox, data.clients, data.contacts, handledRef.current, [], kinds);
        if (cands.length) {
          try {
            v = (await ai.emails({ today: todayIso(), emails: aiPayload(cands, data.clients, privacy.names) })).emails;
          } catch (e) {
            aiNote = `The AI couldn't look at them (${e instanceof AiError ? e.message : "try again"}); these are picked by simple rules.`;
          }
        }
      }
      setVerdicts(v);
      lastAt.current = Date.now();
      setState({ busy: false, at: new Date(), aiNote });
    } catch {
      setState({ busy: false, error: "Couldn't read your inbox. Check Settings › Letters and email, or try again." });
    }
  }, [store, prefs.days, prefs.ai, data.clients, data.contacts, privacy.names, ai, kinds]);

  useEffect(() => {
    if (!ok || Date.now() - lastAt.current < REFRESH_MS) return;
    void scan();
  }, [ok, scan]);

  if (!prefs.enabled) return null;
  if (!ok) {
    return (
      <section className="card pad" aria-label="Email suggestions">
        <strong>Email suggestions need permission to read your Outlook</strong>
        <p className="muted" style={{ margin: "4px 0 8px", fontSize: 13 }}>It only reads; it never changes or sends anything.</p>
        <button type="button" className="btn small primary" onClick={() => void addScope(MAIL_SCOPE, true)}>Allow</button>
      </section>
    );
  }

  const record = async (id: string, how: "added" | "dismissed") => {
    await saveSetting("email.handled", pruneHandled({ ...handledRef.current, [id]: { how, on: todayIso() } }, todayIso()));
  };
  const planDay = () => {
    let d = today;
    while (weekday(d) > 5) d = addDays(d, 1);
    return d;
  };
  const add = async (s: Suggestion, file: { clientKey?: string; area?: OtherArea } = {}) => {
    setBusyId(s.mail.id);
    try {
      await create("Tasks", taskFromSuggestion(s, data.clients, planDay(), newKey("T"), file));
      await record(s.mail.id, "added");
    } catch {
      setState((x) => ({ ...x, error: "Couldn't add that task. Nothing was changed; try again." }));
    } finally {
      setBusyId(undefined);
    }
  };
  const dismiss = async (s: Suggestion) => {
    setBusyId(s.mail.id);
    try { await record(s.mail.id, "dismissed"); } finally { setBusyId(undefined); }
  };

  const clientName = (k?: string) => data.clients.find((c) => c.Key === k)?.Title;
  const common = { busy: state.busy, busyId, onCheck: () => void scan(), onDismiss: (x: Suggestion) => void dismiss(x), onAdd: (x: Suggestion, f?: { clientKey?: string; area?: OtherArea }) => void add(x, f), clientName, clients: data.clients };
  return (
    <>
      {(state.error || state.aiNote) && (
        <section className="card pad" aria-label="Email suggestions status">
          {state.error && <p className="error-text" role="alert" style={{ margin: 0 }}>{state.error}</p>}
          {state.aiNote && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{state.aiNote}</p>}
        </section>
      )}
      {prefs.client && <SuggestionCard kind="client" list={split.client} {...common} />}
      {prefs.other && <SuggestionCard kind="other" list={split.other} {...common} />}
    </>
  );
}

const KIND_TEXT: Record<SuggestionKind, { title: string; none: string; hue: string }> = {
  client: { title: "Client emails to action", none: "No client emails need action", hue: "hue-pink" },
  other: { title: "Other emails to action", none: "No other emails need action", hue: "hue-blue" },
};

/** One card of suggestions: client tasks, or other tasks (which you can file, or give a client). */
function SuggestionCard(p: {
  kind: SuggestionKind; list: Suggestion[]; busy: boolean; busyId?: string; clients: { Key: string; Title: string }[];
  clientName: (k?: string) => string | undefined;
  onCheck: () => void; onDismiss: (s: Suggestion) => void; onAdd: (s: Suggestion, f?: { clientKey?: string; area?: OtherArea }) => void;
}) {
  const t = KIND_TEXT[p.kind];
  const hid = `em-h-${p.kind}`;
  return (
    <section className="card" aria-labelledby={hid}>
      <div className="card-head">
        <h2 className="with-icon" id={hid}><span className={`h-icon ${t.hue}`} aria-hidden="true"><Icon name="mail" size={15} /></span>{t.title}</h2>
        <span className="row-wrap" style={{ gap: 8 }}>
          <span className="muted" style={{ fontSize: 13 }}>{p.busy ? "Checking…" : p.list.length ? `${p.list.length} may need action` : t.none}</span>
          <button type="button" className="btn small" disabled={p.busy} onClick={p.onCheck}>Check now</button>
        </span>
      </div>
      {p.list.length > 0 && (
        <ul className="today-list">
          {p.list.map((s) => <SuggestionRow key={s.mail.id} s={s} {...p} />)}
        </ul>
      )}
    </section>
  );
}

function SuggestionRow(p: {
  s: Suggestion; kind: SuggestionKind; busyId?: string; clients: { Key: string; Title: string }[]; clientName: (k?: string) => string | undefined;
  onDismiss: (s: Suggestion) => void; onAdd: (s: Suggestion, f?: { clientKey?: string; area?: OtherArea }) => void;
}) {
  const { s } = p;
  // Other tasks: where the task goes. "practice"/"personal"/"inbox", or "c:<key>" to make it a client task.
  const [file, setFile] = useState("practice");
  const busy = p.busyId === s.mail.id;
  const fileTo = (): { clientKey?: string; area?: OtherArea } => (file.startsWith("c:") ? { clientKey: file.slice(2) } : { area: file as OtherArea });
  return (
    <li className="today-row">
      <div className="today-main" style={{ cursor: "default" }}>
        <span className="today-dot amber" aria-hidden="true" />
        <span className="stack" style={{ gap: 2, minWidth: 0 }}>
          <strong className="ellipsis">{s.title}</strong>
          <span className="muted" style={{ fontSize: 13 }}>
            {s.mail.from}{p.clientName(s.clientKey) ? ` (${p.clientName(s.clientKey)})` : ""} · {fmtDate(s.mail.received.slice(0, 10), { weekday: true, year: false })} · {s.why}
            {s.mail.link ? <> · <a href={s.mail.link} target="_blank" rel="noreferrer">Open in Outlook</a></> : null}
          </span>
        </span>
      </div>
      {p.kind === "other" && (
        <select className="input" style={{ width: 170 }} aria-label={`File the task for ${s.mail.subject}`} value={file} disabled={busy} onChange={(e) => setFile(e.target.value)}>
          <option value="practice">Practice admin</option>
          <option value="personal">Personal</option>
          <option value="inbox">Inbox (file later)</option>
          {p.clients.length > 0 && (
            <optgroup label="It's about a client">
              {p.clients.map((c) => <option key={c.Key} value={`c:${c.Key}`}>{c.Title}</option>)}
            </optgroup>
          )}
        </select>
      )}
      <button type="button" className="btn small" disabled={busy} onClick={() => p.onDismiss(s)}>Dismiss</button>
      <button type="button" className="btn small primary" disabled={busy} onClick={() => p.onAdd(s, p.kind === "other" ? fileTo() : undefined)}>Add task</button>
    </li>
  );
}

export function EmailSettings() {
  const { saveSetting } = useData();
  const prefs = useEmailPrefs();
  const set = (p: Partial<EmailPrefs>) => void saveSetting("email.prefs", { ...prefs, ...p });
  return (
    <section className="card pad stack" aria-labelledby="emset-h" style={{ maxWidth: 720 }}>
      <h2 id="emset-h">Email suggestions</h2>
      <p className="muted tip" style={{ margin: 0, fontSize: 13 }}>
        The planner reads your recent inbox and suggests tasks from emails that look like they need action, on the Today screen: client tasks from your
        clients' emails, and other tasks from everyone else (suppliers, colleagues, your own advisers). You add or dismiss each one.
        It only reads your mail; it never changes, moves or sends anything. It uses the same Outlook permission as drafting letters.
      </p>
      <label className="row-wrap" style={{ gap: 8, fontSize: 15 }}>
        <input type="checkbox" checked={prefs.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        Suggest tasks from my email{isDemo() ? " (demo inbox)" : ""}
      </label>
      <label className="row-wrap" style={{ gap: 8, fontSize: 15 }}>
        <input type="checkbox" checked={prefs.client} disabled={!prefs.enabled} onChange={(e) => set({ client: e.target.checked })} />
        Client tasks: emails from your clients and their staff
      </label>
      <label className="row-wrap" style={{ gap: 8, fontSize: 15 }}>
        <input type="checkbox" checked={prefs.other} disabled={!prefs.enabled} onChange={(e) => set({ other: e.target.checked })} />
        Other tasks: emails from anyone else that ask for something or that you flagged
      </label>
      <label className="row-wrap" style={{ gap: 8, fontSize: 15 }}>
        Look back
        <select className="input" style={{ width: "auto" }} value={prefs.days} onChange={(e) => set({ days: Number(e.target.value) })} aria-label="How many days back">
          {[1, 2, 3, 5, 7].map((n) => <option key={n} value={n}>{n} day{n === 1 ? "" : "s"}</option>)}
        </select>
      </label>
      <label className="row-wrap" style={{ gap: 8, fontSize: 15 }}>
        <input type="checkbox" checked={prefs.ai} disabled={!prefs.enabled} onChange={(e) => set({ ai: e.target.checked })} />
        Let the AI judge them better. This sends the subject and the first lines of each possible email (up to 20 at a time) to OpenAI, with sender names only if the assistant is set to send names.
      </label>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>With this off, emails are picked by simple rules on your computer: from a known client, flagged, or asking for something. Nothing leaves the app.</p>
    </section>
  );
}
