// Settings, Appearance. Two parts:
// - Your view: the menu (Vertical or Horizontal), how Work by type is drawn, light or dark, the phone menu, and tips. Saved to your
//   account, so it follows you to any computer.
// - Practice look: the colours everyone sees. Only a partner or manager can change them (anyone, until people are set up).
// The preview on the right shows the choices before they are saved. Nothing changes in the app until Save is pressed.
import { useCosecInClient } from "./cosecKit";
import { useEffect, useMemo, useState } from "react";
import { ADVISORY_BARS, BACKGROUNDS, CANVASES, LOOK_KEY, SIDE_MENUS, RAIL_COLOURS, type PaletteChoice, type RailColour, type SideChoice, PRACTICE_BARS, PracticeLook, Preset, SLOT_NAMES, WORK_BARS, WorkViewChoice } from "../lib/appearance";
import { DEFAULT_MENU, Mode } from "../lib/navAreas";
import { can } from "../lib/checklist";
import { builtInSlot, serviceSlot } from "../lib/serviceColour";
import { useMenuKind } from "./AreaMenu";
import { WORK_VIEWS } from "./HomeWork";
import { MenuPreview } from "./MenuPreview";
import { usePhoneMenu, useRail, useRailLook, useRailModesAt, type PhoneMenu, type RailLook, type RailModesAt } from "../lib/railPref";
import { devicePersonal, usePracticeLook, useSavePersonal } from "./appearanceKit";
import { Icon } from "./bits";
import { useData } from "./data";
import { useStaff } from "./staffKit";
import { ThemeChoice } from "./theme";
import { useSearchStyle } from "./Search";
import { SEARCH_STYLES } from "../lib/searchModel";

type Mine = { workView: WorkViewChoice; theme: ThemeChoice; palette: PaletteChoice; sideMenu: SideChoice; railColour: RailColour; tips: boolean; rail: boolean; railAt: RailModesAt; railLook: RailLook; phoneMenu: PhoneMenu };

export function AppearanceSettings() {
  const { data, saveSetting } = useData();
  const staff = useStaff();
  const mayEdit = can(staff.cfg, staff.user, "template");
  const [kind, setKind] = useMenuKind();
  const savePersonal = useSavePersonal();
  const [rail, setRail] = useRail();
  const [modesAt, setModesAt] = useRailModesAt();
  const [railLook, setRailLook] = useRailLook();
  const [phoneMenu, setPhoneMenu] = usePhoneMenu();
  const saved = usePracticeLook();

  const current = (): Mine => { const p = devicePersonal(); return { workView: p.workView, theme: p.theme, palette: p.palette, sideMenu: p.sideMenu, railColour: p.railColour, tips: p.tips, rail, railAt: modesAt, railLook, phoneMenu }; };
  const [mine, setMine] = useState<Mine>(current);
  const [look, setLook] = useState<PracticeLook>(saved);
  // once the saved choices change elsewhere, start from them
  useEffect(() => { setMine((m) => ({ ...m, rail, railAt: modesAt, railLook, phoneMenu })); }, [rail, modesAt, railLook, phoneMenu]);
  useEffect(() => { setLook(saved); }, [saved]);
  const [mode, setMode] = useState<Mode>("practice");
  const [note, setNote] = useState("");
  const say = (t: string) => { setNote(t); window.setTimeout(() => setNote(""), 3000); };

  const services = useMemo(
    () => data.services.filter((s) => s.Key).map((s) => ({ key: String(s.Key), name: String(s.Title || s.Key) })).sort((a, b) => a.name.localeCompare(b.name)),
    [data.services],
  );
  const slotOf = (k: string) => look.serviceSlots[k] ?? serviceSlot(k);
  const previewTypes = services.filter((s) => slotOf(s.key) !== 0).concat(services.filter((s) => slotOf(s.key) === 0)).slice(0, 3).map((s) => ({ ...s, slot: slotOf(s.key) }));

  const mineChanged = JSON.stringify(mine) !== JSON.stringify(current());
  const lookChanged = JSON.stringify(look) !== JSON.stringify(saved);
  const set = <K extends keyof Mine>(k: K, v: Mine[K]) => setMine((m) => ({ ...m, [k]: v }));
  const setL = <K extends keyof PracticeLook>(k: K, v: PracticeLook[K]) => setLook((l) => ({ ...l, [k]: v }));
  const setSlot = (k: string, n: number) => setLook((l) => {
    const slots = { ...l.serviceSlots };
    if (n === builtInSlot(k)) delete slots[k]; else slots[k] = n;
    return { ...l, serviceSlots: slots };
  });

  const saveMine = async () => {
    // only the Practice/Work + Advisory switch is offered now: an older menu style saved on the account moves to it
    if (kind !== DEFAULT_MENU) setKind(DEFAULT_MENU);
    if (mine.rail !== rail) setRail(mine.rail);
    if (mine.railAt !== modesAt) setModesAt(mine.railAt);
    if (mine.railLook !== railLook) setRailLook(mine.railLook);
    if (mine.phoneMenu !== phoneMenu) setPhoneMenu(mine.phoneMenu);
    await savePersonal({ layout: "side", workView: mine.workView, theme: mine.theme, palette: mine.palette, sideMenu: mine.sideMenu, railColour: mine.railColour, tips: mine.tips, jobCard: "4" });
    say("Your view is saved");
  };
  const saveLook = async () => { await saveSetting(LOOK_KEY, look); say("The practice look is saved"); };

  return (
    <div className="ap">
      <div className="ap-options">
        <section className="card ap-card" aria-labelledby="ap-mine-h">
          <h2 id="ap-mine-h">Your view</h2>
          <p className="muted ap-lead">Just for you. It follows you to any computer you sign in on.</p>

          <fieldset className="ap-field">
            <legend>Menu</legend>
            <div className="ap-choices ap-choices-1">
              {([[true, "Vertical", "The menu down the left as icons, with the second menu beside it."], [false, "Horizontal", "The menu across the top bar, with the second menu down the left."]] as const).map(([k, label, hint]) => (
                <label key={label} className={`ap-choice${mine.rail === k ? " on" : ""}`}>
                  <input type="radio" name="ap-menu" checked={mine.rail === k} onChange={() => set("rail", k)} />
                  <span><strong>{label}</strong><span className="muted ap-choice-hint">{hint}</span></span>
                </label>
              ))}
            </div>
            {mine.rail && (<>
              <div className="ap-sub">
                <span className="muted ap-sub-label">Menu colour</span>
                <Swatches name="ap-railc" list={RAIL_COLOURS.map((r) => ({ key: r.key, label: r.label, value: `linear-gradient(180deg, ${r.top}, ${r.bottom})` }))} value={mine.railColour} onPick={(v) => set("railColour", v as RailColour)} />
              </div>
              <div className="ap-seg" role="radiogroup" aria-label="Where the mode switch sits on the menu" style={{ marginTop: 8 }}>
                <span className="muted" style={{ alignSelf: "center", marginRight: 8 }}>Mode switch</span>
                {([["top", "At the top"], ["bottom", "At the bottom"]] as const).map(([k, l]) => (
                  <label key={k} className={mine.railAt === k ? "on" : ""}><input type="radio" name="ap-railmodes" checked={mine.railAt === k} onChange={() => set("railAt", k)} />{l}</label>
                ))}
              </div>
              <div className="ap-seg" role="radiogroup" aria-label="How the menu shows the page you are on" style={{ marginTop: 8 }}>
                <span className="muted" style={{ alignSelf: "center", marginRight: 8 }}>Selected item</span>
                {([["square", "Square"], ["circle", "Circle"], ["fill", "Whole item"]] as const).map(([k, l]) => (
                  <label key={k} className={mine.railLook === k ? "on" : ""}><input type="radio" name="ap-raillook" checked={mine.railLook === k} onChange={() => set("railLook", k)} />{l}</label>
                ))}
              </div>
            </>)}
            <p className="muted ap-hint">Larger screens. Kept on this device.</p>
          </fieldset>

          <fieldset className="ap-field">
            <legend>Work by type on Home</legend>
            <div className="ap-seg" role="radiogroup">
              {WORK_VIEWS.map(([k, label]) => (
                <label key={k} className={mine.workView === k ? "on" : ""}><input type="radio" name="ap-view" checked={mine.workView === k} onChange={() => set("workView", k)} />{label}</label>
              ))}
            </div>
          </fieldset>

          <fieldset className="ap-field">
            <legend>Light or dark</legend>
            <div className="ap-seg" role="radiogroup">
              {([["system", "Same as this computer"], ["light", "Light"], ["dark", "Dark"]] as const).map(([k, label]) => (
                <label key={k} className={mine.theme === k ? "on" : ""}><input type="radio" name="ap-theme" checked={mine.theme === k} onChange={() => set("theme", k)} />{label}</label>
              ))}
            </div>
          </fieldset>

          <fieldset className="ap-field">
            <legend>Background</legend>
            <Swatches name="ap-bg" list={BACKGROUNDS.map((b) => ({ key: b.key, label: b.label, value: `linear-gradient(135deg, ${b.light} 68%, ${b.dark} 68%)` }))} value={mine.palette} wide onPick={(v) => set("palette", v as PaletteChoice)} />
            <p className="muted ap-hint">Behind the menus and the page: the top bar and the edges round the page. White unless you choose another. Each colour has a dark shade for dark mode (the dark corner of each square). Work and Advisory keep their own bars.</p>
          </fieldset>

          <fieldset className="ap-field">
            <legend>Second menu</legend>
            <Swatches name="ap-side" list={SIDE_MENUS.map((b) => ({ key: b.key, label: b.label, value: `linear-gradient(135deg, ${b.light} 68%, ${b.dark} 68%)` }))} value={mine.sideMenu} wide onPick={(v) => set("sideMenu", v as SideChoice)} />
            <p className="muted ap-hint">The list down the left beside the page.</p>
          </fieldset>

          <fieldset className="ap-field">
            <legend>Menu on a phone</legend>
            <div className="ap-seg" role="radiogroup">
              {([["auto", "Match the menu above"], ["bar", "Bar along the bottom"], ["side", "Side menu (☰)"]] as const).map(([k, label]) => (
                <label key={k} className={mine.phoneMenu === k ? "on" : ""}><input type="radio" name="ap-phonemenu" checked={mine.phoneMenu === k} onChange={() => set("phoneMenu", k)} />{label}</label>
              ))}
            </div>
            <p className="muted ap-hint">"Match the menu above" uses the side menu with Vertical, and the bar along the bottom with Horizontal. The side menu opens from ☰ at the top left and lists the views of the page you're on under it. Kept on this device.</p>
          </fieldset>

          <label className="ap-check"><input type="checkbox" checked={mine.tips} onChange={(e) => set("tips", e.target.checked)} /> Show tips on each screen</label>

          <div className="ap-actions">
            <button type="button" className="btn primary" disabled={!mineChanged} onClick={saveMine}>Save my view</button>
            {mineChanged && <button type="button" className="btn" onClick={() => setMine(current())}>Undo changes</button>}
          </div>
        </section>

        <SearchStyleCard onSaved={say} />
        <TestPagesCard onSaved={say} />

        <section className="card ap-card" aria-labelledby="ap-look-h">
          <h2 id="ap-look-h">Practice look</h2>
          <p className="muted ap-lead">
            {mayEdit ? "The colours everyone in the practice sees." : "The colours everyone in the practice sees. A partner or manager can change these."}
          </p>
          <fieldset className="ap-field" disabled={!mayEdit}>
            <legend>Work bar</legend>
            <Swatches name="ap-work" list={WORK_BARS} value={look.workBar} onPick={(v) => { setL("workBar", v); setMode("work"); }} />
          </fieldset>
          <fieldset className="ap-field" disabled={!mayEdit}>
            <legend>Advisory bar</legend>
            <Swatches name="ap-adv" list={ADVISORY_BARS} value={look.advisoryBar} onPick={(v) => { setL("advisoryBar", v); setMode("advisory"); }} />
          </fieldset>
          <fieldset className="ap-field" disabled={!mayEdit}>
            <legend>Practice bar</legend>
            <Swatches name="ap-prac" list={PRACTICE_BARS} value={look.practiceBar} wide onPick={(v) => { setL("practiceBar", v); setMode("practice"); }} />
          </fieldset>
          <fieldset className="ap-field" disabled={!mayEdit}>
            <legend>Line under the Practice bar</legend>
            <Swatches name="ap-pline" list={[{ key: "bar", label: "Same as the bar", value: PRACTICE_BARS.find((x) => x.key === look.practiceBar)?.value || PRACTICE_BARS[0].value }, { key: "white", label: "White", value: "#FFFFFF" }]} value={look.practiceLine} wide onPick={(v) => { setL("practiceLine", v as "bar" | "white"); setMode("practice"); }} />
          </fieldset>
          <fieldset className="ap-field" disabled={!mayEdit}>
            <legend>Page background</legend>
            <Swatches name="ap-canvas" list={CANVASES.map((c) => ({ key: c.key, label: c.label, value: `linear-gradient(90deg, ${c.practice} 50%, ${c.work} 50%)` }))} value={look.canvas} wide onPick={(v) => setL("canvas", v)} />
          </fieldset>
          <fieldset className="ap-field" disabled={!mayEdit}>
            <legend>Colour for each type of work</legend>
            <p className="muted ap-hint">Shown as a small dot beside the name. The name is always shown too, so the colour is only a quick guide.</p>
            {services.length === 0 ? <p className="muted">No types of work yet.</p> : (
              <ul className="ap-types">
                {services.map((s) => {
                  const n = slotOf(s.key);
                  return (
                    <li key={s.key}>
                      <span className="ap-type-name"><span className={`hw-mark svc-${n}`} aria-hidden="true" />{s.name}</span>
                      <span className="ap-dots" role="radiogroup" aria-label={`Colour for ${s.name}`}>
                        {SLOT_NAMES.map((label, i) => (
                          <label key={i} className={`ap-dot svc-${i}${n === i ? " on" : ""}`} title={label}>
                            <input type="radio" name={`ap-slot-${s.key}`} checked={n === i} onChange={() => setSlot(s.key, i)} aria-label={label} />
                          </label>
                        ))}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </fieldset>
          {mayEdit && (
            <div className="ap-actions">
              <button type="button" className="btn primary" disabled={!lookChanged} onClick={saveLook}>Save the practice look</button>
              {lookChanged && <button type="button" className="btn" onClick={() => setLook(saved)}>Undo changes</button>}
              <button type="button" className="btn" onClick={() => setLook({ workBar: "navy", advisoryBar: "purple", practiceBar: "gradient", practiceLine: "bar", canvas: "light", serviceSlots: {} })}>Back to the original colours</button>
            </div>
          )}
        </section>
      </div>

      <aside className="ap-side-col" aria-label="Preview">
        <div className="ap-sticky">
          <div className="ap-preview-head">
            <strong>Preview</strong>
            {(
              <div className="ap-seg ap-modes" role="radiogroup" aria-label="Workspace to preview">
                {(["practice", "work", "advisory"] as Mode[]).map((m) => (
                  <label key={m} className={mode === m ? "on" : ""}><input type="radio" name="ap-mode" checked={mode === m} onChange={() => setMode(m)} />{m[0].toUpperCase() + m.slice(1)}</label>
                ))}
              </div>
            )}
          </div>
          <MenuPreview kind={kind} look={look} layout="side" workView={mine.workView} types={previewTypes} mode={mode} rail={mine.rail} railAt={mine.railAt} railLook={mine.railLook} bandHidden={false} />
          <p className="muted ap-hint">{mineChanged || lookChanged ? "Showing your changes. Save to use them." : "This is how the app looks now."}</p>
          {note && <p className="ap-saved" role="status"><Icon name="check" size={14} /> {note}</p>}
        </div>
      </aside>
    </div>
  );
}

function Swatches({ name, list, value, onPick, wide = false }: { name: string; list: Preset[]; value: string; onPick: (k: string) => void; wide?: boolean }) {
  return (
    <div className={`ap-swatches${wide ? " wide" : ""}`} role="radiogroup">
      {list.map((p) => (
        <label key={p.key} className={`ap-swatch${value === p.key ? " on" : ""}`}>
          <input type="radio" name={name} checked={value === p.key} onChange={() => onPick(p.key)} />
          <span className="ap-chip" style={{ background: p.value }} aria-hidden="true" />
          <span>{p.label}</span>
        </label>
      ))}
    </div>
  );
}

/** Which search box opens from the magnifier or Ctrl+K. Saved straight away, to your account. */
function SearchStyleCard({ onSaved }: { onSaved: (t: string) => void }) {
  const [style, setStyle] = useSearchStyle();
  const [busy, setBusy] = useState(false);
  const pick = async (s: typeof style) => {
    if (s === style) return;
    setBusy(true);
    try { await setStyle(s); onSaved("Search style saved"); } finally { setBusy(false); }
  };
  return (
    <section className="card ap-card" aria-labelledby="ap-search-h" data-card="search-style">
      <h2 id="ap-search-h">Search</h2>
      <p className="muted ap-lead">What opens when you click the magnifier or press Ctrl+K. Just for you; it saves as soon as you pick.</p>
      <fieldset className="ap-field" disabled={busy}>
        <legend>Search box</legend>
        <div className="ap-choices ap-choices-1">
          {SEARCH_STYLES.map(([k, label, hint]) => (
            <label key={k} className={`ap-choice${style === k ? " on" : ""}`}>
              <input type="radio" name="ap-search" checked={style === k} onChange={() => pick(k)} />
              <span><strong>{label}</strong><span className="muted ap-choice-hint">{hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}

/** Pages being tried out before they replace what's there. Each is just for you and saves straight away. */
function TestPagesCard({ onSaved }: { onSaved: (t: string) => void }) {
  const [on, setOn] = useCosecInClient();
  const [busy, setBusy] = useState(false);
  const flip = async (v: boolean) => { setBusy(true); try { await setOn(v); onSaved(v ? "Co Sec test switched on" : "Co Sec test switched off"); } finally { setBusy(false); } };
  return (
    <section className="card ap-card" aria-labelledby="ap-test-h" data-card="test-pages">
      <h2 id="ap-test-h">Test pages</h2>
      <p className="muted ap-lead">New layouts to try before they replace what's there. Just for you; switch them off any time and everything goes back as it was.</p>
      <label className={`ap-choice${on ? " on" : ""}`}>
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => void flip(e.target.checked)} />
        <span><strong>Co Sec on the client page</strong><span className="muted ap-choice-hint">Limited companies and LLPs get a Co Sec page in their client menu, under Compliance. Company links in Co Sec open it there.</span></span>
      </label>
    </section>
  );
}
