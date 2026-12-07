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

/** The OneDrive id of a client's linked folder ("" for links made before ids were kept). It stays the same when the
 *  folder is moved or renamed, which is how a move is noticed. */
export const linkedFolderId = (c: object) => String((c as { OneDriveFolderId?: unknown }).OneDriveFolderId ?? "").trim();

/** The OneDrive folder linked to a client ("" when none), as a clean path under the top of OneDrive. */
export const linkedFolder = (c: object) => String((c as { OneDriveFolder?: unknown }).OneDriveFolder ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/");

/** A name made comparable with a folder name: lower case, "&" as "and", no punctuation, no company suffix, no bracketed codes. */
export function nameKey(name: string): string {
  return String(name || "").toLowerCase().replace(/\(.*?\)|\[.*?\]/g, " ").replace(/&/g, " and ").replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, " ").replace(/\b(limited|ltd|llp|plc|the)\b/g, " ").replace(/\s+/g, " ").trim();
}

/** How well a folder's name fits a client's name, 0 to 100: the same name 100; the same words in another order
 *  ("Smith, John" for "Mr John Smith") 95; one name inside the other ("Acme" for "Acme Trading") 80; otherwise by the
 *  share of words in common. */
export function nameScore(clientName: string, folderName: string): number {
  const a = nameKey(clientName), b = nameKey(folderName);
  if (!a || !b) return 0;
  if (a === b) return 100;
  const TITLES = /^(mr|mrs|ms|miss|dr|and)$/;
  const wa = a.split(" ").filter((w) => !TITLES.test(w)), wb = b.split(" ").filter((w) => !TITLES.test(w));
  if (!wa.length || !wb.length) return 0;
  const sa = new Set(wa), sb = new Set(wb);
  const common = [...sa].filter((w) => sb.has(w)).length;
  if (common === sa.size && common === sb.size) return 95;
  if (common === Math.min(sa.size, sb.size) && common >= 1 && wa.join("").length >= 3 && wb.join("").length >= 3) return 80;
  const share = common / new Set([...sa, ...sb]).size;
  return share >= 0.5 ? Math.round(70 * share) : 0;
}

/** The folders that might be a client's, best first (only ones scoring at least `min`). */
export function rankFolders(clientName: string, folders: DriveEntry[], min = 40): { folder: DriveEntry; score: number }[] {
  return folders.filter((f) => f.isFolder).map((folder) => ({ folder, score: nameScore(clientName, folder.name) })).filter((x) => x.score >= min)
    .sort((x, y) => y.score - x.score || x.folder.name.localeCompare(y.folder.name));
}

/** Where the practice keeps a folder per client, saved in Settings ("" until chosen). */
export const FILES_SETTING = "files";
export function readClientsRoot(settings: { Key?: unknown; Value?: unknown }[]): string {
  const row = settings.find((s) => s.Key === FILES_SETTING);
  try { return linkedFolder({ OneDriveFolder: (JSON.parse(String(row?.Value || "{}")) as { clientsRoot?: string }).clientsRoot || "" }); } catch { return ""; }
}
/** A guess at the clients folder from the top of OneDrive: "Clients", or failing that a folder with "client" in its name. */
export function guessClientsRoot(top: DriveEntry[]): string {
  const folders = top.filter((f) => f.isFolder);
  const exact = folders.find((f) => /^clients?$/i.test(f.name.trim()));
  if (exact) return exact.path;
  const near = folders.filter((f) => /client/i.test(f.name) && !/^practice planner/i.test(f.name)).sort((x, y) => (y.childCount || 0) - (x.childCount || 0));
  return near[0]?.path || "";
}

/** Which folders are which clients: each client's best folder (scoring 80 or more), as long as no other client claims it too. */
export function matchFolders(clients: { Key: string; Title?: unknown }[], folders: DriveEntry[]): { clientKey: string; folder: DriveEntry }[] {
  const best = clients.map((c) => ({ clientKey: c.Key, top: rankFolders(String(c.Title || ""), folders, 80) })).filter((x) => x.top.length && (x.top.length === 1 || x.top[0].score > x.top[1].score));
  const claims = new Map<string, number>();
  for (const b of best) claims.set(b.top[0].folder.path, (claims.get(b.top[0].folder.path) || 0) + 1);
  return best.filter((b) => claims.get(b.top[0].folder.path) === 1).map((b) => ({ clientKey: b.clientKey, folder: b.top[0].folder }));
}

// ------------------------------------------------------------------ is a linked folder still where it was?

type ItemReader = { get<T = any>(path: string): Promise<T> };
export type FolderRef = { id: string; name: string; path: string };

const notFound = (e: unknown) => [404, 410].includes(Number((e as { status?: number })?.status));

/** The folder at a path, or null if nothing (or a file) is there. */
export async function folderAt(graph: ItemReader, path: string): Promise<FolderRef | null> {
  try {
    const r = await graph.get<RawItem>(`${itemPath(path)}?$select=id,name,folder`);
    return r && r.folder ? { id: String(r.id || ""), name: String(r.name || ""), path } : null;
  } catch (e) {
    if (notFound(e)) return null;
    throw e;
  }
}

/** A folder found by its id wherever it now is in OneDrive, or null if it's gone (deleted, or out of this OneDrive). */
export async function folderById(graph: ItemReader, id: string): Promise<FolderRef | null> {
  if (!id) return null;
  try {
    const r = await graph.get<RawItem & { deleted?: unknown }>(`/me/drive/items/${encodeURIComponent(id)}?$select=id,name,folder,parentReference,deleted`);
    if (!r || !r.folder || r.deleted) return null;
    const ref = String(r.parentReference?.path || "");
    if (!ref.includes("root:")) return null; // in the recycle bin, or another drive
    const parent = parentFromRef(ref);
    const name = String(r.name || "");
    return { id: String(r.id || id), name, path: parent ? `${parent}/${name}` : name };
  } catch (e) {
    if (notFound(e)) return null;
    throw e;
  }
}

export type LinkCheck =
  | { state: "ok"; id: string }
  | { state: "moved"; id: string; path: string; name: string }
  | { state: "missing" };

/**
 * What became of a linked folder, from what's at its saved path and what its saved id finds:
 *   ok       it's still there (the id is returned so links made before ids were kept can store it)
 *   moved    it's been moved or renamed: the same folder (same id) is now somewhere else
 *   missing  nothing's at the path and the folder can't be found by id (deleted, or linked before ids were kept)
 */
export function decideLink(path: string, storedId: string, atPath: FolderRef | null, byId: FolderRef | null): LinkCheck {
  if (atPath && (!storedId || atPath.id === storedId)) return { state: "ok", id: atPath.id };
  if (byId && byId.path !== path) return { state: "moved", id: byId.id, path: byId.path, name: byId.name };
  if (atPath) return { state: "ok", id: atPath.id }; // a different folder by the same name, and the old one's gone: it's the one there now
  return { state: "missing" };
}

export async function checkLink(graph: ItemReader, path: string, storedId: string): Promise<LinkCheck> {
  const atPath = await folderAt(graph, path);
  const byId = atPath && (!storedId || atPath.id === storedId) ? null : await folderById(graph, storedId);
  return decideLink(path, storedId, atPath, byId);
}
