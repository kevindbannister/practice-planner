// Your own fields (lib/customFields) on the Jobs and Tasks pages: shown on cards and as list columns, used as board columns, rows and
// orders. A field is named in the page's settings as "cf:<key>" beside the page's own groupings, so a saved view or a link can carry it.
// Pure: the pages pass in the definitions and each item's values.
import { AppliesTo, CustomDef, Values, displayValue, moneyOf } from "./customFields";

export type FieldId = `cf:${string}`;
export const fieldId = (key: string): FieldId => `cf:${key}`;
export const isFieldId = (v: unknown): v is FieldId => typeof v === "string" && /^cf:[a-z0-9_]{1,40}$/.test(v);
export const fieldKey = (id: string) => id.slice(3);

/** The field a "cf:" id names, if it's still defined for this kind of item. */
export const fieldOf = (defs: CustomDef[], kind: AppliesTo, id: string): CustomDef | undefined =>
  isFieldId(id) ? defs.find((d) => d.appliesTo === kind && d.key === fieldKey(id)) : undefined;

/** Fields whose values make sensible groups: one of a few known answers, or a person. Labels can't: an item with two labels would have to
 *  appear in two columns at once. */
export const canGroup = (d: CustomDef) => d.type === "choice" || d.type === "yesno" || d.type === "person";
/** Fields that can put items in order: not labels or long text. */
export const canSort = (d: CustomDef) => d.type !== "labels" && d.type !== "longtext";

/** Add the worked-out progress (0 to 100) for each progress field to an item's values. */
export function withProgress(values: Values, defs: CustomDef[], kind: AppliesTo, pct: number): Values {
  const auto = defs.filter((d) => d.appliesTo === kind && d.type === "progress");
  if (!auto.length) return values;
  const out = { ...values };
  for (const d of auto) out[d.key] = String(Math.max(0, Math.min(100, Math.round(pct))));
  return out;
}

/** The fields to offer as board columns, rows or list groups, as [id, label] beside the page's own groupings. */
export const groupFields = (defs: CustomDef[], kind: AppliesTo): [FieldId, string][] => defs.filter((d) => d.appliesTo === kind && canGroup(d)).map((d) => [fieldId(d.key), d.label]);
/** The fields to offer in "Order by". */
export const sortFields = (defs: CustomDef[], kind: AppliesTo): [FieldId, string][] => defs.filter((d) => d.appliesTo === kind && canSort(d)).map((d) => [fieldId(d.key), d.label]);

export const NOT_SET = "Not set";

/** Items split by a field's value: choices in the order they were set up, Yes before No, anything without a value last. */
export function fieldGroups<T>(items: T[], d: CustomDef, valueOf: (t: T) => Values): { key: string; label: string; items: T[] }[] {
  const order = d.type === "choice" ? d.options : d.type === "yesno" ? ["yes", "no"] : [];
  const map = new Map<string, T[]>();
  for (const t of items) {
    const v = String(valueOf(t)[d.key] ?? "").trim();
    const k = v && (order.length === 0 || order.includes(v)) ? v : "";
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(t);
  }
  const rank = (k: string) => (k === "" ? 1e6 : order.length ? order.indexOf(k) : 0);
  return [...map.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([k, list]) => ({ key: `${fieldId(d.key)}:${k || "-"}`, label: k ? displayValue(d, k) : `${d.label}: ${NOT_SET.toLowerCase()}`, items: list }));
}

/** Two items' values for a field, compared for sorting. Items without a value stay at the end whichever way the order runs. */
export function compareField(d: CustomDef, a: string | undefined, b: string | undefined, dir: number): number {
  const x = String(a ?? "").trim(), y = String(b ?? "").trim();
  if (!x || !y) return x ? -1 : y ? 1 : 0;
  if (d.type === "number" || d.type === "progress") return dir * (Number(x) - Number(y));
  if (d.type === "money") return dir * (moneyOf(x) - moneyOf(y));
  if (d.type === "choice") return dir * (d.options.indexOf(x) - d.options.indexOf(y));
  if (d.type === "yesno") return dir * ((x === "yes" ? 0 : 1) - (y === "yes" ? 0 : 1));
  return dir * x.localeCompare(y, undefined, { sensitivity: "base", numeric: true });
}

/** Which way a field's order runs, in words, for the direction button. */
export function fieldDirWords(d: CustomDef): [string, string] {
  if (d.type === "number" || d.type === "money") return ["Smallest first", "Largest first"];
  if (d.type === "progress") return ["Least done first", "Most done first"];
  if (d.type === "date") return ["Earliest first", "Latest first"];
  if (d.type === "choice") return ["In list order", "Reverse list order"];
  if (d.type === "yesno") return ["Yes first", "No first"];
  return ["A to Z", "Z to A"];
}

// ---- on cards and in rows

/** The chosen fields, in the chosen order, that still exist for this kind of item. */
export const shownFields = (defs: CustomDef[], kind: AppliesTo, chosen: string[]): CustomDef[] =>
  chosen.map((k) => defs.find((d) => d.appliesTo === kind && d.key === k)).filter((d): d is CustomDef => !!d);

/** What a card shows for its fields: each label with its value, or "–" for an empty one only when empty fields are shown. */
export function fieldBits(fields: CustomDef[], values: Values, showEmpty: boolean): { key: string; label: string; text: string; empty: boolean }[] {
  return fields
    .map((d) => { const text = displayValue(d, String(values[d.key] ?? "").trim()); return { key: d.key, label: d.label, text: text || "–", empty: !text }; })
    .filter((b) => showEmpty || !b.empty);
}

/** Tick a field on or off the cards; ticking adds it at the end. */
export const toggleField = (chosen: string[], key: string): string[] => (chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key]);
/** Move a shown field one place up (-1) or down (+1). */
export function moveField(chosen: string[], key: string, by: -1 | 1): string[] {
  const i = chosen.indexOf(key), j = i + by;
  if (i < 0 || j < 0 || j >= chosen.length) return chosen;
  const out = [...chosen];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
/** The shown-fields list from saved settings: keys only, no repeats, at most 12. */
export const readFieldList = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((k): k is string => typeof k === "string" && /^[a-z0-9_]{1,40}$/.test(k)))].slice(0, 12) : []);

/** Every item's values from the CustomValues rows, by the item's key. */
export function valuesByKey(rows: Record<string, unknown>[], kind: AppliesTo): Map<string, Values> {
  const out = new Map<string, Values>();
  for (const r of rows) {
    if (String(r.Kind ?? "") !== kind) continue;
    try {
      const o = JSON.parse(String(r.Json ?? "") || "{}") as Record<string, unknown>;
      out.set(String(r.EntityKey ?? ""), Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "string" || typeof v === "number").map(([k, v]) => [k, String(v)])));
    } catch { /* a damaged row reads as no values */ }
  }
  return out;
}
