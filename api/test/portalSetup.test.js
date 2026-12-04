// Getting the portal ready: the address used in email links, the status screen and the connection checks.
const test = require("node:test");
const assert = require("node:assert/strict");
const { setup } = require("./portalKit.js");

const asStaff = (h, method, path, body, headers = {}) => h.call("default", method, `admin/${path}`, { body, headers: { "x-staff": "Kevin", "x-staff-email": "kevin@practice.test", ...headers } });
const invite = (h, email) => asStaff(h, "POST", "invite", { email, name: "Ann Example", businesses: [{ clientKey: "c-acme", level: "administrator" }] });

test("without PORTAL_URL or a known address, an invitation is saved but not sent, and staff are told why", async () => {
  const h = setup({ env: { PORTAL_URL: "" } });
  const r = await invite(h, "ann@example.com");
  assert.equal(r.status, 200);
  assert.equal(r.body.emailed, false);
  assert.match(r.body.emailError, /PORTAL_URL/);
  assert.equal(h.mailer.sent.length, 0);
  assert.equal(r.body.user.status, "invited");
});

test("without PORTAL_URL, the site's own address (seen on a staff request) goes in the email", async () => {
  const h = setup({ env: { PORTAL_URL: "" } });
  const s = await asStaff(h, "GET", "status", undefined, { "x-ms-original-url": "https://site.example/api/portal/admin/status" });
  assert.equal(s.body.portalUrl, "https://site.example/portal");
  assert.equal(s.body.portalUrlFrom, "site");
  const r = await invite(h, "ann@example.com");
  assert.equal(r.body.emailed, true);
  assert.match(h.mailer.sent[0].text, /https:\/\/site\.example\/portal/);
});

test("a client's request can't change where email links point", async () => {
  const h = setup({ env: { PORTAL_URL: "" } });
  await h.call("default", "GET", "config", { headers: { "x-ms-original-url": "https://evil.example/api/portal/config" } });
  await h.asUser({}, "me", "default", {});
  await h.call("default", "GET", "me", { headers: { "x-portal-token": h.token({}), "x-ms-original-url": "https://evil.example/x" } });
  const r = await invite(h, "bob@example.com");
  assert.equal(r.body.emailed, false);
  assert.equal(h.mailer.sent.length, 0);
});

test("an address that isn't https is ignored", async () => {
  const h = setup({ env: { PORTAL_URL: "" } });
  const s = await asStaff(h, "GET", "status", undefined, { "x-ms-original-url": "http://site.example/api/portal/admin/status" });
  assert.equal(s.body.portalUrl, "");
});

test("PORTAL_URL wins over the site's address, and status says where it came from", async () => {
  const h = setup();
  const s = await asStaff(h, "GET", "status", undefined, { "x-ms-original-url": "https://other.example/api/portal/admin/status" });
  assert.equal(s.body.portalUrl, "https://pp.example/portal");
  assert.equal(s.body.portalUrlFrom, "setting");
});

test("status lists the recommended settings that aren't set", async () => {
  const h = setup();
  const s = await asStaff(h, "GET", "status");
  for (const k of ["PORTAL_ID_KEY", "PORTAL_SWEEP_KEY", "VIRUSTOTAL_API_KEY"]) assert.ok(s.body.optional.includes(k), k);
});

test("connection checks: each part is tried and reported, without sending email", async () => {
  const h = setup({ env: { PORTAL_SWEEP_KEY: "k" } });
  const r = await asStaff(h, "POST", "check");
  assert.equal(r.status, 200);
  const by = Object.fromEntries(r.body.checks.map((c) => [c.key, c]));
  assert.equal(by.clients.ok, true);
  assert.equal(by.write.ok, true);
  assert.equal(by.url.ok, true);
  assert.equal(by.sweep.ok, true);
  assert.equal(by.idkey.ok, false);
  assert.equal(by.idkey.warn, true);
  assert.ok("idp" in by && "mail" in by);
  assert.equal(h.mailer.sent.length, 0);
  // The test record is removed again.
  assert.equal((await h.raw.list("default", "settings")).filter((x) => x.kind === "connection-check").length, 0);
});

test("connection checks need a staff sign-in", async () => {
  const h = setup();
  const r = await h.call("default", "POST", "admin/check", {});
  assert.equal(r.status, 401);
});

test("a test email goes to the signed-in staff member, and a failure is reported, not thrown", async () => {
  const h = setup();
  const r = await asStaff(h, "POST", "test-email", {});
  assert.equal(r.body.ok, true);
  assert.equal(r.body.to, "kevin@practice.test");
  assert.equal(h.mailer.sent.at(-1).to, "kevin@practice.test");
  h.mailer.send = async () => { throw new Error("The mailbox refused the message (403)"); };
  const bad = await asStaff(h, "POST", "test-email", {});
  assert.equal(bad.status, 200);
  assert.equal(bad.body.ok, false);
  assert.match(bad.body.error, /403/);
});
