// App shell: top bar, save indicator, and routing between pages.
declare const __DEMO__: boolean;
import { SideDrop } from "./SideMenuExtras";
import { menuHref, useMenuPrefs } from "../lib/menuPrefs";
import { QuickAddProvider, useQuickAdd } from "./QuickAdd";
import { OneNoteAutoSync } from "./oneNoteSync";
import { VERSION } from "../version";
import { useBandHidden } from "../lib/bandPref";
import { phoneMenuShown, useRail, usePhoneMenu } from "../lib/railPref";
import { itemHref, locate } from "../lib/navItems";
import { PhoneSideMenu, Rail } from "./Rail";
import { MOBILE_MAX, isPhoneUA, readMode, saveMode } from "../lib/phoneLayout";
import { AreaMenu, AreaPicker, ModeMenu, ModeSwitch, TwoLineAreas, TwoLineModules, modeModules, useMenuKind, useMode } from "./AreaMenu";
import { NavPrefsSync, notePage, useNavState } from "./navPrefs";
import { AdvisoryOverview } from "./AdvisoryOverview";
import { WorkClientBar } from "./WorkClientBar";
import { ModeEntry } from "./ModeEntry";
import { PortalProvider, usePortal } from "./portalKit";
import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties, type ComponentType } from "react";
import { createPortal } from "react-dom";
import { fmtDate, holdAlert, isHoldText, isOnHold, jobState, todayIso } from "../lib/domain";
import { addDays } from "../lib/planning";
import { signOut } from "../lib/auth";
import { Brand, ClientBadge, ClientsTabs, Icon, IconName, href, useRoute } from "./bits";
import { clientTabOf } from "./ClientMenu";
import { useTheme } from "./theme";
import { AREAS, MODULE_LABELS, WORKSPACES, areaOf, isAreaId, isModeKind, navKeyOf, type AreaId } from "../lib/navAreas";
import { useData, useIndex } from "./data";
import { EditorProvider, useEditor } from "./Editors";
import { useChaseCount } from "./chaseCount";
import { SettingsTabs } from "./SettingsTabs";
import { setBandSlot, setStripSlot, usePracticeLayout } from "./StripSlot";
import { RecentBar, SideResizer, UnfoldSide } from "./RailExtras";
import { AdvisoryLine } from "./AdvisoryLine";
import { AppearanceSync, devicePersonal, useSavePersonal } from "./appearanceKit";
import { InvoiceStageTidy } from "./InvoiceStageTidy";
import { CtFirstYearSync } from "./CtFirstYearSync";
import { CompaniesHouseProvider, fmtWhen, useChAlerts, useCompaniesHouse } from "./CompaniesHouse";
import { BackupProvider, useBackupAlert } from "./Backups";
import { CalendarProvider } from "./Calendar";
import { AssistantProvider, useAssistant } from "./Assistant";
import { PageBoundary } from "./ErrorBoundary";
import { setPayrollDemo } from "./payrollDemo";
import { CoSecSync, setCoSecDemo } from "./cosecKit";
import { TimerChip } from "./JobTime";
import { FocusSync, useFocusOn } from "./focusStore";
import { FocusNudge } from "./FocusNudge";
import { AdfinKeepAlive } from "./adfinKit";
import { DesignSync } from "./DesignSync";
import { useSales } from "./salesKit";
import { salesAlerts } from "../lib/sales";
import { onboardingAlerts } from "../lib/onboarding";
import { useOnboarding } from "./onboardingKit";
import { ActionCentrePage, ActionCentreLink, ActionSync } from "./ActionCentre";
import { NotificationWatcher } from "./PopupNotifications";
import { NudgeBell, NudgeRunner } from "./nudgeKit";
import { UpdateNotice } from "./UpdateNotice";
import { engagementAlerts, readEngagementSettings } from "../lib/engagements";
import { KeyboardShortcuts, SearchButton } from "./Search";
import { readSetting } from "./data";
import { aiDefaults } from "../lib/ai";
import { FilesHub } from "./FilesHub";
import { readCommsPrefs } from "../lib/comms";
import { adoptWaitingJobs, initialWaitStages } from "../lib/waiting";

// Each area's page is its own download, fetched the first time it is opened (see build.mjs). After a new version is published the
// old pieces are gone, so a page that can't be fetched reloads the app once to pick up the new version.
function page<P extends object>(load: () => Promise<ComponentType<P>>) {
  return lazy(async () => {
    try { const c = await load(); try { sessionStorage.removeItem("pp.reloaded"); } catch { /* fine */ } return { default: c }; }
    catch (e) {
      let again = false;
      try { again = !sessionStorage.getItem("pp.reloaded"); if (again) sessionStorage.setItem("pp.reloaded", "1"); } catch { /* no storage: don't loop */ }
      if (again) { location.reload(); return new Promise<never>(() => undefined); }
      throw e;
    }
  });
}
const RegistrationsPage = page(() => import("./Registrations").then((m) => m.RegistrationsPage));
const JobsPage = page(() => import("./JobsPage").then((m) => m.JobsPage));
const ChasePage = page(() => import("./ChasePage").then((m) => m.ChasePage));
const PayrollPage = page(() => import("./Payroll").then((m) => m.PayrollPage));
const SettingsPage = page(() => import("./SettingsPage").then((m) => m.SettingsPage));
const DependencyTemplatesPage = page(() => import("./DependencyTemplates").then((m) => m.DependencyTemplatesPage));
const ChecklistsPage = page(() => import("./Checklists").then((m) => m.ChecklistsPage));
const PortalPage = page(() => import("./PortalAdmin").then((m) => m.PortalPage));
const DevHubPage = page(() => import("./DevHub").then((m) => m.DevHubPage));
const FocusPage = page(() => import("./FocusPage").then((m) => m.FocusPage));
const ClientPage = page(() => import("./ClientPage").then((m) => m.ClientPage));
const ClientsPage = page(() => import("./ClientsPage").then((m) => m.ClientsPage));
const SetupPage = page(() => import("./SetupPage").then((m) => m.SetupPage));
const PlanPage = page(() => import("./PlanPage").then((m) => m.PlanPage));
const HomePage = page(() => import("./HomePage").then((m) => m.HomePage));
const ClientWorkEmpty = page(() => import("./ClientWorkEmpty").then((m) => m.ClientWorkEmpty));
const WorkHome = page(() => import("./WorkHome").then((m) => m.WorkHome));
const CommsPage = page(() => import("./Comms").then((m) => m.CommsPage));
const PapersPage = page(() => import("./PapersPage").then((m) => m.PapersPage));
const TaxPage = page(() => import("./TaxPage").then((m) => m.TaxPage));
const TaxPlanningPage = page(() => import("./TaxPlanning").then((m) => m.TaxPlanningPage));
const ReportingPage = page(() => import("./ReportingPage").then((m) => m.ReportingPage));
const PracticePage = page(() => import("./PracticePage").then((m) => m.PracticePage));
const CompliancePage = page(() => import("./CompliancePage").then((m) => m.CompliancePage));
const AmlPage = page(() => import("./AmlPack").then((m) => m.AmlPage));
const SalesPage = page(() => import("./SalesPage").then((m) => m.SalesPage));
const CoSecPage = page(() => import("./CoSecPage").then((m) => m.CoSecPage));
const AdvisoryPage = page(() => import("./AdvisoryPage").then((m) => m.AdvisoryPage));

export function App({ demo }: { demo: boolean }) {
  // the soft fade under the menu shows only once the page has scrolled (see body.scrolled in styles.css)
  useEffect(() => {
    const on = () => document.body.classList.toggle("scrolled", window.scrollY > 6);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  setCoSecDemo(demo);
  setPayrollDemo(demo);
  const { status, error, reload, saveSetting, data } = useData();
  const { parts } = useRoute();
  // the model and effort chosen in Settings go with every AI request
  useEffect(() => {
    const p = readCommsPrefs(data.settings);
    aiDefaults.model = p.model || undefined;
    aiDefaults.effort = p.effort || undefined;
  }, [data.settings]);
  useWaitStageSetup(status === "ready");
  const section = parts[0] || "home";
  const path = parts.join("/");
  // a new screen starts at the top (after it has drawn)
  useEffect(() => {
    const id = requestAnimationFrame(() => window.scrollTo(0, 0));
    return () => cancelAnimationFrame(id);
  }, [path]);

  let body;
  if (status === "connecting" || status === "loading") {
    body = (
      <div className="center">
        <p className="muted">{status === "connecting" ? "Connecting to SharePoint…" : "Loading your clients…"}</p>
      </div>
    );
  } else if (status === "error") {
    body = (
      <div className="center">
        <div className="panel" role="alert">
          <h1>Couldn't load Xproflow</h1>
          <p style={{ margin: 0 }}>{error}</p>
          <div><button type="button" className="btn primary" onClick={reload}>Try again</button></div>
        </div>
      </div>
    );
  } else if (status === "needs-setup" || section === "setup") {
    body = <SetupPage />;
  } else if (section === "clients" && ["all", "active", "prospects", "archived"].includes(parts[1]) && !parts[2]) {
    body = <ClientsPage />;
  } else if (section === "clients" && parts[1]) {
    body = <ClientPage clientKey={parts[1]} tab={clientTabOf(parts[2])} view={parts[3]} />;
  } else if (section === "groups" || section === "clients") {
    body = <GroupsPage />;
  } else if (section === "work" && ["tax", "payroll", "cosec"].includes(parts[1]) && parts[2]) {
    body = <ClientWorkEmpty module={parts[1]} clientKey={parts[2]} />;
  } else if (section === "work") {
    body = <WorkHome />;
  } else if (section === "home") {
    body = <HomePage />;
  } else if (section === "plan") {
    body = <PlanPage />;
  } else if (section === "settings") {
    body = <SettingsPage />;
  } else if (section === "sales") {
    body = <SalesPage />;
  } else if (section === "cosec") {
    body = <CoSecPage />;
  } else if (section === "advisory-overview") {
    body = <AdvisoryOverview />;
  } else if (section === "advisory") {
    body = <AdvisoryPage />;
  } else if (section === "actions") {
    body = <ActionCentrePage />;
  } else if (section === "chase") {
    body = <ChasePage />;
  } else if (section === "files") {
    body = <FilesHub />;
  } else if (section === "comms") {
    body = <CommsPage />;
  } else if (section === "papers") {
    body = <PapersPage />;
  } else if (section === "tax") {
    body = <TaxPage />;
  } else if (section === "taxplan") {
    body = <TaxPlanningPage />;
  } else if (section === "reporting") {
    body = <ReportingPage />;
  } else if (section === "devhub") {
    body = <DevHubPage />;
  } else if (section === "practice") {
    body = <PracticePage />;
  } else if (section === "aml") {
    body = <AmlPage />;
  } else if (section === "compliance") {
    body = <CompliancePage />;
  } else if (section === "payroll") {
    body = <PayrollPage />;
  } else if (section === "dependencies") {
    body = <SettingsTabs current="dependencies"><DependencyTemplatesPage /></SettingsTabs>;
  } else if (section === "checklists") {
    body = <SettingsTabs current="checklists"><ChecklistsPage /></SettingsTabs>;
  } else if (section === "registrations") {
    body = <RegistrationsPage />;
  } else if (section === "jobs") {
    body = <JobsPage />;
  } else if (section === "focus") {
    body = <FocusPage />;
  } else if (section === "portal") {
    body = <SettingsTabs current="portal"><PortalPage /></SettingsTabs>;
  } else {
    body = <ClientsPage />;
  }

  return (
    <BackupProvider>
      <CompaniesHouseProvider demo={demo}>
        <CalendarProvider demo={demo}>
          <PortalProvider>
          <EditorProvider>
            <QuickAddProvider ready={status === "ready"}>
            <NavPrefsSync />
            <UpdateNotice />
            <FocusSync />
            <FocusNudge />
            <AssistantProvider>
              <>
                <AppearanceSync />
            <InvoiceStageTidy />
            <CtFirstYearSync />
                {/* a client's Freedom Plan has its own banner, so the practice's menu stays out of sight while it is shown to the client */}
                {!(section === "devhub" || (section === "advisory" || section === "taxplan") && parts[1] && parts[1] !== "production") && <TopBar section={section} routeKey={parts[1]} demo={demo} ready={status === "ready"} scrolls={(section === "papers" || section === "tax" || section === "reporting") && !!parts[1]} />}
                <span className="version-badge" title={`Prototype, version ${VERSION}`}>P V{VERSION}</span>
                {status === "ready" && <ActionSync />}
                {status === "ready" && !__DEMO__ && <NotificationWatcher />}
                {status === "ready" && <NudgeRunner />}
                {status === "ready" && <CoSecSync />}
                {status === "ready" && <OneNoteAutoSync ready />}
                {status === "ready" && <TimerChip />}
                {status === "ready" && <AdfinKeepAlive />}
                {status === "ready" && <DesignSync />}
                <PageBoundary resetKey={path} onProblem={(p) => void saveSetting("debug.lastProblem", p).catch(() => undefined)}>
                  <Suspense fallback={<div className="card pad muted" role="status">Loading…</div>}>{body}</Suspense>
                </PageBoundary>
              </>
            </AssistantProvider>
            </QuickAddProvider>
          </EditorProvider>
          </PortalProvider>
        </CalendarProvider>
      </CompaniesHouseProvider>
    </BackupProvider>
  );
}

function TopBar({ section, routeKey, demo, ready, scrolls = false }: { section: string; routeKey?: string; demo: boolean; ready: boolean; scrolls?: boolean }) {
  const [menuKind] = useMenuKind();
  const two = menuKind === "two";
  const pick = menuKind === "pick";
  const toggle = isModeKind(menuKind);
  const nav = useNavState();
  const focusOn = useFocusOn();
  // boot.js paints a bar-coloured band from the first frame; once the bar is drawn in its own colours the band goes
  useEffect(() => { if (nav.ready) document.documentElement.removeAttribute("data-boot"); }, [nav.ready]);
  const mode = useMode(section);
  const work = toggle && mode === "work";
  const advisory = toggle && mode === "advisory";
  // remember the page for its workspace (shared pages such as Clients leave the workspace as it is)
  const { parts: routeParts, query: routeQuery } = useRoute();
  useEffect(() => { notePage(); }, [section, routeParts.join("/"), routeQuery.toString()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.documentElement.toggleAttribute("data-work", work); }, [work]);
  useEffect(() => { document.documentElement.toggleAttribute("data-advisory", advisory); }, [advisory]);
  // the Practice bar is always the full-width one, with the white line joined under it
  useEffect(() => { document.documentElement.setAttribute("data-pflat", ""); }, []);
  // the band under the full-width bar is only a desktop thing: on a phone the views stay on the page
  const [bandHidden] = useBandHidden();
  const [railPref] = useRail();
  const [wide, setWide] = useState(() => typeof matchMedia === "function" && matchMedia("(min-width: 721px)").matches);
  useEffect(() => { const m = matchMedia("(min-width: 721px)"); const f = () => setWide(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  // two menu layouts, both with the second menu down the left in a framed page: Vertical (the icon rail down the left)
  // and Horizontal (the menu across the top bar). "frame" is that shared layout; "rail" is the icon rail itself.
  const frame = toggle && wide && nav.ready;
  const rail = frame && railPref;
  const horiz = frame && !railPref;
  useEffect(() => { document.documentElement.toggleAttribute("data-horiz", horiz); }, [horiz]);
  // on a phone: the bar along the bottom, or the side menu from ☰ (by default, whenever the left rail is chosen)
  const [phonePref] = usePhoneMenu();
  const phoneSide = toggle && nav.ready && phoneMenuShown(phonePref, railPref) === "side";
  useEffect(() => { document.documentElement.toggleAttribute("data-phone-side", phoneSide); }, [phoneSide]);
  useEffect(() => { document.documentElement.toggleAttribute("data-rail", frame); }, [frame]);
  // with the rail and "List down the left", every page (Home too) sits in the same frame, with no strip above it
  const [practiceLayout] = usePracticeLayout();
  const sideList = frame && practiceLayout === "side";
  useEffect(() => { document.documentElement.toggleAttribute("data-side-list", sideList); }, [sideList]);
  // in Work and Advisory the client strip sits under the bar: the second menu starts below it, wherever it ends
  useEffect(() => {
    const root = document.documentElement;
    const set = () => {
      const strips = [...document.querySelectorAll<HTMLElement>(".work-strip, .adv-band, .work-client")];
      const bottom = strips.reduce((m, el) => Math.max(m, el.getBoundingClientRect().bottom), 0);
      if (bottom > 0) root.style.setProperty("--strip-bottom", `${Math.round(bottom)}px`); else root.style.removeProperty("--strip-bottom");
    };
    set();
    const ro = new ResizeObserver(set);
    document.querySelectorAll(".work-strip, .adv-band, .work-client").forEach((el) => ro.observe(el));
    const t = window.setInterval(set, 1000);
    window.addEventListener("scroll", set, { passive: true });
    return () => { ro.disconnect(); window.clearInterval(t); window.removeEventListener("scroll", set); };
  }, [work, advisory, section]);
  // the sheet design (grey background, white sheet, navy table headings) is used in both Practice and Work
  useEffect(() => { document.documentElement.setAttribute("data-sheet", ""); }, []);
  // the width of the window's scroll bar, so edge-to-edge strips line up exactly on every page
  useEffect(() => {
    const set = () => document.documentElement.style.setProperty("--sb", `${window.innerWidth - document.documentElement.clientWidth}px`);
    set();
    window.addEventListener("resize", set);
    const t = window.setInterval(set, 1500);
    return () => { window.removeEventListener("resize", set); window.clearInterval(t); };
  }, []);
  const { save, user } = useData();
  const quick = useQuickAdd();
  const chase = useChaseCount();
  const assistant = useAssistant();
  const portalWaiting = usePortal().overview?.attention.length || 0;
  const here = areaOf(section);
  const [picked, setPicked] = useState<AreaId | undefined>(() => { try { const v = localStorage.getItem("pp.nav.area"); return isAreaId(v) ? v : undefined; } catch { return undefined; } });
  const [shown, setShown] = useState<AreaId | undefined>(undefined);
  // landing on a page in an area shows that area; picking a circle shows another one until the next page
  useEffect(() => { setShown(undefined); if (here) { setPicked(here); try { localStorage.setItem("pp.nav.area", here); } catch { /* fine */ } } }, [section, here]);
  const area = AREAS.find((a) => a.id === (shown || here || picked)) || AREAS[0];
  const current = navKeyOf(section);
  const pickArea = (id: AreaId) => { setShown(id); setPicked(id); try { localStorage.setItem("pp.nav.area", id); } catch { /* fine */ } };
  const ICONS: Record<string, IconName> = { settings: "cog", tasks: "check", compliance: "scale", reports: "chart", plan: "plan", jobs: "briefcase", clients: "clients",  sales: "chart", comms: "letter", files: "folder", practice: "layout", aml: "scale", papers: "list", tax: "calc", payroll: "coins", cosec: "building", reporting: "chart", advisory: "flag", taxplan: "calc" };
  const AREA_ICONS: Record<AreaId, IconName> = { run: "layout", deliver: "check", grow: "chart" };
  const phoneMods = modeModules(menuKind, mode);
  const menuPrefs = useMenuPrefs();
  const ICON_TITLES: Record<string, string> = { "": "Home" };
  const PHONE_LABELS: Record<string, string> = { papers: "Papers", advisory: "Plans", practice: "Practice", taxplan: "Tax plan", reporting: "Reports" };
  return (
    <>
    {rail && <Rail section={section} mode={mode} kind={menuKind} chase={ready ? chase : 0} />}
    {frame && <SideDrop />}
    <header className={`topbar${two ? " two" : ""}${toggle ? " mode-bar" : ""}${work || advisory ? " mode-work" : ""}${advisory ? " mode-advisory" : ""}${scrolls ? " scrolls" : ""}`}>
      <div className="topbar-left">
        {horiz && <UnfoldSide where="bar" />}
        <Brand />
        {/* until the account's menu style is known (first visit on this device), no menu is drawn rather than the wrong one */}
        <div className="hide-phone">{!nav.ready ? null : toggle ? <ModeMenu section={section} mode={mode} kind={menuKind} chase={ready ? chase : 0} /> : two ? <TwoLineAreas section={section} area={area} onPick={pickArea} /> : pick ? <AreaPicker section={section} area={area} onPick={pickArea} chase={ready ? chase : 0} /> : <AreaMenu section={section} rename={menuKind === "named"} chase={ready ? chase : 0} />}</div>
        <div className="phone-nav">
        {!nav.ready ? null : phoneSide ? (
          <PhoneSideMenu section={section} mode={mode} kind={menuKind} chase={ready ? chase : 0} />
        ) : toggle ? (
          <>
            {/* on a phone the same switcher sits above the bottom bar, and the bar lists the workspace's modules */}
            <div className={`areas mode-areas mode-areas-${menuKind}`}><ModeSwitch kind={menuKind} mode={mode} compact /></div>
            <nav className={`nav mode-phone-nav mode-${mode}`} aria-label={`${WORKSPACES[mode].name} modules`}>
              {mode !== "practice" && (
                <a href={WORKSPACES[mode].home} aria-current={section === WORKSPACES[mode].homeSection ? "page" : undefined}><Icon name="home" size={22} />{mode === "advisory" ? "Overview" : "Home"}</a>
              )}
              {phoneMods.modules.filter((k) => mode !== "practice" || k !== "compliance").slice(0, 6).map((k) => (
                <a key={k} href={mode === "practice" ? menuHref(menuPrefs, k, itemHref(k)) : `#/${k}`} aria-current={(mode === "practice" ? locate(routeParts)?.item || current : current) === k ? "page" : undefined}>
                  <Icon name={ICONS[k] || "list"} size={22} />
                  {PHONE_LABELS[k] || phoneMods.label(k)}
                  {k === "plan" && ready && chase > 0 && <span className="nav-count" aria-label={`${chase} to chase`}>{chase}</span>}
                </a>
              ))}
            </nav>
          </>
        ) : (
          <>
        <div className="areas" role="group" aria-label="Areas">
          {AREAS.map((a) => (
            <button key={a.id} type="button" className="area-btn" aria-pressed={a.id === area.id} aria-label={a.name} title={a.name} onClick={() => pickArea(a.id)}>
              <Icon name={AREA_ICONS[a.id]} size={20} />
              <span className="area-name">{a.short}</span>
            </button>
          ))}
        </div>
        <nav className="nav" aria-label={`${area.name} modules`}>
          {area.modules.map((k) => (
            <a key={k} href={`#/${k}`} aria-current={current === k ? "page" : undefined}>
              <Icon name={ICONS[k] || "list"} size={22} />
              {MODULE_LABELS[k]}
              {k === "plan" && ready && chase > 0 && <span className="nav-count" aria-label={`${chase} to chase`}>{chase}</span>}
            </a>
          ))}
        </nav>
          </>
        )}
        </div>
      </div>
      <div className="topbar-right">
        {save.state === "error" && (
          <span className="save error" role="alert"><Icon name="alert" size={14} /><span className="save-text">Not saved: {save.error}</span></span>
        )}
        <div className="bar-actions" id="bar-actions">
          <div className="bar-actions-in">
          {ready && <SearchButton />}
          {ready && <KeyboardShortcuts />}
          {ready && <Alerts />}
          {ready && (
            <>
              {focusOn && <a className="btn small" href="#/focus" title="Focus mode: your next thing to do"><Icon name="star" size={16} /><span className="hide-phone"> Focus</span></a>}
              <button type="button" className="btn small hide-phone" onClick={assistant.toggle} aria-expanded={assistant.open}><Icon name="spark" size={16} /> Ask</button>
              <button type="button" className="btn topbar-icon only-phone" aria-label="Ask the assistant" onClick={assistant.toggle}><Icon name="spark" size={20} /></button>
              <button type="button" className="btn primary topbar-icon" aria-label="New task" title="New task (Alt+N)" onClick={() => quick.open()}>
                <Icon name="plus" size={20} />
              </button>
            </>
          )}
          </div>
        </div>
        <ProfileMenu user={user} demo={demo} waiting={ready ? portalWaiting : 0} />
      </div>
      {two && <TwoLineModules section={section} area={area} chase={ready ? chase : 0} />}
    </header>
    {ready && <div className="rail-slot" ref={setStripSlot} />}
    {ready && frame && <SideResizer />}
    {ready && frame && <RecentBar />}
    {ready && frame && <div className="page-frame" aria-hidden="true" />}
    {/* the white line under the bar is permanent: every workspace always has it, in the same place, and only its contents change */}
    {ready && wide && !bandHidden && !sideList && !work && !advisory && (
      <div className="band-slot" ref={setBandSlot}>
        <div className="band-default"><span className="page-tabs-name"><Icon name={ICONS[section] || "home"} size={20} />{section === "" || section === "home" ? "Home" : (ICON_TITLES[section] || phoneMods.label(section))}</span></div>
      </div>
    )}
    {ready && wide && !bandHidden && advisory && (
      <div className="adv-band">
        <AdvisoryLine section={section} icon={ICONS[section] || "chart"} title={section === WORKSPACES.advisory.homeSection ? WORKSPACES.advisory.homeLabel : phoneMods.label(section)} />
      </div>
    )}
    {(work || advisory) && ready && <div className="work-strip"><WorkClientBar section={section} routeKey={routeKey} /></div>}
    {ready && (work || advisory) && <ModeEntry mode={mode} />}
    </>
  );
}

const initialsOf = (name?: string) => {
  const w = (name || "").replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((w[0]?.[0] || "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase() || "?";
};

/** Tips (the short explanation under a screen's or a box's title) are hidden unless you turn them on. Remembered on this device. */
function readTips(): boolean { try { return localStorage.getItem("pp.tips") === "1"; } catch { return false; } }
function applyTips(on: boolean) { document.documentElement.toggleAttribute("data-tips", on); }
applyTips(readTips());
function useTips(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(readTips);
  const set = (v: boolean) => { try { localStorage.setItem("pp.tips", v ? "1" : "0"); } catch { /* this visit only */ } applyTips(v); setOn(v); };
  return [on, set];
}

/** The profile icon: your name, the save status, light or dark, and sign out. */
function ProfileMenu({ user, demo, waiting = 0 }: { user?: string; demo: boolean; waiting?: number }) {
  const { save } = useData();
  const { dark, set } = useTheme();
  const [tips, setTips] = useTips();
  const savePersonal = useSavePersonal();
  // the two quick switches here are saved to your account too, like the rest of Settings, Appearance
  const keep = (change: { tips?: boolean; theme?: "light" | "dark" }) => { const p = devicePersonal(); void savePersonal({ layout: p.layout, workView: p.workView, tips: p.tips, theme: p.theme, palette: p.palette, sideMenu: p.sideMenu, railColour: p.railColour, jobCard: p.jobCard, ...change }); };
  const navError = useNavState().error;
  const focusOn = useFocusOn();
  const [shown, setShown] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shown) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setShown(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShown(false);
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); window.removeEventListener("keydown", onKey); };
  }, [shown]);
  const at = save.at ? save.at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";
  const [bandHidden, setBandHidden] = useBandHidden();
  const isPhoneWidth = () => window.innerWidth <= MOBILE_MAX;
  const touchy = isPhoneUA(navigator.userAgent) || readMode() !== null || (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches); // a screen you touch: the page layout follows the viewport there
  return (
    <div className="profile-wrap" ref={ref}>
      <button type="button" className="profile-btn" aria-label="Your profile" aria-haspopup="menu" aria-expanded={shown} title={user || "Profile"} onClick={() => setShown((v) => !v)}>
        {initialsOf(user || (demo ? "Demo" : ""))}
      </button>
      {shown && (
        <div className="profile-panel" role="menu">
          <div className="profile-who">
            <strong>{user || (demo ? "Demo user" : "Signed in")}</strong>
            {demo && <span className="chip amber">Demo data store</span>}
            <span className="muted">
              {save.state === "saving" ? "Saving…" : save.state === "saved" ? `Saved to SharePoint · ${at}` : save.state === "error" ? "Not saved" : "SharePoint"}
            </span>
          </div>
          <button type="button" role="menuitem" onClick={() => { set(dark ? "light" : "dark"); keep({ theme: dark ? "light" : "dark" }); setShown(false); }}>
            <Icon name={dark ? "sun" : "moon"} size={16} /> {dark ? "Light mode" : "Dark mode"}
          </button>
          {touchy && (
            <button type="button" role="menuitem" onClick={() => { saveMode(window.innerWidth <= MOBILE_MAX ? "desktop" : "mobile"); window.location.reload(); }}>
              <Icon name="layout" size={16} /> {window.innerWidth <= MOBILE_MAX ? "Switch to desktop view" : "Switch to mobile view"}
            </button>
          )}
          <a role="menuitem" href="#/settings" onClick={() => setShown(false)}><Icon name="settings" size={16} /> Settings{waiting > 0 && <span className="nav-count" aria-label={`${waiting} waiting in the portal`}>{waiting}</span>}</a>
          <a role="menuitem" href="#/settings/appearance" onClick={() => setShown(false)}><Icon name="layout" size={16} /> Appearance and menu…</a>
          <a role="menuitem" href="#/focus" onClick={() => setShown(false)}><Icon name="star" size={16} /> Focus mode{focusOn ? " (on)" : "…"}</a>
          {navError && <p className="profile-note" role="alert">{navError}</p>}
          {!demo && <button type="button" role="menuitem" onClick={signOut}><Icon name="left" size={16} /> Sign out</button>}
        </div>
      )}
    </div>
  );
}

function GroupsPage() {
  const { data } = useData();
  const idx = useIndex();
  const today = todayIso();
  return (
    <div className="page">
      <ClientsTabs current="groups" />
      {/* with no groups the page was blank: say why, and point to the clients */}
      {!data.groups.length && (
        <section className="card pad stack groups-empty" style={{ maxWidth: 640 }}>
          <h2>No client groups yet</h2>
          <p className="muted" style={{ margin: 0 }}>A group keeps related clients together, such as a family, or a company with its directors. Groups come in with the client import.</p>
          <div><a className="btn primary" href="#/clients/all">See all clients</a></div>
        </section>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 16 }}>
        {data.groups.map((g) => {
          const members = idx.membersByGroup.get(g.Key as string) || [];
          const jobs = members.flatMap((m) => idx.jobsByClient.get(m.MemberKey as string) || []).filter((j) => !isOnHold(j));
          const late = jobs.filter((j) => jobState(j, today).state === "overdue").length;
          const tight = jobs.filter((j) => jobState(j, today).state === "tight").length;
          const next = [...jobs].sort((a, b) => (a.Deadline || "9999").localeCompare(b.Deadline || "9999"))[0];
          return (
            <section key={g.Key} className="card pad stack" aria-label={g.Title}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                <h2>{g.Title}</h2>
                <span className="muted" style={{ fontSize: 13 }}>{jobs.length} open jobs</span>
              </div>
              <div className="row-wrap" style={{ gap: 6 }}>
                {late > 0 && <span className="chip red">{late} late</span>}
                {tight > 0 && <span className="chip amber">{tight} due soon</span>}
                {next && <span className="chip">Next: {next.Title}, {fmtDate(next.Deadline, { year: false })}</span>}
              </div>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                {members.map((m) => {
                  const c = idx.clientByKey.get(m.MemberKey as string);
                  return (
                    <li key={m.Key as string} className="ident">
                      {c ? <ClientBadge client={c} /> : <span className="badge" style={{ background: "var(--line-2)" }} />}
                      {c ? <a className="cell-title" href={href("clients", c.Key)}>{c.Title}</a> : <span>{m.Title} <span className="muted">(contact)</span></span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

type Alert = { key: string; kind: "job" | "task" | "ch" | "backup" | "sales"; href?: string; level: "red" | "amber"; title: string; detail: string };

/** The bell: late work, work due within a week that isn't planned, and Companies House changes to review. */
function Alerts() {
  const { data } = useData();
  const idx = useIndex();
  const { open } = useEditor();
  const ch = useCompaniesHouse();
  const chAlerts = useChAlerts();
  const backupAlert = useBackupAlert();
  const sales = useSales();
  const onboarding = useOnboarding();
  const [shown, setShown] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({});
  const today = todayIso();
  const soon = addDays(today, 7);
  // The panel is drawn on the page itself, not inside the top bar, so the bar can't clip it.
  const place = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r && window.innerWidth > 720) setPos({ position: "fixed", top: r.bottom + 8, right: Math.max(12, window.innerWidth - r.right), left: "auto" });
    else setPos({});
  };

  useEffect(() => {
    if (!shown) return;
    place();
    window.addEventListener("resize", place);
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && !panelRef.current?.contains(e.target as Node) && setShown(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShown(false);
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [shown]);

  const name = (k?: string) => (k && idx.clientByKey.get(k)?.Title) || "";
  const alerts: Alert[] = [];
  for (const j of idx.openJobs) {
    if (isOnHold(j)) {
      const h = holdAlert(j, j.Deadline, today);
      if (h) alerts.push({ key: j.Key, kind: "job", level: h.level, title: `${name(j.ClientKey) || j.ClientName}: ${j.Title}`, detail: h.text });
      continue;
    }
    if (!j.Deadline) continue;
    if (jobState(j, today).state === "overdue") {
      alerts.push({ key: j.Key, kind: "job", level: "red", title: `${name(j.ClientKey) || j.ClientName}: ${j.Title}`, detail: `Was due ${fmtDate(j.Deadline)}` });
    } else if (!j.PlannedDate && j.Deadline <= soon) {
      alerts.push({ key: j.Key, kind: "job", level: "amber", title: `${name(j.ClientKey) || j.ClientName}: ${j.Title}`, detail: `Due ${fmtDate(j.Deadline, { weekday: true, year: false })}, not planned` });
    }
  }
  for (const t of idx.openTasks) {
    if (isOnHold(t)) {
      const h = holdAlert(t, t.DueDate, today);
      if (h) alerts.push({ key: t.Key, kind: "task", level: h.level, title: t.ClientKey ? `${name(t.ClientKey)}: ${t.Title}` : t.Title, detail: h.text });
      continue;
    }
    if (t.DueDate && t.DueDate < today) {
      alerts.push({ key: t.Key, kind: "task", level: "red", title: t.ClientKey ? `${name(t.ClientKey)}: ${t.Title}` : t.Title, detail: `Task was due ${fmtDate(t.DueDate)}` });
    }
  }
  for (const a of chAlerts) alerts.push({ ...a, key: "ch:" + a.key, kind: "ch" });
  if (backupAlert) alerts.push({ ...backupAlert, key: "backup", kind: "backup" });
  if (sales.can("view")) for (const a of salesAlerts(sales.opps, sales.leads, today, sales.stages[0].key)) alerts.push({ key: a.key, kind: "sales", level: a.level, title: a.title, detail: a.detail, href: a.href });
  if (sales.can("view")) for (const a of engagementAlerts(data.engagements, data.proposals, data.proposalVersions, data.clients, readEngagementSettings(data.settings), today, sales.catalogue)) alerts.push({ key: a.key, kind: "sales", level: a.level, title: a.title, detail: a.detail, href: a.href });
  if (sales.can("view")) for (const a of onboardingAlerts(data.onboardings, onboarding.viewFor, data.clients, today)) alerts.push({ key: a.key, kind: "sales", level: a.level, title: a.title, detail: a.detail, href: a.href });
  // Companies House changes first (they need a decision), then late work, then unplanned
  const rank = (a: Alert) => (a.kind === "backup" ? -2 : a.kind === "ch" ? 0 : 2) + (a.level === "red" ? 0 : 1);
  alerts.sort((a, b) => rank(a) - rank(b));
  const red = alerts.filter((a) => a.level === "red").length;
  const chCount = chAlerts.length;

  return (
    <div className="alerts-wrap" ref={ref}>
      <button
        type="button"
        className={`bell${alerts.length ? " has" : ""}`}
        aria-expanded={shown}
        aria-label={`${alerts.length} alert${alerts.length === 1 ? "" : "s"}`}
        onClick={() => setShown(!shown)}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path d="M4.5 7.5a4.5 4.5 0 019 0c0 4 1.5 5.25 1.5 5.25H3s1.5-1.25 1.5-5.25zM7.5 15a1.5 1.5 0 003 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {alerts.length > 0 && <span className={`bell-count${red ? " red" : ""}`}>{alerts.length}</span>}
      </button>
      {shown && createPortal(
        <div className="alerts-panel" role="region" aria-label="Alerts" ref={panelRef} style={{ zIndex: 70, ...pos }}>
          <div className="alerts-head">
            <strong>Needs attention</strong>
            <span className="muted" style={{ fontSize: 13 }}>
              {[
                `${alerts.filter((a) => (a.kind === "job" || a.kind === "task") && !isHoldText(a.detail) && a.level === "red").length} late`,
                `${alerts.filter((a) => (a.kind === "job" || a.kind === "task") && !isHoldText(a.detail) && a.level === "amber").length} due this week, unplanned`,
                ...(alerts.some((a) => isHoldText(a.detail)) ? [`${alerts.filter((a) => isHoldText(a.detail)).length} on hold to look at`] : []),
                ...(chCount ? [`${chCount} from Companies House`] : []),
              ].join(" · ")}
            </span>
          </div>
          <NudgeBell onNavigate={() => setShown(false)} />
          <ActionCentreLink onNavigate={() => setShown(false)} />
          {alerts.length ? (
            <ul>
              {alerts.slice(0, 30).map((a) => (
                <li key={a.key}>
                  <button type="button" onClick={() => {
                    setShown(false);
                    if (a.kind === "ch") window.location.hash = "#/settings/companies-house";
                    else if (a.kind === "backup") window.location.hash = "#/settings/backups";
                    else if (a.kind === "sales") window.location.hash = a.href || "#/sales";
                    else open(a.kind === "job" ? { kind: "job", key: a.key } : { kind: "task", key: a.key });
                  }}>
                    <span className={`dot ${a.level}`} aria-hidden="true" />
                    <span className="stack" style={{ gap: 2 }}>
                      <span style={{ fontWeight: 600 }}>{a.title}</span>
                      <span className="muted" style={{ fontSize: 13 }}>{a.detail}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted" style={{ margin: 0, padding: 14 }}>Nothing late, and everything due this week is planned.</p>
          )}
          <p className="muted alerts-foot">
            {ch.progress.running
              ? `Checking Companies House: ${ch.progress.done} of ${ch.progress.total}`
              : `Companies House last checked ${fmtWhen(ch.lastRun?.at)}. `}
            {!ch.progress.running && <a href="#/settings/companies-house" onClick={() => setShown(false)}>Companies House settings</a>}
          </p>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * The first time, tick the stages that sound like "with the client for approval" (for example
 * "Sent to Client for approval") as waiting stages. Change them in Settings › Types of work.
 */
function useWaitStageSetup(ready: boolean) {
  const { data, updateMany, saveSetting } = useData();
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current || readSetting(data.settings, "waitStages.set")) return;
    done.current = true;
    const tick = initialWaitStages(data.stageTemplates);
    (async () => {
      if (tick.length) await updateMany("StageTemplates", tick.map((row) => ({ row, patch: { WaitClient: true } })));
      const ticked = new Set(tick.map((t) => t.Key));
      const stages = data.stageTemplates.map((s) => (ticked.has(s.Key) ? { ...s, WaitClient: true } : s));
      const jobs = adoptWaitingJobs(data.jobs, stages, data.services, todayIso());
      if (jobs.length) await updateMany("Jobs", jobs);
      await saveSetting("waitStages.set", { on: todayIso(), stages: tick.length });
    })().catch(() => { done.current = false; });
  }, [ready, data.settings, data.stageTemplates]);
}
