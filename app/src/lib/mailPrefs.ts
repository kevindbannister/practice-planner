// Email settings for one person: which Outlook folders show in the Mail folder list, and how the list looks.
// Kept in the practice's Settings list under mail:<their sign-in> (and on this device), so each person
// chooses their own. Hiding a folder only hides it from the planner's list: nothing changes in Outlook.
import { MailFolder, isInboxName } from "./mailbox";

export type MailStart = "inbox" | "clients";
export type MailPrefs = {
  /** Folder ids hidden from the list. A hidden folder's sub-folders are hidden with it. */
  hidden: string[];
  /** Show "From clients" above the folders. */
  clientsView: boolean;
  /** Show unread counts beside the folders. */
  counts: boolean;
  /** Show a line of each message under its subject. */
  preview: boolean;
  /** Which list opens first. */
  start: MailStart;
};

export const mailKey = (user: string) => `mail:${user.trim().toLowerCase()}`;
export const defaultMailPrefs = (): MailPrefs => ({ hidden: [], clientsView: true, counts: true, preview: true, start: "inbox" });

/** Reads a saved copy safely: anything missing or the wrong shape falls back to the default. */
export function readMailPrefs(raw: unknown): MailPrefs {
  const d = defaultMailPrefs();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const bool = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    hidden: Array.isArray(r.hidden) ? [...new Set(r.hidden.filter((x): x is string => typeof x === "string" && !!x))] : d.hidden,
    clientsView: bool(r.clientsView, d.clientsView),
    counts: bool(r.counts, d.counts),
    preview: bool(r.preview, d.preview),
    start: r.start === "clients" ? "clients" : "inbox",
  };
}

/** Outlook's housekeeping folders most people never open. */
const HOUSEKEEPING = /^(deleted items|junk e-?mail|outbox|conversation history|sync issues|rss (feeds|subscriptions)|archive)$/i;
export const isHousekeeping = (name: string) => HOUSEKEEPING.test(name.trim());

/** Is this folder hidden, by itself or because a folder above it is? */
export function hiddenByParent(folders: MailFolder[], id: string, hidden: Set<string>): boolean {
  const byId = new Map(folders.map((f) => [f.id, f]));
  let f = byId.get(id);
  for (let i = 0; f && i < 10; i++) {
    if (hidden.has(f.id)) return true;
    f = f.parentId ? byId.get(f.parentId) : undefined;
  }
  return false;
}

/** The folders to list, in order. Never empty while there are folders: the Inbox (or the first folder) always stays. */
export function visibleFolders(folders: MailFolder[], prefs: MailPrefs): MailFolder[] {
  const hidden = new Set(prefs.hidden);
  if (!hidden.size) return folders;
  const out = folders.filter((f) => !hiddenByParent(folders, f.id, hidden));
  if (out.length || !folders.length) return out;
  return [folders.find((f) => isInboxName(f.name)) || folders[0]];
}

/** Show or hide one folder. */
export function setFolderShown(prefs: MailPrefs, id: string, shown: boolean): MailPrefs {
  const hidden = prefs.hidden.filter((x) => x !== id);
  return { ...prefs, hidden: shown ? hidden : [...hidden, id] };
}

/** Hide Outlook's housekeeping folders (Deleted, Junk, Archive and the like), keeping the rest as they are. */
export function hideHousekeeping(prefs: MailPrefs, folders: MailFolder[]): MailPrefs {
  const add = folders.filter((f) => f.depth === 0 && isHousekeeping(f.name)).map((f) => f.id);
  return { ...prefs, hidden: [...new Set([...prefs.hidden, ...add])] };
}

/** Forget hidden folders that no longer exist in Outlook (renamed ids are new folders). */
export const tidyHidden = (prefs: MailPrefs, folders: MailFolder[]): MailPrefs => {
  const ids = new Set(folders.map((f) => f.id));
  const hidden = prefs.hidden.filter((id) => ids.has(id));
  return hidden.length === prefs.hidden.length ? prefs : { ...prefs, hidden };
};

/** The folder (or the From clients list) to open first. */
export function startFolder(folders: MailFolder[], prefs: MailPrefs, clientView: string, askedClients = false): string | undefined {
  if ((askedClients || prefs.start === "clients") && prefs.clientsView) return clientView;
  if (askedClients) return clientView;
  const shown = visibleFolders(folders, prefs);
  return (shown.find((f) => isInboxName(f.name)) || shown[0] || folders[0])?.id;
}

/** Which icon a folder wears in the list. */
export function folderIcon(name: string): "mail" | "edit" | "right" | "box" | "close" | "alert" | "folder" {
  const n = name.trim().toLowerCase();
  if (n === "inbox") return "mail";
  if (n === "drafts") return "edit";
  if (/^sent( items)?$|^outbox$/.test(n)) return "right";
  if (n === "archive") return "box";
  if (n === "deleted items") return "close";
  if (/^junk e-?mail$/.test(n)) return "alert";
  return "folder";
}

/** Groups messages by day for the list: Today, Yesterday, then the weekday this week, then dates. */
export function dayLabel(iso: string, now = new Date()): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "Older";
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(now) - day(t)) / 86400000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return t.toLocaleDateString("en-GB", { weekday: "long" });
  return t.toLocaleDateString("en-GB", t.getFullYear() === now.getFullYear() ? { day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" });
}

/** Initials for a sender's badge. */
export function initials(name: string): string {
  const words = name.replace(/<[^>]*>|\(.*?\)|[^\p{L}\p{N}\s'@.-]/gu, " ").replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  if (!words.length) return "?";
  const first = words[0][0] || "";
  const last = words.length > 1 ? words[words.length - 1][0] : words[0][1] || "";
  return (first + last).toUpperCase();
}

// ------------------------------------------------------------------ folding sub-folders away

/** Folders that have sub-folders (in this list). */
export const parentIds = (folders: MailFolder[]): Set<string> => new Set(folders.map((f) => f.parentId).filter((x): x is string => !!x));

/** The folders still in view once the folded ones' sub-folders are tucked away. */
export function unfolded(folders: MailFolder[], folded: Set<string>): MailFolder[] {
  if (!folded.size) return folders;
  return folders.filter((f) => !hiddenByParent(folders, f.parentId || "", folded));
}

/** Unread in a folder and everything under it (shown on a folded parent, so nothing unread goes unseen). */
export function unreadWithin(folders: MailFolder[], id: string): number {
  return folders.filter((f) => f.id === id || hiddenByParent(folders, f.parentId || "", new Set([id]))).reduce((n, f) => n + f.unread, 0);
}
