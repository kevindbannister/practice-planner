// One email in a window of its own (#/comms/read/<id>), opened from the mailbox with "Open in a new window".
// Everything the mailbox's reading pane does works here too; after Delete, Junk or Archive it offers Undo and Close.
import { useEffect, useMemo, useState } from "react";
import { Body, MailItem, fetchBody, fetchMessage, originOf } from "../lib/mailbox";
import { BIN_LABEL, Bin, moveTo } from "../lib/mailActions";
import { MAIL_SCOPE, mailAllowed } from "./commsKit";
import { addScope } from "../lib/auth";
import { useData } from "./data";
import { Icon } from "./bits";
import { MailReader } from "./MailReader";

export function MailWindow({ id }: { id: string }) {
  const { data, store } = useData();
  const ok = mailAllowed();
  const [m, setM] = useState<MailItem>();
  const [body, setBody] = useState<{ body?: Body; error?: boolean }>({});
  const [error, setError] = useState(false);
  const [gone, setGone] = useState<{ bin: Bin; id: string; from: string; back?: boolean; failed?: boolean }>();
  const [made, setMade] = useState(false);

  useEffect(() => {
    if (!ok) return;
    let live = true;
    fetchMessage(store.graph, id).then((x) => { if (live) setM(x); }).catch(() => { if (live) setError(true); });
    fetchBody(store.graph, id).then((b) => { if (live) setBody({ body: b }); }).catch(() => { if (live) setBody({ error: true }); });
    return () => { live = false; };
  }, [ok, id, store]);
  useEffect(() => { if (m) document.title = `${m.subject} · Email`; }, [m]);
  const origin = useMemo(() => (m ? originOf(m, false, data.clients, data.contacts, []) : undefined), [m, data.clients, data.contacts]);

  if (!ok) {
    return (
      <div className="page"><section className="card pad stack" style={{ maxWidth: 640 }}>
        <strong>Mail needs permission to use your Outlook</strong>
        <div><button type="button" className="btn primary" onClick={() => void addScope(MAIL_SCOPE, true)}>Allow Outlook</button></div>
      </section></div>
    );
  }
  const undo = async () => {
    if (!gone) return;
    try { await moveTo(store.graph, gone.id, gone.from); setGone(undefined); setM((x) => x && { ...x, id: gone.id }); } catch { setGone({ ...gone, failed: true }); }
  };
  return (
    <div className="page mail-page mail-window">
      <h1 className="sr-only">Email</h1>
      <section className="mail-read card" aria-label="Message">
        {error ? (
          <div className="mail-empty mail-empty-read"><Icon name="mail" size={30} /><p>That email isn't there any more. It may have been moved or deleted in Outlook.</p><a className="btn small" href="#/comms">Go to the mailbox</a></div>
        ) : gone ? (
          <div className="mail-empty mail-empty-read" role="status">
            <Icon name="check" size={30} />
            <p>Moved to {BIN_LABEL[gone.bin]}.</p>
            {gone.failed && <p className="error-text">Couldn't move it back. It's in {BIN_LABEL[gone.bin]} in Outlook.</p>}
            <span className="row-wrap" style={{ gap: 8 }}>
              {!gone.failed && <button type="button" className="btn small" onClick={() => void undo()}>Undo</button>}
              <button type="button" className="btn small primary" onClick={() => window.close()}>Close this window</button>
            </span>
          </div>
        ) : !m ? (
          <div className="mail-skel" aria-label="Loading">{[0, 1, 2, 3].map((i) => <span key={i} />)}</div>
        ) : (
          <MailReader key={m.id} m={m} body={body} origin={origin} outgoing={false} popout taskMade={made} onTaskMade={() => setMade(true)}
            onPatch={(p) => setM((x) => x && { ...x, ...p })} onMoved={(bin, nid) => setGone({ bin, id: nid, from: m.folderId })} />
        )}
      </section>
    </div>
  );
}
