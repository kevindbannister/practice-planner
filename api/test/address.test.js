// Tests for the address finder, with Microsoft Graph and Ideal Postcodes faked.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHandler, normalise, townCase } = require("../address/index.js");

const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const TENANT = "69bd0549-2696-4a31-b1ed-66ac01abacf1";
const CLIENT = "4ad0ec52-92a4-46d3-b1b0-7d3b0a4654a0";
const token = () => {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return [enc({ alg: "RS256" }), enc({ tid: TENANT, appid: CLIENT, aud: "00000003-0000-0000-c000-000000000000", exp: NOW / 1000 + 3600 }), "sig"].join(".");
};
const RESULT = [
  { udprn: 1, line_1: "Flat 1", line_2: "10 High Street", line_3: "", post_town: "STOKE-ON-TRENT", postcode: "ST1 1AA" },
  { udprn: 2, line_1: "Acme Ltd", line_2: "12 High Street", line_3: "", post_town: "STOKE-ON-TRENT", postcode: "ST1 1AA" },
];
function fakeFetch(up = { status: 200, body: { result: RESULT, code: 2000 } }) {
  const calls = [];
  const fn = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith("https://graph.microsoft.com/")) return { ok: true, status: 200, json: async () => ({ id: "me" }) };
    return { ok: up.status === 200, status: up.status, json: async () => up.body };
  };
  fn.calls = calls;
  return fn;
}
async function call({ postcode = "st11aa", env = { IDEAL_POSTCODES_KEY: "k-secret" }, fetch = fakeFetch(), tok = token(), handler } = {}) {
  const h = handler || createHandler({ fetch, env, now: () => NOW });
  const context = { bindingData: { postcode } };
  await h(context, { headers: tok ? { "x-pp-token": tok } : {}, params: { postcode } });
  return { status: context.res.status, body: JSON.parse(context.res.body), fetch };
}

test("postcodes are tidied, and town names written the way people write them", () => {
  assert.equal(normalise("sw1a1aa"), "SW1A 1AA");
  assert.equal(normalise(" M1 1ae "), "M1 1AE");
  assert.equal(normalise("not a postcode"), "");
  assert.equal(townCase("STOKE-ON-TRENT"), "Stoke-on-Trent");
  assert.equal(townCase("NEWCASTLE UPON TYNE"), "Newcastle upon Tyne");
  assert.equal(townCase("BISHOP'S STORTFORD"), "Bishop's Stortford");
});

test("a postcode lists its addresses as one line each", async () => {
  const r = await call();
  assert.equal(r.status, 200);
  assert.equal(r.body.postcode, "ST1 1AA");
  assert.deepEqual(r.body.addresses.map((a) => a.address), ["Flat 1, 10 High Street, Stoke-on-Trent, ST1 1AA", "Acme Ltd, 12 High Street, Stoke-on-Trent, ST1 1AA"]);
  const up = r.fetch.calls.find((u) => u.includes("ideal-postcodes"));
  assert.match(up, /\/postcodes\/ST11AA\?api_key=k-secret$/);
  assert.ok(!JSON.stringify(r.body).includes("k-secret"), "the key never goes back to the browser");
});

test("the same postcode again is answered without another paid lookup", async () => {
  const fetch = fakeFetch();
  const handler = createHandler({ fetch, env: { IDEAL_POSTCODES_KEY: "k" }, now: () => NOW });
  await call({ handler });
  await call({ handler, postcode: "ST1 1AA" });
  assert.equal(fetch.calls.filter((u) => u.includes("ideal-postcodes")).length, 1);
});

test("needs the sign-in, a real postcode and a key", async () => {
  assert.equal((await call({ tok: "" })).status, 401);
  const bad = await call({ postcode: "hello" });
  assert.equal(bad.status, 400);
  const none = await call({ env: {} });
  assert.equal(none.status, 503);
  assert.equal(none.body.error, "not-configured");
  assert.equal(none.body.postcode, "ST1 1AA");
  assert.deepEqual((await call({ postcode: "status", env: {} })).body, { configured: false });
  assert.deepEqual((await call({ postcode: "status" })).body, { configured: true });
});

test("the service's problems are explained", async () => {
  assert.equal((await call({ fetch: fakeFetch({ status: 404, body: { code: 4040 } }) })).body.error, "not-found");
  assert.equal((await call({ fetch: fakeFetch({ status: 402, body: { code: 4020 } }) })).body.error, "used-up");
  assert.equal((await call({ fetch: fakeFetch({ status: 401, body: {} }) })).body.error, "key-rejected");
  const down = await call({ fetch: Object.assign(async (u) => { if (String(u).startsWith("https://graph")) return { ok: true, status: 200, json: async () => ({}) }; throw new Error("down"); }, {}) });
  assert.equal(down.body.error, "unreachable");
});
