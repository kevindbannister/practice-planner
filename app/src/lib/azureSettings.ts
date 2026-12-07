// Settings › Azure settings: asks the server which of its settings are set, missing or look wrong (names only; the
// values never leave the server). The list itself lives on the server in api/setup/registry.js.
import { getAccessToken } from "./auth";

export type Need = "required" | "recommended" | "optional" | "live" | "domain" | "advanced";
export type SettingState = { name: string; need: Need; about: string; set: boolean; problem: string; never?: boolean; github?: boolean };
export type GroupState = "ready" | "check" | "partial" | "off" | "later";
export type SetupGroup = {
  key: string; title: string; what: string; usedBy?: string; needs: string[]; waitingFor: string[];
  doc: string; anchor: string; guide?: string; state: GroupState; settings: SettingState[];
};
export type SetupReport = { checkedAt: string; groups: SetupGroup[]; githubSecrets: { name: string; group: string; about: string }[] };

export const NEED_LABEL: Record<Need, string> = {
  required: "Required", recommended: "Recommended", optional: "Optional", live: "When going live", domain: "Only with your own domain", advanced: "Leave unset",
};
export const STATE_LABEL: Record<GroupState, string> = { ready: "Set up", check: "Check", partial: "Partly set up", off: "Not set up", later: "Not available yet" };
export const STATE_CHIP: Record<GroupState, string> = { ready: "green", check: "amber", partial: "red", off: "", later: "" };

const DOCS = "https://github.com/kevindbannister/practice-planner/blob/main/docs/";
export const setupLink = (g: SetupGroup) => `${DOCS}connections-setup.md#${g.anchor}`;
/** GitHub's anchor for a heading in the settings guide. */
const anchor = (h: string) => h.toLowerCase().replace(/[^a-z0-9 -]/g, "").trim().replace(/ /g, "-");
export const guideLink = (g?: SetupGroup) => `${DOCS}azure-settings.md${g ? `#${anchor(g.title)}` : ""}`;
export const SETUP_GUIDE = `${DOCS}connections-setup.md`;

/** What's left to do in a group: required settings missing, values that look wrong, and recommended ones not set. */
export function todo(g: SetupGroup): { missing: SettingState[]; wrong: SettingState[]; suggested: SettingState[] } {
  return {
    missing: g.settings.filter((s) => s.need === "required" && !s.set),
    wrong: g.settings.filter((s) => s.set && s.problem),
    suggested: g.settings.filter((s) => s.need === "recommended" && !s.set),
  };
}

/** The connections in the order to look at them: half-done first, then ones with a value to check, then the rest. */
export function sortGroups(groups: SetupGroup[]): Record<"first" | "ready" | "off" | "later", SetupGroup[]> {
  const needsLook = (g: SetupGroup) => g.state === "partial" || g.state === "check" || ((g.state === "ready") && g.waitingFor.length > 0);
  return {
    first: groups.filter(needsLook),
    ready: groups.filter((g) => g.state === "ready" && !needsLook(g)),
    off: groups.filter((g) => g.state === "off"),
    later: groups.filter((g) => g.state === "later"),
  };
}

export class SetupError extends Error {}

declare const __DEMO__: boolean;
export async function fetchSetup(): Promise<SetupReport> {
  if (typeof __DEMO__ !== "undefined" && __DEMO__) {
    await new Promise((r) => setTimeout(r, 200));
    return (await import("./azureSettingsDemo.json")).default as unknown as SetupReport;
  }
  let res: Response;
  try {
    res = await fetch("/api/setup", { headers: { "X-PP-Token": await getAccessToken(), Accept: "application/json" } });
  } catch {
    throw new SetupError("Couldn't reach the app's server. Check your connection and try again.");
  }
  let body: any = null;
  try { body = await res.json(); } catch { /* not deployed yet */ }
  if (res.ok && body && Array.isArray(body.groups)) return body as SetupReport;
  if (res.status === 401) throw new SetupError("Sign in again to check the settings.");
  throw new SetupError("The settings check isn't on the server yet. It arrives with the next deployment.");
}
