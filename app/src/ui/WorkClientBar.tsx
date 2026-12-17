// In Work mode, the client being worked on sits in a strip just below the navy menu bar, with quick ways to
// their page, working papers and tax return, and a way to switch to another client.
import { useEffect, useState } from "react";
import { fmtDate } from "../lib/domain";
import { useData, useIndex } from "./data";
import { Icon, MoreMenu, href } from "./bits";

/** Pages whose second part is a client key. */
const CLIENT_PAGES = new Set(["clients", "papers", "tax", "reporting", "advisory", "taxplan"]);

const readClient = (): string => { try { return localStorage.getItem("pp.work.client") || ""; } catch { return ""; } };
const keepClient = (k: string) => {
  try {
    localStorage.setItem("pp.work.client", k);
    if (k) { const r = readRecent().filter((x) => x !== k); localStorage.setItem("pp.work.recent", JSON.stringify([k, ...r].slice(0, 6))); }
  } catch { /* this visit only */ }
};
export const readRecent = (): string[] => { try { const v = JSON.parse(localStorage.getItem("pp.work.recent") || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
/** Work on one client from now on (the menu goes to that client's pages). */
export const chooseWorkClient = (k: string) => { keepClient(k); window.dispatchEvent(new Event("pp-menu")); };
/** Back to the overview: no client chosen, so every page shows all clients. */
export const clearWorkClient = () => chooseWorkClient("");
const hashParts = () => window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });

type Lookup = { clientByKey: Map<string, unknown>; schemes: { Key?: unknown; ClientKey?: unknown }[] };

/** The client a page is about, if it is about one. */
function clientOfRoute(parts: string[], l: Lookup): string {
  const [section, a, b] = parts;
  if (CLIENT_PAGES.has(section) && a && l.clientByKey.has(a)) return a;
  if (section === "cosec" && a === "company" && b && l.clientByKey.has(b)) return b;
  if (section === "payroll" && a) { const s = l.schemes.find((x) => x.Key === a); if (s && l.clientByKey.has(String(s.ClientKey))) return String(s.ClientKey); }
  return "";
}

/** Where a menu item goes for a client: their working papers, tax return, Co Sec company, payroll scheme and so on. */
export function clientHref(module: string, clientKey: string, schemes: { Key?: unknown; ClientKey?: unknown }[]): string {
  if (!clientKey) return `#/${module}`;
  if (module === "clients" || CLIENT_PAGES.has(module)) return href(module, clientKey);
  if (module === "cosec") return href("cosec", "company", clientKey);
  if (module === "payroll") { const s = schemes.find((x) => x.ClientKey === clientKey); return s ? href("payroll", String(s.Key)) : "#/payroll"; }
  return `#/${module}`;
}

const ARRIVING = "pp.work.arriving";
/** Set by goToMode (navPrefs). Switching into Work or Advisory reopens the last page you were on there. That page may be about a client you have
 *  since moved on from, so for the first page after the switch the client you last chose wins (see useWorkClient). */

const arriving = (): boolean => { try { return sessionStorage.getItem(ARRIVING) === "1"; } catch { return false; } };
const arrived = () => { try { sessionStorage.removeItem(ARRIVING); } catch { /* fine */ } };

/** Only a pick from the list (or a pasted name) switches client: typing "Brown" must not jump to "Brown" when you
 *  are on the way to "Brown & Co". */
export const pickedFromList = (e: { nativeEvent: Event }): boolean => {
  const t = (e.nativeEvent as InputEvent).inputType;
  return !t || t === "insertReplacementText" || t === "insertFromPaste";
};

/** The client being worked on: the one on the page, or the one last chosen. */
export function useWorkClient(): string {
  const { data } = useData();
  const idx = useIndex();
  const schemes = data.payrollSchemes as { Key?: unknown; ClientKey?: unknown }[];
  const fromRoute = clientOfRoute(hashParts(), { clientByKey: idx.clientByKey, schemes });
  const stored = readClient();
  // just switched workspace onto another client's page: keep the chosen client, and move the page to them
  const redirect = arriving() && !!fromRoute && !!stored && stored !== fromRoute && idx.clientByKey.has(stored);
  if (fromRoute && !arriving()) keepClient(fromRoute);
  useEffect(() => {
    if (!arriving() || !idx.clientByKey.size) return;
    arrived();
    if (redirect) window.location.replace(clientHref(hashParts()[0] || "", stored, schemes));
    else if (fromRoute) keepClient(fromRoute);
  });
  const key = redirect ? stored : fromRoute || stored;
  return key && idx.clientByKey.has(key) ? key : "";
}

/** Where a menu item goes now: that client's page when one is chosen, otherwise the page's overview. A client with none of that work gets a page that says so and offers to add one. */
export function useClientHref(): (module: string) => string {
  const { data } = useData();
  const key = useWorkClient();
  const idx = useIndex();
  return (module: string) => {
    if (!key) return `#/${module}`;
    const c = idx.clientByKey.get(key) as { Kind?: string; CompanyNumber?: string } | undefined;
    const schemes = data.payrollSchemes as { Key?: unknown; ClientKey?: unknown }[];
    if (module === "payroll" && !schemes.some((x) => x.ClientKey === key)) return `#/work/payroll/${encodeURIComponent(key)}`;
    if (module === "tax") {
      const company = !!c && (c.Kind === "Ltd" || c.Kind === "LLP" || !!c.CompanyNumber);
      const has = (idx.jobsByClient.get(key) || []).some((j) => j.ServiceKey === "SA100");
      if (company || !has) return `#/work/tax/${encodeURIComponent(key)}`;
    }
    if (module === "cosec" && !(c && (c.CompanyNumber || c.Kind === "Ltd" || c.Kind === "LLP"))) return `#/work/cosec/${encodeURIComponent(key)}`;
    return clientHref(module, key, schemes);
  };
}

export function WorkClientBar({ section }: { section: string; routeKey?: string }) {
  const { data } = useData();
  const idx = useIndex();
  const [picking, setPicking] = useState(false);
  const [text, setText] = useState("");
  const schemes = data.payrollSchemes as { Key?: unknown; ClientKey?: unknown }[];
  const fromRoute = clientOfRoute(hashParts(), { clientByKey: idx.clientByKey, schemes });
  const key = useWorkClient();
  const to = useClientHref();
  const c = key ? idx.clientByKey.get(key) : undefined;

  const overview = () => {
    const mod = CLIENT_PAGES.has(section) && section !== "clients" ? section : "";
    clearWorkClient();
    window.location.hash = mod ? `#/${mod}` : section === "advisory-overview" ? "#/advisory-overview" : "#/work";
  };
  const choose = (title: string) => {
    const found = data.clients.find((x) => x.Title.toLowerCase() === title.trim().toLowerCase());
    if (!found) return;
    keepClient(found.Key);
    setPicking(false);
    setText("");
    // stay on the same kind of page, for the new client (on Work home and other pages, stay where you are)
    if (fromRoute) window.location.hash = clientHref(section, found.Key, schemes);
    else window.dispatchEvent(new Event("pp-menu"));
  };

  const picker = (
    <form className="wc-pick" onSubmit={(e) => { e.preventDefault(); choose(text); }}>
      <label className="sr-only" htmlFor="wc-client">Client</label>
      <input id="wc-client" list="wc-clients" autoFocus={picking} placeholder="Type a client's name" value={text}
        onChange={(e) => { setText(e.target.value); if (pickedFromList(e) && data.clients.some((x) => x.Title === e.target.value)) choose(e.target.value); }} />
      <datalist id="wc-clients">{data.clients.filter((x) => x.Status !== "Former").map((x) => <option key={x.Key} value={x.Title} />)}</datalist>
      {c && <button type="button" className="btn small" onClick={() => setPicking(false)}>Cancel</button>}
    </form>
  );

  // on every page in Work (a client's working papers and tax return have this banner of their own, so it isn't shown twice)
  if (fromRoute && (section === "papers" || section === "tax")) return null;

  return (
    <header className="paper-top work-client" aria-label="Client you are working on">
      <a className="paper-top-icon" href={c ? href("clients", c.Key) : "#/clients"} title={c ? "Open the client page" : "All clients"} aria-label={c ? "Open the client page" : "All clients"}><Icon name="briefcase" size={20} /></a>
      {!c || picking ? (
        <>{!c && <strong className="wc-name">Choose a client to work on</strong>}{picker}</>
      ) : (
        <>
          <strong className="wc-name">{c.Title}</strong>
          {c.CompanyNumber && <span className="chip mono lg-only">{c.CompanyNumber}</span>}
          {c.YearEnd && <span className="chip lg-only">Year end: {fmtDate(`2000-${c.YearEnd}`, { year: false })}</span>}
          {c.Kind && <span className="chip lg-only">{c.Kind}</span>}
          <a className="chip blue chip-fixed" href={href("clients", c.Key)}>Client page</a>
          <div className="paper-tools wc-tools">
            <a className="btn small paper-tool" href={to("papers")}>Working papers</a>
            <a className="btn small paper-tool" href={to("tax")}>Tax</a>
            <a className="btn small paper-tool" href={to("payroll")}>Payroll</a>
            <a className="btn small paper-tool" href={to("cosec")}>Co Sec</a>
            <button type="button" className="btn small paper-tool" onClick={() => setPicking(true)}>Change client</button>
            <button type="button" className="btn small paper-tool" onClick={overview} title="Stop working on one client: every page shows all clients">Overview</button>
            <MoreMenu className="wc-more" label="Go to" items={[
              { label: "Working papers", href: to("papers") },
              { label: "Tax", href: to("tax") },
              { label: "Payroll", href: to("payroll") },
              { label: "Co Sec", href: to("cosec") },
              "sep",
              { label: "Client page", icon: "user", href: href("clients", c.Key) },
              { label: "Change client", onClick: () => setPicking(true) },
              { label: "Overview (all clients)", onClick: overview },
            ]} />
          </div>
        </>
      )}
    </header>
  );
}
