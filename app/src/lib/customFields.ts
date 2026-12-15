// Your own fields on clients, jobs and tasks: monthly transactions, employees, bookkeeping standard, whatever the practice wants to record.
// The definitions are a setting; the values live in their own list (one row per client or job), so no existing list changes.
// Values are kept as text and read according to the field's type. They can be filtered on, exported and used as merge fields.
import { Row } from "./schema";

export type FieldType = "number" | "money" | "text" | "longtext" | "yesno" | "choice" | "labels" | "date" | "person" | "email" | "phone" | "url" | "progress";
export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  number: "Number", money: "Money (£)", text: "Short text", longtext: "Long text", yesno: "Yes / no", choice: "Choose one", labels: "Labels (choose any)",
  date: "Date", person: "Person (a member of staff)", email: "Email address", phone: "Phone number", url: "Website", progress: "Progress (worked out for you)",
};
export const FIELD_TYPES = Object.keys(FIELD_TYPE_LABEL) as FieldType[];
/** Types with a list of choices set up with the field. */
export const hasOptions = (t: FieldType) => t === "choice" || t === "labels";
/** Progress is worked out from a job's stages or a task's subtasks, so it is never typed in and only makes sense on those. */
export const AUTO_TYPES: FieldType[] = ["progress"];
/** Labels are kept as one value, separated by this (it can't appear in a choice). */
export const LABEL_SEP = "|";
export type AppliesTo = "client" | "job" | "task";
export const APPLIES_LABEL: Record<AppliesTo, string> = { client: "Clients", job: "Jobs", task: "Tasks" };
export type CustomDef = { key: string; label: string; type: FieldType; appliesTo: AppliesTo; options: string[]; help: string };
export const CUSTOM_FIELDS_KEY = "custom-fields";
export const MAX_FIELDS = 40;

const s = (v: unknown) => String(v ?? "").trim();
export const cleanKey = (label: string): string => s(label).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);

export function readDefs(raw: unknown): CustomDef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomDef[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const label = s(o.label).slice(0, 80);
    const key = cleanKey(s(o.key) || label);
    const type = FIELD_TYPES.find((t) => t === o.type);
    const appliesTo: AppliesTo = o.appliesTo === "job" || o.appliesTo === "task" ? o.appliesTo : "client";
    if (!label || !key || !type || seen.has(`${appliesTo}.${key}`)) continue;
    if (type === "progress" && appliesTo === "client") continue;
    seen.add(`${appliesTo}.${key}`);
    const options = hasOptions(type) && Array.isArray(o.options) ? cleanOptions(o.options) : [];
    out.push({ key, label, type, appliesTo, options, help: s(o.help).slice(0, 200) });
  }
  return out.slice(0, MAX_FIELDS);
}

const cleanOptions = (list: unknown[]): string[] => [...new Set(list.map((x) => s(x).replace(/\|/g, "/")).filter(Boolean))].slice(0, 30);

export function addDef(defs: CustomDef[], d: Omit<CustomDef, "key"> & { key?: string }): { defs: CustomDef[]; problem?: string } {
  const label = s(d.label);
  const key = cleanKey(d.key || label);
  if (!label) return { defs, problem: "Give the field a name." };
  if (!key) return { defs, problem: "The name needs some letters or numbers." };
  if (defs.some((x) => x.appliesTo === d.appliesTo && x.key === key)) return { defs, problem: `There is already a ${d.appliesTo} field called "${label}".` };
  if (defs.length >= MAX_FIELDS) return { defs, problem: `That is the most fields (${MAX_FIELDS}).` };
  if (hasOptions(d.type) && cleanOptions(d.options).length < 2) return { defs, problem: `A ${d.type === "labels" ? "labels" : "choice"} field needs at least two choices.` };
  if (d.type === "progress" && d.appliesTo === "client") return { defs, problem: "Progress is worked out from a job's stages or a task's subtasks, so it can only go on jobs or tasks." };
  return { defs: [...defs, { key, label, type: d.type, appliesTo: d.appliesTo, options: hasOptions(d.type) ? cleanOptions(d.options) : [], help: s(d.help) }] };
}
/** Removing a definition hides the field everywhere; the stored values stay in case it is added back with the same name. */
export const removeDef = (defs: CustomDef[], appliesTo: AppliesTo, key: string): CustomDef[] => defs.filter((d) => !(d.appliesTo === appliesTo && d.key === key));

// ---- values

export type Values = Record<string, string>;
/** The stored values for one client, job or task, from the CustomValues list. */
export function valuesOf(rows: Row[], kind: AppliesTo, entityKey: string): Values {
  const r = rows.find((x) => s(x.Kind) === kind && s(x.EntityKey) === entityKey);
  if (!r) return {};
  try {
    const o = JSON.parse(s(r.Json) || "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "string" || typeof v === "number").map(([k, v]) => [k, String(v)]));
  } catch { return {}; }
}

/** What is wrong with a typed value, if anything. An empty value is always fine (it clears the field). */
export function valueProblem(d: CustomDef, text: string): string {
  const v = s(text);
  if (!v) return "";
  if (d.type === "number" && !Number.isFinite(Number(v.replace(/,/g, "")))) return `"${d.label}" should be a number.`;
  if (d.type === "money" && !Number.isFinite(moneyOf(v))) return `"${d.label}" should be an amount, like 1,250.00.`;
  if (d.type === "labels" && labelsOf(v).some((x) => !d.options.includes(x))) return `"${d.label}" has a label that isn't one of the choices.`;
  if (d.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `"${d.label}" should be an email address.`;
  if (d.type === "phone" && (!/^[+()\d\s.-]+$/.test(v) || v.replace(/\D/g, "").length < 6)) return `"${d.label}" should be a phone number.`;
  if (d.type === "url" && !/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(v)) return `"${d.label}" should be a website address.`;
  if (d.type === "longtext" && v.length > 2000) return `"${d.label}" is too long (2,000 characters at most).`;
  if ((d.type === "text" || d.type === "person") && v.length > 200) return `"${d.label}" is too long (200 characters at most).`;
  if (d.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return `"${d.label}" should be a date.`;
  if (d.type === "yesno" && v !== "yes" && v !== "no") return `"${d.label}" should be yes or no.`;
  if (d.type === "choice" && !d.options.includes(v)) return `"${d.label}" isn't one of the choices.`;
  return "";
}
/** An amount typed with or without £ and commas. */
export const moneyOf = (v: string): number => (s(v) ? Number(s(v).replace(/[£,\s]/g, "")) : NaN);
/** The labels in a stored value. */
export const labelsOf = (v: string): string[] => s(v).split(LABEL_SEP).map(s).filter(Boolean);
function normal(d: CustomDef, text: string): string {
  const v = s(text);
  if (d.type === "number") return String(Number(v.replace(/,/g, "")));
  if (d.type === "money") return moneyOf(v).toFixed(2);
  if (d.type === "labels") return d.options.filter((o) => labelsOf(v).includes(o)).join(LABEL_SEP);
  if (d.type === "url") return /^https?:\/\//i.test(v) ? v : `https://${v}`;
  if (d.type === "email") return v.toLowerCase();
  return v;
}

/** The row to save for a client or job after a change. Unknown or empty values are dropped, so a cleared field leaves nothing behind. */
export function saveValues(defs: CustomDef[], kind: AppliesTo, entityKey: string, clientKey: string, current: Values, patch: Values, existing: Row | undefined, newKey: (p: string) => string, now: string): { row: Row; isNew: boolean; problem?: string } {
  const mine = defs.filter((d) => d.appliesTo === kind);
  const merged: Values = { ...current, ...patch };
  const out: Values = {};
  for (const d of mine) {
    if (AUTO_TYPES.includes(d.type)) continue; // worked out, never stored
    const v = s(merged[d.key]);
    const bad = valueProblem(d, v);
    if (bad) return { row: {}, isNew: !existing, problem: bad };
    if (v) out[d.key] = normal(d, v);
  }
  // values for fields that have been removed are kept as they were
  for (const [k, v] of Object.entries(current)) if (!mine.some((d) => d.key === k) && s(v)) out[k] = v;
  const base: Row = { Json: JSON.stringify(out), Updated: now };
  return existing ? { row: base, isNew: false } : { row: { Key: newKey("CV"), PracticeId: "", Kind: kind, EntityKey: entityKey, ClientKey: clientKey, ...base }, isNew: true };
}

/** Merge fields: {{client.custom.transactions}} and {{job.custom.x}} (tasks have none). Every defined field is present, blank where there is no value, so a missing one is reported, not "unknown". */
export function mergeValues(defs: CustomDef[], kind: AppliesTo, values: Values): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of defs.filter((x) => x.appliesTo === kind && !AUTO_TYPES.includes(x.type))) out[`${kind}.custom.${d.key}`] = displayValue(d, s(values[d.key]));
  return out;
}

/** A value as people read it: Yes/No, £1,250.00, "Bank, VAT" for labels, 40% for progress. */
export function displayValue(d: CustomDef, v: string): string {
  const x = s(v);
  if (!x) return "";
  if (d.type === "yesno") return x === "yes" ? "Yes" : x === "no" ? "No" : "";
  if (d.type === "money") { const n = moneyOf(x); return Number.isFinite(n) ? `£${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : x; }
  if (d.type === "labels") return labelsOf(x).join(", ");
  if (d.type === "progress") return `${Math.round(Number(x) || 0)}%`;
  if (d.type === "url") return x.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  return x;
}

/** Types searched as text ("contains"). */
export const isTextLike = (t: FieldType) => t === "text" || t === "longtext" || t === "email" || t === "phone" || t === "url" || t === "person";

// ---- filtering the client list

export type CustomTest = { key: string; /** number: min/max; yesno: yes/no; choice: the choice; text: contains; date: from/to */ min?: number | null; max?: number | null; is?: string; from?: string; to?: string };
export const hasTest = (t: CustomTest) => (t.min != null && !Number.isNaN(t.min)) || (t.max != null && !Number.isNaN(t.max)) || !!s(t.is) || !!s(t.from) || !!s(t.to);

/** Whether a client's custom values pass every test. A client with no value for a tested field doesn't match. */
export function matchCustom(defs: CustomDef[], tests: CustomTest[], values: Values): boolean {
  for (const t of tests.filter(hasTest)) {
    const d = defs.find((x) => x.appliesTo === "client" && x.key === t.key);
    if (!d) continue; // a field that has since been removed no longer filters anything
    const v = s(values[t.key]);
    if (!v) return false;
    if (d.type === "number" || d.type === "money") { const x = d.type === "money" ? moneyOf(v) : Number(v); if (t.min != null && x < t.min) return false; if (t.max != null && x > t.max) return false; }
    else if (d.type === "date") { if (t.from && v < t.from) return false; if (t.to && v > t.to) return false; }
    else if (d.type === "labels") { if (t.is && !labelsOf(v).includes(s(t.is))) return false; }
    else if (isTextLike(d.type)) { if (t.is && !v.toLowerCase().includes(s(t.is).toLowerCase())) return false; }
    else if (t.is && v !== t.is) return false;
  }
  return true;
}
