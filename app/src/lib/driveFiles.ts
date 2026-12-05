// Files: what the planner has saved to the signed-in person's OneDrive, read back so it can be seen in the app.
// The planner files everything under a handful of "Practice Planner …" folders at the top of OneDrive. This module
// knows those folders, lists what is in them through Microsoft Graph, and works out which folders belong to a client.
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

type RawItem = { id?: string; name?: string; size?: number; lastModifiedDateTime?: string; webUrl?: string; file?: { mimeType?: string }; folder?: { childCount?: number } };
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
  return ({ pdf: "PDF", docx: "Word", doc: "Word", xlsx: "Excel", xls: "Excel", csv: "CSV", pptx: "PowerPoint", json: "Data", html: "Web page", png: "Image", jpg: "Image", jpeg: "Image", heic: "Image", txt: "Text", zip: "Zip" } as Record<string, string>)[ext] || (ext ? ext.toUpperCase() : "File");
}
