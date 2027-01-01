// Reports published online in the portal, and comments on them.
const test = require("node:test");
const assert = require("node:assert/strict");
const { setup } = require("./portalKit.js");
const { cleanHtml } = require("../portal/lib/reports.js");

const ANN = { sub: "s-ann", email: "ann@example.com", name: "Ann Example" }; // administrator
const BEN = { sub: "s-ben", email: "ben@example.com", name: "Ben Other" }; // standard
const RIA = { sub: "s-ria", email: "ria@example.com", name: "Ria Limited" }; // restricted
const OTTO = { sub: "s-otto", email: "otto@example.com", name: "Otto Bolt" }; // another business

const PAGE = '<!doctype html><html><body><h1>Management report</h1><p>Revenue £10,000</p><script>alert(1)</script><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">x</a></body></html>';
const SECTIONS = [{ id: "s1", title: "Revenue" }, { id: "s2", title: "Cash" }];

async function world() {
  const h = setup();
  const inv = (u, level, key = "c-acme") => h.staff("POST", "invite", { email: u.email, name: u.name, businesses: [{ clientKey: key, level }] });
  await inv(ANN, "administrator"); await inv(BEN, "standard"); await inv(RIA, "restricted"); await inv(OTTO, "standard", "c-bolt");
  for (const u of [ANN, BEN, RIA, OTTO]) await h.asUser(u);
  const as = (u, path, o = {}) => h.call("default", o.method || "GET", path, { headers: { "x-portal-token": h.token({ ...u, iat: h.state.now / 1000 - 60, exp: h.state.now / 1000 + 3600 }) }, body: o.body, query: o.query });
  const staffGet = (path, query = {}) => h.call("default", "GET", `admin/${path}`, { headers: { "x-staff": "Kevin" }, query });
  const publish = (o = {}) => h.staff("POST", "reports-publish", { clientKey: "c-acme", reportId: "r1", title: "November 2026 pack", period: "November 2026", html: PAGE, sections: SECTIONS, ...o });
  return { h, as, staffGet, publish };
}

test("publishing tells the business's people a report is ready, without what it says, and they can read it", async () => {
  const { h, as, publish } = await world();
  h.mailer.sent.length = 0;
  const r = (await publish()).body;
  assert.equal(r.told, 2, "administrator and standard, not restricted");
  assert.ok(!h.mailer.sent.some((m) => /10,000|November 2026 pack/.test(m.subject + m.text)));
  const list = (await as(ANN, "reports/c-acme")).body;
  assert.equal(list.reports.length, 1);
  const open = (await as(ANN, `reports/c-acme/${list.reports[0].id}`)).body;
  assert.match(open.html, /Revenue £10,000/);
  assert.doesNotMatch(open.html, /<script|onerror|javascript:/i, "no scripts reach the portal");
  assert.deepEqual(open.report.sections, SECTIONS);
});

test("only the business's administrators and standard users see it", async () => {
  const { as, publish } = await world();
  const id = (await publish()).body.report.id;
  assert.equal((await as(RIA, "reports/c-acme")).body.reports.length, 0);
  assert.equal((await as(RIA, `reports/c-acme/${id}`)).status, 404);
  assert.equal((await as(OTTO, `reports/c-acme/${id}`)).status, 404);
  assert.equal((await as(OTTO, "reports/c-bolt")).body.reports.length, 0);
});

test("comments: a client comments on a section, staff see it as waiting, reply, and the client sees the reply", async () => {
  const { h, as, staffGet, publish } = await world();
  const id = (await publish()).body.report.id;
  h.mailer.sent.length = 0;
  const c = await as(ANN, `reports/c-acme/${id}/comment`, { method: "POST", body: { sectionId: "s2", text: "Why did cash fall?" } });
  assert.equal(c.status, 200);
  assert.equal(c.body.comments[0].sectionId, "s2");
  assert.equal((await as(ANN, `reports/c-acme/${id}/comment`, { method: "POST", body: { sectionId: "nope", text: "x" } })).status, 400);
  assert.equal((await as(ANN, `reports/c-acme/${id}/comment`, { method: "POST", body: { text: "  " } })).status, 400);
  assert.ok(!h.mailer.sent.some((m) => /cash/i.test(m.text)), "the practice's email doesn't quote the comment");
  const waiting = (await staffGet("reports", { clientKey: "c-acme" })).body.reports[0];
  assert.equal(waiting.unread, true);
  const opened = (await staffGet("reports", { id })).body;
  assert.equal(opened.comments[0].text, "Why did cash fall?");
  assert.equal((await staffGet("reports", { clientKey: "c-acme" })).body.reports[0].unread, false);
  await h.staff("POST", "reports-reply", { id, sectionId: "s2", text: "A large VAT payment in the month." });
  const ben = (await as(BEN, "reports/c-acme")).body;
  assert.equal(ben.unread, 1);
  const seen = (await as(BEN, `reports/c-acme/${id}`)).body;
  assert.deepEqual(seen.comments.map((x) => x.from), ["client", "staff"]);
});

test("publishing again is a new version of the same report, keeping the comments; withdrawing takes it off the portal", async () => {
  const { h, as, publish } = await world();
  const id = (await publish()).body.report.id;
  await as(ANN, `reports/c-acme/${id}/comment`, { method: "POST", body: { text: "Looks good" } });
  const again = (await publish({ html: "<p>Revenue £12,000</p>" })).body.report;
  assert.equal(again.id, id); assert.equal(again.version, 2);
  const open = (await as(ANN, `reports/c-acme/${id}`)).body;
  assert.match(open.html, /12,000/); assert.equal(open.comments.length, 1);
  await h.staff("POST", "reports-withdraw", { id });
  assert.equal((await as(ANN, "reports/c-acme")).body.reports.length, 0);
  assert.equal((await as(ANN, `reports/c-acme/${id}`)).status, 404);
  assert.equal((await publish({ clientKey: "../etc" })).status, 400, "a client key can't become a path");
});

test("the page is cleaned of anything that could run", () => {
  assert.equal(cleanHtml('<p onclick="x()">a</p><SCRIPT src=x></SCRIPT><a href = "javascript:go()">b</a>'), '<p>a</p><a href="#">b</a>');
});

test("a person's report comments are in their data export, and erasing them leaves the comment as a former user's", async () => {
  const { h, as, staffGet, publish } = await world();
  const id = (await publish()).body.report.id;
  await as(ANN, `reports/c-acme/${id}/comment`, { method: "POST", body: { text: "A question" } });
  const uid = (await h.asUser(ANN)).body.user.id;
  const ex = (await staffGet("gdpr-export", { userId: uid })).body;
  assert.deepEqual(ex.reportComments.map((c) => c.text), ["A question"]);
  const er = await h.staff("POST", "gdpr-erase", { userId: uid, confirm: ANN.email });
  assert.equal(er.body.erased.reportComments, 1);
  assert.deepEqual((await staffGet("reports", { id })).body.comments.map((c) => c.name), ["Former user"]);
});
