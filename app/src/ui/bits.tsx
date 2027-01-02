// Small shared pieces: routing, client badge, deadline chips, icons.
import { ClientViewsSection, MENU_PREF_ITEMS, MenuPrefsButton, SideFavourites } from "./SideMenuExtras";
import { CSSProperties, ReactNode, createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBandSlot, usePracticeLayout, useStripSlot, setMenuExtraSlot } from "./StripSlot";
import { PageMenu, useMedia } from "./PageMenu";
import { useMenuKind } from "./navPrefs";
import { WORK_KEYS, locate, navItem } from "../lib/navItems";
import { NewLookSwitch, useNewLookPage } from "./newLook";
import { isModeKind } from "../lib/navAreas";
import { logoSrc } from "../lib/logo";
import { elementsUrl } from "../lib/elements";
import { Client, Job, badgeColours, deadlineLabel, initials, jobState, todayIso } from "../lib/domain";

/** The current hash route, split into path parts and query. "#/clients/C1?x=1" -> ["clients","C1"], {x:"1"} */
export function useRoute(): { parts: string[]; query: URLSearchParams } {
  const read = () => {
    const raw = window.location.hash.replace(/^#\/?/, "");
    const [path, q = ""] = raw.split("?");
    return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q) };
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export const href = (...parts: string[]) => "#/" + parts.map(encodeURIComponent).join("/");

export function go(path: string): void {
  window.location.hash = path;
}

export function ClientBadge({ client, size }: { client: Client; size?: "lg" }) {
  const logo = logoSrc(client);
  if (logo) {
    return <img className="logo" src={logo} alt="" />;
  }
  const [bg, fg] = badgeColours(client.Key);
  return (
    <span aria-hidden="true" className={`badge${size ? " " + size : ""}`} style={{ "--b": bg, "--f": fg } as CSSProperties}>
      {initials(client.Title)}
    </span>
  );
}

/** "Tight · 23 days", "12 days late", or the plain day count. */
export function DeadlineChip({ job, today = todayIso() }: { job: Job; today?: string }) {
  const { state, days } = jobState(job, today);
  if (state === "overdue") return <span className="chip red">{deadlineLabel(days)}</span>;
  if (state === "tight") return <span className="chip amber">{deadlineLabel(days)}</span>;
  if (state === "ok") return <span className="muted" style={{ fontSize: 13 }}>{deadlineLabel(days)}</span>;
  return null;
}

export type IconName =
  | "check" | "close" | "search" | "left" | "right" | "alert" | "plan" | "clients" | "groups" | "settings" | "sun" | "moon"
  | "plus" | "grip" | "mail" | "print" | "download" | "spark" | "home" | "clock" | "chart" | "building" | "list" | "flag" | "up" | "down" | "letter" | "refresh" | "copy" | "cog" | "layout" | "user" | "box" | "bank" | "coins" | "calc" | "book" | "scale" | "form" | "edit" | "briefcase" | "menu" | "star" | "sliders" | "folder" | "file" | "tree" | "cal31" | "reply" | "replyAll" | "forward" | "trash" | "junk" | "popout" | "more" | "pin" | "link" | "branch" | "phone" | "mic" | "note" | "calendar" | "eye";

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": true } as const;
  const stroke = { stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  switch (name) {
    case "cog":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    case "phone":
      return <svg {...common}><path d="M3.4 2h2.4l1.2 3-1.5.9a6.6 6.6 0 0 0 3 3l.9-1.5 3 1.2v2.4A1.2 1.2 0 0 1 11.2 13 9.6 9.6 0 0 1 2.2 3.2 1.2 1.2 0 0 1 3.4 2z" {...stroke} /></svg>;
    case "mic":
      return <svg {...common}><rect x="6" y="1.8" width="4" height="7.4" rx="2" {...stroke} /><path d="M3.4 7.4a4.6 4.6 0 0 0 9.2 0M8 12v2.2" {...stroke} /></svg>;
    case "note":
      return <svg {...common}><path d="M3 2.2h10v7.6l-3.4 3.6H3z M9.6 13.4V9.8H13" {...stroke} /></svg>;
    case "calendar":
      return <svg {...common}><rect x="2" y="3" width="12" height="11" rx="1.4" {...stroke} /><path d="M2 6.4h12M5.4 1.6v2.6M10.6 1.6v2.6" {...stroke} /></svg>;
    case "branch":
      return <svg {...common}><circle cx="4" cy="3.4" r="1.6" {...stroke} /><circle cx="12" cy="12.6" r="1.6" {...stroke} /><path d="M4 5v3.6a3 3 0 0 0 3 3h3.4" {...stroke} /></svg>;
    case "folder":
      return <svg {...common}><path d="M1.8 4.2a1 1 0 0 1 1-1h3.3l1.5 1.6h5.6a1 1 0 0 1 1 1v6.9a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z" {...stroke} /></svg>;
    case "file":
      return <svg {...common}><path d="M4 1.8h5.2l3 3v8.4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1z M9 1.8v3.2h3.2" {...stroke} /></svg>;
    case "briefcase":
      return <svg {...common}><rect x="1.8" y="4.6" width="12.4" height="9" rx="1.6" {...stroke} /><path d="M5.6 4.6V3.3a1 1 0 0 1 1-1h2.8a1 1 0 0 1 1 1v1.3M1.8 8.6h12.4" {...stroke} /></svg>;
    case "form":
      return <svg {...common}><path d="M3.5 1.8h9v12.4h-9z" {...stroke} /><path d="M5.5 4.5h2.5M5.5 7h5M5.5 9.5h5M5.5 12h3" {...stroke} /><rect x="9.3" y="3.6" width="1.8" height="1.8" rx=".3" {...stroke} /></svg>;
    case "edit":
      return <svg {...common}><path d="M10.8 2.3l2.9 2.9-7.9 7.9-3.5.6.6-3.5z" {...stroke} /><path d="M9.3 3.8l2.9 2.9" {...stroke} /></svg>;
    case "layout":
      return <svg {...common}><rect x="2" y="2.5" width="5" height="11" rx="1.2" {...stroke} /><rect x="9" y="2.5" width="5" height="4.5" rx="1.2" {...stroke} /><rect x="9" y="9" width="5" height="4.5" rx="1.2" {...stroke} /></svg>;
    case "user":
      return <svg {...common}><circle cx="8" cy="5" r="2.7" {...stroke} /><path d="M2.5 14c.5-3 2.7-4.5 5.5-4.5s5 1.5 5.5 4.5" {...stroke} /></svg>;
    case "box":
      return <svg {...common}><path d="M2 5l6-3 6 3v6l-6 3-6-3V5zM2 5l6 3 6-3M8 8v6" {...stroke} /></svg>;
    case "bank":
      return <svg {...common}><path d="M1.5 6L8 2l6.5 4M3 6.5V12M6 6.5V12M10 6.5V12M13 6.5V12M1.5 14h13" {...stroke} /></svg>;
    case "coins":
      return <svg {...common}><ellipse cx="6" cy="5" rx="4" ry="2" {...stroke} /><path d="M2 5v3c0 1.1 1.8 2 4 2M2 8v3c0 1.1 1.8 2 4 2s4-.9 4-2M10 7.2c2.2 0 4 .9 4 2v3c0 1.1-1.8 2-4 2" {...stroke} /></svg>;
    case "calc":
      return <svg {...common}><rect x="3" y="1.5" width="10" height="13" rx="1.8" {...stroke} /><path d="M5.5 4.5h5M5.5 8h.01M8 8h.01M10.5 8h.01M5.5 11h.01M8 11h.01M10.5 11h.01" {...stroke} /></svg>;
    case "book":
      return <svg {...common}><path d="M2.5 2.5h4.2c.8 0 1.3.5 1.3 1.3V14c0-.7-.5-1.2-1.3-1.2H2.5V2.5zM13.5 2.5H9.3c-.8 0-1.3.5-1.3 1.3V14c0-.7.5-1.2 1.3-1.2h4.2V2.5z" {...stroke} /></svg>;
    case "scale":
      return <svg {...common}><path d="M8 2v12M4 14h8M2.5 4.5h11M4.5 4.5L2 9.5a2.5 2 0 005 0l-2.5-5zM11.5 4.5L9 9.5a2.5 2 0 005 0l-2.5-5z" {...stroke} /></svg>;
    case "check":
      return <svg {...common}><path d="M3 8.5l3 3 7-7" {...stroke} /></svg>;
    case "tree":
      return <svg {...common}><path d="M8 1.6l3.4 4.1H9.8l3.4 3.9h-1.9l2.7 3.4H2l2.7-3.4H2.8l3.4-3.9H4.6L8 1.6zM8 13v1.8" {...stroke} /></svg>;
    case "cal31":
      return <svg {...common}><rect x="2.5" y="3" width="11" height="10.5" rx="1.8" {...stroke} /><path d="M2.5 6h11M5.5 1.8v2.4M10.5 1.8v2.4" {...stroke} /><text x="8" y="12.1" textAnchor="middle" fontSize="5.2" fontWeight="700" fill="currentColor" stroke="none">31</text></svg>;
    case "pin":
      return <svg {...common}><path d="M9.6 1.9l4.5 4.5-1.6.5-2.3 2.3.3 3-1.3 1.3-2.4-2.4L3.4 14.5M5.4 9.7L3 7.3l1.3-1.3 3 .3 2.3-2.3.5-1.6" {...stroke} /></svg>;
    case "link":
      return <svg {...common}><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.3-2.3a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7l.9-.9" {...stroke} /></svg>;
    case "star":
      return <svg {...common}><path d="M8 2.2l1.75 3.6 3.95.55-2.86 2.78.68 3.94L8 11.2l-3.52 1.87.68-3.94L2.3 6.35l3.95-.55L8 2.2z" {...stroke} /></svg>;
    case "sliders":
      return <svg {...common}><path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" {...stroke} /><circle cx="10" cy="4.5" r="1.5" {...stroke} /><circle cx="6" cy="11.5" r="1.5" {...stroke} /></svg>;
    case "menu":
      return <svg {...common}><path d="M2.5 4h11M2.5 8h11M2.5 12h11" {...stroke} /></svg>;
    case "close":
      return <svg {...common}><path d="M4 4l8 8M12 4l-8 8" {...stroke} /></svg>;
    case "search":
      return <svg {...common}><circle cx="7" cy="7" r="4.5" {...stroke} /><path d="M10.5 10.5L14 14" {...stroke} /></svg>;
    case "left":
      return <svg {...common}><path d="M10 3L5 8l5 5" {...stroke} /></svg>;
    case "right":
      return <svg {...common}><path d="M6 3l5 5-5 5" {...stroke} /></svg>;
    case "alert":
      return <svg {...common}><path d="M8 2l6.5 11.5h-13L8 2z" {...stroke} /><path d="M8 7v3M8 12v.01" {...stroke} /></svg>;
    case "plan":
      return <svg {...common}><rect x="2" y="3" width="12" height="11" rx="2" {...stroke} /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" {...stroke} /></svg>;
    case "clients":
      return <svg {...common}><circle cx="6" cy="5.5" r="2.5" {...stroke} /><path d="M1.5 14c.4-2.6 2.2-4 4.5-4s4.1 1.4 4.5 4M11 3.2a2.4 2.4 0 010 4.6M12.5 10.3c1.2.5 1.9 1.7 2 3.7" {...stroke} /></svg>;
    case "groups":
      return <svg {...common}><rect x="1.5" y="2" width="5.5" height="5.5" rx="1.5" {...stroke} /><rect x="9" y="2" width="5.5" height="5.5" rx="1.5" {...stroke} /><rect x="5.25" y="9" width="5.5" height="5.5" rx="1.5" {...stroke} /></svg>;
    case "settings":
      return <svg {...common}><circle cx="8" cy="8" r="2.2" {...stroke} /><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" {...stroke} /></svg>;
    case "sun":
      return <svg {...common}><circle cx="8" cy="8" r="3" {...stroke} /><path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1" {...stroke} /></svg>;
    case "moon":
      return <svg {...common}><path d="M13.5 9.5A5.5 5.5 0 016.5 2.5a5.5 5.5 0 107 7z" {...stroke} /></svg>;
    case "refresh":
      return <svg {...common}><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" {...stroke} /><path d="M12.5 1.8v2.8H9.7" {...stroke} /></svg>;
    case "letter":
      return <svg {...common}><path d="M4 1.8h5.5L12.5 5v9.2H4z" {...stroke} /><path d="M9.3 1.8V5h3.2M6 8h4.5M6 10.5h4.5" {...stroke} /></svg>;
    case "mail":
      return <svg {...common}><rect x="1.5" y="3" width="13" height="10" rx="2" {...stroke} /><path d="M2 4.5l6 4.5 6-4.5" {...stroke} /></svg>;
    case "reply":
      return <svg {...common}><path d="M6.5 3.5L2.5 7.5l4 4" {...stroke} /><path d="M2.8 7.5h6.7a4 4 0 0 1 4 4v1" {...stroke} /></svg>;
    case "replyAll":
      return <svg {...common}><path d="M8 3.5L4 7.5l4 4M4.5 3.5L.8 7.5l3.7 4" {...stroke} /><path d="M4.3 7.5h5.7a4 4 0 0 1 4 4v1" {...stroke} /></svg>;
    case "forward":
      return <svg {...common}><path d="M9.5 3.5l4 4-4 4" {...stroke} /><path d="M13.2 7.5H6.5a4 4 0 0 0-4 4v1" {...stroke} /></svg>;
    case "trash":
      return <svg {...common}><path d="M2.5 4.2h11M6.3 4V2.4h3.4V4M4 4.2l.7 9.4h6.6l.7-9.4M6.7 6.7v4.4M9.3 6.7v4.4" {...stroke} /></svg>;
    case "junk":
      return <svg {...common}><circle cx="8" cy="8" r="6" {...stroke} /><path d="M3.8 3.8l8.4 8.4" {...stroke} /></svg>;
    case "popout":
      return <svg {...common}><path d="M9.5 2h4.5v4.5M14 2L8 8" {...stroke} /><path d="M12.5 9.5v3.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1h3.5" {...stroke} /></svg>;
    case "more":
      return <svg {...common}><circle cx="3.5" cy="8" r="1.1" fill="currentColor" /><circle cx="8" cy="8" r="1.1" fill="currentColor" /><circle cx="12.5" cy="8" r="1.1" fill="currentColor" /></svg>;
    case "eye":
      return <svg {...common}><path d="M1.2 8S3.6 3.5 8 3.5 14.8 8 14.8 8 12.4 12.5 8 12.5 1.2 8 1.2 8Z" {...stroke} /><circle cx="8" cy="8" r="2.1" {...stroke} /></svg>;
    case "print":
      return <svg {...common}><path d="M4 6V1.5h8V6M4 12H2.5a1 1 0 01-1-1V7a1 1 0 011-1h11a1 1 0 011 1v4a1 1 0 01-1 1H12" {...stroke} /><rect x="4" y="9.5" width="8" height="5" rx="0.5" {...stroke} /></svg>;
    case "download":
      return <svg {...common}><path d="M8 2v8M4.5 7L8 10.5 11.5 7M2.5 13.5h11" {...stroke} /></svg>;
    case "up":
      return <svg {...common}><path d="M3 10l5-5 5 5" {...stroke} /></svg>;
    case "down":
      return <svg {...common}><path d="M3 6l5 5 5-5" {...stroke} /></svg>;
    case "clock":
      return <svg {...common}><circle cx="8" cy="8" r="6" {...stroke} /><path d="M8 4.5V8l2.5 1.5" {...stroke} /></svg>;
    case "chart":
      return <svg {...common}><path d="M2.5 13.5h11M4.5 11V8M8 11V4.5M11.5 11V6.5" {...stroke} /></svg>;
    case "building":
      return <svg {...common}><path d="M3 14V3.5l5-2 5 2V14M1.5 14h13M6 6h1M9 6h1M6 9h1M9 9h1M7 14v-2.5h2V14" {...stroke} /></svg>;
    case "list":
      return <svg {...common}><path d="M6 4h7.5M6 8h7.5M6 12h7.5M2.5 4h.01M2.5 8h.01M2.5 12h.01" {...stroke} /></svg>;
    case "flag":
      return <svg {...common}><path d="M3.5 14.5V2M3.5 2.5h8l-1.5 3 1.5 3h-8" {...stroke} /></svg>;
    case "home":
      return <svg {...common}><path d="M2 7.5L8 2.5l6 5M3.5 6.5V13.5h3.5v-4h2v4h3.5V6.5" {...stroke} /></svg>;
    case "spark":
      return <svg {...common}><path d="M8 1.5l1.4 4.1 4.1 1.4-4.1 1.4L8 12.5l-1.4-4.1L2.5 7l4.1-1.4L8 1.5zM13 11l.6 1.4L15 13l-1.4.6L13 15l-.6-1.4L11 13l1.4-.6L13 11z" {...stroke} /></svg>;
    case "plus":
      return <svg {...common}><path d="M8 3v10M3 8h10" {...stroke} /></svg>;
    case "copy":
      return <svg {...common}><rect x="5.5" y="5.5" width="8" height="8" rx="1.6" {...stroke} /><path d="M10.5 3.5v-.4a1.6 1.6 0 0 0-1.6-1.6H3.6A1.6 1.6 0 0 0 2 3.1v5.3a1.6 1.6 0 0 0 1.6 1.6h.4" {...stroke} /></svg>;
    case "grip":
      return <svg {...common}><g fill="currentColor"><circle cx="6" cy="4" r="1.1" /><circle cx="10" cy="4" r="1.1" /><circle cx="6" cy="8" r="1.1" /><circle cx="10" cy="8" r="1.1" /><circle cx="6" cy="12" r="1.1" /><circle cx="10" cy="12" r="1.1" /></g></svg>;
  }
}

export function Brand() {
  return (
    <a className="brand" href="#/home" aria-label="Xproflow, home">
      <span className="brand-logo" role="img" aria-label="Xproflow" />
    </a>
  );
}

export function companiesHouseUrl(number?: string): string | undefined {
  return number ? `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(number)}` : undefined;
}


export type TabItem = { key: string; label: string; to: string; badge?: number };
export type TabGroup = { label: string; items: TabItem[] };
/** Two rows of tabs: the main row has a handful of groups, and the row under it has the views in the group you're in (shown only when the group has more than one).
 *  Every view keeps its own address, so older links and bookmarks still land on the right screen. */
/** Sections whose views are ways of looking at the same thing: shown as a block of buttons rather than a list of pages. */
export const VIEW_BUTTONS: Record<string, Record<string, IconName>> = {
  jobs: { list: "list", board: "layout", workload: "clients" },
  // the Tasks views are buttons; Projects, Done and Notes stay as pages listed under them
  tasks: { tasks: "list", board: "layout", timeline: "chart", map: "spark" },
  // Plan: the calendar views are buttons; Deadlines, Months ahead, Payroll and Timesheet stay as pages under them
  plan: { today: "sun", week: "plan", month: "cal31", rolling: "layout" },
  // Comms: its six views are buttons; reminders, receipt requests, the notes inbox and settings stay as pages under them
  comms: { all: "home", mail: "mail", flagged: "flag", letters: "letter", meetings: "clients", documents: "folder" },
  // Compliance: the board, the list and the audit trail are buttons; the registers stay as pages under them
  compliance: { "c-board": "layout", "c-list": "list", "c-audit": "clock" },
  // Sales: its six pages are buttons; letters and onboarding and clients' tax reminders stay as pages under them
  sales: { overview: "home", pipeline: "layout", leads: "user", proposals: "letter", billing: "coins", "s-reports": "chart" },
  // Work: Co Sec's three views are buttons, as Jobs' are (Working papers' lists have names too long for a button)
  cosec: { overview: "home", filings: "letter", companies: "building" },
};
const SECTION_ICONS: Record<string, IconName> = { Clients: "clients", "Practice view": "layout", Chase: "mail", "Action Centre": "check", Plan: "plan", Jobs: "briefcase", Sales: "chart", Settings: "cog", AML: "scale", Compliance: "scale", Email: "mail", Comms: "letter", Tasks: "check", Reports: "chart",
  "Working papers": "list", Tax: "calc", Payroll: "coins", "Co Sec": "building", Reporting: "chart", "Freedom Plans": "flag", "Tax planning": "calc" };
export function GroupedTabs({ groups, current, label, heading, plain, menu, itemKey }: { groups: TabGroup[]; current: string; label: string; heading?: string; plain?: boolean; menu?: boolean; itemKey?: string }) {
  const wideScreen = useMedia("(min-width: 721px)");
  const active = groups.find((g) => g.items.some((i) => i.key === current)) || groups[0];
  const item = active.items.find((i) => i.key === current) || active.items[0];
  const nav = useRef<HTMLElement>(null);
  const slot = useStripSlot();
  const bandEl = useBandSlot();
  const [layout] = usePracticeLayout();
  // the new look, tried a section at a time (Home has it already)
  useNewLookPage(itemKey && itemKey !== "home" && !WORK_KEYS.has(itemKey) ? itemKey : "");
  const lookSwitch = itemKey && itemKey !== "home" && !WORK_KEYS.has(itemKey) ? <NewLookSwitch item={itemKey} label={label} /> : null;
  // when the row of tabs plus the views for the tab you are on do not fit, the views fold into a drop-down; the tabs scroll sideways with a fade
  const rowRef = useRef<HTMLDivElement>(null);
  const subsWidth = useRef(0);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const el = rowRef.current, navEl = nav.current;
    if (!el || !navEl) return;
    const measure = () => {
      const subsEl = el.querySelector<HTMLElement>(".page-tabs-subs");
      if (subsEl && subsEl.offsetWidth) subsWidth.current = subsEl.offsetWidth;
      const nameEl = el.querySelector<HTMLElement>(".page-tabs-name");
      // the tabs' own width (the row itself stretches to fill the space, so its scroll width says nothing about what the tabs need)
      const gap = parseFloat(getComputedStyle(navEl).columnGap) || 0;
      const tabs = Array.from(navEl.children).reduce((sum, t) => sum + (t as HTMLElement).offsetWidth, 0) + gap * Math.max(0, navEl.children.length - 1);
      const need = (nameEl?.offsetWidth || 0) + tabs + subsWidth.current + 56 + 22 + 40;
      setCompact(subsWidth.current > 0 && el.clientWidth < need);
      const room = navEl.scrollWidth - navEl.clientWidth;
      navEl.dataset.clip = room <= 1 ? "" : navEl.scrollLeft <= 1 ? "end" : navEl.scrollLeft >= room - 1 ? "start" : "both";
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    navEl.addEventListener("scroll", measure, { passive: true });
    return () => { ro.disconnect(); navEl.removeEventListener("scroll", measure); };
  }, [active.label, current, layout, bandEl, compact]);
  useEffect(() => { const el = nav.current?.querySelector<HTMLElement>("[aria-current]"); if (el && nav.current && nav.current.scrollWidth > nav.current.clientWidth) nav.current.scrollLeft = el.offsetLeft - (nav.current.clientWidth - el.offsetWidth) / 2; }, [current]);
  const badge = (n?: number) => (n ? <span className="chip amber" style={{ marginLeft: 6 }}>{n}</span> : null);
  const count = (g: TabGroup) => g.items.reduce((n, i) => n + (i.badge || 0), 0);
  const subs = active.items.map((i) => <a key={i.key} href={i.to} aria-current={current === i.key ? "page" : undefined}>{i.label}{badge(i.badge)}</a>);
  // tabs that sit inside another section's page (the Client portal, inside Settings): a plain row
  if (plain) {
    return (
      <div className="grouped-tabs">
        <nav className="tabs" aria-label={label} ref={nav}>
          {groups.map((g) => <a key={g.label} href={g.items[0].to} aria-current={g === active ? "page" : undefined}>{g.label}{badge(count(g))}</a>)}
        </nav>
        {active.items.length > 1 && <nav className="subtabs" aria-label={`${label}: ${active.label}`} style={{ marginTop: 10 }}>{subs}</nav>}
      </div>
    );
  }
  // the page is headed with the view you are on
  const title = heading ? (item.label === "Overview" ? `${heading} overview` : item.label) : "";
  const head = title ? <div className="grouped-tabs"><div className="page-head"><h1>{title}</h1></div></div> : null;
  const icon = SECTION_ICONS[label] || "list";
  // a section with a single page (Practice view): its name sits in the row along the top of the page, or heads the page
  const single = groups.length === 1 && groups[0].items.length === 1;
  // (a Work or Advisory section keeps its panel even with one page: every section there has one, in the same place)
  if (single && layout === "side" && slot && !(itemKey && WORK_KEYS.has(itemKey))) return <div className="page-head"><h1>{label}</h1></div>;
  // the section's pages live in the top menu's drop-down: no second row on a computer, one slim button on a phone
  if (menu && !(layout === "side" && slot)) {
    return (
      <>
        {!wideScreen && (
          <PageMenu groups={groups} current={current} label={label} className="pm-bar">
            <Icon name={icon} size={18} /><span className="pm-bar-name">{label}</span>{active.items.length > 1 || groups.length > 1 ? <span className="pm-bar-here">{groups.length > 1 && active.items.length > 1 ? `${active.label} · ${item.label}` : item.label}</span> : null}
          </PageMenu>
        )}
        {head}
      </>
    );
  }
  // a Work or Advisory section with one page has nothing to choose between on a phone (its menu at the foot names it)
  if (single && !wideScreen && itemKey && WORK_KEYS.has(itemKey)) return null;
  // "List down the left": the section's views in the panel on the left, as on the Work pages
  if (layout === "side" && slot) {
    return (
      <>
        {createPortal(
          <nav className="rail" aria-label={label}>
            <div className="rail-head"><span className="rail-icon" aria-hidden="true"><Icon name={icon} size={18} /></span><strong>{label}</strong>{itemKey && MENU_PREF_ITEMS.includes(itemKey) && <MenuPrefsButton itemKey={itemKey} />}</div>
            {lookSwitch}
            <SideFavourites />
            {itemKey && VIEW_BUTTONS[itemKey] && (
              <div className="rail-btns" role="group" aria-label={`${label} views`}>
                {groups.flatMap((g) => g.items).filter((i) => VIEW_BUTTONS[itemKey][i.key]).map((i) => (
                  <a key={i.key} className="rail-btn" href={i.to} aria-current={current === i.key ? "page" : undefined}>
                    <Icon name={VIEW_BUTTONS[itemKey][i.key]} size={15} /><span>{i.label}</span>
                  </a>
                ))}
              </div>
            )}
            {(itemKey && VIEW_BUTTONS[itemKey] ? groups.filter((g) => !g.items.some((i) => VIEW_BUTTONS[itemKey][i.key])) : groups).map((g) => (
              <div key={g.label} className="rail-group">
                <a className={`rail-link${g.items.length > 1 ? " multi" : ""}${g === active && g.items.length > 1 ? " open" : ""}`} href={g.items[0].to} aria-current={g === active && g.items.length === 1 && current !== NONE_LIT ? "page" : undefined} aria-expanded={g.items.length > 1 ? g === active : undefined}>
                  {g.items.length > 1 && <span className="rail-chev" aria-hidden="true">{g === active ? "▾" : "▸"}</span>}<span className="rail-name">{g.label}</span>{badge(count(g))}
                </a>
                {g === active && g.items.length > 1 && <div className="rail-sub">{subs}</div>}
              </div>
            ))}
            {itemKey === "clients" && <ClientViewsSection />}
            <div className="rail-extra" ref={setMenuExtraSlot} />
          </nav>, slot)}
        {head}
      </>
    );
  }
  // "Tabs on the page": the section's name and views along the top of the white page
  const many = active.items.length > 4;
  const row = (
    <div className="page-tabs" ref={rowRef}>
      <span className="page-tabs-name"><Icon name={icon} size={20} />{label}</span>{lookSwitch}
      {!single && (
        <nav className="page-tabs-nav" aria-label={label} ref={nav}>
          {groups.map((g) => <a key={g.label} href={g.items[0].to} aria-current={g === active && current !== NONE_LIT ? "page" : undefined}>{g.label}{badge(count(g))}</a>)}
        </nav>
      )}
      {active.items.length > 1 && !many && (compact
        ? <MoreMenu className="page-tabs-view" label={item.label} items={active.items.map((i) => ({ label: i.label, href: i.to, current: current === i.key }))} />
        : <div className="page-tabs-subs"><span className="page-tabs-seg-label">{active.label}<Icon name="right" size={13} /></span><nav className="page-tabs-seg" aria-label={`${label}: ${active.label}`}>{subs}</nav></div>)}
      {many && <nav className="page-tabs-seg page-tabs-seg-end" aria-label={`${label}: ${active.label}`}>{subs}</nav>}
    </div>
  );
  return (
    <>
      {bandEl ? createPortal(row, bandEl) : row}
      {many && <nav className="page-tabs-more page-tabs-under" aria-label={`${label}: ${active.label}`}>{subs}</nav>}
      {head}
    </>
  );
}

/** The title row for a section with one page (its name along the top of the page, or heading the page). */
export function SectionTitle({ label, to }: { label: string; to: string }) {
  return <GroupedTabs groups={[{ label, items: [{ key: "", label, to }] }]} current="" label={label} />;
}

/** A menu item's page heading: its views as tabs along the top, and the view's options beside them. Which item and view
 *  come from the address, so every page under an item shows the same row. */
/** Tells GroupedTabs that none of its pages is the one open (a saved client view is). */
const NONE_LIT = "__none";
export function ItemTabs({ item }: { item?: string }) {
  const { parts, query } = useRoute();
  const at = locate(parts);
  const it = navItem(item || at?.item || "") || navItem(at?.item || "plan")!;
  // a saved client view is lit in its own section of the menu, not under All clients
  const current = at?.item === it.key && !(it.key === "clients" && query.get("view")) ? at.key : at?.item === it.key ? NONE_LIT : "";
  return <GroupedTabs groups={it.views} current={current} label={it.label} itemKey={it.key} />;
}

/** Older callers: a section's tabs are now its menu item's row. */
export function SectionTabs(_: { groups: TabGroup[]; current: string; label: string; heading?: string }) {
  return <ItemTabs />;
}

/** The two Clients pages: client groups, and the full list. */
export function ClientsTabs({ current }: { current: "groups" | "all" }) {
  const groups: TabGroup[] = [{ label: "Groups", items: [{ key: "groups", label: "Groups", to: "#/clients" }] }, { label: "All clients", items: [{ key: "all", label: "All clients", to: "#/clients/all" }] }];
  return <SectionTabs groups={groups} current={current} label="Clients" />;
}

/** Pages listed down the left in groups (used where a section has too many pages for a row of tabs, such as Settings).
 *  On a phone the list becomes a drop-down at the top. */
export function SideTabs({ groups, current, label, children }: { groups: TabGroup[]; current: string; label: string; children: ReactNode }) {
  const all = groups.flatMap((g) => g.items);
  const here = all.find((i) => i.key === current) || all[0];
  return (
    <div className="side-shell">
      <aside className="side-tabs" aria-label={label}>
        <label className="side-select">
          <span className="sr-only">{label}: choose a page</span>
          <select className="input" value={here.to} onChange={(e) => { window.location.hash = e.target.value; }}>
            {groups.map((g) => <optgroup key={g.label} label={g.label}>{g.items.map((i) => <option key={i.key} value={i.to}>{i.label}</option>)}</optgroup>)}
          </select>
        </label>
        <nav aria-label={label}>
          {groups.map((g) => (
            <div key={g.label} className="side-group">
              <h3>{g.label}</h3>
              {g.items.map((i) => <a key={i.key} href={i.to} aria-current={i.key === here.key ? "page" : undefined}><span>{i.label}</span>{i.badge ? <span className="chip amber">{i.badge}</span> : null}</a>)}
            </div>
          ))}
        </nav>
      </aside>
      <div className="side-main">{children}</div>
    </div>
  );
}

/** The Plan section's heading and its views. */
/** Set while a Plan screen is shown inside another one (Today holds Inbox and Unblock; Done holds History), so the inner one doesn't draw its own heading and tabs. */
export const PlanEmbed = createContext(false);
/** A titled, collapsible block that holds a whole screen. Open when it is the one the link asked for. */
export function PlanSection({ title, id, open, count, children }: { title: string; id: string; open: boolean; count?: number; children: ReactNode }) {
  return (
    <details id={id} className="card pad plan-section" open={open} style={{ marginTop: 12 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 16 }}>{title}{count ? <span className="chip amber" style={{ marginLeft: 8 }}>{count}</span> : null}</summary>
      <div style={{ marginTop: 10 }}><PlanEmbed.Provider value={true}>{children}</PlanEmbed.Provider></div>
    </details>
  );
}
export function PlanTabs(_: { current: "today" | "month" | "rolling" | "inbox" | "unblock" | "overview" | "reports" | "week" | "months" | "deadlines" | "tasks" | "done" | "projects" | "chase" | "history" | "timesheet" | "time" | "payroll" }) {
  const embedded = useContext(PlanEmbed);
  if (embedded) return null;
  return <ItemTabs />;
}

/** A small copy icon: puts `value` on the clipboard and shows a tick for a moment. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(false), 1500);
    return () => window.clearTimeout(t);
  }, [done]);
  const copy = async (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // older browsers, or no permission: the old way
      const t = document.createElement("textarea");
      t.value = value;
      t.setAttribute("readonly", "");
      t.style.position = "fixed";
      t.style.opacity = "0";
      document.body.appendChild(t);
      t.select();
      try { document.execCommand("copy"); } catch { /* nothing more to try */ }
      t.remove();
    }
    setDone(true);
  };
  return (
    <button type="button" className={`copybtn${done ? " done" : ""}`} onClick={copy} aria-label={done ? `${label} copied` : `Copy ${label}`} title={done ? "Copied" : `Copy ${label}`}>
      <Icon name={done ? "check" : "copy"} size={13} />
    </button>
  );
}

const PAPER_SERVICES = new Set(["ACCS_LTD", "ACCS_LLP", "CT600"]);
/** Where a job's working papers are, if it's accounts or a CT600 for a company with a period end. */
export function papersHref(job?: { ClientKey?: unknown; ServiceKey?: unknown; PeriodEnd?: unknown } | null): string | undefined {
  if (!job || !PAPER_SERVICES.has(String(job.ServiceKey || "")) || !job.ClientKey || !job.PeriodEnd) return undefined;
  return href("papers", String(job.ClientKey), String(job.PeriodEnd));
}

/** "Working papers": jumps from a job to that period's papers. */
export function PapersLink({ job, onNavigate }: { job?: { ClientKey?: unknown; ServiceKey?: unknown; PeriodEnd?: unknown } | null; onNavigate?: () => void }) {
  const to = papersHref(job);
  if (!to) return null;
  return <a className="elements-link papers-link" href={to} onClick={(e) => { e.stopPropagation(); onNavigate?.(); }} title="Open the working papers for this period">Working papers →</a>;
}

/** "Elements": the client's page in Iris Elements. Nothing if the client has no link. */
export function ElementsLink({ client, className }: { client?: object | null; className?: string }) {
  const url = elementsUrl(client);
  if (!url) return null;
  return (
    <a className={`elements-link${className ? " " + className : ""}`} href={url} target="_blank" rel="noreferrer noopener"
      onClick={(e) => e.stopPropagation()} title="Open this client in Iris Elements">
      Elements<span aria-hidden="true"> ↗</span><span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export type MoreItem = { label: string; icon?: IconName; title?: string; onClick?: () => void; href?: string; current?: boolean } | "sep";

/** A button that opens a short list of actions or links. The list is drawn over the page rather than inside the second line,
 *  so a line that clips or scrolls its contents never cuts it off. */
export function MoreMenu({ label = "More", items, className = "" }: { label?: ReactNode; items: MoreItem[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDoc = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.(".more-panel, .more-btn")) close(); };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("mousedown", onDoc); window.removeEventListener("keydown", onKey); window.removeEventListener("resize", close); };
  }, [open]);
  return (
    <>
      <button ref={btn} type="button" className={`btn small more-btn ${className}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}<Icon name="down" size={14} />
      </button>
      {open && pos && createPortal(
        <div className="more-panel" role="menu" style={{ top: pos.top, right: pos.right }}>
          {items.map((it, i) => it === "sep" ? <hr key={i} /> : it.href !== undefined ? (
            <a key={i} role="menuitem" href={it.href} title={it.title} aria-current={it.current ? "page" : undefined} onClick={() => setOpen(false)}>{it.icon && <Icon name={it.icon} size={15} />}{it.label}</a>
          ) : (
            <button key={i} type="button" role="menuitem" title={it.title} onClick={() => { setOpen(false); it.onClick?.(); }}>{it.icon && <Icon name={it.icon} size={15} />}{it.label}</button>
          ))}
        </div>, document.body)}
    </>
  );
}
