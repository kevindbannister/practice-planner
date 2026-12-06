// Files: what the planner has saved to the signed-in person's OneDrive, read back so it can be seen in the app.
// The planner files everything under a handful of "Practice Planner …" folders at the top of OneDrive. This module
// knows those folders, lists what is in them through Microsoft Graph, and works out which folders belong to a client.
// It also browses the rest of OneDrive, and searches it, for the Files page.
// It only reads: nothing here moves, renames or deletes a file.
import { clientFolder, LETTERS_FOLDER } from "./comms";
import { BACKUP_FOLDER } from "./backup";
import { NOTES_FOLDER } from "./handwriting";
import { REPORT_FOLDER } from "./reportData";

export const AML_FOLDER = "Practice Planner AML";
export const TAX_HISTORY_FOLDER = "Practice Planner Tax History";
export const DECKS_FOLDER = "Practice Planner Decks";

/** A top-level folder the planner saves into. `internal` folders hold the planner's own working data (JSON), not documents. */
export interface AppFolder { folder: string; label: string; hint: string; internal?: boolean }
export const APP_FOLDERS: AppFolder[] = [
  { folder: LETTERS_FOLDER, label: "Letters and documents", hint: "Letters, documents, proposals and engagement letters, a folder per client" },
  { folder: AML_FOLDER, label: "AML", hint: "ID and verification files, a folder per client" },
  { folder: TAX_HISTORY_FOLDER, label: "Tax return copies", hint: "Copies of tax return PDFs brought in" },
  { folder: BACKUP_FOLDER, label: "Backups", hint: "A copy of every list, made daily" },
  { folder: REPORT_FOLDER, label: "Xero figures and reports", hint: "Figures read from Xero, and published reports", internal: true },
  { folder: DECKS_FOLDER, label: "Client decks", hint: "Year-end decks", internal: true },
  { folder: NOTES_FOLDER, label: "Handwritten notes", hint: "Notes written with a pen", internal: true },
];

export interface DriveEntry {
  id: string; name: string; isFolder: boolean; size: number; modified: string; webUrl?: string; mime?: string; childCount?: number;
  /** The item's path under the top of OneDrive, e.g. "Practice Planner Letters/Acme Ltd/Letter.docx". */
  path: string;
}

type RawItem = { id?: string; name?: string; size?: number; lastModifiedDateTime?: string; webUrl?: string; file?: { mimeType?: string }; folder?: { childCount?: number }; parentReference?: { path?: string } };
type Reader = { getAll<T = any>(path: string): Promise<T[]> };

const SELECT = "$select=id,name,size,lastModifiedDateTime,webUrl,file,folder&$top=200";
const encPath = (p: string) => p.split("/").filter(Boolean).map(encodeURIComponent).join("/");

/** The Graph address for a folder's contents ("" is the top of OneDrive). */
export function childrenUrl(path: string): string {
  const p = encPath(path);
  return p ? `/me/drive/root:/${p}:/children?${SELECT}` : `/me/drive/root/children?${SELECT}`;
}
/** The Graph address of one item, for downloading it. */
export const itemPath = (path: string) => `/me/drive/root:/${encPath(path)}`;

export function toEntry(r: RawItem, parent: string): DriveEntry {
  const name = String(r.name || "");
  return {
    id: String(r.id || name), name, isFolder: !!r.folder, size: Number(r.size) || 0, modified: String(r.lastModifiedDateTime || ""),
    webUrl: r.webUrl, mime: r.file?.mimeType, childCount: r.folder?.childCount, path: parent ? `${parent}/${name}` : name,
  };
}

/** Folders first, then the newest files first. */
export function sortEntries(list: DriveEntry[]): DriveEntry[] {
  return [...list].sort((a, b) => (a.isFolder !== b.isFolder ? (a.isFolder ? -1 : 1) : a.isFolder ? a.name.localeCompare(b.name) : b.modified.localeCompare(a.modified) || a.name.localeCompare(b.name)));
}

/** The planner's own working files (JSON data), hidden unless asked for: they aren't documents anyone opens. */
export const isWorkingFile = (e: DriveEntry) => !e.isFolder && /\.json$/i.test(e.name);

/** What is in a folder. A folder that doesn't exist yet (nothing saved there) is empty, not an error. */
export async function listFolder(graph: Reader, path: string): Promise<DriveEntry[]> {
  try {
    const raw = await graph.getAll<RawItem>(childrenUrl(path));
    return sortEntries(raw.map((r) => toEntry(r, path)));
  } catch (e) {
    if ((e as { status?: number }).status === 404) return [];
    throw e;
  }
}

/** Where a client's files are kept: their folder under Letters and under AML (by name), their Xero reports (by key),
 *  and the tax return copies, which sit together in one folder named for the client. */
export function clientFolders(c: { Key: string; Title?: string }): { label: string; path: string; nameStarts?: string }[] {
  const name = clientFolder(String(c.Title || ""));
  return [
    { label: "Letters and documents", path: `${LETTERS_FOLDER}/${name}` },
    { label: "AML", path: `${AML_FOLDER}/${name}` },
    { label: "Published reports", path: `${REPORT_FOLDER}/${c.Key}/reports` },
    { label: "Tax return copies", path: TAX_HISTORY_FOLDER, nameStarts: safeName(String(c.Title || "")) + " " },
  ];
}
/** The same clean-up taxRead uses when it names a tax return copy. */
const safeName = (s: string) => s.replace(/[\\/:*?"<>|#%]/g, " ").replace(/\s+/g, " ").trim();

/** "Practice Planner Letters/Acme Ltd" → [{ name: "Letters and documents", path: "Practice Planner Letters" }, { name: "Acme Ltd", path: "…/Acme Ltd" }]. */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((p, i) => ({ name: i === 0 ? APP_FOLDERS.find((f) => f.folder === p)?.label || p : p, path: parts.slice(0, i + 1).join("/") }));
}

/** True when a path is one of the planner's folders or inside one: the Files page doesn't wander off around the rest of OneDrive. */
export const insideAppFolders = (path: string) => APP_FOLDERS.some((f) => path === f.folder || path.startsWith(f.folder + "/"));

export function fmtSize(n: number): string {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** A short word for the kind of file, from its name. */
export function kindOf(name: string): string {
  const ext = (name.split(".").pop() || "").toLowerCase();
  return ({ pdf: "PDF", docx: "Word", doc: "Word", xlsx: "Excel", xls: "Excel", csv: "CSV", pptx: "PowerPoint", json: "Data", html: "Web page", msg: "Email", eml: "Email", png: "Image", jpg: "Image", jpeg: "Image", heic: "Image", txt: "Text", zip: "Zip" } as Record<string, string>)[ext] || (ext ? ext.toUpperCase() : "File");
}

/** What the top of OneDrive is called in the Files page. */
export const ROOT_LABEL = "My OneDrive";

/** The folder a path sits in ("" for the top). */
export const parentPath = (path: string) => path.split("/").filter(Boolean).slice(0, -1).join("/");

/** The planner's own working files are hidden in its folders only: a .json file elsewhere in OneDrive is the person's own. */
export const hiddenByDefault = (e: DriveEntry) => isWorkingFile(e) && insideAppFolders(e.path);

/** The Graph address for searching the whole of OneDrive by name and content. */
export function searchUrl(q: string): string {
  return `/me/drive/root/search(q='${encodeURIComponent(q.replace(/'/g, "''"))}')?$select=id,name,size,lastModifiedDateTime,webUrl,file,folder,parentReference&$top=200`;
}

/** "/drive/root:/Practice Planner Letters/Acme Ltd" → "Practice Planner Letters/Acme Ltd". Items outside the drive's root (shared, other drives) give "". */
export function parentFromRef(ref?: string): string {
  const s = String(ref || "");
  const i = s.indexOf("root:");
  if (i < 0) return "";
  const rest = s.slice(i + 5);
  let out = rest;
  try { out = decodeURIComponent(rest); } catch { /* already plain */ }
  return out.replace(/^\/+|\/+$/g, "");
}

/** Everything in OneDrive matching the words, folders first. */
export async function searchDrive(graph: Reader, q: string): Promise<DriveEntry[]> {
  const raw = await graph.getAll<RawItem>(searchUrl(q));
  return sortEntries(raw.filter((r) => r.name).map((r) => toEntry(r, parentFromRef(r.parentReference?.path))));
}

export type SortKey = "name" | "modified" | "size";
/** Folders always first; then by the chosen column. */
export function sortBy(list: DriveEntry[], key: SortKey, desc: boolean): DriveEntry[] {
  const dir = desc ? -1 : 1;
  const cmp = (a: DriveEntry, b: DriveEntry) =>
    key === "modified" ? a.modified.localeCompare(b.modified) : key === "size" ? (a.isFolder ? (a.childCount || 0) - (b.childCount || 0) : a.size - b.size) : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  return [...list].sort((a, b) => (a.isFolder !== b.isFolder ? (a.isFolder ? -1 : 1) : cmp(a, b) * dir || a.name.localeCompare(b.name)));
}

/** A family of file, for its icon colour. */
export type FileFamily = "folder" | "word" | "excel" | "powerpoint" | "pdf" | "image" | "email" | "zip" | "text" | "other";
export function familyOf(e: { name: string; isFolder: boolean }): FileFamily {
  if (e.isFolder) return "folder";
  const ext = (e.name.split(".").pop() || "").toLowerCase();
  if (/^(docx?|dotx|odt|rtf)$/.test(ext)) return "word";
  if (/^(xlsx?|xlsm|csv|ods)$/.test(ext)) return "excel";
  if (/^(pptx?|odp)$/.test(ext)) return "powerpoint";
  if (ext === "pdf") return "pdf";
  if (/^(png|jpe?g|gif|heic|webp|bmp|tiff?|svg)$/.test(ext)) return "image";
  if (/^(msg|eml)$/.test(ext)) return "email";
  if (/^(zip|7z|rar)$/.test(ext)) return "zip";
  if (/^(txt|md|json|xml|html?)$/.test(ext)) return "text";
  return "other";
}

/** The OneDrive folder linked to a client ("" when none), as a clean path under the top of OneDrive. */
export const linkedFolder = (c: object) => String((c as { OneDriveFolder?: unknown }).OneDriveFolder ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/");

/** A name made comparable with a folder name: lower case, "&" as "and", no punctuation, no company suffix, no bracketed codes. */
export function nameKey(name: string): string {
  return String(name || "").toLowerCase().replace(/\(.*?\)|\[.*?\]/g, " ").replace(/&/g, " and ").replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, " ").replace(/\b(limited|ltd|llp|plc|the)\b/g, " ").replace(/\s+/g, " ").trim();
}

/** Which folders look like which clients, by name. Each folder goes to at most one client, and a name two clients share matches neither. */
export function matchFolders(clients: { Key: string; Title?: unknown }[], folders: DriveEntry[]): { clientKey: string; folder: DriveEntry }[] {
  const byName = new Map<string, DriveEntry[]>();
  for (const f of folders.filter((x) => x.isFolder)) { const k = nameKey(f.name); if (k) byName.set(k, [...(byName.get(k) || []), f]); }
  const clientsByName = new Map<string, string[]>();
  for (const c of clients) { const k = nameKey(String(c.Title || "")); if (k) clientsByName.set(k, [...(clientsByName.get(k) || []), c.Key]); }
  const out: { clientKey: string; folder: DriveEntry }[] = [];
  for (const [k, keys] of clientsByName) {
    const fs = byName.get(k);
    if (keys.length === 1 && fs?.length === 1) out.push({ clientKey: keys[0], folder: fs[0] });
  }
  return out;
}
