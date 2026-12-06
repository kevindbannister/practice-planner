// Document Filing for Xproflow: scanned post on the practice Mac, checked by hand, suggested, approved here, filed there.
//
// Two kinds of caller:
//   staff      the app, with the practice's Microsoft sign-in (X-PP-Token)       -> /api/docfiling/<action>
//   Mac agent  the paired filing agent (filing-agent/), its device credential     -> /api/docfiling/agent/<action>
//              in X-PP-Device. The agent only ever calls out; nothing calls in to the Mac.
//
// Only metadata comes here: file name, intake, size, scan date, a SHA-256 fingerprint, the suggested type, client, dates and
// reference, and a confidence. Scans, OCR text and the Mac's folder paths stay on the Mac. Records live in the "PP Filing ..."
// SharePoint lists, reached with the portal's own Graph sign-in (PORTAL_GRAPH_TENANT_ID, PORTAL_GRAPH_CLIENT_ID,
// PORTAL_GRAPH_CLIENT_SECRET) and scoped to PORTAL_PRACTICE_ID. See docs/document-filing.md.

const { createSignIn, reply, header, claims } = require("../shared/signin.js");
const { bind } = require("../portal/lib/store.js");
const { createGraphStore } = require("../portal/lib/graphStore.js");
const { createFiling, FilingError } = require("./lib/service.js");

const SITE_HOST = "insightinformation.sharepoint.com";
const SITE_PATH = "/sites/PracticePlanner";
const NEEDED = ["PORTAL_GRAPH_TENANT_ID", "PORTAL_GRAPH_CLIENT_ID", "PORTAL_GRAPH_CLIENT_SECRET"];
const CLIENTS_FOR_MS = 60 * 1000;

function body(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  try { return JSON.parse(String(req.body || "{}")); } catch { return {}; }
}

function createHandler(deps = {}) {
  const { fetch = globalThis.fetch, env = process.env, now = () => Date.now() } = deps;
  const signedIn = deps.signedIn || createSignIn({ fetch, now });
  const practiceId = String(env.PORTAL_PRACTICE_ID || "default").trim();
  let raw = deps.store || null;
  let filing = null;
  let clientsCache = { at: 0, rows: [] };
  const pairTries = new Map();

  function service() {
    if (filing) return filing;
    if (!raw) {
      const missing = NEEDED.filter((k) => !String(env[k] || "").trim());
      if (missing.length) throw new FilingError(503, "not_set_up", `Document filing needs ${missing.join(", ")} in the app's Azure settings (the same ones the client portal uses).`);
      raw = createGraphStore({ tenantId: env.PORTAL_GRAPH_TENANT_ID, clientId: env.PORTAL_GRAPH_CLIENT_ID, clientSecret: env.PORTAL_GRAPH_CLIENT_SECRET, siteHost: SITE_HOST, sitePath: SITE_PATH, fetch, now });
    }
    const plannerClients = typeof raw.readPlanner === "function" ? async () => {
      if (now() - clientsCache.at > CLIENTS_FOR_MS) clientsCache = { at: now(), rows: (await raw.readPlanner("PP Clients")).map((r) => ({ Title: r.Title, OneDriveFolder: r.OneDriveFolder })) };
      return clientsCache.rows;
    } : undefined;
    filing = createFiling(bind(raw, practiceId), { now, plannerClients });
    return filing;
  }

  const who = (req) => {
    const c = claims(String(header(req, "x-pp-token") || header(req, "authorization").replace(/^Bearer\s+/i, ""))) || {};
    return String(c.name || c.upn || c.preferred_username || "staff").slice(0, 120);
  };
  const ip = (req) => String(header(req, "x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  function throttled(key) {
    const recent = (pairTries.get(key) || []).filter((t) => now() - t < 60000);
    recent.push(now());
    pairTries.set(key, recent);
    if (pairTries.size > 1000) pairTries.clear();
    return recent.length > 10;
  }

  async function agent(action, req, b) {
    const f = service();
    if (action === "pair") {
      if (throttled(ip(req))) throw new FilingError(429, "too_many_attempts", "Too many pairing attempts. Wait a minute.");
      return f.pair(b);
    }
    const dev = await f.deviceFor(header(req, "x-pp-device"));
    if (!dev) throw new FilingError(401, "unauthorised", "This agent isn't paired, or was revoked. Pair it again.");
    switch (action) {
      case "rotate": return f.rotate(dev);
      case "heartbeat": return f.heartbeat(dev, b);
      case "poll": return f.poll(dev);
      case "results": return f.results(dev, b.job_id, b);
      case "move-result": return f.moveResult(dev, b.item_id, b);
      case "sync": return f.synced(dev, b.item_id);
      default: throw new FilingError(404, "unknown", "That isn't something the agent does.");
    }
  }

  async function staff(action, req, b, query) {
    let ok = false;
    try { ok = await signedIn(req); } catch { ok = false; }
    if (!ok) throw new FilingError(401, "unauthorised", "Sign in to Xproflow again.");
    const f = service();
    const actor = who(req);
    if (req.method === "GET") {
      if (action === "overview") return f.overview();
      if (action === "items") return { items: await f.items(String(query.status || "open")) };
      if (action === "audit") return { events: await f.auditTrail() };
      throw new FilingError(404, "unknown", "That isn't something filing does.");
    }
    switch (action) {
      case "settings": return { settings: await f.saveSettings(b, actor) };
      case "type-add": return { type: await f.saveType(b, true, actor) };
      case "type-save": return { type: await f.saveType(b, false, actor) };
      case "type-delete": await f.deleteType(String(b.code || ""), actor); return { ok: true };
      case "types-order": return { types: await f.reorderTypes(b.codes) };
      case "alias-save": return { alias: await f.saveAlias(b, actor) };
      case "alias-delete": await f.deleteAlias(String(b.folder_name || "")); return { ok: true };
      case "preview": return { preview: await f.preview(b) };
      case "pairing-code": return f.pairingCode(b.name, actor);
      case "revoke": await f.revokeDevice(String(b.device_id || ""), actor); return { ok: true };
      case "check": return f.check(b.device_id, actor);
      case "edit": return { item: await f.editItem(b.item_id, b.edit, actor) };
      case "approve": return f.approve(b.item_id, b.approval_id, b.confirm_low_confidence, actor);
      case "skip": return { item: await f.skip(b.item_id, actor) };
      case "retry": return { item: await f.retry(b.item_id, actor) };
      case "open-source": return f.openSource(b.item_id, actor);
      default: throw new FilingError(404, "unknown", "That isn't something filing does.");
    }
  }

  return async function handler(context, req) {
    const path = String((context.bindingData && context.bindingData.path) || (req.params && req.params.path) || "").replace(/^\/+|\/+$/g, "");
    const parts = path.split("/");
    const b = body(req);
    try {
      const result = parts[0] === "agent"
        ? (req.method === "POST" ? await agent(parts[1] || "", req, b) : (() => { throw new FilingError(405, "bad_request", "POST only."); })())
        : await staff(parts[0] || "", req, b, req.query || {});
      context.res = reply(200, result);
    } catch (e) {
      if (e instanceof FilingError) { context.res = reply(e.status, { code: e.code, error: e.message }); return; }
      const code = e && e.code === "conflict" ? 409 : e && (e.code === "missing") ? 404 : 502;
      // codes only: never contents, tokens or pairing codes
      if (context.log && context.log.error) context.log.error("docfiling failed", { path: parts[0] === "agent" ? `agent/${parts[1] || ""}` : parts[0], code: e && e.code });
      context.res = reply(code, { code: e && e.code === "conflict" ? "conflict" : "failed", error: e && e.code === "conflict" ? "Someone else changed this at the same time. Reload and try again." : e && e.code === "unavailable" ? String(e.message) : "That didn't work. Try again." });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
