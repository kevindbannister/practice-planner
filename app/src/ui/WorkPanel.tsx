// The panel down the left for a Work section (Working papers, Tax, Payroll, Co Sec), in the same place and style as the
// Practice sections' panel. Always in this order: where and for whom (the tax year, where it matters), the views (ways of
// looking at the same list, as buttons), "Needs you" (live counts that filter the list), the kinds of client or record,
// then the occasional tools. Every entry is a link, so a filtered list has its own address and the Back button works.
// On a phone the panel isn't shown: its filters are a row of chips at the top of the page instead.
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./bits";
import { useStripSlot } from "./StripSlot";
import { useMedia } from "./PageMenu";

export type PanelLink = { label: string; to: string; count?: number | string; tone?: "red" | "amber" | "green" | ""; on?: boolean; title?: string };
export type PanelView = { label: string; to: string; icon: IconName; on?: boolean };
export type PanelTool = { label: string; to?: string; onClick?: () => void };
export type PanelSpec = {
  title: string;
  icon: IconName;
  /** whose work (All clients, or the client's name) */
  sub?: string;
  /** a choice that scopes everything in the section, such as the tax year */
  scope?: ReactNode;
  views?: PanelView[];
  groups: { title: string; items: PanelLink[] }[];
  tools?: PanelTool[];
};

/** Whether the panel is showing (a computer-width window with the panel's place on the page). */
export function useWorkPanelShown(): boolean {
  const wide = useMedia("(min-width: 721px)");
  const slot = useStripSlot();
  return wide && !!slot;
}

const badge = (l: PanelLink) => (l.count === undefined || l.count === "" ? null : <span className={`wp-count${l.tone ? ` ${l.tone}` : ""}${l.count === 0 ? " zero" : ""}`}>{l.count}</span>);

export function WorkPanel({ spec }: { spec: PanelSpec }) {
  const slot = useStripSlot();
  const wide = useMedia("(min-width: 721px)");
  // on a phone: the filters as a row of chips on the page
  if (!wide || !slot) {
    const links = spec.groups.flatMap((g) => g.items);
    if (!links.length && !spec.views?.length) return null;
    return (
      <nav className="wp-chips" aria-label={`${spec.title}: show`}>
        {spec.views?.map((v) => <a key={v.to} href={v.to} aria-current={v.on ? "page" : undefined}>{v.label}</a>)}
        {links.map((l) => <a key={l.to + l.label} href={l.to} aria-current={l.on ? "page" : undefined}>{l.label}{badge(l)}</a>)}
      </nav>
    );
  }
  return createPortal(
    <nav className="rail wp" aria-label={spec.title}>
      <div className="rail-head"><span className="rail-icon" aria-hidden="true"><Icon name={spec.icon} size={18} /></span><strong>{spec.title}</strong></div>
      {spec.sub && <div className="wp-sub">{spec.sub}</div>}
      {spec.scope && <div className="wp-scope">{spec.scope}</div>}
      {!!spec.views?.length && (
        <div className="rail-btns" role="group" aria-label={`${spec.title} views`}>
          {spec.views.map((v) => <a key={v.to} className="rail-btn" href={v.to} aria-current={v.on ? "page" : undefined}><Icon name={v.icon} size={15} /><span>{v.label}</span></a>)}
        </div>
      )}
      {spec.groups.filter((g) => g.items.length).map((g) => (
        <div key={g.title} className="wp-group">
          <h2 className="wp-h">{g.title}</h2>
          {g.items.map((l) => (
            <a key={l.to + l.label} className="rail-link wp-link" href={l.to} title={l.title} aria-current={l.on ? "page" : undefined}><span className="rail-name">{l.label}</span>{badge(l)}</a>
          ))}
        </div>
      ))}
      {!!spec.tools?.length && (
        <div className="wp-group wp-tools">
          <h2 className="wp-h">Tools</h2>
          {spec.tools.map((t) => t.to
            ? <a key={t.label} className="wp-tool" href={t.to}>{t.label}</a>
            : <button key={t.label} type="button" className="wp-tool" onClick={t.onClick}>{t.label}</button>)}
        </div>
      )}
    </nav>,
    slot,
  );
}

/** On the page, above the list: which filter is on, and the way back to everything. */
export function ShowingOnly({ label, clear }: { label: string; clear: string }) {
  return <p className="wp-on" role="status">Showing only <strong>{label}</strong> · <a href={clear}>Show all</a></p>;
}
