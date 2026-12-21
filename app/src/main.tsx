// Starts the app: finishes Microsoft sign-in if returning from it, then loads the data.
import { applyPhoneLayout } from "./lib/phoneLayout";
import { createRoot } from "react-dom/client";
import { AuthError, SilentSignInFailed, getAccessToken, handleRedirect, isSignedIn, signIn, wasSignedIn } from "./lib/auth";
import { FakeGraph } from "./lib/fakeGraph";
import { Graph, HttpGraph } from "./lib/graph";
import { SharePointStore } from "./lib/sharepoint";
import { App } from "./ui/App";
import { Brand } from "./ui/bits";
import { DataProvider } from "./ui/data";
import { initNavPrefs } from "./ui/navPrefs";
import { PageBoundary, recordProblem } from "./ui/ErrorBoundary";
import { DEMO_META_KEY, DEMO_STORE_KEY, demoNeedsReset, readDemoMeta, shiftBundleDates } from "./lib/publicDemo";
import { runImport, type Bundle } from "./lib/importer";
import { VERSION } from "./version";
import { DemoBanner } from "./ui/DemoBanner";

// problems outside a screen (a failed background save, say) are noted too
window.addEventListener("error", (e) => recordProblem(e.error || e.message, "window"));
window.addEventListener("unhandledrejection", (e) => recordProblem(e.reason, "background task"));

declare const __DEMO__: boolean;
declare const __PUBLIC_DEMO__: boolean;

const root = createRoot(document.getElementById("root")!);

function SignInScreen({ message }: { message?: string }) {
  return (
    <>
      <header className="topbar"><Brand /></header>
      <div className="center">
        <div className="panel">
          <h1>Sign in</h1>
          <p style={{ margin: 0 }}>Use your Microsoft 365 work account. Your data stays in your SharePoint site.</p>
          {message && <p className="error-text" role="alert">{message}</p>}
          <div>
            <button type="button" className="btn primary" onClick={() => signIn("select_account")}>
              Sign in with Microsoft
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

applyPhoneLayout();

async function start() {
  let graph: Graph;
  let user: string | undefined;
  let userId = "";

  if (__DEMO__) {
    // the public demo site starts each visitor on the made-up practice, and starts again after a day or a new version
    const fresh = __PUBLIC_DEMO__ && demoNeedsReset(readDemoMeta(localStorage.getItem(DEMO_META_KEY)), VERSION, Date.now());
    if (fresh) localStorage.clear();
    graph = new FakeGraph(DEMO_STORE_KEY);
    if (fresh) await seedPublicDemo(graph);
    (window as unknown as { __fakeGraph: Graph }).__fakeGraph = graph; // demo only: lets tests change the fake Outlook
    user = "Demo user";
    userId = "demo";
  } else {
    try {
      await handleRedirect();
    } catch (e) {
      root.render(e instanceof SilentSignInFailed ? <SignInScreen /> : <SignInScreen message={e instanceof AuthError ? e.message : "Sign-in didn't complete."} />);
      return;
    }
    if (!isSignedIn()) {
      // signed in on this device before (e.g. the tab was reloaded, or a phone switched to its desktop site): sign back
      // in quietly through Microsoft, which comes straight back while your Microsoft sign-in is still current
      if (wasSignedIn()) { await signIn("none"); return; }
      root.render(<SignInScreen />);
      return;
    }
    graph = new HttpGraph(getAccessToken);
    try {
      const me = await graph.get("/me?$select=displayName,id");
      user = me.displayName;
      // the account's own id (not the name, which can change): navigation preferences are kept against it
      userId = String(me.id || "");
    } catch {
      /* the data screens report connection problems themselves */
    }
  }

  initNavPrefs(userId);
  root.render(
    <PageBoundary resetKey="app">
      <DataProvider store={new SharePointStore(graph)} user={user}>
        {__PUBLIC_DEMO__ && <DemoBanner />}
        <App demo={__DEMO__} />
      </DataProvider>
    </PageBoundary>,
  );
}

/** Public demo only: creates the lists and loads the made-up practice, with its dates moved up to today. */
async function seedPublicDemo(graph: Graph) {
  root.render(<div className="center"><p className="muted">Setting up the demo practice…</p></div>);
  const sample = (await import("./demo/samplePractice.json")).default as unknown as Bundle;
  const store = new SharePointStore(graph);
  await store.connect();
  await store.ensureSchema();
  await runImport(store, shiftBundleDates(sample, new Date()), () => undefined);
  localStorage.setItem(DEMO_META_KEY, JSON.stringify({ version: VERSION, seededAt: Date.now() }));
}

start();

// Makes the app installable and lets an already-open screen ride out a dropped connection (public/sw.js is network-first, so it never serves an old release while you're online).
if (!__DEMO__ && "serviceWorker" in navigator && window.location.protocol === "https:") window.addEventListener("load", () => { void navigator.serviceWorker.register("/sw.js").catch(() => undefined); });
