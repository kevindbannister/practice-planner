// Runs the browser tests: builds the demo, serves it, makes the demo data once, then runs each file in specs/ in turn.
//   npm test                 everything
//   npm test -- links addr   only specs whose name contains one of these
//   E2E_NO_BUILD=1 npm test  reuse the demo build already in dist/ (it must be a --demo build)
// A spec passes when it exits cleanly and prints no line starting FAIL. Screenshots land in E2E_OUT (default: a temp folder).
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { appDir, base, serveDist, seed } from "./harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** Runs a spec and waits for it without blocking this process, which is also the web server the spec is loading from. */
const run = (file, env, ms) => new Promise((resolve) => {
  const child = spawn("node", [file], { env });
  let text = "", timedOut = false;
  child.stdout.on("data", (d) => { text += d; });
  child.stderr.on("data", (d) => { text += d; });
  const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, ms);
  child.on("close", (status) => { clearTimeout(timer); resolve({ status: timedOut ? 1 : status, text: timedOut ? `${text}\nFAIL timed out after ${Math.round(ms / 1000)}s` : text }); });
});
const port = Number(process.env.E2E_PORT || 5190);
const only = process.argv.slice(2);
const state = join(base, "demo-state.json");

if (!process.env.E2E_NO_BUILD) {
  console.log("Building the demo…");
  const b = spawnSync("node", ["build.mjs", "--demo"], { cwd: appDir, stdio: "inherit" });
  if (b.status !== 0) process.exit(b.status || 1);
}
mkdirSync(base, { recursive: true });
const server = await serveDist(port);
const env = { ...process.env, E2E_URL: `http://127.0.0.1:${port}`, E2E_STATE: state, E2E_OUT: base };
Object.assign(process.env, { E2E_URL: env.E2E_URL, E2E_STATE: state, E2E_OUT: base });

let failed = 0;
try {
  console.log("Making the demo data…");
  await seed(state);
  const specs = readdirSync(join(here, "specs")).filter((f) => f.endsWith(".mjs") && (!only.length || only.some((o) => f.includes(o)))).sort();
  if (!specs.length) throw new Error("No specs match.");
  for (const f of specs) {
    const t0 = Date.now();
    const r = await run(join(here, "specs", f), env, 6 * 60 * 1000);
    const text = r.text;
    const bad = text.split("\n").filter((l) => l.startsWith("FAIL "));
    const ok = r.status === 0 && !bad.length && /^PASS /m.test(text);
    if (!ok) failed++;
    console.log(`\n${ok ? "✔" : "✘"} ${f}  (${Math.round((Date.now() - t0) / 1000)}s, ${(text.match(/^PASS /gm) || []).length} passed${bad.length ? `, ${bad.length} failed` : ""})`);
    if (!ok) console.log(text.split("\n").filter((l) => !l.startsWith("PASS ")).slice(0, 40).join("\n"));
  }
} catch (e) {
  console.error(e.message);
  failed++;
} finally {
  server.close();
}
console.log(failed ? `\n${failed} failed` : "\nAll browser tests passed");
process.exit(failed ? 1 : 0);
