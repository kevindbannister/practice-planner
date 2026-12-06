// Document Filing for Xproflow: scanned post on the practice Mac, checked by hand, suggested, approved here, filed there.
//
// Two kinds of caller:
//   staff      the app, with the practice's Microsoft sign-in (X-PP-Token)       -> /api/docfiling/<action>
//   Mac agent  the paired filing agent (filing-agent/), its device credential     -> /api/docfiling/agent/<action>
//              in X-PP-Device. The agent only ever calls out; nothing calls in to the Mac.
//
// Only metadata comes here: file name, intake, size, scan date, a SHA-256 fingerprint, the suggested type, client, dates and
// reference, and a confidence. Scans, OCR text and the Mac's folder paths stay on the Mac. The one exception is opt-in: if
// OpenAI is chosen under Agent & settings, the agent sends each letter's OCR text (up to 6,000 characters) to agent/classify,
// which passes it to OpenAI with the server's OPENAI_API_KEY and keeps none of it. Records live in the "PP Filing ..."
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
const OPENAI = "https://api.openai.com/v1";
const OPENAI_DEFAULT_MODEL = "gpt-4.1-mini";
const CLOUD_TEXT_LIMIT = 6000;
const RESULT_KEYS = ["type_code", "client_name", "issue_date", "period_start", "period_end", "received_date", "due_date", "payment_date", "reference", "confidence"];

/** Only the fields a suggestion needs, as short plain values: the agent checks them again. */
function cleanSuggestion(text) {
  let o = null;
  try { o = JSON.parse(text); } catch {
    const m = typeof text === "string" && text.match(/\{[\s\S]*\}/);
    if (m) { try { o = JSON.parse(m[0]); } catch { o = null; } }
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const out = {};
  for (const k of RESULT_KEYS) {
    if (typeof o[k] === "string") out[k] = o[k].slice(0, 120);
    else if (k === "confidence" && Number.isFinite(Number(o[k]))) out[k] = Number(o[k]);
  }
  return out;
}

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
  const cloudTries = new Map();
  const openaiKey = () => String(env.OPENAI_API_KEY || "").trim();

  // Reads one letter's OCR text with OpenAI, only when OpenAI is chosen in Settings. The text passes through and is
  // neither stored nor logged; the prompt is built from the filing rules here, never taken from the caller.
  async function classifyWithOpenAI(f, dev, b) {
    const { system, model: chosen } = await f.cloudPrompt(dev, b.stream);
    const key = openaiKey();
    if (!key) throw new FilingError(503, "openai_not_set_up", "OpenAI isn't set up on the server (OPENAI_API_KEY).");
    const recent = (cloudTries.get(dev.id) || []).filter((t) => now() - t < 60000);
    recent.push(now());
    cloudTries.set(dev.id, recent);
    if (recent.length > 60) throw new FilingError(429, "too_many_attempts", "Too many letters at once. Wait a minute.");
    const text = String(b.text || "").slice(0, CLOUD_TEXT_LIMIT);
    if (!text.trim()) throw new FilingError(400, "bad_request", "No text to read.");
    const model = chosen || String(env.OPENAI_MODEL || "").trim() || OPENAI_DEFAULT_MODEL;
    const base = { model, messages: [{ role: "system", content: system }, { role: "user", content: text }], response_format: { type: "json_object" } };
    let res;
    for (const attempt of [base, { model, messages: base.messages }]) {
      res = await fetch(`${OPENAI}/chat/completions`, {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(attempt), signal: AbortSignal.timeout(60000),
      });
      if (res.status !== 400) break;
    }
    if (!res.ok) throw new FilingError(502, res.status === 401 ? "openai_key_refused" : "openai_failed", res.status === 401 ? "OpenAI refused the server's key." : "OpenAI didn't answer. The Mac falls back to reading it locally.");
    const json = await res.json().catch(() => ({}));
    const result = cleanSuggestion(json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content);
    if (!result) throw new FilingError(502, "openai_failed", "OpenAI's answer couldn't be read.");
    return { result, model };
  }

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
      case "classify": return classifyWithOpenAI(f, dev, b);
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
      if (action === "overview") return { ...(await f.overview()), openai_configured: Boolean(openaiKey()) };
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
