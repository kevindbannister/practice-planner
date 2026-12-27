// Loads the planner's lists once, keeps them in memory, and saves edits straight
// back to SharePoint. Components read from here with useData().
import { tooLong } from "../lib/textLimit";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Client, Job, Task, isOpen, readableService, setTightDays, todayIso } from "../lib/domain";
import { SNOOZE_SETTING, isSnoozed } from "../lib/snooze";
import { PlannerSettings, newKey, readSettings } from "../lib/planning";
import { changeEvents, createdEvent } from "../lib/timeline";
import { readConfig, Answer, Template } from "../lib/checklist";
import { planChecklist, practiceId, templateFromRow } from "../lib/checklistRows";
import { LISTS, ListKey, Row } from "../lib/schema";
import { Denied, checkWrite, teamFrom, approvalOn } from "../lib/permissions";
import { SharePointStore, friendlyError } from "../lib/sharepoint";
import { mapPool } from "../lib/pool";
import { Snapshot, Source as CoSecSource, detectClientChange } from "../lib/cosec";
import { Written } from "../lib/sales";
import { AUTOMATIONS_KEY, TaskChange, planAutomations, readRules } from "../lib/automations";
import { taskEventRow } from "../lib/work/clientActions";

export type Data = {
  clients: Client[];
  contacts: Row[];
  groups: Row[];
  members: Row[];
  services: Row[];
  stageTemplates: Row[];
  clientServices: Row[];
  clientStages: Row[];
  jobs: Job[];
  history: Row[];
  tasks: Task[];
  settings: Row[];
  chFlags: Row[];
  comms: Row[];
  taxPayments: Row[];
  meetings: Row[];
  meetingNotes: Row[];
  papers: Row[];
  paperLines: Row[];
  projects: Row[];
  docTemplates: Row[];
  docVersions: Row[];
  documents: Row[];
  activities: Row[];
  checklistTemplates: Row[];
  checklistVersions: Row[];
  checklists: Row[];
  checklistItems: Row[];
  checklistNotes: Row[];
  checklistLog: Row[];
  leads: Row[];
  opportunities: Row[];
  salesLog: Row[];
  proposals: Row[];
  proposalVersions: Row[];
  engagements: Row[];
  onboardings: Row[];
  feeHistory: Row[];
  feeCharges: Row[];
  clientCosts: Row[];
  actions: Row[];
  cosecEvents: Row[];
  cosecTx: Row[];
  cosecOfficers: Row[];
  cosecPscs: Row[];
  cosecShares: Row[];
  cosecShareClasses: Row[];
  clearances: Row[];
  registrations: Row[];
  amlAssessments: Row[];
  amlRecords: Row[];
  authorisations: Row[];
  hmrcAuths: Row[];
  cosecProfiles: Row[];
  cosecLedger: Row[];
  cosecImports: Row[];
  cosecCertificates: Row[];
  cosecDividends: Row[];
  cosecAccounts: Row[];
  hmrcEvents: Row[];
  formTemplates: Row[];
  formRequests: Row[];
  advisoryPlans: Row[];
  jobTime: Row[];
  planSessions: Row[];
  planEvents: Row[];
  timeEvents: Row[];
  dependencies: Row[]; dependencyEvents: Row[]; taskEvents: Row[]; comments: Row[]; depTemplates: Row[]; templateDecisions: Row[];
  customValues: Row[];
  billingLinks: Row[];
  billingChases: Row[];
  complianceLog: Row[];
  obligations: Row[];
  taxPlans: Row[];
  payrollSchemes: Row[];
  payrollPeople: Row[];
  payYears: Row[];
  payRuns: Row[];
  rtiSubmissions: Row[];
  hmrcFilings: Row[];
  hmrcFilingLog: Row[];
};

type Status = "connecting" | "needs-setup" | "loading" | "ready" | "error";
type SaveState = { state: "idle" | "saving" | "saved" | "error"; at?: Date; error?: string };

type Ctx = {
  status: Status;
  /** Finished jobs and the audit logs (sales, checklist, compliance, HMRC filing) load after the first screen is up; false until they have. */
  logsLoaded: boolean;
  error?: string;
  data: Data;
  settings: PlannerSettings;
  store: SharePointStore;
  user?: string;
  save: SaveState;
  reload: () => Promise<void>;
  /** Re-read one list quietly (no loading screen), for changes made outside the app, such as by the client portal. */
  refreshList: (list: ListKey) => Promise<void>;
  /** `meta.source` says where a change to a client came from (default: the main client record), so Co Sec knows whether it needs a filing. */
  update: (list: ListKey, row: Row, patch: Row, meta?: { source?: CoSecSource; auto?: boolean }) => Promise<void>;
  updateMany: (list: ListKey, changes: { row: Row; patch: Row }[]) => Promise<void>;
  create: (list: ListKey, row: Row, meta?: { auto?: boolean }) => Promise<Row>;
  /** Gives a job its checklist (from a template, or the default one). Nothing happens if it already has one. */
  attachChecklist: (job: Row, template?: Template, answers?: Record<string, Answer>) => Promise<{ templateName: string; version: number; questions: string[] } | null>;
  /** Add many rows at once (in batches), then read the list again. */
  createMany: (list: ListKey, rows: Row[]) => Promise<void>;
  /** Delete many rows at once (in batches). */
  removeMany: (list: ListKey, rows: Row[]) => Promise<void>;
  remove: (list: ListKey, row: Row) => Promise<void>;
  saveSetting: (key: string, value: unknown) => Promise<void>;
};

const EMPTY: Data = {
  clients: [], contacts: [], groups: [], members: [], services: [], stageTemplates: [],
  clientServices: [], clientStages: [], jobs: [], history: [], tasks: [], settings: [], chFlags: [], comms: [], taxPayments: [], meetings: [], meetingNotes: [], papers: [], paperLines: [], projects: [], docTemplates: [], docVersions: [], documents: [], activities: [],
  planSessions: [], planEvents: [], timeEvents: [], dependencies: [], dependencyEvents: [], taskEvents: [], comments: [], depTemplates: [], templateDecisions: [], checklistTemplates: [], checklistVersions: [], checklists: [], checklistItems: [], checklistNotes: [], checklistLog: [], leads: [], opportunities: [], salesLog: [], proposals: [], proposalVersions: [], engagements: [], onboardings: [], feeHistory: [], feeCharges: [], clientCosts: [], actions: [], cosecEvents: [], cosecTx: [], cosecOfficers: [], cosecPscs: [], cosecShares: [], cosecShareClasses: [], clearances: [], registrations: [], amlAssessments: [], amlRecords: [], authorisations: [], hmrcAuths: [], cosecProfiles: [], cosecLedger: [], cosecImports: [], cosecCertificates: [], cosecDividends: [], cosecAccounts: [], hmrcEvents: [], formTemplates: [], formRequests: [], advisoryPlans: [], jobTime: [], customValues: [], billingLinks: [], billingChases: [], complianceLog: [], obligations: [], taxPlans: [], payrollSchemes: [], payrollPeople: [], payYears: [], payRuns: [], rtiSubmissions: [], hmrcFilings: [], hmrcFilingLog: [],
};

export const DataContext = createContext<Ctx | null>(null); // exported so a screen can be rendered with made-up data in a test

const schemaSignature = () => {
  const text = LISTS.map((l) => `${l.key}:${l.columns.map((c) => c.name).join(",")}`).join("|");
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return `${LISTS.length}:${h}`;
};

/** How many lists are read from SharePoint at the same time when the planner opens. */
const READ_AT_ONCE = 6;
/** Lists that carry PracticeId: every new row gets the practice's id. */
const PID_LISTS = new Set<string>(LISTS.filter((l) => l.columns.some((c) => c.name === "PracticeId")).map((l) => l.key));
function stampPractice(list: ListKey, row: Row, settings: Row[]): Row {
  return PID_LISTS.has(list) && !row.PracticeId && list !== "Settings" ? { ...row, PracticeId: practiceId(settings) } : row;
}
/** One-off: rows saved before a list had PracticeId get the practice's id, in the background, in batches. */
async function tagPractice(store: SharePointStore, lists: [ListKey, Row[]][], settings: Row[]): Promise<void> {
  const FLAG = "migrated.practiceId-v1";
  if (settings.some((s) => s.Key === FLAG)) return;
  const pid = practiceId(settings);
  for (const [list, rows] of lists) {
    if (!PID_LISTS.has(list) || list === "Settings" || !store.hasList(list)) continue;
    const todo = rows.filter((r) => !r.PracticeId && r._id).map((r) => ({ itemId: String(r._id), patch: { PracticeId: pid } as Row }));
    for (let i = 0; i < todo.length; i += 200) await store.updateMany(list, todo.slice(i, i + 200));
  }
  await store.create("Settings", { Key: FLAG, Title: FLAG, Value: "true" });
}
/** Lists read after the first screen is shown (see reload). */
const LATER = new Set<string>(["planEvents", "timeEvents", "dependencyEvents", "taskEvents", "history", "salesLog", "checklistLog", "complianceLog", "hmrcFilingLog"]);

export const SOURCE: [keyof Data, ListKey][] = [
  ["clients", "Clients"], ["contacts", "Contacts"], ["groups", "Groups"], ["members", "GroupMembers"],
  ["services", "Services"], ["stageTemplates", "StageTemplates"], ["clientServices", "ClientServices"],
  ["clientStages", "ClientServiceStages"], ["jobs", "Jobs"], ["history", "JobHistory"], ["tasks", "Tasks"],
  ["settings", "Settings"], ["chFlags", "CHFlags"], ["comms", "Communications"], ["taxPayments", "TaxPayments"], ["meetings", "Meetings"], ["meetingNotes", "MeetingNotes"], ["papers", "WorkingPapers"], ["paperLines", "PaperLines"], ["projects", "Projects"],
  ["docTemplates", "DocTemplates"], ["docVersions", "DocVersions"], ["documents", "Documents"], ["activities", "Activities"],
  ["checklistTemplates", "ChecklistTemplates"], ["checklistVersions", "ChecklistVersions"], ["checklists", "Checklists"], ["checklistItems", "ChecklistItems"], ["checklistNotes", "ChecklistNotes"], ["checklistLog", "ChecklistLog"], ["leads", "Leads"], ["opportunities", "Opportunities"], ["salesLog", "SalesLog"], ["proposals", "Proposals"], ["proposalVersions", "ProposalVersions"], ["engagements", "Engagements"], ["onboardings", "Onboardings"], ["feeHistory", "FeeHistory"], ["feeCharges", "FeeCharges"], ["clientCosts", "ClientCosts"], ["actions", "Actions"], ["cosecEvents", "CoSecEvents"], ["cosecTx", "CoSecTransactions"], ["cosecOfficers", "CoSecOfficers"], ["cosecPscs", "CoSecPscs"], ["cosecShares", "CoSecShares"], ["cosecShareClasses", "CoSecShareClasses"], ["clearances", "Clearances"], ["registrations", "Registrations"], ["amlAssessments", "AmlAssessments"], ["amlRecords", "AmlRecords"], ["authorisations", "Authorisations"], ["hmrcAuths", "HmrcAuthorisations"], ["cosecProfiles", "CoSecProfiles"], ["cosecLedger", "CoSecLedger"], ["cosecImports", "CoSecImports"], ["cosecCertificates", "CoSecCertificates"], ["cosecDividends", "CoSecDividends"], ["cosecAccounts", "CoSecAccounts"], ["hmrcEvents", "HmrcAuthEvents"], ["formTemplates", "FormTemplates"], ["formRequests", "FormRequests"], ["advisoryPlans", "AdvisoryPlans"], ["jobTime", "JobTime"], ["planSessions", "PlanSessions"], ["planEvents", "PlanEvents"], ["timeEvents", "TimeEvents"], ["dependencies", "Dependencies"], ["dependencyEvents", "DependencyEvents"], ["taskEvents", "TaskEvents"], ["comments", "Comments"], ["depTemplates", "DependencyTemplates"], ["templateDecisions", "TemplateDecisions"], ["customValues", "CustomValues"], ["billingLinks", "BillingLinks"], ["billingChases", "BillingChases"], ["complianceLog", "ComplianceLog"], ["obligations", "Obligations"], ["taxPlans", "TaxPlans"], ["payrollSchemes", "PayrollSchemes"], ["payrollPeople", "PayrollPeople"], ["payYears", "PayYears"], ["payRuns", "PayRuns"], ["rtiSubmissions", "RtiSubmissions"], ["hmrcFilings", "HmrcFilings"], ["hmrcFilingLog", "HmrcFilingLog"],
];
const keyFor = (list: ListKey) => SOURCE.find(([, l]) => l === list)![0];

export function DataProvider({ store, user, children }: { store: SharePointStore; user?: string; children: ReactNode }) {
  const [status, setStatus] = useState<Status>("connecting");
  const [logsLoaded, setLogsLoaded] = useState(false);
  const settingsRef = useRef<Row[]>([]);
  const [error, setError] = useState<string>();
  const [data, setData] = useState<Data>(EMPTY);
  const [save, setSave] = useState<SaveState>({ state: "idle" });

  const refreshList = useCallback(
    async (list: ListKey) => {
      const slot = SOURCE.find(([, l]) => l === list)?.[0];
      if (!slot) return;
      const rows = await store.readAll(list);
      if (slot === "clients") rows.sort((a, b) => String(a.Title || "").localeCompare(String(b.Title || "")));
      setData((d) => ({ ...d, [slot]: rows }));
    },
    [store],
  );

  const reload = useCallback(async () => {
    try {
      setStatus("connecting");
      await store.connect();
      // New versions of the app may add lists or columns; add them quietly (no data changes).
      // Checking every list's columns costs one request per list, so once a browser has checked this version of the lists
      // (and every list exists) the check is skipped on later starts. A column SharePoint stores under another name
      // (e.g. "Order") shows as missing every time, and trying to add it again on every start is slow, so that runs once too.
      const sig = schemaSignature();
      const tried = (() => { try { return localStorage.getItem("pp.schema.tried") === sig; } catch { return false; } })();
      const everyListExists = LISTS.every((l) => store.hasList(l.key));
      if (!store.hasList("Clients")) {
        setStatus("needs-setup");
        return;
      }
      if (!(tried && everyListExists)) {
        const schema = await store.checkSchema();
        if (schema.some((s) => !s.exists) || (!tried && schema.some((s) => s.missingColumns.length))) {
          try {
            await store.ensureSchema();
            try { localStorage.setItem("pp.schema.tried", sig); } catch { /* fine */ }
          } catch (e) {
            // A list the app couldn't add must not stop everything else loading; its page will say so when used.
            console.warn("Couldn't add a list or column", e);
          }
        } else {
          try { localStorage.setItem("pp.schema.tried", sig); } catch { /* fine */ }
        }
      }
      setStatus("loading");
      // A few lists at a time, the ones the first screen needs first: asking SharePoint for all of them at once gets
      // "slow down" replies, and each retry waits longer than the time it would have saved.
      const now = SOURCE.filter(([k]) => !LATER.has(k)), later = SOURCE.filter(([k]) => LATER.has(k));
      setLogsLoaded(false);
      const loaded = await mapPool(now, READ_AT_ONCE, ([, list]) => (store.hasList(list) ? store.readAll(list) : Promise.resolve([] as Row[])));
      const next = { ...EMPTY };
      now.forEach(([k], i) => ((next as any)[k] = loaded[i]));
      next.clients.sort((a, b) => String(a.Title || "").localeCompare(String(b.Title || "")));
      await migrate(store, next);
      setTightDays(readSettings(next.settings).tightDays);
      setData(next);
      setStatus(next.clients.length ? "ready" : "needs-setup");
      // Finished jobs and the logs only grow and only feed history and audit screens, so they load once the first screen is up.
      void mapPool(later, READ_AT_ONCE, ([, list]) => (store.hasList(list) ? store.readAll(list) : Promise.resolve([] as Row[])))
        .then((rows) => { void tagPractice(store, [...now.map(([k, l], i) => [l, loaded[i]] as [ListKey, Row[]]), ...later.map(([k, l], i) => [l, rows[i]] as [ListKey, Row[]])], next.settings).catch((e) => console.warn("Couldn't tag rows with the practice", e)); setData((d) => { const n = { ...d }; later.forEach(([k], i) => ((n as any)[k] = [...rows[i], ...((d as any)[k] as Row[]).filter((r) => !rows[i].some((x) => x._id === r._id))])); return n; }); setLogsLoaded(true); })
        .catch(() => setLogsLoaded(true));
    } catch (e) {
      setError(friendlyError(e));
      setStatus("error");
    }
  }, [store]);

  useEffect(() => {
    reload();
  }, [reload]);

  const track = useCallback(async <T,>(work: () => Promise<T>): Promise<T> => {
    setSave({ state: "saving" });
    try {
      const out = await work();
      setSave({ state: "saved", at: new Date() });
      return out;
    } catch (e) {
      setSave({ state: "error", error: friendlyError(e) });
      throw e;
    }
  }, []);

  // Meaningful changes (a job's status, stage, planned date or deadline; a job or task created by hand) leave a
  // line on the client timeline. The line is saved quietly: if it can't be, the change itself still stands.
  const dataRef = useRef(data);
  dataRef.current = data;
  const coSecHook = useRef<((row: Row, patch: Row, source: CoSecSource) => void) | null>(null);
  const autoHook = useRef<((change: TaskChange) => void) | null>(null);
  const logged = useRef(new Set<string>());
  const log = useCallback((rows: Row[]) => {
    if (!rows.length || !store.hasList("Activities")) return;
    for (const r of rows) {
      const k = String(r.EventKey);
      if (logged.current.has(k) || dataRef.current.activities.some((a) => a.EventKey === k)) continue;
      logged.current.add(k);
      const full = { ...r, Created: new Date().toISOString() };
      store.create("Activities", full).then((created) => setData((d) => ({ ...d, activities: [...d.activities, { ...full, ...created }] }))).catch(() => logged.current.delete(k));
    }
  }, [store]);
  const building = useRef(new Set<string>());
  const attachChecklist = useCallback(
    async (job: Row, template?: Template, answers?: Record<string, Answer>) => {
      const d = dataRef.current;
      if (!store.hasList("Checklists") || !store.hasList("ChecklistItems")) return null;
      const jobKey = String(job.Key);
      if (building.current.has(jobKey)) return null;
      building.current.add(jobKey);
      try {
        const plan = planChecklist({
          job, client: d.clients.find((c) => c.Key === job.ClientKey), serviceName: String(d.services.find((s) => s.Key === job.ServiceKey)?.Title || ""),
          templates: d.checklistTemplates.map(templateFromRow), paperLines: d.paperLines, checklists: d.checklists, now: new Date().toISOString(), user: user || "", pid: practiceId(d.settings), template, answers,
        });
        if (!plan) return null;
        await store.create("Checklists", plan.checklist);
        const res = await store.createMany("ChecklistItems", plan.items);
        if (res.failed) throw new Error(res.error || "Some checklist items couldn't be saved");
        if (store.hasList("ChecklistLog")) await store.createMany("ChecklistLog", plan.log);
        const [checklists, items, log] = await Promise.all([store.readAll("Checklists"), store.readAll("ChecklistItems"), store.hasList("ChecklistLog") ? store.readAll("ChecklistLog") : Promise.resolve([] as Row[])]);
        setData((x) => ({ ...x, checklists, checklistItems: items, checklistLog: log }));
        return { templateName: plan.template.name, version: plan.template.version, questions: plan.questions };
      } finally {
        building.current.delete(jobKey);
      }
    },
    [store, user],
  );

  // The one place the rules in lib/permissions.ts are enforced: every save goes through here, so no screen can skip them.
  const guard = useCallback((op: "create" | "update" | "remove", list: string, row: Row, patch?: Row) => {
    const d = dataRef.current;
    const msg = checkWrite(op, list, row, patch, { user: user || "", team: teamFrom(d.settings), approvalOn: approvalOn(d.settings) });
    if (msg) throw new Denied(msg);
  }, [user]);

  const update = useCallback(
    async (list: ListKey, row: Row, patch: Row, meta?: { source?: CoSecSource; auto?: boolean }) => {
      guard("update", list, row, patch);
      tooLong(list, patch);
      const key = keyFor(list);
      const apply = (values: Row) =>
        setData((d) => ({
          ...d,
          [key]: (d[key] as Row[]).map((r) => (r._id === row._id ? { ...r, ...normalise(values) } : r)),
        }));
      const before: Row = {};
      for (const k of Object.keys(patch)) before[k] = row[k] ?? "";
      apply(patch); // show the change at once
      try {
        await track(() => store.update(list, row._id!, patch));
        log(changeEvents(list, row, patch, { actor: user || "", now: new Date().toISOString(), newKey }));
      } catch (e) {
        apply(before); // put it back if SharePoint refused
        throw e;
      }
      // company secretarial: does this change to a client affect the statutory record? (Quiet: the edit itself has already been saved.)
      if (list === "Clients") coSecHook.current?.(row, patch, meta?.source || "client");
      // the practice's automations (never for a change an automation made, so one can't set off another)
      if (list === "Tasks" && !meta?.auto) autoHook.current?.({ kind: "updated", before: row, after: { ...row, ...patch } });
    },
    [store, track, log, user, guard],
  );

  const updateMany = useCallback(
    async (list: ListKey, changes: { row: Row; patch: Row }[]) => {
      if (!changes.length) return;
      for (const c of changes) guard("update", list, c.row, c.patch);
      const key = keyFor(list);
      const byId = new Map(changes.map((c) => [c.row._id, c]));
      const apply = (pick: (c: { row: Row; patch: Row }) => Row) =>
        setData((d) => ({ ...d, [key]: (d[key] as Row[]).map((r) => (byId.has(r._id) ? { ...r, ...normalise(pick(byId.get(r._id)!)) } : r)) }));
      apply((c) => c.patch);
      try {
        await track(() => store.updateMany(list, changes.map((c) => ({ itemId: c.row._id!, patch: c.patch }))));
      } catch (e) {
        apply((c) => Object.fromEntries(Object.keys(c.patch).map((k) => [k, c.row[k] ?? ""])));
        throw e;
      }
      if (list === "Tasks") for (const c of changes) autoHook.current?.({ kind: "updated", before: c.row, after: { ...c.row, ...c.patch } });
    },
    [store, track, guard],
  );

  settingsRef.current = data.settings;
  const create = useCallback(
    async (list: ListKey, row: Row, meta?: { auto?: boolean }) => {
      row = stampPractice(list, row, settingsRef.current);
      guard("create", list, row);
      tooLong(list, row);
      const created = await track(() => store.create(list, row));
      const full = { ...row, ...created };
      setData((d) => ({ ...d, [keyFor(list)]: [...(d[keyFor(list)] as Row[]), full] }));
      const made = createdEvent(list, full, { actor: user || "", now: new Date().toISOString(), newKey });
      if (made) log([made]);
      // a new job gets its checklist; if that can't be done the job itself still stands (it can be attached from the job later)
      if (list === "Jobs" && readConfig(dataRef.current.settings).auto) attachChecklist(full).catch((e) => console.warn("Couldn't make the checklist", e));
      if (list === "Tasks" && !meta?.auto) autoHook.current?.({ kind: "created", after: full });
      return full;
    },
    [store, track, log, user, attachChecklist, guard],
  );

  // Automations: worked out by lib/automations (internal steps only), saved as this user, and written to the task's history.
  // A failure leaves the user's own change in place; nothing about the task's contents is logged.
  autoHook.current = (change: TaskChange) => {
    const rules = readRules(readSetting(dataRef.current.settings, AUTOMATIONS_KEY));
    if (!rules.some((r) => r.on)) return;
    const now = new Date().toISOString();
    const res = planAutomations(rules, change, { today: now.slice(0, 10), now, user: user || "", key: newKey });
    if (!res.ran.length) return;
    void (async () => {
      const key = String(change.after.Key || "");
      if (Object.keys(res.patch).length) {
        const cur = (dataRef.current.tasks as Row[]).find((t) => t.Key === key) || change.after;
        await update("Tasks", cur, res.patch, { auto: true });
      }
      for (const t of res.tasks) await create("Tasks", t, { auto: true });
      for (const c of res.comments) await create("Comments", c, { auto: true });
      for (const r of res.ran) await create("TaskEvents", taskEventRow({ key: newKey("E"), taskKey: key, type: "automation", at: now, by: user || "", before: "", after: "", reason: `${r.rule.name}: ${r.did.join("; ")}`.slice(0, 1000) }), { auto: true });
    })().catch(() => console.warn("An automation couldn't finish"));
  };

  const createMany = useCallback(
    async (list: ListKey, rows: Row[]) => {
      if (!rows.length) return;
      rows = rows.map((r) => stampPractice(list, r, settingsRef.current));
      for (const r of rows) guard("create", list, r);
      const res = await track(async () => {
        const r = await store.createMany(list, rows);
        const all = await store.readAll(list);
        setData((d) => ({ ...d, [keyFor(list)]: all }));
        return r;
      });
      if (res.failed) throw new Error(res.error || `${res.failed} couldn't be saved`);
    },
    [store, track, guard],
  );

  const removeMany = useCallback(
    async (list: ListKey, rows: Row[]) => {
      if (!rows.length) return;
      for (const r of rows) guard("remove", list, r);
      const ids = new Set(rows.map((r) => r._id));
      const res = await track(() => store.removeMany(list, [...ids] as string[]));
      setData((d) => ({ ...d, [keyFor(list)]: (d[keyFor(list)] as Row[]).filter((r) => !ids.has(r._id)) }));
      if (res.failed) throw new Error(`${res.failed} couldn't be removed`);
    },
    [store, track, guard],
  );

  const remove = useCallback(
    async (list: ListKey, row: Row) => {
      guard("remove", list, row);
      await track(() => store.remove(list, row._id!));
      setData((d) => ({ ...d, [keyFor(list)]: (d[keyFor(list)] as Row[]).filter((r) => r._id !== row._id) }));
    },
    [store, track, guard],
  );

  // Save what the Co Sec engine decided (new drafts, events, audit and timeline lines). It runs after a client record is saved.
  useEffect(() => {
    coSecHook.current = (row, patch, source) => {
      const d = dataRef.current;
      if (!store.hasList("CoSecTransactions") || !store.hasList("CoSecEvents")) return;
      const snap: Snapshot = { clients: d.clients, officers: d.cosecOfficers, pscs: d.cosecPscs, shares: d.cosecShares, classes: d.cosecShareClasses, txs: d.cosecTx, events: d.cosecEvents };
      const now = new Date().toISOString();
      const w: Written = detectClientChange({ client: row, patch, source, changeId: `${String(row.Key)}:${now}` }, snap, { actor: user || "", now, pid: practiceId(d.settings), newKey });
      void (async () => {
        try {
          for (const c of w.creates || []) await create(c.list, c.row);
          const by = new Map<string, { row: Row; patch: Row }[]>();
          for (const p of w.patches) by.set(p.list, [...(by.get(p.list) || []), { row: p.row, patch: p.patch }]);
          for (const [list, changes] of by) await updateMany(list as ListKey, changes);
          if (store.hasList("SalesLog")) for (const l of w.log) await create("SalesLog", l);
          for (const a of w.activities) await create("Activities", a);
        } catch (e) { console.warn("Co Sec couldn't record a change", e); }
      })();
    };
    return () => { coSecHook.current = null; };
  }, [store, user, create, updateMany]);

  // A setting saved in one tab reaches the others: the saving tab tells them, and a tab that comes back into view reads the settings again.
  const settingsChannel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    let bc: BroadcastChannel | null = null;
    try { bc = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("pp-settings"); } catch { bc = null; }
    settingsChannel.current = bc;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => { clearTimeout(timer); timer = setTimeout(() => { refreshList("Settings").catch(() => undefined); }, 600); };
    if (bc) bc.onmessage = again;
    const seen = () => { if (document.visibilityState === "visible") again(); };
    document.addEventListener("visibilitychange", seen);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", seen); bc?.close(); settingsChannel.current = null; };
  }, [refreshList]);

  const saveSetting = useCallback(
    async (key: string, value: unknown) => {
      const existing = data.settings.find((s) => s.Key === key);
      const v = JSON.stringify(value);
      if (existing) await update("Settings", existing, { Value: v });
      else await create("Settings", { Key: key, Title: key, Value: v });
      try { settingsChannel.current?.postMessage(key); } catch { /* fine */ }
      if (key === "tightDays") setTightDays(value as number);
    },
    [data.settings, update, create],
  );

  const settings = useMemo(() => readSettings(data.settings), [data.settings]);

  const value = useMemo(
    () => ({ status, logsLoaded, error, data, settings, store, user, save, reload, refreshList, update, updateMany, create, createMany, remove, removeMany, saveSetting, attachChecklist }),
    [status, logsLoaded, error, data, settings, store, user, save, reload, refreshList, update, updateMany, create, createMany, remove, removeMany, saveSetting, attachChecklist],
  );
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

/**
 * One-off data fixes, each recorded in Settings so it runs once.
 * estimates-v1: Engager's job budgets were mostly outsourced preparation time. Keep only
 * hours on stages done by the client's partner, so capacity reflects your own time.
 */
async function migrate(store: SharePointStore, d: Data): Promise<void> {
  if (d.settings.some((s) => s.Key === "migrated.estimates-v1")) return;
  const partnerOf = new Map(d.clients.map((c) => [c.Key, c.Partner as string]));
  for (const j of d.jobs) {
    if (!j.EstimateHours || j.Source !== "Engager") continue;
    const own = d.clientStages
      .filter((s) => s.ClientKey === j.ClientKey && s.ServiceKey === j.ServiceKey && s.Who === partnerOf.get(j.ClientKey))
      .reduce((t, s) => t + ((s.BudgetHours as number) || 0), 0);
    if (own !== j.EstimateHours) {
      await store.update("Jobs", j._id!, { EstimateHours: own || ("" as any) });
      j.EstimateHours = own || undefined;
    }
  }
  const row = await store.create("Settings", { Key: "migrated.estimates-v1", Title: "migrated.estimates-v1", Value: "true" });
  d.settings.push(row);
}

function normalise(patch: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(patch)) out[k] = v === "" ? undefined : v;
  return out;
}

export function useData(): Ctx {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be inside DataProvider");
  return ctx;
}

/** Lookups built once per data change. Only open jobs and tasks are indexed by client. */
export function useIndex() {
  const { data } = useData();
  return useMemo(() => {
    const clientByKey = new Map(data.clients.map((c) => [c.Key, c]));
    const groupByKey = new Map(data.groups.map((g) => [g.Key as string, g]));
    const serviceName = new Map(data.services.filter((s) => s.Title).map((s) => [s.Key as string, s.Title as string]));
    // a service used on a job or client but missing from the practice's list still gets a readable name, never its code
    for (const r of [...data.jobs, ...data.clientServices]) { const k = String(r.ServiceKey || ""); if (k && !serviceName.has(k)) serviceName.set(k, readableService(k)); }
    // every open job; openJobs leaves out snoozed ones (when the practice uses snoozing) so they drop out of lists and the plan
    const allOpenJobs = data.jobs.filter(isOpen);
    const snoozeOn = readSetting<boolean>(data.settings, SNOOZE_SETTING) === true, today = todayIso();
    const snoozedJobs = snoozeOn ? allOpenJobs.filter((j) => isSnoozed(j, today)) : [];
    const openJobs = snoozedJobs.length ? allOpenJobs.filter((j) => !isSnoozed(j, today)) : allOpenJobs;
    // tasks with a start date still to come stay out of today's work and the plan (allOpenTasks keeps them, for deadlines and search)
    const allOpenTasks = data.tasks.filter(isOpen);
    const openTasks = allOpenTasks.filter((t) => !(String(t.StartDate || "").slice(0, 10) > today));
    const jobsByClient = new Map<string, Job[]>();
    for (const j of allOpenJobs) {
      if (!jobsByClient.has(j.ClientKey)) jobsByClient.set(j.ClientKey, []);
      jobsByClient.get(j.ClientKey)!.push(j);
    }
    for (const list of jobsByClient.values()) list.sort((a, b) => (a.Deadline || "9999").localeCompare(b.Deadline || "9999"));
    const tasksByClient = new Map<string, Task[]>();
    for (const t of allOpenTasks) {
      if (!t.ClientKey) continue;
      if (!tasksByClient.has(t.ClientKey)) tasksByClient.set(t.ClientKey, []);
      tasksByClient.get(t.ClientKey)!.push(t);
    }
    const groupsByMember = new Map<string, Row[]>();
    const membersByGroup = new Map<string, Row[]>();
    for (const m of data.members) {
      const g = groupByKey.get(m.GroupKey as string);
      if (!g) continue;
      const mk = m.MemberKey as string;
      if (!groupsByMember.has(mk)) groupsByMember.set(mk, []);
      groupsByMember.get(mk)!.push(g);
      if (!membersByGroup.has(g.Key as string)) membersByGroup.set(g.Key as string, []);
      membersByGroup.get(g.Key as string)!.push(m);
    }
    const servicesByClient = new Map<string, Set<string>>();
    for (const s of data.clientServices) {
      const ck = s.ClientKey as string;
      if (!servicesByClient.has(ck)) servicesByClient.set(ck, new Set());
      servicesByClient.get(ck)!.add(s.ServiceKey as string);
    }
    // work you've stopped doing for a client: "ClientKey|ServiceKey"
    const servicesOff = new Set<string>();
    for (const s of data.clientServices) if (s.Off === true || s.Off === "true") servicesOff.add(`${s.ClientKey}|${s.ServiceKey}`);
    for (const j of allOpenJobs) {
      if (!servicesByClient.has(j.ClientKey)) servicesByClient.set(j.ClientKey, new Set());
      if (j.ServiceKey) servicesByClient.get(j.ClientKey)!.add(j.ServiceKey);
    }
    const stagesByService = new Map<string, Row[]>();
    for (const s of data.stageTemplates) {
      const k = s.ServiceKey as string;
      if (!stagesByService.has(k)) stagesByService.set(k, []);
      stagesByService.get(k)!.push(s);
    }
    for (const list of stagesByService.values()) list.sort((a, b) => (a.StageNo as number) - (b.StageNo as number));
    return {
      clientByKey, groupByKey, serviceName, openJobs, allOpenJobs, snoozedJobs, snoozeOn, openTasks, allOpenTasks, jobsByClient, tasksByClient,
      groupsByMember, membersByGroup, servicesByClient, servicesOff, stagesByService,
    };
  }, [data]);
}

/** A JSON value saved in the Settings list, or undefined. */
export function readSetting<T>(settings: Row[], key: string): T | undefined {
  const row = settings.find((s) => s.Key === key);
  if (!row?.Value) return undefined;
  try {
    return JSON.parse(String(row.Value)) as T;
  } catch {
    return undefined;
  }
}
