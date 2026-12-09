// The top of each client page in the V2 layout: a title with the page's question, and a one-line
// summary bar saying what needs attention (worked out in lib/clientPageSay).
import { ReactNode } from "react";
import { Say } from "../lib/clientPageSay";
import { Icon } from "./bits";

export function PageHead({ title, sub, actions }: { title: string; sub: string; actions?: ReactNode }) {
  return (
    <div className="dt-head">
      <h2>{title}</h2>
      <p className="muted">{sub}</p>
      {actions && <span className="dt-head-acts">{actions}</span>}
    </div>
  );
}

const ICON = { ok: "check", warn: "clock", bad: "alert", info: "flag" } as const;

export function SayBar({ say, actions }: { say: Say; actions?: ReactNode }) {
  return (
    <section className={`pg-say ${say.tone}`} role="status" aria-label="Summary">
      <span className="pg-say-ic" aria-hidden="true"><Icon name={ICON[say.tone]} size={15} /></span>
      <span><strong>{say.lead}</strong>{say.rest ? <> {say.rest}</> : null}</span>
      {actions && <span className="pg-say-acts">{actions}</span>}
    </section>
  );
}
