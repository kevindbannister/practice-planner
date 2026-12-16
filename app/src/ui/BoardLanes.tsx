// A board split into rows and sub-rows (see lib/boardLanes). Each row folds away on its own; the board inside is whatever the page renders.
import { ReactNode } from "react";
import { Lane } from "../lib/boardLanes";

export function BoardLanes<T>({ lanes, render, noun }: { lanes: Lane<T>[]; render: (items: T[], at: { lane: string; sub?: string }) => ReactNode; noun: [string, string] }) {
  const count = (n: number) => `${n} ${n === 1 ? noun[0] : noun[1]}`;
  return (
    <div className="bl-lanes">
      {lanes.map((l) => (
        <details key={l.key} className="bl-lane" open>
          <summary aria-label={`${l.label}, ${count(l.items.length)}`}><span className="bl-name">{l.label}</span><span className="jb-cnt">{l.items.length}</span></summary>
          <div className="bl-body">
            {l.subs.length ? l.subs.map((s) => (
              <details key={s.key} className="bl-lane bl-sub" open>
                <summary aria-label={`${s.label}, ${count(s.items.length)}`}><span className="bl-name">{s.label}</span><span className="jb-cnt">{s.items.length}</span></summary>
                <div className="bl-body">{render(s.items, { lane: l.key, sub: s.key.slice(l.key.length + 1) })}</div>
              </details>
            )) : render(l.items, { lane: l.key })}
          </div>
        </details>
      ))}
    </div>
  );
}
