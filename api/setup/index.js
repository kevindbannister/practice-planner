// The Azure settings check: which of the settings the server reads are set, missing or look wrong (GET /api/setup).
// It reports names and states only. Values, even partly, never leave the server. Only Kevin's Microsoft sign-in for
// this app can ask (see ../shared/signin.js). The list of settings is in registry.js.

const { createSignIn, reply } = require("../shared/signin.js");
const { review, GITHUB_SECRETS } = require("./registry.js");

function createHandler({ fetch = globalThis.fetch, env = process.env, now = () => Date.now() } = {}) {
  const signedIn = createSignIn({ fetch, now });
  return async function handler(context, req) {
    let ok = false;
    try { ok = await signedIn(req); } catch { ok = false; }
    if (!ok) {
      context.res = reply(401, { error: "unauthorised", message: "Sign in to Xproflow again." });
      return;
    }
    context.res = reply(200, { checkedAt: new Date(now()).toISOString(), groups: review(env), githubSecrets: GITHUB_SECRETS });
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
