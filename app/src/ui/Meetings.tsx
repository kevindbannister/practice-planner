// Meetings and calls: plan one from a template (agenda), take notes under each agenda item,
// then tidy up with AI into a summary, decisions and actions. Your actions and the follow-up
// go into the plan as tasks; the summary can be emailed to the client.
import { useEffect, useRef, useState } from "react";
import { AiError, INSIGHT_LABELS, Insights, MeetingRecap, MeetingTidy, VoiceAnswer, emptyInsights, readInsights } from "../lib/ai";
import { VoiceJob, checkAnswer } from "../lib/voice";
import { mergeActions, mergeDecisions, mergeTopics } from "../lib/meetingRecording";
import { RecapReview, RecorderBar, RecordingKeeper, SavedRecording, useMeetingRecorder } from "./MeetingRecorder";
import { KEEP_DAYS, Recording, addDays, deletedRecording, dueToDelete, newRecording, partName, readRecording, textName, withPart, withText } from "../lib/meetingAudio";
import { MicIcon, VoiceStatus, useVoice } from "./VoiceTools";
import { WhoSearch } from "./WhoSearch";
import { aiContext, emailGreeting, salutationFor } from "../lib/comms";
import { Job, fmtDate, todayIso } from "../lib/domain";
import { Action, AgendaItem, KIND_NAMES, MeetingKind, TEMPLATES, fmtWhen, readJson, summaryEmail, templateFor } from "../lib/meetings";
import { newKey } from "../lib/planning";
import { meetingActionTask, meetingProgress, suggestFromNotes } from "../lib/work/clientActions";
import { Row } from "../lib/schema";
import { stageLabel } from "../lib/stages";
import { TaxPayment, paymentsForAi } from "../lib/taxPayments";
import { Icon, go, href } from "./bits";
import { readSetting, useData, useIndex } from "./data";
import { CommsTabs, useAi, useCommsPrefs } from "./commsKit";
import { useEditor } from "./Editors";
import { MeetingNotesCard, useMeetingNotes } from "./MeetingNotes";
import { MeetingNote, fingerprint, meetingFolder, notesFor, notesText, siteItem } from "../lib/meetingNotes";
import { hasPages, notePages } from "./noteImages";

type M = {
  Key: string; ClientKey: string; JobKey: string; Kind: MeetingKind; Template: string; Status: "planned" | "done"; When: string; Minutes: number;
  Location: string; Attendees: string; agenda: AgendaItem[]; Notes: string; Summary: string; decisions: string[]; actions: Action[];
  FollowUp: string; SummaryCommKey: string; Updated: string; Folder: string;
  /** What else the AI noticed; and a fingerprint of the notes it read, and when, so a later change to the notes can be pointed out. */
  insights: Insights; AiFrom: string; AiAt: string;
  /** Where the meeting's recording is saved, as JSON (see lib/meetingAudio); "" when there isn't one. */
  Recording: string;
};

function fromRow(r: Row): M {
  const s = (k: string) => String(r[k] ?? "");
  return {
    Key: s("Key"), ClientKey: s("ClientKey"), JobKey: s("JobKey"), Kind: (s("Kind") || "meeting") as MeetingKind, Template: s("Template"),
    Status: s("Status") === "done" ? "done" : "planned", When: s("When"), Minutes: Number(r.Minutes) || 30, Location: s("Location"),
    Attendees: s("Attendees"), agenda: readJson<AgendaItem[]>(r.Agenda, []), Notes: s("Notes"), Summary: s("Summary"),
    decisions: readJson<string[]>(r.Decisions, []), actions: readJson<Action[]>(r.Actions, []), FollowUp: s("FollowUp"),
    SummaryCommKey: s("SummaryCommKey"), Updated: s("Updated"), Folder: s("Folder"),
    insights: readInsights(r.Insights), AiFrom: s("AiFrom"), AiAt: s("AiAt"), Recording: s("Recording"),
  };
}

function toRow(m: M, clientName: string): Row {
  return {
    Title: `${templateFor(m.Template).name}: ${clientName || "no client yet"}`.slice(0, 250), ClientKey: m.ClientKey, JobKey: m.JobKey, Kind: m.Kind, Template: m.Template,
    Status: m.Status, When: m.When, Minutes: m.Minutes, Location: m.Location, Attendees: m.Attendees, Agenda: JSON.stringify(m.agenda), Notes: m.Notes,
    Summary: m.Summary, Decisions: JSON.stringify(m.decisions), Actions: JSON.stringify(m.actions), FollowUp: m.FollowUp,
    SummaryCommKey: m.SummaryCommKey, Updated: m.Updated, ...(m.Folder ? { Folder: m.Folder } : {}),
    Insights: JSON.stringify(m.insights), AiFrom: m.AiFrom, AiAt: m.AiAt, ...(m.Recording ? { Recording: m.Recording } : {}),
  };
}

/** The setting that lets the AI read new photos and tidy up a meeting on its own (on unless turned off). */
export const AUTO_AI = "meetings.autoAi";
const TRIED = "pp.meetings.aiTried";
/** Notes and meetings the AI has already been asked about on this device, so a failure isn't retried on every visit. */
const triedSet = () => { try { return new Set<string>(JSON.parse(sessionStorage.getItem(TRIED) || "[]")); } catch { return new Set<string>(); } };
const saveTried = (x: Set<string>) => { try { sessionStorage.setItem(TRIED, JSON.stringify([...x].slice(-500))); } catch { /* then it may be tried again */ } };
/** A fingerprint of everything written for a meeting, to notice when it changes after the AI has tidied it up. */
const notesSig = (m: Pick<M, "Notes" | "agenda">, notes: MeetingNote[]) => fingerprint(`${JSON.stringify(m.agenda.map((a) => a.notes))}\n${notesText({ typed: m.Notes, notes }, 1e9)}`);

const nowLocal = () => {
  const d = new Date();
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

// ------------------------------------------------------------------ lists

/** Recordings past their 90 days are deleted, the audio and transcript both; the meeting keeps its notes. Runs once a session. */
let swept = false;
export function useRecordingSweep() {
  const { data, update, store } = useData();
  const meetings = data.meetings as Row[];
  useEffect(() => {
    if (swept || !meetings.length) return;
    swept = true;
    const today = todayIso();
    void (async () => {
      for (const row of meetings) {
        const r = readRecording(row.Recording);
        if (!dueToDelete(r, today) || !r) continue;
        try {
          await store.graph.delete(siteItem(store.siteId, r.folder)).catch((e) => { if ((e as { status?: number }).status !== 404) throw e; });
          await update("Meetings", row, { Recording: JSON.stringify(deletedRecording(r, today)) });
        } catch { /* tried again next session */ }
      }
    })();
  }, [meetings.length]);
}

export function MeetingsList() {
  useRecordingSweep();
  return (
    <div className="page">
      <CommsTabs current="meetings" />
      <div className="page-head">
        <div>
          <h1>Meetings and calls</h1>
          <p className="muted tip" style={{ margin: "4px 0 0" }}>Plan with an agenda, take notes under each item, then tidy up into a summary and actions.</p>
        </div>
        <NewMeetingButtons />
      </div>
      <MeetingsTable />
    </div>
  );
}

export function NewMeetingButtons({ clientKey }: { clientKey?: string }) {
  const q = (kind: string, template: string) => `#/comms/meetings/new?kind=${kind}&template=${template}${clientKey ? `&client=${encodeURIComponent(clientKey)}` : ""}`;
  return (
    <div className="row-wrap">
      <a className="btn" href={q("call", "call")}><Icon name="clock" />Log a call</a>
      <a className="btn primary" href={q("meeting", "")}><Icon name="plus" />New meeting</a>
    </div>
  );
}

export function MeetingsTable({ clientKey }: { clientKey?: string }) {
  const { data } = useData();
  const idx = useIndex();
  const now = nowLocal();
  const noteCount = new Map<string, number>();
  for (const n of data.meetingNotes || []) if (n.Status === "filed" && n.MeetingKey) noteCount.set(String(n.MeetingKey), (noteCount.get(String(n.MeetingKey)) || 0) + 1);
  const rows = data.meetings.filter((m) => !clientKey || m.ClientKey === clientKey).map((r) => ({ r, m: fromRow(r) }));
  const upcoming = rows.filter(({ m }) => m.Status === "planned" && m.When >= now.slice(0, 10)).sort((a, b) => a.m.When.localeCompare(b.m.When));
  const rest = rows.filter((x) => !upcoming.includes(x)).sort((a, b) => b.m.When.localeCompare(a.m.When));
  const item = ({ m }: { m: M }) => {
    const c = idx.clientByKey.get(m.ClientKey);
    const open = m.actions.filter((a) => a.text.trim() && !a.done).length;
    return (
      <li key={m.Key}>
        <a className="comms-row" href={href("comms", "meetings", m.Key)}>
          <span className={`comms-kind ${m.Kind === "call" ? "email" : "letter"}`} aria-hidden="true"><Icon name={m.Kind === "call" ? "clock" : "groups"} /></span>
          <span className="stack" style={{ gap: 2, minWidth: 0, flex: "1 1 auto" }}>
            <strong className="comms-subject">{templateFor(m.Template).name}{!clientKey && c ? `: ${c.Title}` : ""}</strong>
            <span className="muted comms-meta">{KIND_NAMES[m.Kind]} · {fmtWhen(m.When) || "No date"}{m.Minutes ? ` · ${m.Minutes} min` : ""}</span>
            {m.Summary && <span className="comms-snippet">{m.Summary.slice(0, 140)}</span>}
          </span>
          <span className="row-wrap" style={{ gap: 4, flexShrink: 0 }}>
            {(noteCount.get(m.Key) || 0) > 0 && <span className="chip">{noteCount.get(m.Key)} note{noteCount.get(m.Key) === 1 ? "" : "s"}</span>}
            {open > 0 && <span className="chip amber">{open} action{open === 1 ? "" : "s"}</span>}
            <span className={`chip${m.Status === "done" ? " green" : " blue"}`}>{m.Status === "done" ? "Done" : "Planned"}</span>
          </span>
        </a>
      </li>
    );
  };
  return (
    <div className="stack">
      {upcoming.length > 0 && (
        <section className="card" aria-label="Coming up">
          <div className="card-head"><h2 className="sec-h">Coming up</h2></div>
          <ul className="comms-list">{upcoming.map(item)}</ul>
        </section>
      )}
      <section className="card" aria-label="Meetings and calls">
        <div className="card-head"><h2 className="sec-h">{upcoming.length ? "Earlier" : "Meetings and calls"}</h2></div>
        {rest.length ? <ul className="comms-list">{rest.map(item)}</ul> : (
          <div className="empty" style={{ padding: 24 }}>{clientKey ? "No meetings or calls with this client yet." : "No meetings or calls yet."}</div>
        )}
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ one meeting

export function MeetingPage({ meetingKey, initial }: { meetingKey?: string; initial?: { clientKey: string; kind: string; jobKey: string } }) {
  const { data, create, update, remove, user, store, saveSetting } = useData();
  const idx = useIndex();
  useRecordingSweep();
  const prefs = useCommsPrefs();
  const ai = useAi();
  const { open } = useEditor();
  const allNotes = useMeetingNotes();
  const today = todayIso();
  const existing = meetingKey ? data.meetings.find((r) => r.Key === meetingKey) : undefined;
  const templateFromUrl = new URLSearchParams(window.location.hash.split("?")[1] || "").get("template") || "";

  const [m, setM] = useState<M>(() => {
    if (existing) return fromRow(existing);
    const t = templateFromUrl ? templateFor(templateFromUrl) : null;
    return {
      Key: newKey("MT"), ClientKey: initial?.clientKey || "", JobKey: initial?.jobKey || "", Kind: (t?.kind || initial?.kind || "meeting") as MeetingKind,
      Template: t?.key || "", Status: t?.key === "call" ? "done" : "planned", When: nowLocal(), Minutes: t?.minutes || 30, Location: "", Attendees: "",
      agenda: (t?.agenda || []).map((item) => ({ item, notes: "" })), Notes: "", Summary: "", decisions: [], actions: [], FollowUp: "",
      SummaryCommKey: "", Updated: "", Folder: "", insights: emptyInsights(), AiFrom: "", AiAt: "", Recording: "",
    };
  });
  const [saved, setSaved] = useState(!!existing);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  // which agreed actions to turn into tasks (set before any early return: hooks must run in the same order every time)
  const [review, setReview] = useState<number[] | null>(null);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const [undo, setUndo] = useState<Pick<M, "Summary" | "decisions" | "actions" | "insights" | "AiFrom" | "AiAt"> | null>(null);
  // the AI reads new photos and tidies up on its own, once, when the setting allows (see the auto step below)
  const auto = useRef<(() => Promise<void>) | undefined>(undefined);
  const attachedSig = notesFor(allNotes, m.Key).map((n) => `${n.Key}:${n.Text ? 1 : 0}`).join(",");
  useEffect(() => { void auto.current?.(); }, [m.Key, attachedSig, saved]);
  const latest = useRef(m);
  latest.current = m;
  // recording the meeting, and dictating notes under an agenda item (hooks: before any early return)
  const recReq = useRef<() => Parameters<typeof useMeetingRecorder>[1] extends () => infer R ? R : never>(() => ({ title: "", when: "", kind: "", attendees: "", agenda: [] }));
  // the recording is saved to the practice's SharePoint as it's made (see keeper below), so it survives the page going
  const keeperRef = useRef<RecordingKeeper | undefined>(undefined);
  const recBase = useRef(0); // this recording's first part number, after any parts saved earlier on the meeting
  const recorder = useMeetingRecorder(ai, () => recReq.current(), () => keeperRef.current);
  const dictating = useRef(0);
  const voice = useVoice(ai, {
    request: () => ({ model: prefs.model || undefined }),
    onAnswer: (job: VoiceJob, answer: VoiceAnswer) => {
      const r = checkAnswer("dictate", "email", answer);
      if (!r.ok || !("text" in r)) { setError("The dictation couldn't be read. Try again."); return; }
      const i = Number(job.draftKey.split("#")[1]);
      setM((x) => {
        if (x.Key !== job.draftKey.split("#")[0] || !x.agenda[i]) return x;
        return { ...x, agenda: x.agenda.map((a, j) => (j === i ? { ...a, notes: [a.notes.trimEnd(), r.text].filter(Boolean).join(a.notes.trim() ? "\n" : "") } : a)) };
      });
      setDirty(true);
    },
  });
  const client = idx.clientByKey.get(m.ClientKey);
  const jobs = (idx.jobsByClient.get(m.ClientKey) || []).filter((j) => j.Status !== "Complete");

  const set = (patch: Partial<M>) => {
    setM((x) => ({ ...x, ...patch }));
    setDirty(true);
  };

  const creating = useRef<Promise<Row> | undefined>(undefined);
  const madeRow = useRef<Row | undefined>(undefined);
  const persist = async (patch: Partial<M> = {}) => {
    const x = { ...latest.current, ...patch, Updated: new Date().toISOString() };
    latest.current = x;
    setM(x);
    // a meeting is saved once it has a client and a type, or as soon as it's being recorded (the recording needs a home)
    if (!x.Recording && (!x.ClientKey || !x.Template)) return;
    // a create already on its way (the recording saves while the page waits) is waited for, so the meeting is never made twice
    if (creating.current) await creating.current.catch(() => undefined);
    const row = data.meetings.find((r) => r.Key === x.Key) || madeRow.current;
    const fields = toRow(x, idx.clientByKey.get(x.ClientKey)?.Title || "");
    if (row) await update("Meetings", row, fields);
    else {
      const making = create("Meetings", { Key: x.Key, ...fields });
      creating.current = making;
      try { madeRow.current = await making; } finally { creating.current = undefined; }
      setSaved(true);
      window.history.replaceState(null, "", `#/comms/meetings/${encodeURIComponent(x.Key)}`);
    }
    setDirty(false);
  };

  useEffect(() => {
    if (!dirty || !m.ClientKey || !m.Template) return;
    const t = window.setTimeout(() => void persist().catch(() => setError("Couldn't save. Check your connection; your notes are still here.")), 1500);
    return () => window.clearTimeout(t);
  }, [m, dirty]);

  // ---- the recording, saved to the practice's SharePoint as it's made
  const recNow = () => readRecording(latest.current.Recording);
  const writeRec = (r: Recording) => persist({ Recording: JSON.stringify(r) });
  const fileOf = (name: string, r: Recording) => siteItem(store.siteId, `${r.folder}/${name}`);
  keeperRef.current = {
    begin: async () => {
      let r = recNow();
      if (!r || r.deleted) r = newRecording(latest.current.Key, new Date().toISOString());
      else r = { ...r, deleteOn: addDays(new Date().toISOString(), KEEP_DAYS) }; // recording again: kept 90 days from now
      recBase.current = r.parts.length;
      await writeRec(r);
      return true;
    },
    save: async (i, blob, mime, seconds, isOpen) => {
      const r = recNow();
      if (!r) return;
      const n = recBase.current + i, name = partName(n, mime);
      await store.graph.put(`${fileOf(name, r)}:/content`, new Uint8Array(await blob.arrayBuffer()), mime || "application/octet-stream");
      const had = r.parts[n];
      // the meeting is updated when a part starts or finishes; in between only the file grows
      if (!had || had.open !== isOpen) await writeRec(withPart(recNow() || r, n, { name, mime, bytes: blob.size, seconds, open: isOpen, text: had?.text }));
    },
    saveText: async (i, text) => {
      const r = recNow();
      const n = recBase.current + i, part = r?.parts[n];
      if (!r || !part) return;
      await store.graph.put(`${fileOf(textName(part.name), r)}:/content`, new TextEncoder().encode(text), "text/plain");
      await writeRec(withText(recNow() || r, n));
    },
  };
  /** Stop and throw away this recording, its saved files too (parts saved by an earlier recording of the meeting stay). */
  const discardAll = async () => {
    recorder.discard();
    const r = recNow();
    if (!r) return;
    await new Promise((res) => setTimeout(res, 300)); // let a save already on its way land, so it's deleted too
    const fresh = recNow() || r;
    const gone = fresh.parts.slice(recBase.current);
    for (const p of gone) {
      await store.graph.delete(fileOf(p.name, fresh)).catch(() => undefined);
      if (p.text) await store.graph.delete(fileOf(textName(p.name), fresh)).catch(() => undefined);
    }
    const left = fresh.parts.slice(0, recBase.current);
    await persist({ Recording: JSON.stringify({ ...fresh, parts: left }) }).catch(() => undefined);
  };
  const rec = recorder;
  const savedRec = readRecording(m.Recording);
  /** Make the notes from the saved recording: words already written out are read back, the rest written out now. */
  const remakeFromSaved = () => {
    const r = savedRec;
    if (!r) return;
    recBase.current = 0;
    void recorder.remake(r.parts.map((p) => ({
      mime: p.mime,
      text: p.text ? async () => new TextDecoder().decode(await store.graph.download(fileOf(textName(p.name), r))) : undefined,
      audio: async () => new Blob([await store.graph.download(fileOf(p.name, r)) as BlobPart], { type: p.mime || "audio/webm" }),
    })));
  };
  const deleteSaved = async () => {
    const r = savedRec;
    if (!r || !window.confirm("Delete the recording and its transcript now? The notes and tasks made from it stay.")) return;
    await store.graph.delete(siteItem(store.siteId, r.folder)).catch(() => undefined);
    await writeRec(deletedRecording(r, todayIso())).catch(() => setError("Couldn't delete the recording. Try again."));
  };

  if (meetingKey && !existing && !saved) {
    return <div className="page"><div className="card empty" style={{ padding: 24 }}>That meeting isn't here any more. <a href="#/comms/meetings">Back to meetings and calls</a></div></div>;
  }

  // choosing a template first
  if (!m.Template) {
    return (
      <div className="page">
        <CommsTabs current="meetings" />
        <div className="page-head"><h1>New meeting</h1></div>
        <p className="muted tip" style={{ margin: 0 }}>Choose what sort of meeting it is. The agenda is filled in for you, and you can change it.</p>
        <div className="template-grid">
          {TEMPLATES.map((t) => (
            <button key={t.key} type="button" className="card template-card" onClick={() => set({ Template: t.key, Kind: t.kind, Minutes: t.minutes, agenda: t.agenda.map((item) => ({ item, notes: "" })), Status: t.key === "call" ? "done" : "planned" })}>
              <strong>{t.name}</strong>
              <span className="muted" style={{ fontSize: 13 }}>{KIND_NAMES[t.kind]} · {t.minutes} min</span>
              {t.agenda.length ? <span className="template-agenda">{t.agenda.slice(0, 4).join(" · ")}{t.agenda.length > 4 ? " …" : ""}</span> : <span className="template-agenda">Your own agenda</span>}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const t = templateFor(m.Template);
  const setItem = (i: number, patch: Partial<AgendaItem>) => set({ agenda: m.agenda.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const setAction = (i: number, patch: Partial<Action>) => set({ actions: m.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const attached = notesFor(allNotes, m.Key);
  const hasNotes = !!m.Notes.trim() || m.agenda.some((a) => a.notes.trim()) || attached.some((n) => n.Text.trim());
  const ensureFolder = async () => {
    if (latest.current.Folder) return latest.current.Folder;
    const folder = meetingFolder(client?.Title || "Client", latest.current.When, t.name);
    await persist({ Folder: folder });
    return folder;
  };

  const context = () =>
    client
      ? aiContext({
          client, jobs, job: jobs.find((j) => j.Key === m.JobKey), today, kind: "email", salutation: salutationFor(client), prefs,
          stageName: (j: Job) => stageLabel(j, idx.stagesByService.get(j.ServiceKey || "") || []),
          serviceName: (k?: string) => idx.serviceName.get(k || "") || "",
          payments: paymentsForAi(data.taxPayments as TaxPayment[], client.Key, today),
        })
      : {};

  recReq.current = () => ({
    title: t.name, when: latest.current.When, kind: KIND_NAMES[latest.current.Kind], attendees: latest.current.Attendees,
    agenda: latest.current.agenda.map((a) => a.item).filter((x) => x.trim()), context: context(), style: prefs.style || undefined, model: prefs.model || undefined,
  });
  const dictate = (i: number) => {
    if (rec.live) return;
    dictating.current = i;
    void voice.start({ id: Date.now(), mode: "dictate", kind: "email", draftKey: `${m.Key}#${i}`, clientKey: m.ClientKey, bodyAtStart: m.agenda[i]?.notes || "", start: 0, end: 0 });
  };

  const tidy = async (notes: MeetingNote[] = attached) => {
    setBusy("tidy");
    setError(undefined);
    try {
      const x = latest.current;
      const text = notesText({ typed: x.Notes, notes });
      const r: MeetingTidy = await ai.tidyMeeting({
        meeting: { title: t.name, when: x.When, kind: KIND_NAMES[x.Kind], attendees: x.Attendees, agenda: x.agenda, notes: text },
        context: context(), style: prefs.style || undefined, model: prefs.model || undefined,
      });
      setUndo({ Summary: x.Summary, decisions: x.decisions, actions: x.actions, insights: x.insights, AiFrom: x.AiFrom, AiAt: x.AiAt });
      // keep actions already in the plan
      const kept = x.actions.filter((a) => a.taskKey);
      set({
        Summary: r.summary, decisions: r.decisions, Status: "done", insights: r.insights || emptyInsights(), AiFrom: notesSig(x, notes), AiAt: new Date().toISOString(),
        actions: [...kept, ...r.actions.filter((a) => !kept.some((k) => k.text === a.text)).map((a) => ({ text: a.text, who: a.who === "me" ? "Me" : a.who === "client" ? "Client" : a.who, due: a.due }))],
      });
    } catch (e) {
      setError(e instanceof AiError ? e.message : "The AI couldn't tidy the notes. Try again.");
    } finally {
      setBusy("");
    }
  };

  /** Ask the AI to write out a note's photos or PDF pages. The original file is untouched; the text is marked "Read by AI". */
  const readNote = async (n: MeetingNote, quiet = false): Promise<MeetingNote | null> => {
    const row = data.meetingNotes.find((r) => r.Key === n.Key);
    if (!row) return null;
    if (!quiet) { setBusy("read"); setError(undefined); }
    try {
      const pages = await notePages(store, n);
      const r = await ai.readNote({ images: pages, model: prefs.model || undefined });
      const text = n.Text && n.TextFrom !== "ai" ? `${n.Text}\n\n${n.Source === "onenote" ? "Handwriting and pictures (read by AI):\n" : ""}${r.text}` : r.text;
      await update("MeetingNotes", row, { Text: text, TextFrom: "ai", Version: n.Version + 1, Updated: new Date().toISOString() });
      return { ...n, Text: text, TextFrom: "ai" };
    } catch (e) {
      setError(e instanceof AiError || e instanceof Error ? e.message : "The AI couldn't read that note.");
      return null;
    } finally { if (!quiet) setBusy(""); }
  };
  const autoOn = readSetting<boolean>(data.settings, AUTO_AI) !== false;
  auto.current = async () => {
    if (!autoOn || busy || !client || !saved) return;
    const tried = triedSet();
    // Photos and PDFs with no text yet; and OneNote pages with handwriting or pictures, each time the page changes (its typed text is kept, and what the AI reads is added).
    const tryKey = (n: MeetingNote) => (n.Source === "onenote" ? `${n.Key}:${n.Version}` : n.Key);
    const unread = attached.filter((n) => hasPages(n) && (n.Source === "onenote" ? n.TextFrom === "onenote" : !n.Text.trim()) && !tried.has(tryKey(n)));
    if (!unread.length && (latest.current.AiAt || !hasNotes || latest.current.Summary.trim() || tried.has(`tidy:${m.Key}`))) return;
    setBusy("auto");
    try {
      let notes = attached;
      for (const n of unread) {
        tried.add(tryKey(n)); saveTried(tried);
        const done = await readNote(n, true);
        if (done) notes = notes.map((x) => (x.Key === done.Key ? done : x));
      }
      const x = latest.current;
      const anyText = !!x.Notes.trim() || x.agenda.some((a) => a.notes.trim()) || notes.some((n) => n.Text.trim());
      if (!x.AiAt && !x.Summary.trim() && anyText && !tried.has(`tidy:${m.Key}`)) {
        tried.add(`tidy:${m.Key}`); saveTried(tried);
        setBusy("");
        await tidy(notes);
      }
    } finally { setBusy((b) => (b === "auto" ? "" : b)); }
  };
  const changedSinceAi = !!m.AiAt && m.AiFrom !== notesSig(m, attached);

  // Turn agreed actions into real tasks. Every action is listed for review first; the person ticks which ones to create. Creating twice can't make two (capture key).
  const loose = m.actions.map((a, i) => ({ a, i })).filter(({ a }) => a.text.trim() && !a.taskKey);
  /** Make tasks from the chosen actions; returns the actions with their task links. Creating twice can't make two. */
  const makeTasks = async (list: Action[], picks: number[], when: string) => {
    const next = [...list]; let made = 0; const skipped: string[] = [];
    for (const i of picks) {
      const a = list[i]; if (!a || a.taskKey) continue; const key = newKey("T");
      const existing = (data.tasks as Row[]).find((r) => String(r.CaptureKey || "").startsWith(`mtg:${m.Key}:${i}:`) && r.CaptureKey === (meetingActionTask(a, { key: m.Key, clientKey: m.ClientKey, title: t.name }, i, { user: user || "", now: "", taskKey: key }) as Row).CaptureKey);
      if (existing) { next[i] = { ...a, taskKey: String(existing.Key) }; continue; }
      const row = meetingActionTask(a, { key: m.Key, clientKey: m.ClientKey, title: `${t.name} on ${fmtDate(when.slice(0, 10))}` }, i, { user: user || "", now: new Date().toISOString(), taskKey: key });
      if ("error" in row) { skipped.push(String(row.error)); continue; }
      await create("Tasks", row); next[i] = { ...a, taskKey: key }; made++;
    }
    return { next, made, skipped };
  };
  const toPlan = async () => {
    if (!review) return;
    setBusy("plan");
    try {
      const { next, made, skipped } = await makeTasks(m.actions, review, m.When);
      await persist({ actions: next });
      setReview(null);
      setNote(`${made} task${made === 1 ? "" : "s"} created.${skipped.length ? ` Not created: ${skipped[0]}` : ""} Nothing was sent to the client.`);
    } catch {
      setError("Couldn't create the tasks. Try again.");
    } finally {
      setBusy("");
    }
  };
  /** Save the checked notes from a recording into the meeting, and make tasks from the ticked actions. */
  const saveRecap = async (r: MeetingRecap, ticked: number[]) => {
    if (!client) { setError("Choose the client first, then save the notes."); return; }
    setBusy("recap");
    setError(undefined);
    try {
      const x = latest.current;
      const agenda = mergeTopics(x.agenda, r.topics);
      const actions = mergeActions(x.actions, r.actions);
      const wanted = new Set(ticked.map((i) => r.actions[i]?.text.trim().toLowerCase()).filter(Boolean));
      const picks = actions.map((a, i) => ({ a, i })).filter(({ a }) => !a.taskKey && wanted.has(a.text.trim().toLowerCase())).map(({ i }) => i);
      const ins = r.insights || emptyInsights();
      const insights = { ...x.insights };
      for (const [k] of INSIGHT_LABELS) insights[k] = mergeDecisions(x.insights[k], ins[k] || []);
      const patch: Partial<M> = {
        agenda, decisions: mergeDecisions(x.decisions, r.decisions), Summary: x.Summary.trim() ? x.Summary : r.summary, insights, Status: "done",
        AiFrom: notesSig({ agenda, Notes: x.Notes }, attached), AiAt: new Date().toISOString(),
      };
      const { next, made, skipped } = await makeTasks(actions, picks, x.When);
      const kept = recNow();
      await persist({ ...patch, actions: next, ...(kept ? { Recording: JSON.stringify({ ...kept, notes: new Date().toISOString() }) } : {}) });
      rec.close();
      setNote(`Notes saved${made ? ` and ${made} task${made === 1 ? "" : "s"} made` : ""}.${skipped.length ? ` Not made: ${skipped[0]}` : ""}${kept ? ` The recording and its transcript are kept in SharePoint until ${fmtDate(kept.deleteOn)}, then deleted.` : ""} Nothing was sent to the client.`);
    } catch {
      setError("Couldn't save the notes. Try again; they're still here.");
    } finally {
      setBusy("");
    }
  };

  const suggestions = suggestFromNotes(m.Notes || "").filter((s) => !m.actions.some((a) => a.text.trim().toLowerCase() === s.text.toLowerCase()));
  const progress = meetingProgress(m.actions, data.tasks as Row[]);

  const followUpTask = async () => {
    if (!client || !m.FollowUp) return;
    await create("Tasks", { Key: newKey("T"), Title: `Follow up with ${client.Title}`.slice(0, 250), ClientKey: client.Key, Type: "Client work", DueDate: m.FollowUp, Status: "Open", EstimateHours: 0.25, Notes: `After the ${t.name.toLowerCase()} on ${fmtDate(m.When.slice(0, 10))}` });
    setNote("Follow-up added to the plan.");
  };

  const emailSummary = async () => {
    if (!client) return;
    const mail = summaryEmail({
      greeting: emailGreeting(client), title: t.name, when: m.When, summary: m.Summary, decisions: m.decisions, actions: m.actions,
      sender: (prefs.signName || "").split(" ")[0] || "[your name]",
    });
    await persist().catch(() => undefined);
    go(`/comms/new?kind=email&client=${encodeURIComponent(client.Key)}&subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.body)}&brief=${encodeURIComponent(`Summary of our ${t.name.toLowerCase()}`)}`);
  };

  const del = async () => {
    if (!window.confirm("Delete this meeting and its notes? Tasks already added to the plan stay.")) return;
    const row = data.meetings.find((r) => r.Key === m.Key);
    if (row) await remove("Meetings", row);
    go(client ? `/clients/${encodeURIComponent(client.Key)}/activity` : "/comms/meetings");
  };

  return (
    <div className="page meeting-page mt2">
      <div className="mt-crumb">
        <a href={client ? href("clients", client.Key, "activity") : "#/comms/all"}>← {client ? `${client.Title}: meetings and calls` : "Comms"}</a>
        <span className={`mt-saved${dirty ? "" : saved ? " ok" : ""}`} role="status">{dirty ? "Not saved yet" : saved ? "Saved" : ""}</span>
      </div>
      <div className="mt-title">
        <span className={`ch-ic k-${m.Kind === "call" ? "call" : "meeting"}`} aria-hidden="true"><Icon name={m.Kind === "call" ? "phone" : "calendar"} size={20} /></span>
        <h1>{t.name}{client ? `: ${client.Title}` : ""}</h1>
      </div>

      <section className="mt-props" aria-label="Details">
        <div className="mt-prop">
          <span className="mt-k"><Icon name="user" size={15} />Client</span>
          {saved && client ? <a className="mt-v" href={href("clients", client.Key)}>{client.Title}</a> : (
            <div className="mt-v"><WhoSearch value={m.ClientKey ? `c:${m.ClientKey}` : ""} categories={false} label="Client" onChange={(v) => set({ ClientKey: v.startsWith("c:") ? v.slice(2) : "", JobKey: "" })} /></div>
          )}
        </div>
        <label className="mt-prop">
          <span className="mt-k"><Icon name="check" size={15} />Status</span>
          <select className="input mt-v" aria-label="Status" value={m.Status} onChange={(e) => set({ Status: e.target.value as M["Status"] })}>
            <option value="planned">Planned</option><option value="done">Done</option>
          </select>
        </label>
        <label className="mt-prop">
          <span className="mt-k"><Icon name="calendar" size={15} />When</span>
          <input className="input mt-v" type="datetime-local" aria-label="When" value={m.When} onChange={(e) => set({ When: e.target.value })} />
        </label>
        <label className="mt-prop">
          <span className="mt-k"><Icon name="clock" size={15} />Length</span>
          <span className="mt-v mt-len"><input className="input" type="number" min="5" step="5" aria-label="Length (minutes)" value={m.Minutes} onChange={(e) => set({ Minutes: Number(e.target.value) || 0 })} /> min</span>
        </label>
        <label className="mt-prop">
          <span className="mt-k"><Icon name={m.Kind === "call" ? "phone" : "groups"} size={15} />How</span>
          <select className="input mt-v" aria-label="How" value={m.Kind} onChange={(e) => set({ Kind: e.target.value as MeetingKind })}>
            {(Object.keys(KIND_NAMES) as MeetingKind[]).map((k) => <option key={k} value={k}>{KIND_NAMES[k]}</option>)}
          </select>
        </label>
        <label className="mt-prop">
          <span className="mt-k"><Icon name={m.Kind === "meeting" ? "building" : "link"} size={15} />{m.Kind === "meeting" ? "Where" : m.Kind === "video" ? "Link" : "Number"}</span>
          <input className="input mt-v" aria-label={m.Kind === "meeting" ? "Where" : m.Kind === "video" ? "Link" : "Number"} placeholder="Add" value={m.Location} onChange={(e) => set({ Location: e.target.value })} />
        </label>
        <label className="mt-prop">
          <span className="mt-k"><Icon name="briefcase" size={15} />Job</span>
          <select className="input mt-v" aria-label="About a job (optional)" value={m.JobKey} onChange={(e) => set({ JobKey: e.target.value })} disabled={!client}>
            <option value="">Not about one job</option>
            {jobs.map((j) => <option key={j.Key} value={j.Key}>{idx.serviceName.get(j.ServiceKey || "") || j.Title}{j.PeriodEnd ? ` · to ${fmtDate(j.PeriodEnd)}` : ""}</option>)}
          </select>
        </label>
        <label className="mt-prop">
          <span className="mt-k"><Icon name="groups" size={15} />Who's there</span>
          <input className="input mt-v" aria-label="Who's there" placeholder={client ? `e.g. ${[client.ContactPreferred || client.ContactFirst, client.ContactLast].filter(Boolean).join(" ") || "the client"}, you` : "Add"} value={m.Attendees} onChange={(e) => set({ Attendees: e.target.value })} />
        </label>
      </section>
      {!client && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Choose the client, and the meeting saves itself.</p>}

      <RecorderBar rec={rec} onThrowAway={() => void discardAll()} kindName={m.Kind === "call" ? "call" : "meeting"} blocked={voice.busy ? "Finish dictating first" : undefined} />
      {rec.saveError && <p className="warn-text" role="alert" style={{ margin: 0 }}>{rec.saveError}</p>}
      {savedRec && !rec.live && rec.phase.s !== "review" && (
        <SavedRecording r={savedRec} busy={rec.phase.s !== "idle" && rec.phase.s !== "error"} canNotes
          load={(name) => store.graph.download(fileOf(name, savedRec))} onNotes={remakeFromSaved} onDelete={() => void deleteSaved()} />
      )}
      {rec.phase.s === "review" && <RecapReview recap={rec.phase.recap} busy={busy === "recap"} onSave={(r, ticked) => void saveRecap(r, ticked)} onDiscard={rec.close} />}

      <section className="card pad stack" aria-labelledby="ag-h">
        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
          <h2 id="ag-h" className="composer-h">Agenda and notes</h2>
          <span className="muted" style={{ fontSize: 13 }}>Type or dictate notes under each item. Start a line with "Action:" or "Agreed:" to make tidying up easier.</span>
        </div>
        <ol className="agenda">
          {m.agenda.map((a, i) => (
            <li key={i}>
              <div className="agenda-head">
                <span className="agenda-no" aria-hidden="true">{i + 1}</span>
                <input className="input agenda-item" value={a.item} aria-label={`Agenda item ${i + 1}`} onChange={(e) => setItem(i, { item: e.target.value })} />
                <button type="button" className={`iconbtn small mt-mic${voice.busy && dictating.current === i ? " on" : ""}`} aria-label={voice.phase.s === "recording" && dictating.current === i ? "Stop dictating" : `Dictate notes for ${a.item || `item ${i + 1}`}`}
                  title={rec.live ? "Not while the meeting is being recorded" : "Speak and it's typed in under this item"} disabled={rec.live || (voice.busy && dictating.current !== i)}
                  onClick={() => (voice.phase.s === "recording" && dictating.current === i ? voice.stop() : dictate(i))}><MicIcon size={14} /></button>
                <button type="button" className="iconbtn small" aria-label={`Remove ${a.item || "item"}`} onClick={() => set({ agenda: m.agenda.filter((_, j) => j !== i) })}><Icon name="close" size={14} /></button>
              </div>
              <GrowText className="input agenda-notes" value={a.notes} placeholder="Notes" label={`Notes for ${a.item}`} onChange={(v) => setItem(i, { notes: v })} />
              {voice.phase.s !== "idle" && dictating.current === i && <VoiceStatus voice={voice} />}
            </li>
          ))}
        </ol>
        <div><button type="button" className="btn small" onClick={() => set({ agenda: [...m.agenda, { item: "", notes: "" }] })}><Icon name="plus" size={14} />Add agenda item</button></div>
        <label>
          Anything else
          <GrowText className="input" value={m.Notes} placeholder="Other notes" label="Other notes" onChange={(v) => set({ Notes: v })} />
        </label>
      </section>

      {client && <MeetingNotesCard meetingKey={m.Key} clientKey={m.ClientKey} ensureFolder={ensureFolder} onRead={(n) => void readNote(n)} clientName={client.Title} meeting={{ Key: m.Key, ClientKey: m.ClientKey, When: m.When, Kind: m.Kind, Template: m.Template, Location: m.Location, Attendees: m.Attendees, agenda: m.agenda.map((a) => a.item) }} />}

      <section className="card pad stack after-card" aria-labelledby="af-h">
        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
          <h2 id="af-h" className="composer-h">After the {m.Kind === "call" ? "call" : "meeting"}</h2>
          <div className="row-wrap">
            {undo && <button type="button" className="btn small" onClick={() => { set(undo); setUndo(null); }}>Undo AI tidy-up</button>}
            <button type="button" className="btn" disabled={!hasNotes || busy !== ""} onClick={() => void tidy()}><Icon name="spark" />{busy === "tidy" ? "Tidying up…" : m.AiAt ? "Tidy up again" : "Tidy up with AI"}</button>
          </div>
        </div>
        <label className="row-wrap muted" style={{ gap: 6, fontSize: 13 }}>
          <input type="checkbox" checked={autoOn} onChange={(e) => void saveSetting(AUTO_AI, e.target.checked)} />
          Let the AI read new photos and handwriting, and tidy up, on its own (for every meeting). Tasks are still only made when you say.
        </label>
        {(busy === "auto" || busy === "read") && <p className="muted" role="status" style={{ margin: 0 }}>{busy === "read" ? "The AI is reading the note…" : "The AI is reading the new notes…"}</p>}
        {changedSinceAi && busy === "" && (
          <div className="alert" role="status">The notes have changed since the AI tidied up. <button type="button" className="linkbtn" onClick={() => void tidy()}>Tidy up again</button> (your current summary can be brought back with Undo).</div>
        )}
        {m.AiAt && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Tidied up by AI on {fmtDate(m.AiAt.slice(0, 10))}. Check it before you send anything or make tasks.</p>}
        <label>
          Summary
          <GrowText className="input" value={m.Summary} placeholder="What was discussed, in a few sentences. Tidy up with AI writes this from your notes." label="Summary" onChange={(v) => set({ Summary: v })} />
        </label>

        <div className="stack" style={{ gap: 6 }}>
          <span className="field-label">What was agreed</span>
          {m.decisions.map((d, i) => (
            <div key={i} className="row-wrap" style={{ gap: 6, flexWrap: "nowrap" }}>
              <input className="input" value={d} aria-label={`Decision ${i + 1}`} onChange={(e) => set({ decisions: m.decisions.map((x, j) => (j === i ? e.target.value : x)) })} />
              <button type="button" className="iconbtn small" aria-label="Remove" onClick={() => set({ decisions: m.decisions.filter((_, j) => j !== i) })}><Icon name="close" size={14} /></button>
            </div>
          ))}
          <div><button type="button" className="btn small" onClick={() => set({ decisions: [...m.decisions, ""] })}><Icon name="plus" size={14} />Add</button></div>
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <span className="field-label">Actions</span>
          {m.actions.length > 0 && (
            <div className="actions-table">
              {m.actions.map((a, i) => (
                <div key={i} className="action-row">
                  <input type="checkbox" checked={!!a.done} aria-label={`Done: ${a.text}`} onChange={(e) => setAction(i, { done: e.target.checked })} />
                  <input className="input" value={a.text} aria-label={`Action ${i + 1}`} onChange={(e) => setAction(i, { text: e.target.value })} />
                  <input className="input action-who" list="who-list" value={a.who} aria-label="Who" onChange={(e) => setAction(i, { who: e.target.value })} />
                  <input className="input action-due" type="date" value={a.due} aria-label="Due" onChange={(e) => setAction(i, { due: e.target.value })} />
                  {a.taskKey ? (
                    <button type="button" className="chip blue chip-link" onClick={() => open({ kind: "task", key: a.taskKey })}>In the plan</button>
                  ) : <span />}
                  <button type="button" className="iconbtn small" aria-label="Remove" onClick={() => set({ actions: m.actions.filter((_, j) => j !== i) })}><Icon name="close" size={14} /></button>
                </div>
              ))}
            </div>
          )}
          <datalist id="who-list"><option value="Me" /><option value="Client" /></datalist>
          <div className="row-wrap">
            <button type="button" className="btn small" onClick={() => set({ actions: [...m.actions, { text: "", who: "Me", due: "" }] })}><Icon name="plus" size={14} />Add</button>
            {loose.length > 0 && client && !review && (
              <button type="button" className="btn small primary" disabled={busy !== ""} onClick={() => setReview(loose.map((l) => l.i))}>{`Create tasks from ${loose.length} action${loose.length === 1 ? "" : "s"}…`}</button>
            )}
            {suggestions.length > 0 && <button type="button" className="btn small" onClick={() => set({ actions: [...m.actions, ...suggestions.map((s) => ({ text: s.text, who: s.who || "Me", due: "" }))] })}>{`Add ${suggestions.length} action${suggestions.length === 1 ? "" : "s"} found in the notes`}</button>}
          </div>
          {progress.agreed > 0 && <p className="muted" style={{ margin: 0 }}>{progress.done} of {progress.agreed} actions done{progress.unlinked ? ` · ${progress.unlinked} not yet tasks` : ""}.</p>}
          {review && (
            <div className="card pad stack" role="group" aria-label="Review tasks to create" style={{ gap: 6 }}>
              <strong>Create these tasks?</strong>
              {loose.map(({ a, i }) => <label key={i} className="row-wrap"><input type="checkbox" checked={review.includes(i)} onChange={(e) => setReview(e.target.checked ? [...review, i] : review.filter((x) => x !== i))} /> {a.text} <span className="muted">({a.who || "Me"}{a.due ? `, due ${a.due}` : ""}{/^me$/i.test(a.who) || !a.who ? "" : "; tracked as a client action, not shared"})</span></label>)}
              <div className="row-wrap" style={{ gap: 6 }}><button type="button" className="btn small primary" disabled={busy !== "" || !review.length} onClick={toPlan}>{busy === "plan" ? "Creating…" : "Create"}</button><button type="button" className="btn small" onClick={() => setReview(null)}>Cancel</button></div>
            </div>
          )}
        </div>

        {INSIGHT_LABELS.some(([k]) => m.insights[k].length > 0) && (
          <div className="stack mt-insights" style={{ gap: 10 }} aria-label="What else the AI noticed">
            <span className="field-label">What else the AI noticed <span className="muted" style={{ fontWeight: 400 }}>(suggestions: check them)</span></span>
            {INSIGHT_LABELS.filter(([k]) => m.insights[k].length > 0).map(([k, label]) => (
              <div key={k} className="stack" style={{ gap: 4 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{label}</span>
                {m.insights[k].map((x, i) => (
                  <div key={i} className="row-wrap" style={{ gap: 6, flexWrap: "nowrap" }}>
                    <input className="input" value={x} aria-label={`${label} ${i + 1}`} onChange={(e) => set({ insights: { ...m.insights, [k]: m.insights[k].map((y, j) => (j === i ? e.target.value : y)) } })} />
                    <button type="button" className="iconbtn small" aria-label="Remove" onClick={() => set({ insights: { ...m.insights, [k]: m.insights[k].filter((_, j) => j !== i) } })}><Icon name="close" size={14} /></button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        <div className="row-wrap" style={{ alignItems: "flex-end" }}>
          <label style={{ maxWidth: 220 }}>Follow up on<input className="input" type="date" value={m.FollowUp} onChange={(e) => set({ FollowUp: e.target.value })} /></label>
          {m.FollowUp && client && <button type="button" className="btn small" onClick={followUpTask}>Add follow-up to the plan</button>}
        </div>
      </section>

      {error && <p className="error-text" role="alert" style={{ margin: 0 }}>{error}</p>}
      {note && <div className="alert green-alert" role="status">{note}</div>}

      <div className="composer-actions">
        <button type="button" className="linkbtn danger-link" onClick={del}>Delete</button>
        <div className="row-wrap">
          {dirty && <button type="button" className="btn" disabled={!client} onClick={() => persist().catch(() => setError("Couldn't save."))}>Save</button>}
          <button type="button" className="btn primary" disabled={!client || (!m.Summary.trim() && !m.decisions.length && !m.actions.length)} onClick={emailSummary}>
            <Icon name="mail" />Email the summary to the client
          </button>
        </div>
      </div>
    </div>
  );
}

function GrowText({ value, onChange, className, placeholder, label }: { value: string; onChange: (v: string) => void; className?: string; placeholder?: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(64, el.scrollHeight + 2)}px`;
  }, [value]);
  return <textarea ref={ref} className={className} value={value} placeholder={placeholder} aria-label={label} rows={2} onChange={(e) => onChange(e.target.value)} />;
}
