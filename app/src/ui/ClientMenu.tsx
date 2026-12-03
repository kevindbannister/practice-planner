// A client's own menu. With "List down the left" it fills the second menu (the client's logo and name at the top instead of
// "Clients", and every client page in sections); on a phone it's a button centred under the client's name that opens the same
// menu in the middle of the screen; otherwise its sections are the tabs along the top of the client page.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Client } from "../lib/domain";
import { logoSrc } from "../lib/logo";
import { Icon, IconName, href } from "./bits";
import { usePracticeLayout, useStripSlot } from "./StripSlot";
import { SideFavourites } from "./SideMenuExtras";

export type ClientTab = "overview" | "details" | "fees" | "people" | "work" | "tasks" | "papers" | "timeline" | "memos" | "comms" | "meetings" | "activity" | "portal" | "signing" | "forms" | "invoices" | "tax" | "numbers" | "cis" | "aml" | "clearance" | "disengage";
export type MenuEntry = { key: ClientTab | "stage"; label: string; icon: IconName; to: string; count?: number; tone?: "amber" | "blue" };
export type MenuSection = { label: string; items: MenuEntry[] };

export function clientMenu(c: Client, counts: { jobs: number; tasks: number; letters: number; meetings: number; owing: number }, extra?: MenuEntry, cis = false): MenuSection[] {
  const to = (k: ClientTab) => (k === "overview" ? href("clients", c.Key) : href("clients", c.Key, k));
  const e = (key: ClientTab, label: string, icon: IconName, count?: number): MenuEntry => ({ key, label, icon, to: to(key), count });
  const out: MenuSection[] = [];
  if (extra) out.push({ label: "", items: [extra] });
  out.push(
    { label: "Info", items: [e("overview", "Overview", "home"), e("details", "Details", "list"), e("fees", "Services & fees", "coins"), e("people", "People", "groups")] },
    { label: "Work", items: [e("work", "Jobs", "briefcase", counts.jobs), e("tasks", "Tasks", "check", counts.tasks), e("papers", "Working papers", "book")] },
    { label: "Communication", items: [e("timeline", "Timeline", "clock"), e("memos", "Memos", "edit"), e("comms", "Letters & emails", "mail", counts.letters), e("meetings", "Meetings", "plan", counts.meetings), e("activity", "Activity", "refresh")] },
    { label: "Documents", items: [e("portal", "Portal", "user"), e("signing", "Signing requests", "letter"), e("forms", "Forms", "form")] },
    { label: "Finance", items: [e("invoices", "Invoices", "bank"), e("tax", "Tax payments", "coins", counts.owing), e("numbers", "Numbers", "calc"), ...(cis ? [e("cis", "CIS", "building")] : [])] },
    { label: "Compliance", items: [e("aml", "AML", "scale"), e("clearance", "Professional clearance", "flag"), e("disengage", "Ceasing to act", "close")] },
  );
  return out;
}

/** The client's logo, or a building for a business and a person for an individual. */
export function ClientMark({ client: c, size = 24 }: { client: Client; size?: number }) {
  const logo = logoSrc(c);
  const biz = !!(c.CompanyNumber || (c.Kind && c.Kind !== "Individual"));
  return logo
    ? <span className="cm-mark has-logo" style={{ width: size, height: size }}><img src={logo} alt="" /></span>
    : <span className="cm-mark" style={{ width: size, height: size }} aria-hidden="true"><Icon name={biz ? "building" : "user"} size={Math.round(size * 0.6)} /></span>;
}

function List({ sections, tab, onPick }: { sections: MenuSection[]; tab: string; onPick?: () => void }) {
  return (
    <>
      {sections.map((s, i) => (
        <div key={s.label || i} className="cm-section">
          {s.label && <div className="cm-label">{s.label}</div>}
          {s.items.map((it) => (
            <a key={it.key} href={it.to} className={`cm-item${it.tone ? ` tone-${it.tone}` : ""}`} aria-current={it.key === tab ? "page" : undefined} onClick={onPick}>
              <Icon name={it.icon} size={16} /><span className="cm-name">{it.label}</span>{it.count ? <span className="cm-count">{it.count}</span> : null}
            </a>
          ))}
        </div>
      ))}
    </>
  );
}

/** Where the client menu goes: the second menu ("side"), a centred button on a phone ("phone"), or tabs on the page ("tabs"). */
export function useClientMenuPlace(): "side" | "phone" | "tabs" {
  const [layout] = usePracticeLayout();
  const slot = useStripSlot();
  const [narrow, setNarrow] = useState(() => typeof matchMedia === "function" && matchMedia("(max-width: 720px)").matches);
  useEffect(() => { const m = matchMedia("(max-width: 720px)"); const f = () => setNarrow(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  if (narrow) return "phone";
  return layout === "side" && slot ? "side" : "tabs";
}

export function ClientSideMenu({ client: c, sections, tab }: { client: Client; sections: MenuSection[]; tab: string }) {
  const slot = useStripSlot();
  if (!slot) return null;
  return createPortal(
    <nav className="rail cm-rail" aria-label={`${c.Title} menu`}>
      <a className="cm-back" href={href("clients", "all")}><Icon name="left" size={12} />All clients</a>
      <div className="cm-head"><ClientMark client={c} /><strong title={c.Title}>{c.Title}</strong></div>
      <SideFavourites />
      <List sections={sections} tab={tab} />
    </nav>,
    slot,
  );
}

export function ClientPhoneMenu({ sections, tab }: { sections: MenuSection[]; tab: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLElement>(null);
  const here = sections.flatMap((s) => s.items).find((i) => i.key === tab);
  useEffect(() => { setOpen(false); }, [tab]);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { const t = e.target as Node; if (!box.current?.contains(t) && !menu.current?.contains(t)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", f); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", f); window.removeEventListener("keydown", k); };
  }, [open]);
  return (
    <div className="cm-phone" ref={box}>
      <button type="button" className="cm-phone-btn" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)}>
        {here && <Icon name={here.icon} size={16} />}{here?.label || "Overview"}<Icon name={open ? "up" : "down"} size={14} />
      </button>
      {open && createPortal(<>
        <div className="cm-phone-shade" aria-hidden="true" />
        <nav ref={menu} className="cm-phone-menu" aria-label="Client menu"><List sections={sections} tab={tab} onPick={() => setOpen(false)} /></nav>
      </>, document.body)}
    </div>
  );
}
