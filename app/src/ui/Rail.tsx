// The left rail: workspace switch at the top, the workspace's pages as icon-over-label items, pages with several views open a panel beside them.
import { Icon, IconName, useRoute } from "./bits";
import { goToMode } from "./navPrefs";
import { useClientHref } from "./WorkClientBar";
import { modeModules } from "./AreaMenu";
import { MODES, WORKSPACES, navKeyOf, type MenuKind, type Mode } from "../lib/navAreas";
import { itemHref, locate } from "../lib/navItems";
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
    <nav className={`lrail lrail-${mode} lrail-modes-${modesAt} lrail-look-${shows}`} aria-label={`${w.name} menu`}>
      {modesAt === "top" && switcher}
      <a className="lrail-item" href={w.home} aria-current={section === w.homeSection ? "page" : undefined}><span className="lrail-ic"><Icon name="home" size={18} /></span><span>{mode === "advisory" ? "Overview" : "Home"}</span></a>
      {modules.map((k) => {
        const on = here === k;
        const inner = (<><span className="lrail-ic"><Icon name={ICONS[k] || "list"} size={18} /></span><span>{name(k)}</span>{k === "plan" && chase > 0 && <b className="lrail-badge">{chase}</b>}</>);
        return <a key={k} className="lrail-item" href={to(k)} aria-current={on ? "page" : undefined}>{inner}</a>;
      })}
      {modesAt === "bottom" && switcher}
    </nav>
  );
}
