// Shared pieces for the browser tests: a small web server for the demo build, the demo data, and a browser launcher.
// The server sends the same security headers as the live site (from public/staticwebapp.config.json), and a page that
// breaks the content security policy fails the test that loaded it.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
export const appDir = join(here, "..");
export const distDir = join(appDir, "dist");
export const FIXTURE = join(here, "fixtures", "demo-bundle.json");
export const BASE_URL = process.env.E2E_URL || "http://localhost:5190";
/** Screenshots go here (the specs write to `${base}/<spec>/<name>.png`). */
export const base = process.env.E2E_OUT || join(tmpdir(), "xproflow-e2e");
export const url = (path = "") => `${BASE_URL}/${path}`;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };

/** Serves dist/ like the live site: the app's page for any address that isn't a file, and the live security headers. */
export function serveDist(port) {
  const cfg = JSON.parse(readFileSync(join(appDir, "public", "staticwebapp.config.json"), "utf8"));
  const headers = cfg.globalHeaders || {};
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const path = decodeURIComponent(new URL(req.url || "/", "http://x").pathname);
      let file = normalize(join(distDir, path));
      if (!file.startsWith(distDir + sep) && file !== distDir) { res.writeHead(403).end(); return; }
      if (!existsSync(file) || statSync(file).isDirectory()) {
        if (path.startsWith("/api/")) { res.writeHead(404, { "Content-Type": "application/json" }).end('{"error":"no-api-in-tests"}'); return; }
        file = join(distDir, path.startsWith("/portal") ? "portal.html" : "index.html");
      }
      res.writeHead(200, { ...headers, "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(readFileSync(file));
    });
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

const launchOptions = () => ({ executablePath: process.env.E2E_CHROMIUM || undefined });

/**
 * A browser on the demo, with the demo data already in place (E2E_STATE, made once by run.mjs). Returns { b, ctx, page, errs, base }:
 * `errs` collects page errors and content security policy breaches.
 */
export async function launch({ viewport = { width: 1440, height: 900 }, permissions, args, init } = {}) {
  const b = await chromium.launch({ ...launchOptions(), args });
  const ctx = await b.newContext({ viewport, permissions });
  if (init) await ctx.addInitScript(init);
  const stateFile = process.env.E2E_STATE;
  if (stateFile && existsSync(stateFile)) {
    // put the saved demo data in on the first load only, so a reload keeps whatever the test has changed since
    await ctx.addInitScript((s) => {
      if (window !== window.top) return; // not inside sandboxed frames (the email preview): they may not touch storage
      try {
        if (sessionStorage.getItem("__e2eSeeded")) return;
        for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
        sessionStorage.setItem("__e2eSeeded", "1");
      } catch { /* storage unavailable: the test will say so */ }
    }, JSON.parse(readFileSync(stateFile, "utf8")));
  }
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /Content Security Policy/i.test(m.text())) errs.push(m.text().slice(0, 240)); });
  return { b, ctx, page, errs, base };
}

/** The usual start: open the plan on the demo data. */
export async function boot(viewport) {
  const r = await launch({ viewport });
  await r.page.goto(url("#/plan"), { waitUntil: "load" });
  await r.page.waitForTimeout(1500);
  return r;
}

/** Makes the demo data from nothing (creates the lists, imports the fixture) and saves what the browser holds. Slow, so once per run. */
export async function seed(stateFile) {
  const { b, page, errs } = await launch({});
  await page.goto(url("#/plan"), { waitUntil: "load" });
  await page.waitForTimeout(2000);
  const setup = page.getByRole("button", { name: "Create the lists" });
  if (await setup.count()) { await setup.click(); await page.waitForTimeout(20000); }
  const file = page.locator("input[type=file]");
  if (await file.count()) {
    await file.setInputFiles(FIXTURE);
    await page.waitForTimeout(25000);
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(3000);
  }
  const state = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
  await b.close();
  if (!state["pp.demo"] || !/Acme Ltd/.test(state["pp.demo"])) throw new Error(`The demo data wasn't made (page errors: ${errs.join("; ") || "none"})`);
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state));
}
