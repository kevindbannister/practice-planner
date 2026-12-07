// Address finder for Xproflow: a UK postcode in, the addresses at it out (GET /api/address/<postcode>).
//
// The list of addresses comes from Royal Mail's Postcode Address File through Ideal Postcodes, which charges per
// lookup. Its key lives in the Azure setting IDEAL_POSTCODES_KEY and never reaches the browser. Only Kevin's Microsoft
// sign-in for this app can use it (see ../shared/signin.js). Answers are remembered for a day per postcode so looking
// the same one up again costs nothing. Postcodes and addresses are not logged.
//
//   GET /api/address/status    -> { configured }
//   GET /api/address/SW1A1AA   -> { postcode: "SW1A 1AA", addresses: [{ id, lines: [...], town, postcode, address }] }

const { createSignIn, reply } = require("../shared/signin.js");

const API = "https://api.ideal-postcodes.co.uk/v1/postcodes/";
const KEEP_MS = 24 * 60 * 60 * 1000;
const POSTCODE = /^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})$/;

/** "sw1a1aa" or "SW1A 1AA" -> "SW1A 1AA", or "" if it isn't shaped like a UK postcode. */
function normalise(raw) {
  const s = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = POSTCODE.exec(s);
  return m ? `${m[1]} ${m[2]}` : "";
}

// Royal Mail writes post towns in capitals ("LONDON"); people write "London", "Stoke-on-Trent", "Bishop's Stortford".
const SMALL = new Set(["on", "upon", "in", "under", "by", "le", "la", "en", "the", "of", "and", "de"]);
function townCase(t) {
  return String(t || "").toLowerCase().replace(/[a-z]+/g, (w, i, all) => {
    const prev = all[i - 1];
    if (prev === "'") return w; // Bishop's
    return i > 0 && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1);
  });
}

function toAddress(r, i) {
  const lines = [r.line_1, r.line_2, r.line_3].map((x) => String(x || "").trim()).filter(Boolean);
  const town = townCase(r.post_town);
  const postcode = normalise(r.postcode) || String(r.postcode || "");
  return { id: String(r.udprn || r.umprn || i), lines, town, postcode, address: [...lines, town, postcode].filter(Boolean).join(", ") };
}

function createHandler({ fetch = globalThis.fetch, env = process.env, now = () => Date.now() } = {}) {
  const signedIn = createSignIn({ fetch, now });
  const kept = new Map(); // postcode -> { until, body }

  return async function handler(context, req) {
    const asked = String((context.bindingData && context.bindingData.postcode) || (req.params && req.params.postcode) || "");
    const key = (env.IDEAL_POSTCODES_KEY || "").trim();

    let ok = false;
    try { ok = await signedIn(req); } catch { ok = false; }
    if (!ok) {
      context.res = reply(401, { error: "unauthorised", message: "Sign in to Xproflow again." });
      return;
    }
    if (asked.toLowerCase() === "status") {
      context.res = reply(200, { configured: !!key });
      return;
    }
    const postcode = normalise(asked);
    if (!postcode) {
      context.res = reply(400, { error: "bad-postcode", message: "That doesn't look like a UK postcode." });
      return;
    }
    if (!key) {
      context.res = reply(503, { error: "not-configured", postcode, message: "Address lookup isn't set up yet, so type the address in." });
      return;
    }

    const hit = kept.get(postcode);
    if (hit && hit.until > now()) {
      context.res = reply(200, hit.body);
      return;
    }

    let res;
    try {
      res = await fetch(`${API}${encodeURIComponent(postcode.replace(" ", ""))}?api_key=${encodeURIComponent(key)}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      context.res = reply(502, { error: "unreachable", message: "The address service didn't answer. Try again, or type the address in." });
      return;
    }
    let body = null;
    try { body = await res.json(); } catch { body = null; }

    if (res.status === 200 && body && Array.isArray(body.result)) {
      const out = { postcode, addresses: body.result.slice(0, 200).map(toAddress) };
      if (kept.size > 500) kept.clear();
      kept.set(postcode, { until: now() + KEEP_MS, body: out });
      context.res = reply(200, out);
    } else if (res.status === 404) {
      context.res = reply(404, { error: "not-found", postcode, message: `No addresses found for ${postcode}. Check the postcode, or type the address in.` });
    } else if (res.status === 402) {
      context.res = reply(502, { error: "used-up", message: "The address service's lookups have run out. Top up the Ideal Postcodes account, or type the address in." });
    } else if (res.status === 401 || res.status === 403) {
      context.res = reply(502, { error: "key-rejected", message: "The address service didn't accept the key in Azure." });
    } else if (res.status === 429) {
      context.res = reply(429, { error: "rate-limited", message: "Too many lookups at once. Try again in a minute." });
    } else {
      context.res = reply(502, { error: "upstream", message: "The address service had a problem. Try again, or type the address in." });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
module.exports.normalise = normalise;
module.exports.townCase = townCase;
