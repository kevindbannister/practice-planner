import { useEffect, useRef, useState } from "react";
import { Published, canReloadQuietly, hasUpdate, readPublished } from "../lib/updateCheck";

declare const __BUILD_ID__: string;
const RUNNING = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "";
const EVERY_MS = 60_000;

/** Checks every minute (and on coming back to the tab) whether a newer version has been published, and offers to reload. */
export function UpdateNotice() {
  const [ready, setReady] = useState<Published | null>(null);
  const [later, setLater] = useState("");
  const typed = useRef(false);

  useEffect(() => {
    if (!RUNNING) return;
    const onType = () => { typed.current = true; };
    document.addEventListener("input", onType, true);
    let stop = false;
    const check = async () => {
      if (stop || !navigator.onLine) return;
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const pub = readPublished(await res.json());
        if (!pub || !hasUpdate(RUNNING, pub)) return;
        const panelOpen = !!document.querySelector(".drawer, [role=dialog]");
        if (canReloadQuietly({ hidden: document.hidden, typed: typed.current, panelOpen })) { window.location.reload(); return; }
        setReady(pub);
      } catch { /* offline or mid-publish: try again next time */ }
    };
    const t = window.setInterval(() => void check(), EVERY_MS);
    const onShow = () => { if (!document.hidden) void check(); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    window.addEventListener("online", onShow);
    // and when it goes out of sight, so a tab left in the background picks the new version up quietly
    const onHide = () => { if (document.hidden) void check(); };
    document.addEventListener("visibilitychange", onHide);
    void check();
    return () => {
      stop = true; window.clearInterval(t);
      document.removeEventListener("input", onType, true);
      document.removeEventListener("visibilitychange", onShow); document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("focus", onShow); window.removeEventListener("online", onShow);
    };
  }, []);

  if (!ready || ready.build === later) return null;
  return (
    <div className="upd" role="status" aria-live="polite">
      <span>A new version{ready.version ? ` (V${ready.version})` : ""} is ready.</span>
      <button type="button" className="btn small primary" onClick={() => window.location.reload()}>Reload</button>
      <button type="button" className="btn small" onClick={() => setLater(ready.build)}>Later</button>
    </div>
  );
}
