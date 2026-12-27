// Keyboard shortcuts and the commands in the Ctrl+K bar. Pure, so the key handling can be tested without a browser.
// Single keys only work when you are not typing in a box, and never with Ctrl, Alt or ⌘ (those belong to the browser).

export type ShortcutAction = { go: string } | { do: "search" | "newTask" | "help" };

/** "G" then a letter goes to a page. */
export const GO_KEYS: Record<string, [string, string]> = {
  h: ["#/", "Home"], i: ["#/plan/inbox", "Inbox"], p: ["#/plan", "Plan"], t: ["#/plan/tasks", "Tasks"], j: ["#/jobs", "Jobs"], c: ["#/clients", "Clients"], s: ["#/sales", "Sales"],
  m: ["#/comms", "Comms"], f: ["#/files", "Files"], a: ["#/actions", "Action centre"], r: ["#/reporting", "Reporting"],
};

/** What to show in the help list, in order. */
export const SHORTCUT_HELP: [string, string][] = [
  ["Ctrl K or /", "Search, or run a command"],
  ["N", "New task"],
  ...Object.entries(GO_KEYS).map(([k, [, name]]) => [`G then ${k.toUpperCase()}`, `Go to ${name}`] as [string, string]),
  ["?", "Show these shortcuts"],
  ["Esc", "Close a panel or box"],
];

/** One key press, given what was pressed before ("g" while waiting for the second key). */
export function keyAction(pending: string, key: string): { pending: string; action?: ShortcutAction } {
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (pending === "g") return GO_KEYS[k] ? { pending: "", action: { go: GO_KEYS[k][0] } } : { pending: "" };
  if (k === "g") return { pending: "g" };
  if (key === "?") return { pending: "", action: { do: "help" } };
  if (k === "/") return { pending: "", action: { do: "search" } };
  if (k === "n") return { pending: "", action: { do: "newTask" } };
  return { pending: "" };
}

/** Whether a key press should be left alone: typing in a box, a modifier held, or a key repeat. */
export function ignoreKey(e: { ctrlKey: boolean; metaKey: boolean; altKey: boolean; repeat?: boolean; target: unknown }): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return true;
  const t = e.target as { tagName?: string; isContentEditable?: boolean; type?: string } | null;
  if (!t) return false;
  const tag = String(t.tagName || "").toUpperCase();
  if (t.isContentEditable) return true;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !["checkbox", "radio", "button", "submit", "reset", "range", "color"].includes(String(t.type || "text").toLowerCase());
  return false;
}

export type Command = { key: string; title: string; sub: string; words: string; action: ShortcutAction };

/** The commands the Ctrl+K bar offers: go to a page, start something new, open settings. */
export const COMMANDS: Command[] = [
  { key: "new-task", title: "New task", sub: "N", words: "add create task todo", action: { do: "newTask" } },
  ...Object.entries(GO_KEYS).map(([k, [href, name]]) => ({ key: `go-${k}`, title: `Go to ${name}`, sub: `G then ${k.toUpperCase()}`, words: `go open page ${name}`, action: { go: href } })),
  { key: "go-notify", title: "Notification settings", sub: "Which notices you get, and when", words: "notifications reminders alerts popups settings", action: { go: "#/actions?tab=notify" } },
  { key: "go-settings", title: "Settings", sub: "", words: "settings setup preferences", action: { go: "#/settings" } },
  { key: "go-compliance", title: "Go to Compliance", sub: "", words: "go compliance aml", action: { go: "#/compliance" } },
  { key: "shortcuts", title: "Keyboard shortcuts", sub: "?", words: "keys keyboard shortcuts help", action: { do: "help" } },
];

/** Commands matching what's typed: every word must start a word of the command (or appear in it, for longer words). A leading ">" lists them all. */
export function matchCommands(q: string): Command[] {
  const text = q.trim().replace(/^>\s*/, "").toLowerCase();
  if (!text) return q.trim().startsWith(">") ? COMMANDS : [];
  const words = text.split(/\s+/).filter(Boolean);
  return COMMANDS.filter((c) => {
    const hay = `${c.title} ${c.words}`.toLowerCase();
    const parts = hay.split(/\s+/);
    return words.every((w) => parts.some((p) => p.startsWith(w)) || (w.length > 3 && hay.includes(w)));
  });
}
