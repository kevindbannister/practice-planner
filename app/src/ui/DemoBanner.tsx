// The strip across the top of the public demo site: says the data is made up, and lets a visitor start again.
import { DEMO_META_KEY } from "../lib/publicDemo";

export function DemoBanner() {
  const startAgain = () => {
    if (!window.confirm("Start the demo again? Anything you've changed will be cleared.")) return;
    try { localStorage.removeItem(DEMO_META_KEY); } catch { /* the reload starts it again anyway */ }
    window.location.hash = "";
    window.location.reload();
  };
  return (
    <div className="demo-banner" role="note">
      <strong>Demo</strong>
      <span>Every client and figure here is made up. Your changes stay in this browser and reset after a day.</span>
      <button type="button" className="btn small" onClick={startAgain}>Start again</button>
    </div>
  );
}
