// In Work and Advisory, a strip just below the menu bar says whose work is showing: every client or one client, and
// it always matches the page. The same rule holds in every section: a section's list shows every client; opening
// anything that belongs to a client shows that client, and the menu then opens that client's page in every section
// (in Work and Advisory) until "× All clients" or a section's list.
import { useEffect, useState } from "react";
import { fmtDate, todayIso } from "../lib/domain";
import { serviceSlot } from "../lib/serviceColour";
import { useXeroLinks } from "./XeroSettings";
import { useData, useIndex } from "./data";
import { Icon, MoreMenu, href } from "./bits";
import { FOCUS_SECTIONS, countBySection, crumbOf, focusSection } from "../lib/workFocus";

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
const hashParts = () => window.location.hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });

type Lookup = { clientByKey: Map<string, unknown>; schemes: { Key?: unknown; ClientKey?: unknown }[]; filings?: { Key?: unknown; ClientKey?: unknown }[] };

/** The client a page is about, if it is about one. */
function clientOfRoute(parts: string[], l: Lookup): string {
  const [section, a, b] = parts;
  if (CLIENT_PAGES.has(section) && a && l.clientByKey.has(a)) return a;
  if (section === "cosec" && a === "company" && b && l.clientByKey.has(b)) return b;
  if (section === "cosec" && a === "filing" && b) { const t = (l.filings || []).find((x) => x.Key === b); if (t && l.clientByKey.has(String(t.ClientKey))) return String(t.ClientKey); }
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
  const fromRoute = clientOfRoute(hashParts(), { clientByKey: idx.clientByKey, schemes, filings: data.cosecTx as never });
  const stored = readClient();
  // just switched workspace onto another client's page: keep the chosen client, and move the page to them
  const onList = !fromRoute && !!focusSection(hashParts(), stored);
  const redirect = arriving() && !!stored && idx.clientByKey.has(stored) && ((!!fromRoute && stored !== fromRoute) || onList);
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
export function useClientHref(): (module: string, forKey?: string) => string {
  const { data } = useData();
  const current = useWorkClient();
  const idx = useIndex();
  return (module: string, forKey?: string) => {
    const key = forKey ?? current;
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

export function WorkClientBar({ section, advisoryMode }: { section: string; routeKey?: string; advisoryMode?: boolean }) {
  const { data } = useData();
  const idx = useIndex();
  const [picking, setPicking] = useState(false);
  const [text, setText] = useState("");
  const schemes = data.payrollSchemes as { Key?: unknown; ClientKey?: unknown }[];
  const fromRoute = clientOfRoute(hashParts(), { clientByKey: idx.clientByKey, schemes, filings: data.cosecTx as never });
  const key = useWorkClient();
  const to = useClientHref();
  const c = key && !focusSection(hashParts(), key) ? idx.clientByKey.get(key) : undefined;
  // the mode you are in (a client page or other shared page belongs to whichever mode you opened it from)
  const advisory = advisoryMode ?? (section === "reporting" || section === "advisory" || section === "taxplan" || section === "advisory-overview");
  // a section's list shows every client: arriving on one with a client chosen means every client again
  const onList = !!key && !!focusSection(hashParts(), key);
  useEffect(() => { if (onList) clearWorkClient(); }, [onList]);
  const { tenantFor } = useXeroLinks();
  // the chosen client's open jobs, counted by the section each is done in
  const today = todayIso();
  const counts = countBySection(c ? (idx.openJobs as { ClientKey?: unknown; ServiceKey?: string; Deadline?: string }[])
    .filter((j) => j.ClientKey === c.Key).map((j) => ({ family: serviceSlot(j.ServiceKey), late: !!j.Deadline && j.Deadline < today })) : []);

  // back to every client, in the same section (its list), or the workspace's overview elsewhere
  const overview = () => {
    const mod = FOCUS_SECTIONS.has(section) ? section : "";
    clearWorkClient();
    window.location.hash = mod ? `#/${mod}` : advisory ? "#/advisory-overview" : "#/work";
  };
  const choose = (title: string) => {
    const found = data.clients.find((x) => x.Title.toLowerCase() === title.trim().toLowerCase());
    if (!found) return;
    keepClient(found.Key);
    setPicking(false);
    setText("");
    // stay in the same section, on the new client's page (on Work home and other pages, stay where you are)
    if (fromRoute || FOCUS_SECTIONS.has(section)) window.location.hash = to(section, found.Key);
    else window.dispatchEvent(new Event("pp-menu"));
  };

  const picker = (
    <form className="wc-pick" onSubmit={(e) => { e.preventDefault(); choose(text); }}>
      <label className="sr-only" htmlFor="wc-client">Client</label>
      <input id="wc-client" list="wc-clients" autoFocus={picking} placeholder="Type a client's name" value={text}
        onChange={(e) => { setText(e.target.value); if (pickedFromList(e) && data.clients.some((x) => x.Title === e.target.value)) choose(e.target.value); }} />
      <datalist id="wc-clients">{data.clients.filter((x) => x.Status !== "Former").map((x) => <option key={x.Key} value={x.Title} />)}</datalist>
    </form>
  );

  // on every page in Work (a client's working papers and tax return have this banner of their own, so it isn't shown twice)
  // (and so has a client's Reporting page, once the client is linked to Xero)
  if (fromRoute && (section === "papers" || section === "tax" || (section === "reporting" && !!tenantFor(fromRoute)))) return null;

  const WORK: [string, string][] = [["papers", "Working papers"], ["tax", "Tax"], ["payroll", "Payroll"], ["cosec", "Co Sec"]];
  const ADVISORY: [string, string][] = [["reporting", "Reports"], ["advisory", "Freedom Plan"], ["taxplan", "Tax planning"]];
  const tools = advisory ? ADVISORY : WORK;
  const other = advisory ? WORK : ADVISORY;
  const trail = crumbOf(hashParts(), advisory ? "Advisory" : "Work");
  const badge = (k: string) => {
    const n = counts[k];
    if (!n) return null;
    return <span className={`wc-count${n.late ? " late" : ""}`} aria-label={`${n.open} open${n.late ? `, ${n.late} late` : ""}`}>{n.open}</span>;
  };

  return (
    <header className="paper-top work-client" aria-label="Whose work is showing">
      <nav className="wc-crumb muted" aria-label="Where you are"><span>{trail.mode}</span>{trail.section && <><span aria-hidden="true">›</span><span>{trail.section}</span></>}<span aria-hidden="true">›</span></nav>
      {picking ? picker : (
        <button type="button" className={`wc-focus${c ? " on" : ""}`} aria-haspopup="true" onClick={() => setPicking(true)} title={c ? "Show another client" : "Show one client"}>
          {c ? c.Title : "All clients"}<Icon name="down" size={14} />
        </button>
      )}
      {trail.tab && !picking && <span className="wc-crumb wc-tab muted"><span aria-hidden="true">›</span>{trail.tab}</span>}
      {c && !picking && <button type="button" className="btn small wc-all" onClick={overview} title="Show every client again">× All clients</button>}
      {picking && c && <button type="button" className="btn small" onClick={() => setPicking(false)}>Cancel</button>}
      {!c && !picking && <span className="wc-note muted lg-only">Every client. Open anything that belongs to a client to show just theirs.</span>}
      {c && !picking && (
        <>
          {c.CompanyNumber && <span className="chip mono lg-only">{c.CompanyNumber}</span>}
          {c.YearEnd && <span className="chip lg-only">Year end: {fmtDate(`2000-${c.YearEnd}`, { year: false })}</span>}
          <a className="chip blue chip-fixed" href={href("clients", c.Key)}>Client page</a>
          <div className="paper-tools wc-tools">
            {tools.map(([k, label]) => <a key={k} className="btn small paper-tool" href={to(k)} aria-current={k === section ? "page" : undefined}
              title={counts[k] ? `${counts[k].open} open job${counts[k].open === 1 ? "" : "s"}${counts[k].late ? `, ${counts[k].late} late` : ""}` : undefined}>{label}{badge(k)}</a>)}
            <MoreMenu className="wc-more" label="Go to" items={[
              ...tools.map(([k, label]) => ({ label: counts[k] ? `${label} (${counts[k].open})` : label, href: to(k), current: k === section })),
              "sep",
              ...other.map(([k, label]) => ({ label: counts[k] ? `${label} (${counts[k].open})` : label, href: to(k) })),
              "sep",
              { label: "Client page", icon: "user", href: href("clients", c.Key) },
              { label: "Show another client", onClick: () => setPicking(true) },
              { label: "All clients", onClick: overview },
            ]} />
          </div>
        </>
      )}
    </header>
  );
}
