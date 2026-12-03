// The left rail: workspace switch at the top, the workspace's pages as icon-over-label items, pages with several views open a panel beside them.
import { Icon, IconName, useRoute } from "./bits";
import { goToMode } from "./navPrefs";
import { useClientHref } from "./WorkClientBar";
import { modeModules } from "./AreaMenu";
import { MODES, WORKSPACES, navKeyOf, type MenuKind, type Mode } from "../lib/navAreas";
import { useEffect, useRef, useState } from "react";
import { itemHref, locate, navItem } from "../lib/navItems";
import { useRailLook, useRailModesAt, type RailLook, type RailModesAt } from "../lib/railPref";

const ICONS: Record<string, IconName> = { tasks: "check", compliance: "scale", reports: "chart", plan: "plan", clients: "clients", sales: "chart", comms: "mail", practice: "layout", aml: "scale", papers: "list", tax: "calc", payroll: "coins", cosec: "building", reporting: "chart", advisory: "flag", taxplan: "calc" };
const SHORT: Record<string, string> = { papers: "Papers", advisory: "Plans", practice: "Practice", taxplan: "Tax plan", reporting: "Reports", comms: "Email", compliance: "Comply" };

export function Rail({ section, mode, kind, chase, at, look }: { section: string; mode: Mode; kind: MenuKind; chase: number; at?: RailModesAt; look?: RailLook }) {
  const { parts } = useRoute();
  const here = mode === "practice" ? locate(parts)?.item || navKeyOf(section) : navKeyOf(section);
  const { modules, label } = modeModules(kind, mode);
  const w = WORKSPACES[mode];
  const clientTo = useClientHref();
  const to = (k: string) => (mode !== "practice" ? clientTo(k) : itemHref(k));
  const name = (k: string) => SHORT[k] || label(k);
  const [savedAt] = useRailModesAt();
  const modesAt = at || savedAt;
  const [savedLook] = useRailLook();
  const shows = look || savedLook;
  // hovering over another item shows its pages in a panel beside the rail, so one can be opened straight away
  const [peek, setPeek] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const later = (f: () => void, ms: number) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(f, ms); };
  const open = (k: string) => { if (look || mode !== "practice" || !navItem(k)) { later(() => setPeek(null), 150); return; } later(() => setPeek(k), peek ? 0 : 120); };
  const close = () => later(() => setPeek(null), 220);
  const stay = () => window.clearTimeout(timer.current);
  useEffect(() => { setPeek(null); }, [parts.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => { if (!peek) return; const f = (e: KeyboardEvent) => { if (e.key === "Escape") setPeek(null); }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, [peek]);
  const peeked = peek ? navItem(peek) : undefined;
  const spot = peeked ? locate(parts) : undefined;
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
        <a className="lrail-peek-head" href={peeked.to} role="menuitem"><Icon name={ICONS[peeked.key] || "list"} size={16} /><strong>{peeked.label}</strong></a>
        {peeked.views.map((g) => (
          <div key={g.label} className="lrail-peek-group">
            {g.items.length > 1 && <div className="lrail-peek-label">{g.label}</div>}
            {g.items.map((o) => (
              <a key={o.key} role="menuitem" className="lrail-peek-link" href={o.to} aria-current={spot?.item === peeked.key && spot.key === o.key ? "page" : undefined}>{o.label}</a>
            ))}
          </div>
        ))}
      </div>
    )}
    </>
  );
}
