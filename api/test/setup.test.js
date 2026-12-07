// The Azure settings check and its guide: every setting the server reads is listed, the guide is current and links to
// real instructions, states are worked out right, and no value ever leaves the server.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { GROUPS, PROVIDED_BY_AZURE, anchor, problemWith, review } = require("../setup/registry.js");
const { guide, demo, FILE, DEMO_FILE } = require("../setup/make-guide.js");
const { createHandler } = require("../setup/index.js");

const API = path.join(__dirname, "..");
const DOCS = path.join(API, "..", "docs");
const listed = new Set(GROUPS.flatMap((g) => g.settings.map((s) => s.name)));

/** Every setting name the server code reads: env.NAME, and names in the NEEDED/REQUIRED lists the routes keep. */
function readByServer() {
  const names = new Set();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", "test"].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".js") && !p.includes(`${path.sep}setup${path.sep}`)) {
        const src = fs.readFileSync(p, "utf8");
        for (const m of src.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)) names.add(m[1]);
        for (const m of src.matchAll(/(?:NEEDED|REQUIRED|OPTIONAL|needed)\s*=\s*\[([^\]]*)\]/g)) for (const n of m[1].matchAll(/"([A-Z][A-Z0-9_]+)"/g)) names.add(n[1]);
      }
    }
  };
  walk(API);
  return names;
}

test("every setting the server reads is in the list, and the list has nothing it doesn't read", () => {
  const read = readByServer();
  const missing = [...read].filter((n) => !listed.has(n) && !PROVIDED_BY_AZURE.includes(n));
  assert.deepEqual(missing, [], `add these to api/setup/registry.js: ${missing.join(", ")}`);
  const stale = [...listed].filter((n) => !read.has(n));
  assert.deepEqual(stale, [], `the server no longer reads: ${stale.join(", ")}`);
  assert.equal(listed.size, GROUPS.reduce((a, g) => a + g.settings.length, 0), "a setting is listed twice");
});

test("the guide is up to date and every link goes to real instructions", () => {
  assert.equal(fs.readFileSync(FILE, "utf8"), guide(), "run: node api/setup/make-guide.js");
  assert.equal(fs.readFileSync(DEMO_FILE, "utf8"), demo(), "run: node api/setup/make-guide.js");
  const setup = fs.readFileSync(path.join(DOCS, "connections-setup.md"), "utf8");
  const headings = new Set([...setup.matchAll(/^## (.+)$/gm)].map((m) => anchor(m[1].trim())));
  for (const g of GROUPS) {
    assert.ok(headings.has(anchor(g.heading)), `no "## ${g.heading}" in connections-setup.md`);
    if (g.guide) assert.ok(fs.existsSync(path.join(DOCS, g.guide)), `docs/${g.guide} is missing`);
  }
  assert.ok(setup.includes("azure-settings.md"), "connections-setup.md should link to the settings guide");
});

test("values are checked without being shown", () => {
  const s = (check) => ({ name: "X", check });
  assert.equal(problemWith(s("guid"), "69bd0549-2696-4a31-b1ed-66ac01abacf1"), "");
  assert.match(problemWith(s("guid"), "my-tenant"), /ID like/);
  assert.match(problemWith(s("random"), "short"), /Too short.*\(5 characters\)/);
  assert.equal(problemWith(s("random"), "x".repeat(48)), "");
  assert.match(problemWith(s("https"), "http://example.com"), /https/);
  assert.match(problemWith(s("email"), "portal"), /email/);
  assert.match(problemWith(s({ oneOf: ["sandbox", "production"] }), "live"), /"sandbox" or "production"/);
  assert.equal(problemWith(s({ oneOf: ["sandbox", "production"] }), "Production"), "");
  assert.match(problemWith(s("json"), "{bad"), /JSON/);
  assert.match(problemWith(s(), "key "), /spaces/);
});

test("each connection is ready, partly set up, needing a check, not set up, or for later", () => {
  const guid = "69bd0549-2696-4a31-b1ed-66ac01abacf1";
  const env = {
    PORTAL_GRAPH_TENANT_ID: guid, PORTAL_GRAPH_CLIENT_ID: guid, PORTAL_GRAPH_CLIENT_SECRET: "s", PORTAL_MAIL_FROM: "portal@example.com",
    CH_API_KEY: "k", XERO_CLIENT_ID: "x", APPROVAL_SEAL_KEY: "too-short", DIGEST_KEY: "d".repeat(48),
  };
  const by = Object.fromEntries(review(env).map((g) => [g.key, g]));
  assert.equal(by.server.state, "ready");
  assert.equal(by.ch.state, "ready");
  assert.equal(by.xero.state, "partial");
  assert.deepEqual(by.xero.settings.filter((s) => s.need === "required" && !s.set).map((s) => s.name), ["XERO_CLIENT_SECRET"]);
  assert.equal(by.approvals.state, "check");
  assert.equal(by.digest.state, "ready");
  assert.equal(by.openai.state, "off");
  assert.equal(by.filing.state, "later");
  assert.deepEqual(by.portal.waitingFor, []);
  const noServer = Object.fromEntries(review({ DIGEST_KEY: "d".repeat(48) }).map((g) => [g.key, g]));
  assert.deepEqual(noServer.digest.waitingFor, ["server"]);
});

test("the check needs the sign-in and never sends a value back", async () => {
  const NOW = Date.UTC(2026, 11, 7);
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const tok = [enc({}), enc({ tid: "69bd0549-2696-4a31-b1ed-66ac01abacf1", appid: "4ad0ec52-92a4-46d3-b1b0-7d3b0a4654a0", aud: "00000003-0000-0000-c000-000000000000", exp: NOW / 1000 + 3600 }), "sig"].join(".");
  const fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const env = {};
  for (const n of listed) env[n] = `VALUE-OF-${n}-secret`;
  const h = createHandler({ fetch, env, now: () => NOW });
  const run = async (headers) => { const c = {}; await h(c, { headers }); return c.res; };
  assert.equal((await run({})).status, 401);
  const res = await run({ "x-pp-token": tok });
  assert.equal(res.status, 200);
  assert.ok(!res.body.includes("VALUE-OF-"), "a value leaked into the answer");
  const body = JSON.parse(res.body);
  assert.equal(body.groups.length, GROUPS.length);
  assert.ok(body.groups.every((g) => g.settings.every((s) => s.set === true)));
});
