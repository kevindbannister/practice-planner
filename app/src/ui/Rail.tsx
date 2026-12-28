// The left rail: workspace switch at the top, the workspace's pages as icon-over-label items, pages with several views open a panel beside them.
import { VERSION } from "../version";
import { favouritesIn, menuHref, sectionOf, useMenuPrefs } from "../lib/menuPrefs";
import { Icon, IconName, VIEW_BUTTONS, useRoute } from "./bits";
import { goToMode } from "./navPrefs";
import { useClientHref } from "./WorkClientBar";
import { modeModules } from "./AreaMenu";
import { MODES, WORKSPACES, navKeyOf, type MenuKind, type Mode } from "../lib/navAreas";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { itemHref, locate, navItem } from "../lib/navItems";
import { useRailLook, useRailModesAt, type RailLook, type RailModesAt } from "../lib/railPref";
import { UnfoldSide } from "./RailExtras";
import { ClientViewsSection } from "./SideMenuExtras";

const ICONS: Record<string, IconName> = { tasks: "check", compliance: "scale", reports: "chart", plan: "plan", jobs: "briefcase", clients: "clients", sales: "chart", comms: "letter", files: "folder", practice: "layout", aml: "scale", papers: "list", tax: "calc", payroll: "coins", cosec: "building", reporting: "chart", advisory: "flag", taxplan: "calc" };
const SHORT: Record<string, string> = { papers: "Papers", advisory: "Plans", practice: "Practice", taxplan: "Tax plan", reporting: "Reports", comms: "Email", compliance: "Comply" };

export function Rail({ section, mode, kind, chase, at, look }: { section: string; mode: Mode; kind: MenuKind; chase: number; at?: RailModesAt; look?: RailLook }) {
  const { parts } = useRoute();
  const here = mode === "practice" ? locate(parts)?.item || navKeyOf(section) : navKeyOf(section);
  const { modules, label } = modeModules(kind, mode);
  const w = WORKSPACES[mode];
  const clientTo = useClientHref();
  const prefs = useMenuPrefs();
  const to = (k: string) => (mode !== "practice" ? clientTo(k) : menuHref(prefs, k, itemHref(k)));
  const name = (k: string) => SHORT[k] || label(k);
  const [savedAt] = useRailModesAt();
  const modesAt = at || savedAt;
  const [savedLook] = useRailLook();
  const shows = look || savedLook;
  // hovering over another item shows its pages in a panel beside the rail, so one can be opened straight away
  // (not the item you are on: its list is already there, and a second copy over it looked like a different menu)
  const [peek, setPeek] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const later = (f: () => void, ms: number) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(f, ms); };
  const open = (k: string) => { if (look || mode !== "practice" || !navItem(k) || k === here) { later(() => setPeek(null), 150); return; } later(() => setPeek(k), peek ? 0 : 120); };
  const close = () => later(() => setPeek(null), 220);
  const stay = () => window.clearTimeout(timer.current);
  useEffect(() => { setPeek(null); }, [parts.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => { if (!peek) return; const f = (e: KeyboardEvent) => { if (e.key === "Escape") setPeek(null); }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, [peek]);
  const peeked = peek ? navItem(peek) : undefined;
  const spot = peeked ? locate(parts) : undefined;
  const btns = peeked ? VIEW_BUTTONS[peeked.key] : undefined;
  const lit = (key: string) => (peeked && spot?.item === peeked.key && spot.key === key ? "page" as const : undefined);
  const switcher = (
        <div className="lrail-modes" role="radiogroup" aria-label="Workspace">
        {MODES.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={`lrail-mode mode-${m}${mode === m ? " on" : ""}`} aria-label={WORKSPACES[m].name} title={WORKSPACES[m].name} onClick={() => { if (mode !== m) goToMode(m); }}>
            <Icon name={WORKSPACES[m].icon} size={16} />
          </button>
        ))}
      </div>
  );
  return (
    <>
    <nav className={`lrail lrail-${mode} lrail-modes-${modesAt} lrail-look-${shows}`} aria-label={`${w.name} menu`}>
      <UnfoldSide where="rail" />
      {modesAt === "top" && switcher}
      <a className="lrail-item" href={w.home} aria-current={section === w.homeSection ? "page" : undefined}><span className="lrail-ic"><Icon name="home" size={18} /></span><span>{mode === "advisory" ? "Overview" : "Home"}</span></a>
      {modules.map((k) => {
        const on = here === k;
        const inner = (<><span className="lrail-ic"><Icon name={ICONS[k] || "list"} size={18} /></span><span>{name(k)}</span>{k === "plan" && chase > 0 && <b className="lrail-badge">{chase}</b>}</>);
        return <a key={k} className={`lrail-item${peek === k ? " peeking" : ""}`} href={to(k)} aria-current={on ? "page" : undefined}
          onMouseEnter={() => open(k)} onMouseLeave={close} onFocus={() => open(k)} onBlur={close}>{inner}</a>;
      })}
      {modesAt === "bottom" && switcher}
    </nav>
    {peeked && (
      <div className="lrail-peek" role="menu" aria-label={`${peeked.label} pages`} onMouseEnter={stay} onMouseLeave={close} onFocus={stay} onBlur={close}>
        <a className="lrail-peek-head" href={peeked.to} role="menuitem"><span className="rail-icon" aria-hidden="true"><Icon name={ICONS[peeked.key] || "list"} size={16} /></span><strong>{peeked.label}</strong></a>
        {/* the same as the page list itself: the views as buttons, then the other pages under them */}
        {btns && (
          <div className="rail-btns lrail-peek-btns" role="group" aria-label={`${peeked.label} views`}>
            {peeked.views.flatMap((g) => g.items).filter((o) => btns[o.key]).map((o) => (
              <a key={o.key} role="menuitem" className="rail-btn" href={o.to} aria-current={lit(o.key)}>
                <Icon name={btns[o.key]} size={15} /><span>{o.label}</span>
              </a>
            ))}
          </div>
        )}
        {peeked.views.map((g) => ({ ...g, items: btns ? g.items.filter((o) => !btns[o.key]) : g.items })).filter((g) => g.items.length).map((g) => (
          <div key={g.label} className="lrail-peek-group">
            {g.items.length > 1 && <div className="lrail-peek-label">{g.label}</div>}
            {g.items.map((o) => (
              <a key={o.key} role="menuitem" className="lrail-peek-link" href={o.to} aria-current={lit(o.key)}>{o.label}</a>
            ))}
          </div>
        ))}
        {peeked.key === "clients" && <div className="lrail-peek-extra"><ClientViewsSection /></div>}
      </div>
    )}
    </>
  );
}

/**
 * The phone's side menu: ☰ at the top left opens the same menu as the left rail (workspace switch, Home and the workspace's
 * pages), with the views of the page you're on listed under it, so nothing needs a bar along the bottom.
 */
export function PhoneSideMenu({ section, mode, kind, chase }: { section: string; mode: Mode; kind: MenuKind; chase: number }) {
  const { parts } = useRoute();
  const [open, setOpen] = useState(false);
  const spot = mode === "practice" ? locate(parts) : undefined;
  const here = spot?.item || navKeyOf(section);
  const { modules, label } = modeModules(kind, mode);
  const w = WORKSPACES[mode];
  const clientTo = useClientHref();
  const prefs = useMenuPrefs();
  const to = (k: string) => (mode !== "practice" ? clientTo(k) : menuHref(prefs, k, itemHref(k)));
  useEffect(() => { setOpen(false); }, [parts.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", f);
    document.documentElement.setAttribute("data-phone-menu-open", "");
    return () => { window.removeEventListener("keydown", f); document.documentElement.removeAttribute("data-phone-menu-open"); };
  }, [open]);
  const views = mode === "practice" && here ? navItem(here)?.views : undefined;
  // only the favourites for the section you're in, as on a computer
  const favs = favouritesIn(prefs.favourites, sectionOf(typeof window === "undefined" ? "" : window.location.hash));
  return (
    <>
      <button type="button" className="pside-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="menu" size={22} /></button>
      {open && createPortal(
        <div className="pside-wrap">
          <button type="button" className="pside-scrim" aria-label="Close menu" tabIndex={-1} onClick={() => setOpen(false)} />
          <nav className={`pside lrail-${mode}`} aria-label={`${w.name} menu`}>
            <div className="pside-head">
              <div className="pside-modes" role="radiogroup" aria-label="Workspace">
                {MODES.map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={mode === m} className={`pside-mode mode-${m}${mode === m ? " on" : ""}`} onClick={() => { setOpen(false); if (mode !== m) goToMode(m); }}>
                    <Icon name={WORKSPACES[m].icon} size={16} /><span>{WORKSPACES[m].name}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="pside-close" aria-label="Close menu" onClick={() => setOpen(false)}><Icon name="close" size={18} /></button>
            </div>
            {favs.length > 0 && (
              <div className="pside-favs">
                <div className="pside-label"><Icon name="star" size={12} /> Favourites</div>
                {favs.map((f) => <a key={f.to} className="pside-view" href={f.to}>{f.label}</a>)}
              </div>
            )}
            <a className="pside-item" href={w.home} aria-current={section === w.homeSection ? "page" : undefined}><Icon name="home" size={18} /><span>{mode === "advisory" ? "Overview" : "Home"}</span></a>
            {modules.map((k) => (
              <div key={k} className="pside-group">
                <a className="pside-item" href={to(k)} aria-current={here === k ? "page" : undefined}>
                  <Icon name={ICONS[k] || "list"} size={18} /><span>{SHORT[k] === "Comply" ? "Compliance" : label(k)}</span>
                  {k === "plan" && chase > 0 && <b className="pside-badge">{chase}</b>}
                </a>
                {here === k && views && views.flatMap((g) => g.items).length > 1 && (
                  <div className="pside-views">
                    {views.map((g) => (
                      <div key={g.label}>
                        {g.items.length > 1 && views.length > 1 && <div className="pside-label">{g.label}</div>}
                        {g.items.map((o) => <a key={o.key} className="pside-view" href={o.to} aria-current={spot?.key === o.key ? "page" : undefined}>{o.label}</a>)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <div className="pside-ver">Prototype version {VERSION}</div>
          </nav>
        </div>,
        document.body,
      )}
    </>
  );
}
