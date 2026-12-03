// The left rail: workspace switch at the top, the workspace's pages as icon-over-label items, pages with several views open a panel beside them.
import { Icon, IconName, useRoute } from "./bits";
import { PageMenu } from "./PageMenu";
import { goToMode } from "./navPrefs";
import { useClientHref } from "./WorkClientBar";
import { modeModules } from "./AreaMenu";
import { MODES, WORKSPACES, navKeyOf, type MenuKind, type Mode } from "../lib/navAreas";
import { hasMenu, menuEntries, whereIs } from "../lib/sectionMenus";

const ICONS: Record<string, IconName> = { plan: "plan", clients: "clients", sales: "chart", comms: "mail", practice: "layout", aml: "scale", papers: "list", tax: "calc", payroll: "coins", cosec: "building", reporting: "chart", advisory: "flag", taxplan: "calc" };
const SHORT: Record<string, string> = { papers: "Papers", advisory: "Plans", practice: "Practice", taxplan: "Tax plan", reporting: "Reports", comms: "Email" };

export function Rail({ section, mode, kind, chase }: { section: string; mode: Mode; kind: MenuKind; chase: number }) {
  const here = navKeyOf(section);
  const { parts } = useRoute();
  const { modules, label } = modeModules(kind, mode);
  const w = WORKSPACES[mode];
  const clientTo = useClientHref();
  const to = (k: string) => (mode !== "practice" ? clientTo(k) : `#/${k}`);
  const name = (k: string) => SHORT[k] || label(k);
  return (
    <nav className="rail" aria-label={`${w.name} menu`}>
      <div className="rail-modes" role="radiogroup" aria-label="Workspace">
        {MODES.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={`rail-mode mode-${m}${mode === m ? " on" : ""}`} aria-label={WORKSPACES[m].name} title={WORKSPACES[m].name} onClick={() => { if (mode !== m) goToMode(m); }}>
            <Icon name={WORKSPACES[m].icon} size={18} />
          </button>
        ))}
      </div>
      <a className="rail-item" href={w.home} aria-current={section === w.homeSection ? "page" : undefined}><Icon name="home" size={22} /><span>{mode === "advisory" ? "Overview" : "Home"}</span></a>
      {modules.map((k) => {
        const on = here === k;
        const inner = (<><Icon name={ICONS[k] || "list"} size={22} /><span>{name(k)}</span>{k === "plan" && chase > 0 && <b className="rail-badge">{chase}</b>}</>);
        if (hasMenu(k) && (mode === "practice" || k === "plan")) {
          const at = on ? whereIs(k, parts) : { group: "", text: "" };
          return <PageMenu key={k} side groups={menuEntries(k)} current={at.group} here={on} label={name(k)} className="rail-item" title={`${name(k)}: choose a page`}>{inner}</PageMenu>;
        }
        return <a key={k} className="rail-item" href={to(k)} aria-current={on ? "page" : undefined}>{inner}</a>;
      })}
    </nav>
  );
}
