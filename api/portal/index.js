// The client portal's server. Everything a portal user does goes through here: their browser
// never reaches SharePoint or Microsoft Graph, and every request is checked against what that
// person may see for that business before anything is read.
//
// Two kinds of caller, each with their own sign-in:
//   clients  sign in with the external identity provider (Microsoft Entra External ID);
//            token in the x-portal-token header          -> /api/portal/me, /business/..., /sessions/end
//   staff    sign in with the practice's Microsoft 365   -> /api/portal/admin/...
//
// Settings (Azure application settings) are listed in docs/client-portal.md. Until they're set,
// /api/portal/admin/status says which are missing and the rest answers "not set up".

const { createHashScanner } = require("./lib/hashScanner.js");
const { createSignIn, reply, header, claims } = require("../shared/signin.js");
const { createVerifier, identityOf } = require("./lib/jwt.js");
const crypto = require("node:crypto");
const { bind, StoreError } = require("./lib/store.js");
const { createGraphStore } = require("./lib/graphStore.js");
const { createGraphMailer } = require("./lib/mailer.js");
const { createBranding, brandedMailer } = require("./lib/branding.js");
const { createAudit } = require("./lib/audit.js");
const { createService, ServiceError } = require("./lib/service.js");
const { createLimiter } = require("./lib/limiter.js");
const { modules } = require("./lib/modules.js");
const { WRITABLE_COLUMNS } = require("./lib/editable.js");

const REQUIRED = ["PORTAL_IDP_ISSUER", "PORTAL_IDP_JWKS_URL", "PORTAL_IDP_CLIENT_ID", "PORTAL_GRAPH_TENANT_ID", "PORTAL_GRAPH_CLIENT_ID", "PORTAL_GRAPH_CLIENT_SECRET", "PORTAL_AUDIT_KEY"];
const OPTIONAL = ["PORTAL_IDP_AUTHORITY", "CH_API_KEY", "PORTAL_NOTIFY_EMAIL", "PORTAL_MAIL_FROM", "PORTAL_URL", "PORTAL_PRACTICE_ID", "PORTAL_PRACTICE_NAME", "PORTAL_ADMINS_MANAGE_ACCESS", "PORTAL_MAX_UPLOAD_MB", "PORTAL_ID_KEY", "PORTAL_ID_VERIFIERS", "PORTAL_SWEEP_KEY", "VIRUSTOTAL_API_KEY"];
const SITE_HOST = "insightinformation.sharepoint.com";
const SITE_PATH = "/sites/PracticePlanner";
const CLIENTS_LIST = "PP Clients";
const SETTINGS_LIST = "PP Settings";
const CLIENTS_FOR_MS = 30 * 1000;

function body(req) {
  if (req.body && typeof req.body === "object") return req.body;
  try {
    return JSON.parse(req.body || "{}");
  } catch {
    return {};
  }
}

function ipOf(req) {
  return String(header(req, "x-forwarded-for") || header(req, "x-azure-clientip") || "unknown").split(",")[0].trim().replace(/:\d+$/, "") || "unknown";
}

/** Staff sign-in: the same Microsoft check the other bridges use, plus the person's name for the audit trail. */
function defaultStaffAuth(signedIn) {
  return async (req) => {
    if (!(await signedIn(req))) return null;
    const token = header(req, "x-pp-token") || header(req, "authorization").replace(/^Bearer\s+/i, "");
    const c = claims(token) || {};
    return { name: String(c.name || c.upn || c.unique_name || c.preferred_username || "Staff").slice(0, 100), email: String(c.upn || c.preferred_username || c.email || "").toLowerCase().slice(0, 200) };
  };
}

/**
 * The site's own address as the platform reports it (Azure sets x-ms-original-url on every call to a
 * function). Only https, or http on this computer for testing; anything else is ignored.
 */
function originOf(req) {
  const raw = String(header(req, "x-ms-original-url") || "");
  let o = "";
  try {
    if (raw) o = new URL(raw).origin;
    else if (header(req, "x-forwarded-host")) o = `https://${String(header(req, "x-forwarded-host")).split(",")[0].trim()}`;
  } catch {
    return "";
  }
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o) ? o : "";
}

function createHandler(deps = {}) {
  const env = deps.env || process.env;
  const fetch = deps.fetch || globalThis.fetch;
  const now = deps.now || (() => Date.now());
  // Settings only count as missing when nothing stands in for them (tests and the dev server inject their own).
  const needs = (k) => !(deps.store && /^PORTAL_GRAPH_/.test(k)) && !(deps.verifier && /^PORTAL_IDP_/.test(k));
  const missing = REQUIRED.filter((k) => needs(k) && !String(env[k] || "").trim());
  const configured = missing.length === 0;

  const practiceId = String(env.PORTAL_PRACTICE_ID || "default").trim();
  const policy = { adminsManageAccess: /^(1|true|yes)$/i.test(String(env.PORTAL_ADMINS_MANAGE_ACCESS || "")) };
  const limiter = deps.limiter || createLimiter({ now });
  const staffAuth = deps.staffAuth || defaultStaffAuth(createSignIn({ fetch, now }));

  // Where email links point: the PORTAL_URL setting, or else the address staff use to reach this site.
  // It's only learned from signed-in staff and the scheduled trigger, never from a client's request.
  let siteOrigin = "";
  const portalUrl = () => String(env.PORTAL_URL || "").trim() || (siteOrigin ? `${siteOrigin}/portal` : "");
  const learn = (req) => { const o = originOf(req); if (o) siteOrigin = o; };

  let parts = deps.parts || null; // built on first use so a missing setting only shows up when asked for
  function build() {
    if (parts) return parts;
    const raw = deps.store || createGraphStore({ tenantId: env.PORTAL_GRAPH_TENANT_ID, clientId: env.PORTAL_GRAPH_CLIENT_ID, clientSecret: env.PORTAL_GRAPH_CLIENT_SECRET, siteHost: SITE_HOST, sitePath: SITE_PATH, fetch, now });
    const verifier = deps.verifier || createVerifier({ issuer: env.PORTAL_IDP_ISSUER, audience: env.PORTAL_IDP_CLIENT_ID, jwksUrl: env.PORTAL_IDP_JWKS_URL, fetch, now });
    const store = bind(raw, practiceId);
    const audit = createAudit({ key: env.PORTAL_AUDIT_KEY || "test-key", now });
    const branding = createBranding({ audit, store, now, practiceName: String(env.PORTAL_PRACTICE_NAME || "Your accountant") });
    const mailer = brandedMailer(deps.mailer || createGraphMailer({ from: env.PORTAL_MAIL_FROM, getToken: () => raw.token(), fetch }), () => branding.effective());
    let cached = { at: 0, rows: [] };
    let cachedSettings = { at: 0, rows: [] };
    const reader = deps.reader || {
      async settings() {
        if (now() - cachedSettings.at > CLIENTS_FOR_MS) cachedSettings = { at: now(), rows: await raw.readPlanner(SETTINGS_LIST) };
        return cachedSettings.rows;
      },
      async clients() {
        if (now() - cached.at > CLIENTS_FOR_MS) cached = { at: now(), rows: await raw.readPlanner(CLIENTS_LIST) };
        return cached.rows;
      },
      /** The only write the portal makes to the planner's own lists: whitelisted columns of a client's record. */
      async updateClient(key, patch) {
        const safe = Object.fromEntries(Object.entries(patch).filter(([k]) => WRITABLE_COLUMNS.includes(k)));
        if (Object.keys(safe).length) await raw.updatePlanner(CLIENTS_LIST, key, safe);
        cached = { at: 0, rows: [] };
      },
    };
    const service = createService({ audit, mailer, now, portalUrl, practiceName: env.PORTAL_PRACTICE_NAME || "Your accountant", policy });
    parts = { raw, files: deps.files || raw.files, verifier, mailer, audit, reader, service, store, branding };
    parts.mods = modules(parts, { now, env, policy, fetch, portalUrl, scanner: deps.scanner || (String(env.VIRUSTOTAL_API_KEY || "").trim() ? createHashScanner({ apiKey: String(env.VIRUSTOTAL_API_KEY).trim(), fetch }) : null) });
    return parts;
  }

  async function portalUser(req, p) {
    const token = header(req, "x-portal-token") || header(req, "authorization").replace(/^Bearer\s+/i, "");
    if (!token) throw new ServiceError(401, "sign-in", "Please sign in");
    const v = await p.verifier.verify(token);
    if (!v.ok) {
      limiter.fail(ipOf(req));
      throw new ServiceError(401, "sign-in", "Please sign in again");
    }
    const { user } = await p.service.signIn(p.store, identityOf(v.claims));
    return user;
  }

  /**
   * Tries each connection the portal depends on and says what works, so a wrong secret or a missing
   * permission shows up here rather than when a client first tries. Sends no email (that's its own button).
   */
  async function checks() {
    const out = [];
    const add = (key, label, ok, detail, warn = false) => out.push({ key, label, ok, detail, ...(warn && !ok ? { warn: true } : {}) });
    const issuer = String(env.PORTAL_IDP_ISSUER || "").trim();
    const jwks = String(env.PORTAL_IDP_JWKS_URL || "").trim();
    // 1. The sign-in provider: its published configuration and signing keys.
    if (!issuer || !jwks) add("idp", "Client sign-in (Entra External ID)", false, "PORTAL_IDP_ISSUER and PORTAL_IDP_JWKS_URL are needed first.");
    else {
      try {
        const res = await fetch(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
        const meta = res.ok ? await res.json() : null;
        if (!meta) add("idp", "Client sign-in (Entra External ID)", false, `The provider didn't answer at the issuer address (${res.status}). Check PORTAL_IDP_ISSUER.`);
        else if (meta.issuer && meta.issuer !== issuer) add("idp", "Client sign-in (Entra External ID)", false, `The provider calls itself ${meta.issuer}, which doesn't match PORTAL_IDP_ISSUER. Copy the issuer exactly.`);
        else {
          const k = await fetch(jwks);
          const keys = k.ok ? ((await k.json()).keys || []) : [];
          if (!keys.length) add("idp", "Client sign-in (Entra External ID)", false, "No signing keys were found at PORTAL_IDP_JWKS_URL.");
          else if (meta.jwks_uri && meta.jwks_uri !== jwks) add("idp", "Client sign-in (Entra External ID)", false, `PORTAL_IDP_JWKS_URL doesn't match the provider's own (${meta.jwks_uri}).`);
          else add("idp", "Client sign-in (Entra External ID)", true, `Reached the provider and found ${keys.length} signing key${keys.length === 1 ? "" : "s"}.`);
        }
      } catch (e) {
        add("idp", "Client sign-in (Entra External ID)", false, `Couldn't reach the provider: ${String((e && e.message) || e).slice(0, 120)}`);
      }
    }
    // 2. SharePoint: the server's own sign-in, reading the client list, and writing to a portal list.
    let p = null;
    try { p = build(); } catch (e) { add("sharepoint", "SharePoint access", false, String((e && e.message) || e).slice(0, 160)); }
    if (p) {
      try {
        const rows = await p.reader.clients();
        add("clients", "Reading your clients", true, `Read ${rows.length} client${rows.length === 1 ? "" : "s"} from the planner.`);
      } catch (e) {
        add("clients", "Reading your clients", false, `${String((e && e.message) || e).slice(0, 160)}. Check PORTAL_GRAPH_* and that the server app has the write role on the PracticePlanner site (Sites.Selected).`);
      }
      try {
        const id = `check-${now()}`;
        await p.store.insert("settings", { id, kind: "connection-check" });
        await p.store.remove("settings", id);
        add("write", "Saving portal records", true, "Wrote and removed a test record in PP Portal Settings.");
      } catch (e) {
        add("write", "Saving portal records", false, `${String((e && e.message) || e).slice(0, 160)}. Open xproflow once so it creates the PP Portal lists, and check the server app has write (not read) on the site.`);
      }
    }
    // 3. Email and the link in it.
    const from = String(env.PORTAL_MAIL_FROM || "").trim();
    add("mail", "Email", Boolean(from), from ? `Emails go from ${from}. Use "Send a test email" to be sure the mailbox accepts them.` : "PORTAL_MAIL_FROM isn't set, so no invitations or reminders can be sent.");
    const url = portalUrl();
    add("url", "Link in emails", Boolean(url), url ? `${url}${String(env.PORTAL_URL || "").trim() ? "" : " (this site's own address; set PORTAL_URL to fix it)"}` : "Not known yet. Set PORTAL_URL.");
    // 4. The things that keep working in the background.
    add("idkey", "Identity document key", Boolean(String(env.PORTAL_ID_KEY || "").trim()), String(env.PORTAL_ID_KEY || "").trim() ? "Set." : "PORTAL_ID_KEY isn't set, so identity documents are encrypted with the audit key instead. Set it before anyone uploads one, then never change it.", true);
    add("sweep", "Automatic reminders", Boolean(String(env.PORTAL_SWEEP_KEY || "").trim()), String(env.PORTAL_SWEEP_KEY || "").trim() ? "The key is set. Portal > Reminders shows when they last ran." : "PORTAL_SWEEP_KEY isn't set, so reminders and identity renewals only run when someone presses Run now.", true);
    return out;
  }

  /** What the portal's browser app needs to know before anyone signs in. Nothing secret. */
  async function publicConfig() {
    const issuer = String(env.PORTAL_IDP_ISSUER || "").trim();
    const authority = String(env.PORTAL_IDP_AUTHORITY || "").trim() || (issuer ? issuer.replace(/\/v2\.0\/?$/, "/oauth2/v2.0") : "");
    const name = String(env.PORTAL_PRACTICE_NAME || "Your accountant");
    // The practice's own look. If it can't be read, the portal still opens with the standard one.
    let brand = null;
    try { brand = configured || deps.parts ? build().branding : null; } catch { brand = null; }
    const fallback = createBranding({ audit: null, store: null, practiceName: name });
    let look;
    try { look = brand ? brand.publicView(await brand.effective()) : fallback.publicView(fallback.defaults()); } catch { look = fallback.publicView(fallback.defaults()); }
    return { configured, clientId: String(env.PORTAL_IDP_CLIENT_ID || ""), authority, practiceName: look.practiceName || name, branding: look, ...(deps.publicConfig || {}) };
  }

  async function route(req, path, method) {
    const first = path[0];
    if (first === "config" && method === "GET") return reply(200, await publicConfig());
    // ------------------------------------------------------------ the scheduled trigger
    // A timer outside (GitHub Actions) calls this with a shared key. It does nothing but run what is due.
    if (first === "system" && path[1] === "sweep" && method === "POST") {
      const want = String(env.PORTAL_SWEEP_KEY || "");
      const got = String(header(req, "x-sweep-key") || "");
      if (!want) return reply(503, { error: "The scheduled trigger isn't set up (PORTAL_SWEEP_KEY).", code: "not-configured" });
      const a = crypto.createHash("sha256").update(got).digest(), b2 = crypto.createHash("sha256").update(want).digest();
      if (!crypto.timingSafeEqual(a, b2)) {
        limiter.fail(ipOf(req));
        return reply(401, { error: "Not allowed", code: "sign-in" });
      }
      learn(req);
      if (!configured) return reply(503, { error: "The client portal isn't set up yet.", code: "not-configured", missing });
      const p = build();
      return reply(200, { ok: true, ...(await p.mods.system.sweep(p.store, p.reader)) });
    }
    // ------------------------------------------------------------ a proposal link: the token is the only credential
    if (first === "accept" && path[1]) {
      if (!configured) return reply(503, { error: "This isn't available right now. Please contact the practice.", code: "not-configured" });
      const p = build();
      try {
        if (method === "GET") return reply(200, await p.mods.offers.view(p.store, path[1]));
        if (method === "POST") return reply(200, await p.mods.offers.decide(p.store, path[1], body(req), { ip: ipOf(req), ua: header(req, "user-agent") }));
      } catch (e) {
        if (e instanceof ServiceError && e.status === 404) limiter.fail(ipOf(req)); // guessing links gets slower
        throw e;
      }
      return reply(405, { error: "Not allowed" });
    }
    // ------------------------------------------------------------ staff
    if (first === "admin") {
      const staff = await staffAuth(req);
      if (!staff) {
        limiter.fail(ipOf(req));
        return reply(401, { error: "Please sign in with your Microsoft account." });
      }
      learn(req);
      if (path[1] === "status") {
        const url = portalUrl();
        return reply(200, { configured, missing, optional: OPTIONAL.filter((k) => !String(env[k] || "").trim()), practiceId, policy, portalUrl: url, portalUrlFrom: String(env.PORTAL_URL || "").trim() ? "setting" : url ? "site" : "" });
      }
      if (path[1] === "check" && method === "POST") return reply(200, { checks: await checks() });
      if (!configured) return reply(503, { error: "The client portal isn't set up yet.", missing });
      const p = build();
      const b = body(req);
      const S = p.service;
      const act = path[1];
      if (method === "GET") {
        if (act === "overview") return reply(200, { ...(await S.overview(p.store, p.reader)), attention: await p.mods.attention(p.store, p.reader) });
        if (act === "events") return reply(200, { events: await S.events(p.store, { clientKey: req.query?.clientKey, userId: req.query?.userId, limit: req.query?.limit }) });
        const m = p.mods.adminGet?.[act];
        if (m) return reply(200, await m(p.store, p.reader, staff.name, req.query || {}, staff));
        return reply(404, { error: "Not found" });
      }
      const ops = {
        invite: () => S.invite(p.store, p.reader, staff.name, b),
        "test-email": async () => {
          const to = String(b.to || staff.email || "").trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new ServiceError(400, "bad-email", "There's no email address to send the test to.");
          const url = portalUrl();
          try {
            await p.mailer.send({ to, subject: "Client portal: test email", text: `This is a test email from your client portal, sent by ${staff.name}.\n\nIf you can read it, invitations and reminders will reach clients.\n\nPortal address in emails: ${url || "not known yet (set PORTAL_URL)"}\n` });
          } catch (e) {
            return { ok: false, to, error: String((e && e.message) || e).slice(0, 200) };
          }
          return { ok: true, to };
        },
        resend: () => S.resend(p.store, staff.name, b.userId),
        access: () => S.setAccess(p.store, p.reader, staff.name, b.userId, b.clientKey, b.level),
        "remove-access": () => S.removeAccess(p.store, staff.name, b.userId, b.clientKey),
        link: () => S.linkPerson(p.store, staff.name, b.userId, b.personKey, b.personKind),
        suspend: () => S.suspend(p.store, staff.name, b.userId, b.reason),
        reinstate: () => S.reinstate(p.store, staff.name, b.userId),
        revoke: () => S.revoke(p.store, staff.name, b.userId),
        "change-email": () => S.changeEmail(p.store, staff.name, b.userId, b.email),
        "end-sessions": async () => {
          const u = await S.userById(p.store, b.userId);
          if (!u) throw new ServiceError(404, "not-found", "Not found");
          await S.endSessions(p.store, u, staff.name);
          return { ok: true };
        },
        ...(p.mods.adminPost || {}),
      };
      if (!ops[act]) return reply(404, { error: "Not found" });
      const out = await (p.mods.adminPost?.[act] ? p.mods.adminPost[act](p.store, p.reader, staff.name, b, staff) : ops[act]());
      return reply(200, out ?? { ok: true });
    }

    // ------------------------------------------------------------ clients
    if (!configured) return reply(503, { error: "The client portal isn't set up yet.", code: "not-configured" });
    const p = build();
    const user = await portalUser(req, p);
    if (first === "me" && method === "GET") return reply(200, { ...(await p.service.me(p.store, p.reader, user)), ...(await p.mods.meExtras(p.store, user)) });
    if (first === "business" && path[1] && method === "GET") return reply(200, await p.service.business(p.store, p.reader, user, path[1]));
    if (first === "sessions" && path[1] === "end" && method === "POST") {
      await p.service.endSessions(p.store, user);
      return reply(200, { ok: true });
    }
    const m = p.mods.portal?.[first];
    if (m) return reply(200, await m({ store: p.store, reader: p.reader, user, path: path.slice(1), method, body: body(req), query: req.query || {}, ip: ipOf(req), ua: header(req, "user-agent") }));
    return reply(404, { error: "Not found" });
  }

  return async function handler(context, req) {
    const method = String(req.method || "GET").toUpperCase();
    const raw = String((context.bindingData && context.bindingData.path) || (req.params && req.params.path) || "");
    const path = raw.split("/").filter(Boolean).map((s) => decodeURIComponent(s));
    try {
      const ip = ipOf(req);
      if (!limiter.allow(ip, path[0] === "admin" ? "admin" : "portal")) return reply(429, { error: "Too many requests. Please wait a moment and try again." }, { "Retry-After": "30" });
      const res = await route(req, path, method);
      return res;
    } catch (e) {
      if (e instanceof ServiceError) return reply(e.status, { error: e.message, code: e.code });
      if (e instanceof StoreError) {
        if (e.code === "conflict") return reply(409, { error: "That changed while you were working. Please try again.", code: "conflict" });
        if (e.code === "unavailable") return reply(503, { error: "The portal is having trouble reaching its data. Please try again shortly.", code: "unavailable" });
      }
      if (context.log && context.log.error) context.log.error("portal", e && e.message);
      return reply(500, { error: "Something went wrong. Please try again." });
    }
  };
}

const handler = createHandler();
module.exports = async function (context, req) {
  context.res = await handler(context, req);
};
module.exports.createHandler = createHandler;
