// Comms settings (Comms › Comms settings): choose which Outlook folders show in the Mail folder list, and how the list
// looks. Each person has their own; nothing here changes Outlook itself.
import { useCallback, useEffect, useMemo, useState } from "react";
import { MailFolder, fetchFolders } from "../lib/mailbox";
import { MailPrefs, defaultMailPrefs, folderIcon, hiddenByParent, hideHousekeeping, mailKey, readMailPrefs, setFolderShown, tidyHidden } from "../lib/mailPrefs";
import { addScope } from "../lib/auth";
import { CommsTabs, MAIL_SCOPE, mailAllowed } from "./commsKit";
import { Icon } from "./bits";
import { readSetting, useData } from "./data";

const cacheKey = (user: string) => `pp.mail.${user.trim().toLowerCase()}`;
const fromCache = (user: string): MailPrefs | undefined => {
  try { const raw = localStorage.getItem(cacheKey(user)); return raw ? readMailPrefs(JSON.parse(raw)) : undefined; } catch { return undefined; }
};

// what this person last chose on this device, shared by the Mail page and the settings page in this visit
let local: { user: string; prefs: MailPrefs } | undefined;

/** This person's email settings, and a way to change them (shows at once, saved to their account). */
export function useMailPrefs(): { prefs: MailPrefs; save: (p: MailPrefs) => void; saving: boolean; error: string } {
  const { data, user, saveSetting } = useData();
  const me = (user || "").trim().toLowerCase();
  const account = useMemo(() => readSetting<unknown>(data.settings, mailKey(me)), [data.settings, me]);
  const [, bump] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const prefs = local?.user === me ? local.prefs : account !== undefined ? readMailPrefs(account) : fromCache(me) || defaultMailPrefs();
  const save = useCallback((p: MailPrefs) => {
    local = { user: me, prefs: p };
    try { localStorage.setItem(cacheKey(me), JSON.stringify(p)); } catch { /* this visit only */ }
    bump((n) => n + 1);
    if (!me) return;
    setSaving(true);
    saveSetting(mailKey(me), p)
      .then(() => setError(""))
      .catch(() => setError("Couldn't save to your account. Your choice is kept on this computer; change something to try again."))
      .finally(() => setSaving(false));
  }, [me, saveSetting]);
  return { prefs, save, saving, error };
}

function Toggle({ label, hint, on, set }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="ms-toggle">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span><strong>{label}</strong>{hint && <span className="muted">{hint}</span>}</span>
    </label>
  );
}

export function MailSettingsPage() {
  const { store } = useData();
  const ok = mailAllowed();
  const { prefs, save, saving, error } = useMailPrefs();
  const [folders, setFolders] = useState<MailFolder[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [find, setFind] = useState("");

  useEffect(() => {
    if (!ok) return;
    fetchFolders(store.graph).then(setFolders).catch(() => setLoadError("Couldn't read your Outlook folders. Check your connection and try again."));
  }, [ok, store]);
  // forget folders deleted in Outlook, so the count stays honest
  useEffect(() => {
    if (!folders) return;
    const t = tidyHidden(prefs, folders);
    if (t !== prefs) save(t);
  }, [folders]); // eslint-disable-line react-hooks/exhaustive-deps

  const hidden = useMemo(() => new Set(prefs.hidden), [prefs.hidden]);
  const shownCount = folders ? folders.filter((f) => !hiddenByParent(folders, f.id, hidden)).length : 0;
  const q = find.trim().toLowerCase();
  const listed = (folders || []).filter((f) => !q || f.name.toLowerCase().includes(q));

  if (!ok) {
    return (
      <div className="page">
        <CommsTabs current="mailsettings" />
        <div className="page-head"><h1>Comms settings</h1></div>
        <section className="card pad stack" style={{ maxWidth: 640 }}>
          <strong>Allow Outlook to choose your folders</strong>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>The planner needs permission to read your Outlook folder names. It never sends or deletes anything.</p>
          <div><button type="button" className="btn primary" onClick={() => void addScope(MAIL_SCOPE, true)}>Allow Outlook</button></div>
        </section>
      </div>
    );
  }

  return (
    <div className="page ms-page">
      <CommsTabs current="mailsettings" />
      <div className="page-head">
        <div>
          <h1>Comms settings</h1>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Just for you. Hiding a folder only hides it here; nothing changes in Outlook.</p>
        </div>
        <span className="muted ms-status" role="status">{saving ? "Saving…" : error ? "" : "Saved to your account"}</span>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}

      <div className="ms-grid">
        <section className="card ms-folders" aria-labelledby="ms-folders-h">
          <div className="ms-head">
            <div>
              <h2 id="ms-folders-h">Folders in the menu</h2>
              <p className="muted">{folders ? `Showing ${shownCount} of ${folders.length}. Hiding a folder hides its sub-folders too.` : loadError || "Loading your folders…"}</p>
            </div>
            <div className="row-wrap" style={{ gap: 6 }}>
              <button type="button" className="btn small" disabled={!folders} onClick={() => folders && save(hideHousekeeping(prefs, folders))}>Hide Deleted, Junk and Archive</button>
              <button type="button" className="btn small" disabled={!prefs.hidden.length} onClick={() => save({ ...prefs, hidden: [] })}>Show all</button>
            </div>
          </div>
          {loadError && <p className="error-text" role="alert" style={{ margin: "0 16px 12px" }}>{loadError}</p>}
          {(folders?.length || 0) > 8 && (
            <div style={{ padding: "0 16px 10px" }}>
              <input className="input" type="search" placeholder="Find a folder" aria-label="Find a folder" value={find} onChange={(e) => setFind(e.target.value)} />
            </div>
          )}
          <ul className="ms-list">
            <li className={`ms-row${prefs.clientsView ? "" : " off"}`}>
              <span className="ms-ico client"><Icon name="user" size={14} /></span>
              <span className="ms-name"><strong>From clients</strong><span className="muted">Every client email, whichever folder it's in</span></span>
              <label className="ms-switch"><input type="checkbox" role="switch" aria-label="Show From clients" checked={prefs.clientsView} onChange={(e) => save({ ...prefs, clientsView: e.target.checked, start: e.target.checked ? prefs.start : "inbox" })} /><span /></label>
            </li>
            {listed.map((f) => {
              const own = !hidden.has(f.id);
              const byParent = own && hiddenByParent(folders || [], f.id, hidden);
              return (
                <li key={f.id} className={`ms-row${own && !byParent ? "" : " off"}`} style={{ paddingLeft: 16 + (q ? 0 : f.depth * 22) }}>
                  <span className="ms-ico"><Icon name={folderIcon(f.name)} size={14} /></span>
                  <span className="ms-name">
                    <strong>{f.name}</strong>
                    <span className="muted">{byParent ? "Hidden with the folder above" : `${f.total} message${f.total === 1 ? "" : "s"}${f.unread ? `, ${f.unread} unread` : ""}`}</span>
                  </span>
                  <label className="ms-switch"><input type="checkbox" role="switch" aria-label={`Show ${f.name}`} checked={own && !byParent} disabled={byParent} onChange={(e) => save(setFolderShown(prefs, f.id, e.target.checked))} /><span /></label>
                </li>
              );
            })}
            {folders && q && !listed.length && <li className="muted" style={{ padding: 16 }}>No folder called that.</li>}
          </ul>
        </section>

        <section className="card ms-side" aria-labelledby="ms-look-h">
          <h2 id="ms-look-h">How the mailbox looks</h2>
          <Toggle label="Unread counts" hint="Beside each folder" on={prefs.counts} set={(v) => save({ ...prefs, counts: v })} />
          <Toggle label="Message previews" hint="A line of each email under its subject" on={prefs.preview} set={(v) => save({ ...prefs, preview: v })} />
          <fieldset className="ms-start">
            <legend>Open first</legend>
            <label><input type="radio" name="ms-start" checked={prefs.start === "inbox"} onChange={() => save({ ...prefs, start: "inbox" })} /> Inbox</label>
            <label><input type="radio" name="ms-start" checked={prefs.start === "clients"} disabled={!prefs.clientsView} onChange={() => save({ ...prefs, start: "clients" })} /> From clients</label>
          </fieldset>
          <a className="btn" href="#/comms"><Icon name="mail" size={15} /> Back to the mailbox</a>
        </section>
      </div>
    </div>
  );
}
