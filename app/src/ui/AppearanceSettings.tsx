// Settings, Appearance. Two parts:
// - Your view: the menu style, how Practice pages show their tabs, how Work by type is drawn, light or dark, and tips. Saved to your
//   account, so it follows you to any computer.
// - Practice look: the colours everyone sees. Only a partner or manager can change them (anyone, until people are set up).
// The preview on the right shows the choices before they are saved. Nothing changes in the app until Save is pressed.
import { useEffect, useMemo, useState } from "react";
import { ADVISORY_BARS, CANVASES, JOB_CARDS, JobCardVersion, LOOK_KEY, PRACTICE_BARS, PracticeLook, Preset, SLOT_NAMES, WORK_BARS, WorkViewChoice } from "../lib/appearance";
import { MENU_KINDS, MenuKind, Mode, isModeKind } from "../lib/navAreas";
import { can } from "../lib/checklist";
import { builtInSlot, serviceSlot } from "../lib/serviceColour";
import { useMenuKind } from "./AreaMenu";
import { WORK_VIEWS } from "./HomeWork";
import { MenuPreview } from "./MenuPreview";
import { useBandHidden } from "../lib/bandPref";
import { usePhoneMenu, useRail, useRailLook, useRailModesAt, type PhoneMenu, type RailLook, type RailModesAt } from "../lib/railPref";
import { devicePersonal, usePracticeLook, useSavePersonal } from "./appearanceKit";
import { Icon } from "./bits";
import { useData } from "./data";
import { useStaff } from "./staffKit";
import { ThemeChoice, type PaletteChoice } from "./theme";

type Mine = { kind: MenuKind; layout: "top" | "side"; workView: WorkViewChoice; theme: ThemeChoice; palette: PaletteChoice; tips: boolean; jobCard: JobCardVersion; rail: boolean; railAt: RailModesAt; railLook: RailLook; phoneMenu: PhoneMenu; bandHidden: boolean };

export function AppearanceSettings() {
  const { data, saveSetting } = useData();
  const staff = useStaff();
  const mayEdit = can(staff.cfg, staff.user, "template");
  const [kind, setKind] = useMenuKind();
  const savePersonal = useSavePersonal();
  const [bandHidden, setBandHidden] = useBandHidden();
  const [rail, setRail] = useRail();
  const [modesAt, setModesAt] = useRailModesAt();
  const [railLook, setRailLook] = useRailLook();
  const [phoneMenu, setPhoneMenu] = usePhoneMenu();
  const saved = usePracticeLook();

  const current = (): Mine => { const p = devicePersonal(); return { kind, layout: p.layout, workView: p.workView, theme: p.theme, palette: p.palette, tips: p.tips, jobCard: p.jobCard, rail, railAt: modesAt, railLook, phoneMenu, bandHidden }; };
  const [mine, setMine] = useState<Mine>(current);
  const [look, setLook] = useState<PracticeLook>(saved);
  // once the account's menu style has loaded, or the saved look changes, start from them
  useEffect(() => { setMine((m) => ({ ...m, kind })); }, [kind]);
  useEffect(() => { setMine((m) => ({ ...m, rail, railAt: modesAt, railLook, phoneMenu, bandHidden })); }, [rail, modesAt, railLook, phoneMenu, bandHidden]);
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
    if (mine.kind !== kind) setKind(mine.kind);
    if (mine.rail !== rail) setRail(mine.rail);
    if (mine.railAt !== modesAt) setModesAt(mine.railAt);
    if (mine.railLook !== railLook) setRailLook(mine.railLook);
    if (mine.phoneMenu !== phoneMenu) setPhoneMenu(mine.phoneMenu);
    if (mine.bandHidden !== bandHidden) setBandHidden(mine.bandHidden);
    await savePersonal({ layout: mine.layout, workView: mine.workView, theme: mine.theme, palette: mine.palette, tips: mine.tips, jobCard: mine.jobCard });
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
            <legend>Menu style</legend>
            <div className="ap-choices">
              {MENU_KINDS.map(([k, label]) => (
                <label key={k} className={`ap-choice${mine.kind === k ? " on" : ""}`}>
                  <input type="radio" name="ap-kind" checked={mine.kind === k} onChange={() => set("kind", k)} /> {label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="ap-field">
            <legend>Practice pages</legend>
            <div className="ap-seg" role="radiogroup">
              {([["top", "Tabs on the page"], ["side", "List down the left"]] as const).map(([k, label]) => (
                <label key={k} className={mine.layout === k ? "on" : ""}><input type="radio" name="ap-layout" checked={mine.layout === k} onChange={() => set("layout", k)} />{label}</label>
              ))}
            </div>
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
            <legend>Job card</legend>
            <div className="ap-choices ap-choices-1">
              {JOB_CARDS.map(([k, label, hint]) => (
                <label key={k} className={`ap-choice${mine.jobCard === k ? " on" : ""}`}>
                  <input type="radio" name="ap-jobcard" checked={mine.jobCard === k} onChange={() => set("jobCard", k)} />
                  <span><strong>{label}</strong><span className="muted ap-choice-hint">{hint}</span></span>
                </label>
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
            <legend>Colours</legend>
            <div className="ap-seg" role="radiogroup">
              {([["standard", "Standard"], ["white", "White"]] as const).map(([k, label]) => (
                <label key={k} className={mine.palette === k ? "on" : ""}><input type="radio" name="ap-palette" checked={mine.palette === k} onChange={() => set("palette", k)} />{label}</label>
              ))}
            </div>
            <p className="muted ap-hint">White: the top bar, the left rail and every background plain, with the second menu a light grey. Works with light and dark.</p>
          </fieldset>

          <fieldset className="ap-field">
            <legend>Where the menu sits</legend>
            <div className="ap-seg" role="radiogroup">
              {([[false, "Along the top"], [true, "Down the left (rail)"]] as const).map(([k, label]) => (
                <label key={String(k)} className={mine.rail === k ? "on" : ""}><input type="radio" name="ap-rail" checked={mine.rail === k} disabled={k && !isModeKind(mine.kind)} onChange={() => set("rail", k)} />{label}</label>
              ))}
            </div>
            {!isModeKind(mine.kind) && <p className="muted ap-hint">The left rail needs one of the first three menu styles (the ones with the Practice, Work and Advisory switch).</p>}
            {mine.rail && isModeKind(mine.kind) && (<>
              <div className="ap-seg" role="radiogroup" aria-label="Where the mode switch sits on the rail" style={{ marginTop: 8 }}>
                <span className="muted" style={{ alignSelf: "center", marginRight: 8 }}>Mode switch</span>
                {([["top", "At the top"], ["bottom", "At the bottom"]] as const).map(([k, l]) => (
                  <label key={k} className={mine.railAt === k ? "on" : ""}><input type="radio" name="ap-railmodes" checked={mine.railAt === k} onChange={() => set("railAt", k)} />{l}</label>
                ))}
              </div>
              <div className="ap-seg" role="radiogroup" aria-label="How the rail shows the page you are on" style={{ marginTop: 8 }}>
                <span className="muted" style={{ alignSelf: "center", marginRight: 8 }}>Selected item</span>
                {([["square", "Square"], ["circle", "Circle"], ["fill", "Whole item"]] as const).map(([k, l]) => (
                  <label key={k} className={mine.railLook === k ? "on" : ""}><input type="radio" name="ap-raillook" checked={mine.railLook === k} onChange={() => set("railLook", k)} />{l}</label>
                ))}
              </div>
            </>)}
            <p className="muted ap-hint">Larger screens. Kept on this device.</p>
          </fieldset>

          <fieldset className="ap-field">
            <legend>Menu on a phone</legend>
            <div className="ap-seg" role="radiogroup">
              {([["auto", "Match the menu above"], ["bar", "Bar along the bottom"], ["side", "Side menu (☰)"]] as const).map(([k, label]) => (
                <label key={k} className={mine.phoneMenu === k ? "on" : ""}><input type="radio" name="ap-phonemenu" checked={mine.phoneMenu === k} disabled={k !== "bar" && !isModeKind(mine.kind)} onChange={() => set("phoneMenu", k)} />{label}</label>
              ))}
            </div>
            <p className="muted ap-hint">"Match the menu above" uses the side menu when the menu is down the left, and the bar along the bottom otherwise. The side menu opens from ☰ at the top left and lists the views of the page you're on under it. Kept on this device.</p>
          </fieldset>
          <label className="ap-check"><input type="checkbox" checked={mine.bandHidden} onChange={(e) => set("bandHidden", e.target.checked)} /> Hide the strip under the top menu (the page's name and tabs then sit on the page). Kept on this device.</label>

          <label className="ap-check"><input type="checkbox" checked={mine.tips} onChange={(e) => set("tips", e.target.checked)} /> Show tips on each screen</label>

          <div className="ap-actions">
            <button type="button" className="btn primary" disabled={!mineChanged} onClick={saveMine}>Save my view</button>
            {mineChanged && <button type="button" className="btn" onClick={() => setMine(current())}>Undo changes</button>}
          </div>
        </section>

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
            {isModeKind(mine.kind) && (
              <div className="ap-seg ap-modes" role="radiogroup" aria-label="Workspace to preview">
                {(["practice", "work", "advisory"] as Mode[]).map((m) => (
                  <label key={m} className={mode === m ? "on" : ""}><input type="radio" name="ap-mode" checked={mode === m} onChange={() => setMode(m)} />{m[0].toUpperCase() + m.slice(1)}</label>
                ))}
              </div>
            )}
          </div>
          <MenuPreview kind={mine.kind} look={look} layout={mine.layout} workView={mine.workView} types={previewTypes} mode={mode} rail={mine.rail && isModeKind(mine.kind)} railAt={mine.railAt} railLook={mine.railLook} bandHidden={mine.bandHidden} />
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
