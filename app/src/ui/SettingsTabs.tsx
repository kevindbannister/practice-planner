// Settings: an overview of every set-up screen in groups (like a control panel), and each screen with the groups listed
// down its left side and a way back to the overview. Kept apart from the Settings page so Checks and the Client portal
// can sit inside it without loading every settings screen.
import { ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, IconName, TabGroup, href } from "./bits";
import { usePortal } from "./portalKit";
import { usePracticeLayout, useStripSlot } from "./StripSlot";
import { useMedia } from "./PageMenu";

export const TABS: [string, string][] = [
  ["week", "Your week"], ["firm", "Your firm"], ["client-details", "Client details"], ["appearance", "Appearance"], ["work", "Types of work"], ["task-categories", "Task categories"], ["task-statuses", "Task statuses"], ["automations", "Automations"], ["services", "Services & pricing"], ["fields", "Your own fields"], ["pricing", "Pricing rules"], ["design", "Document design"], ["clearance", "Clearance points"], ["adfin", "Adfin"], ["engagement", "Engagement letters"], ["onboarding", "Onboarding"], ["calendar", "Calendar"], ["companies-house", "Companies House"], ["letters", "Letters and email"], ["forms", "Forms"], ["xero", "Xero"], ["detailedpl", "Detailed P&L"], ["hmrc", "HMRC"], ["cosec", "Co Sec"], ["xama", "Xama"], ["sales", "Sales"], ["backups", "Backups"], ["azure", "Azure settings"],
];
// These have their own pages; they sit inside Settings rather than in the main menu.
export const PAGE_TABS: [string, string, string][] = [["checklists", "Checks", "#/checklists"], ["dependencies", "Dependencies", "#/dependencies"], ["portal", "Client portal", "#/portal"], ["devhub", "Development Hub", "#/devhub"]];

/** Screens that now sit inside another one (pricing rules under Services & pricing, engagement letters under Letters and email). Their old addresses still work. */
export const SETTINGS_ALIAS: Record<string, string> = { pricing: "services", engagement: "letters" };
type Section = { name: string; icon: IconName; hint: string; keys: string[] };
export const SECTIONS: Section[] = [
  { name: "You", icon: "user", hint: "Your hours, look and menu", keys: ["week", "appearance"] },
  { name: "Practice", icon: "building", hint: "The firm, client details, its calendar and backups", keys: ["firm", "client-details", "calendar", "backups", "devhub"] },
  { name: "Jobs", icon: "list", hint: "How work repeats, task categories, checks and order", keys: ["work", "task-categories", "task-statuses", "automations", "fields", "checklists", "dependencies"] },
  { name: "Fees and sales", icon: "coins", hint: "Services, prices and the sales pipeline", keys: ["services", "sales"] },
  { name: "Documents and email", icon: "letter", hint: "Templates, letters, forms and onboarding", keys: ["letters", "design", "clearance", "forms", "onboarding"] },
  { name: "Client portal", icon: "user", hint: "What clients see and send", keys: ["portal"] },
  { name: "Connections", icon: "refresh", hint: "What's set up in Azure, then Xero, HMRC, Companies House and more", keys: ["azure", "xero", "hmrc", "companies-house", "adfin", "cosec", "xama", "detailedpl"] },
];
const page = (k: string) => PAGE_TABS.find(([x]) => x === k);
const labelOf = (k: string) => page(k)?.[1] || TABS.find(([x]) => x === k)?.[1] || k;
const toOf = (k: string) => page(k)?.[2] || href("settings", k);

/** Settings in groups: every screen under one heading. */
export function settingsGroups(portalWaiting = 0): TabGroup[] {
  return SECTIONS.map((g) => ({ label: g.name, items: g.keys.map((k) => ({ key: k, label: labelOf(k), to: toOf(k), badge: k === "portal" ? portalWaiting : 0 })) }));
}

/** The front page of Settings: every group as a card, with a search across them. */
export function SettingsOverview() {
  const waiting = usePortal().overview?.attention.length || 0;
  const [q, setQ] = useState("");
  const f = q.trim().toLowerCase();
  const shown = SECTIONS.map((g) => ({ ...g, keys: g.keys.filter((k) => !f || labelOf(k).toLowerCase().includes(f) || g.name.toLowerCase().includes(f)) })).filter((g) => g.keys.length);
  return (
    <div className="page settings-page set-over">
      <SettingsSideMenu current="" groups={settingsGroups(waiting)} />
      <div className="set-over-head">
        <h1 className="sr-only">Settings</h1>
        <label className="set-search"><Icon name="search" size={16} /><span className="sr-only">Search settings</span><input className="input" placeholder="Search settings" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></label>
      </div>
      <div className="set-grid">
        {shown.map((g) => (
          <section key={g.name} className="card set-card" aria-label={g.name}>
            <h2><Icon name={g.icon} size={18} />{g.name}</h2>
            <p className="muted">{g.hint}</p>
            <nav aria-label={g.name}>
              {g.keys.map((k) => <a key={k} href={toOf(k)}>{labelOf(k)}{k === "portal" && waiting > 0 && <span className="chip amber">{waiting}</span>}<Icon name="right" size={14} /></a>)}
            </nav>
          </section>
        ))}
        {!shown.length && <p className="muted">No settings match "{q}".</p>}
      </div>
    </div>
  );
}

/** A settings screen: the groups down the left (a drop-down on a phone), a way back to the overview, and the screen. */
export function SettingsTabs({ current, children }: { current: string; children?: ReactNode }) {
  const waiting = usePortal().overview?.attention.length || 0;
  const cur = SETTINGS_ALIAS[current] || current;
  const groups = settingsGroups(waiting);
  const here = groups.flatMap((g) => g.items).find((i) => i.key === cur);
  // with "List down the left" beside the left rail, the settings list is the second menu and the screen fills the page
  if (useSettingsSide()) {
    return (
      <div className="page settings-page set-in-side">
        <SettingsSideMenu current={cur} groups={groups} />
        {children}
      </div>
    );
  }
  return (
    <div className="page settings-page">
      <div className="side-shell">
        <aside className="side-tabs" aria-label="Settings">
          <a className="set-back" href="#/settings"><Icon name="left" size={14} /> All settings</a>
          <label className="side-select">
            <span className="sr-only">Settings: choose a page</span>
            <select className="input" value={here?.to || ""} onChange={(e) => { window.location.hash = e.target.value; }}>
              {groups.map((g) => <optgroup key={g.label} label={g.label}>{g.items.map((i) => <option key={i.key} value={i.to}>{i.label}</option>)}</optgroup>)}
            </select>
          </label>
          <nav aria-label="Settings">
            {groups.map((g) => (
              <div key={g.label} className="side-group">
                <h3>{g.label}</h3>
                {g.items.map((i) => <a key={i.key} href={i.to} aria-current={i.key === cur ? "page" : undefined}><span>{i.label}</span>{i.badge ? <span className="chip amber">{i.badge}</span> : null}</a>)}
              </div>
            ))}
          </nav>
        </aside>
        <div className="side-main">{children}</div>
      </div>
    </div>
  );
}

/** True when the settings list goes in the second menu (the list beside the left rail). */
function useSettingsSide(): boolean {
  const [layout] = usePracticeLayout();
  const slot = useStripSlot();
  const wide = useMedia("(min-width: 721px)");
  return layout === "side" && !!slot && wide;
}

/** The settings list in the second menu: a way back to every setting, then each group with its screens. */
function SettingsSideMenu({ current, groups }: { current: string; groups: TabGroup[] }) {
  const slot = useStripSlot();
  const side = useSettingsSide();
  if (!side || !slot) return null;
  return createPortal(
    <nav className="rail set-rail" aria-label="Settings">
      <div className="rail-head"><span className="rail-icon" aria-hidden="true"><Icon name="cog" size={18} /></span><strong>Settings</strong></div>
      <a className="rail-link set-rail-all" href="#/settings" aria-current={current ? undefined : "page"}><Icon name="layout" size={16} /><span className="rail-name">All settings</span></a>
      {groups.map((g) => (
        <div key={g.label} className="set-rail-group">
          <div className="set-rail-label">{g.label}</div>
          {g.items.map((i) => (
            <a key={i.key} className="rail-link" href={i.to} aria-current={i.key === current ? "page" : undefined}>
              <span className="rail-name">{i.label}</span>{i.badge ? <span className="chip amber">{i.badge}</span> : null}
            </a>
          ))}
        </div>
      ))}
    </nav>,
    slot,
  );
}
