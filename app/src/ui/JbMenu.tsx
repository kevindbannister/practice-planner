// A Jobs-style page's controls: in the secondary menu on a wide screen with the menu open, otherwise in a fold-out panel
// at the top of the page (a phone, or the menu folded away).
import { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./bits";
import { useMenuExtraSlot } from "./StripSlot";
import { useSideFolded } from "./RailExtras";
import { useMedia } from "./PageMenu";

export function JbMenu({ children, on = 0, label = "Views, filters and layout" }: { children: ReactNode; on?: number; label?: string }) {
  const menuSlot = useMenuExtraSlot();
  const folded = useSideFolded();
  const wide = useMedia("(min-width: 901px)");
  if (menuSlot && wide && !folded) return createPortal(<div className="jb-menu">{children}</div>, menuSlot);
  return (
    <details className="jb-fold">
      <summary><Icon name="sliders" size={16} /> {label}{on ? <span className="jb-fold-n">{on} on</span> : null}</summary>
      <div className="jb-fold-body">{children}</div>
    </details>
  );
}

/** A small due chip in the Jobs style. */
export function DueChip({ tone, children }: { tone: "late" | "soon" | "none" | "ok" | "done" | ""; children: ReactNode }) {
  const cls = tone === "late" ? "overdue" : tone === "soon" ? "soon" : tone === "ok" || tone === "done" ? "done" : "none";
  return <span className={`jb-dl ${cls}`}>{tone === "late" && <Icon name="alert" size={12} />}{tone === "done" && <Icon name="check" size={12} />}<span>{children}</span></span>;
}
