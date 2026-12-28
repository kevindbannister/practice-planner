// Every Azure setting the server reads, grouped by the connection it belongs to. One list drives three things:
//  - the Azure settings check in the app (GET /api/setup), which says which are set, missing or look wrong;
//  - docs/azure-settings.md, the guide (written by `node api/setup/make-guide.js`);
//  - a test that fails if the server starts reading a setting that isn't listed here.
//
// need:
//   required     the connection doesn't work without it
//   recommended  works without it, but you should set it (the guide says why)
//   optional     only if you want what it does
//   live         only when you switch from the test service to the live one
//   domain       only if the app moves to your own web address
//   advanced     leave unset unless told otherwise
// check: how a value is tested (it is never shown or sent anywhere): guid, email, https, random (a long random string),
//   number, json, or { oneOf: [...] }.

const GROUPS = [
  {
    key: "server", heading: "2. The server app and the practice mailbox", title: "Server app and practice mailbox",
    what: "Lets the server read and write the Practice Planner site and send email from the practice mailbox, with nobody signed in.",
    usedBy: "Client portal, morning email, sealed approvals, payroll filing on a timer and Scan filing.",
    settings: [
      { name: "PORTAL_GRAPH_TENANT_ID", need: "required", check: "guid", about: "The Directory (tenant) ID of the server app registration." },
      { name: "PORTAL_GRAPH_CLIENT_ID", need: "required", check: "guid", about: "The Application (client) ID of the server app registration." },
      { name: "PORTAL_GRAPH_CLIENT_SECRET", need: "required", secret: true, about: "The client secret's value. It expires (24 months at most): diary the date." },
      { name: "PORTAL_MAIL_FROM", need: "required", check: "email", about: "The shared mailbox the app sends from, e.g. portal@yourpractice.co.uk." },
    ],
  },
  {
    key: "ch", heading: "3. Companies House (company data)", title: "Companies House (company data)",
    what: "Company details, officers, filing history and deadlines.",
    settings: [{ name: "CH_API_KEY", need: "required", secret: true, about: "A REST key from the Companies House developer hub." }],
  },
  {
    key: "portal", heading: "4. Client portal", title: "Client portal", needs: ["server"], guide: "client-portal.md",
    what: "Clients' documents, signing, requests and messages.",
    settings: [
      { name: "PORTAL_IDP_ISSUER", need: "required", check: "https", about: "The issuer address of the clients' sign-in tenant (Entra External ID)." },
      { name: "PORTAL_IDP_JWKS_URL", need: "required", check: "https", about: "Where the clients' sign-in tenant publishes its signing keys." },
      { name: "PORTAL_IDP_CLIENT_ID", need: "required", check: "guid", about: "The portal's app registration in the clients' sign-in tenant." },
      { name: "PORTAL_AUDIT_KEY", need: "required", check: "random", secret: true, never: true, about: "Seals the portal's audit trail and signed documents." },
      { name: "PORTAL_ID_KEY", need: "recommended", check: "random", secret: true, never: true, about: "Encrypts identity documents. Without it they use the audit key." },
      { name: "PORTAL_URL", need: "recommended", check: "https", about: "The portal's address, for links in emails. Otherwise the site's address is used." },
      { name: "PORTAL_SWEEP_KEY", need: "recommended", check: "random", secret: true, github: true, about: "Lets the timed job send reminders and tidy up." },
      { name: "PORTAL_PRACTICE_NAME", need: "optional", about: "The practice name clients see." },
      { name: "PORTAL_NOTIFY_EMAIL", need: "optional", check: "email", about: "Who is emailed when a client uploads, signs or messages." },
      { name: "PORTAL_ADMINS_MANAGE_ACCESS", need: "optional", check: { oneOf: ["1", "true", "yes"] }, about: "1 lets a client's own admins invite and remove their colleagues." },
      { name: "PORTAL_ID_VERIFIERS", need: "optional", about: "Who may approve identity documents (comma-separated sign-in names)." },
      { name: "PORTAL_MAX_UPLOAD_MB", need: "optional", check: "number", about: "The largest file a client can upload, in MB." },
      { name: "VIRUSTOTAL_API_KEY", need: "optional", secret: true, about: "Checks clients' uploads for viruses with VirusTotal." },
      { name: "PORTAL_IDP_AUTHORITY", need: "advanced", check: "https", about: "Worked out from the issuer; set only if sign-in says otherwise." },
      { name: "PORTAL_PRACTICE_ID", need: "advanced", about: "Leave unset (default)." },
    ],
  },
  {
    key: "xero", heading: "5. Xero", title: "Xero",
    what: "Clients' Xero data and your own practice's invoices (read-only).",
    settings: [
      { name: "XERO_CLIENT_ID", need: "required", about: "The client id of your Xero app." },
      { name: "XERO_CLIENT_SECRET", need: "required", secret: true, about: "The secret of your Xero app." },
      { name: "XERO_TOKEN_KEY", need: "recommended", check: "random", secret: true, never: true, about: "Locks the saved Xero connection. Without it the client secret is used, so a new secret would mean reconnecting." },
      { name: "XERO_REDIRECT_URI", need: "domain", check: "https", about: "Only with your own domain: https://<domain>/api/xero/callback." },
    ],
  },
  {
    key: "hmrc", heading: "6. HMRC agent authorisation (VAT)", title: "HMRC agent authorisation (VAT)",
    what: "Send clients HMRC's authorisation request for MTD VAT and follow it.",
    settings: [
      { name: "HMRC_CLIENT_ID", need: "required", about: "The client ID of your HMRC developer hub application." },
      { name: "HMRC_CLIENT_SECRET", need: "required", secret: true, about: "Its client secret." },
      { name: "HMRC_TOKEN_STORE", need: "required", check: { oneOf: ["sealed"] }, about: "Must be sealed: the HMRC sign-in is kept sealed in your browser. Without it, connecting to HMRC doesn't stick." },
      { name: "HMRC_ENV", need: "recommended", check: { oneOf: ["sandbox", "production"] }, about: "sandbox while testing, production once HMRC approves you. Unset means sandbox." },
      { name: "HMRC_STATE_KEY", need: "recommended", check: "random", secret: true, about: "Protects the sign-in round trip and the sealed sign-in. Otherwise the client secret is used." },
      { name: "HMRC_REDIRECT_URI", need: "domain", check: "https", about: "Only with your own domain." },
    ],
  },
  {
    key: "rti", heading: "7. HMRC payroll filing (RTI)", title: "HMRC payroll filing (RTI)", needs: ["server"],
    what: "File FPS and EPS from Payroll, and on payday by timer.",
    settings: [
      { name: "RTI_VENDOR_ID", need: "required", about: "The vendor ID HMRC's Software Developer Support Team gives you." },
      { name: "RTI_SENDER_ID", need: "required", about: "The test user ID, then your agent Government Gateway user ID when live." },
      { name: "RTI_PASSWORD", need: "required", secret: true, about: "The matching password." },
      { name: "RTI_SWEEP_KEY", need: "recommended", check: "random", secret: true, github: true, about: "Lets the payday timer file." },
      { name: "RTI_LIVE", need: "live", check: { oneOf: ["1"] }, about: "1 to file with HMRC's live service. Unset uses the test service." },
    ],
  },
  {
    key: "cosec", heading: "8. Companies House filing (Co Sec)", title: "Companies House filing (Co Sec)", guide: "co-sec-filing.md",
    what: "File changes (AD01 first) with Companies House from Co Sec. Needs Companies House's approval first.",
    settings: [
      { name: "CH_PRESENTER_ID", need: "required", about: "Your Companies House presenter ID." },
      { name: "CH_PRESENTER_AUTH", need: "required", secret: true, about: "Your presenter authentication code." },
      { name: "CH_PRESENTER_EMAIL", need: "optional", check: "email", about: "Where Companies House sends filing replies." },
      { name: "CH_GATEWAY_LIVE", need: "live", check: { oneOf: ["1"] }, about: "1 to file for real." },
      { name: "CH_LIVE_FORMS", need: "live", about: "The forms allowed to file live, e.g. AD01." },
      { name: "CH_GATEWAY_URL", need: "advanced", check: "https", about: "Leave unset (the test gateway until CH_GATEWAY_LIVE is 1)." },
    ],
  },
  {
    key: "xama", heading: "9. Xama (AML)", title: "Xama (AML)",
    what: "AML check results and ID verification.",
    settings: [
      { name: "XAMA_CLIENT_ID", need: "required", about: "The Application ID from Xama's Open API settings." },
      { name: "XAMA_CLIENT_SECRET", need: "required", secret: true, about: "The Application Secret." },
      { name: "XAMA_READONLY", need: "optional", check: { oneOf: ["1", "true", "yes"] }, about: "1 stops the app starting checks or sending ID requests." },
      { name: "XAMA_API_BASE", need: "advanced", check: "https", about: "Only if Xama gives you a different address." },
      { name: "XAMA_TOKEN_URL", need: "advanced", check: "https", about: "Only if Xama gives you a different address." },
      { name: "XAMA_AUDIENCE", need: "advanced", about: "Only if Xama tells you to." },
      { name: "XAMA_SCOPE", need: "advanced", about: "Only if Xama tells you to." },
      { name: "XAMA_AUTH_STYLE", need: "advanced", check: { oneOf: ["json", "body", "basic"] }, about: "Only if Xama tells you to." },
    ],
  },
  {
    key: "adfin", heading: "10. Adfin (recurring invoices and direct debit)", title: "Adfin (recurring invoices and direct debit)",
    what: "Recurring invoices and direct debit mandates.",
    settings: [
      { name: "ADFIN_CLIENT_ID", need: "required", about: "The OAuth client ID Adfin gives you." },
      { name: "ADFIN_CLIENT_SECRET", need: "required", secret: true, about: "Its secret." },
      { name: "ADFIN_TOKEN_KEY", need: "recommended", check: "random", secret: true, never: true, about: "Locks the saved Adfin connection. Otherwise the client secret is used." },
      { name: "ADFIN_ENV", need: "live", check: { oneOf: ["staging", "production"] }, about: "production when live. Unset means staging." },
      { name: "ADFIN_REDIRECT_URI", need: "domain", check: "https", about: "Only with your own domain." },
    ],
  },
  {
    key: "openai", heading: "11. OpenAI (drafting letters and emails)", title: "OpenAI (drafting, assistant and voice)",
    what: "Drafting letters and emails, the assistant, voice dictation, and reading letters in Scan filing if you choose OpenAI.",
    settings: [
      { name: "OPENAI_API_KEY", need: "required", secret: true, about: "An API key from platform.openai.com. Set a monthly limit there." },
      { name: "OPENAI_MODEL", need: "optional", about: "A model to use. Otherwise the app picks one." },
      { name: "OPENAI_TRANSCRIBE_MODEL", need: "optional", about: "The voice transcription model. Otherwise gpt-4o-mini-transcribe." },
      { name: "TAX_AI_IMPORT", need: "optional", check: { oneOf: ["on"] }, about: "on lets AI read uploaded tax returns into the planner." },
    ],
  },
  {
    key: "digest", heading: "12. Morning email", title: "Morning email", needs: ["server"],
    what: "Each person's work for the day, by email at 9am UK time.",
    settings: [
      { name: "DIGEST_KEY", need: "required", check: "random", secret: true, github: true, about: "Lets the morning timer send." },
      { name: "PLANNER_URL", need: "optional", check: "https", about: "Where the email's link goes. Otherwise your site." },
    ],
  },
  {
    key: "approvals", heading: "13. Sealed approvals", title: "Sealed approvals", needs: ["server"],
    what: "AML and Co Sec approvals sealed by the server, so a later edit shows.",
    settings: [{ name: "APPROVAL_SEAL_KEY", need: "required", check: "random", secret: true, never: true, about: "Seals approvals. Changing it makes every earlier approval show as changed." }],
  },
  {
    key: "devhub", heading: "15. Development Hub", title: "Development Hub", guide: "development-hub.md",
    what: "GitHub issues and recent changes inside the app.",
    settings: [
      { name: "GITHUB_TOKEN", need: "required", secret: true, about: "A fine-grained GitHub token for the practice-planner repository. It expires: diary it." },
      { name: "DEVHUB_ADMINS", need: "recommended", about: "Who may use it (comma-separated sign-in names). Unset means everyone in your Microsoft 365." },
      { name: "GITHUB_REPO", need: "advanced", about: "Leave unset (kevindbannister/practice-planner)." },
    ],
  },
  {
    key: "mcp", heading: "16. Bots (MCP)", title: "Bots (MCP)",
    what: "Lets your own AI bots read and change planner data.",
    settings: [
      { name: "MCP_GRAPH_TENANT_ID", need: "required", check: "guid", about: "The Directory (tenant) ID of the separate MCP app registration." },
      { name: "MCP_GRAPH_CLIENT_ID", need: "required", check: "guid", about: "Its Application (client) ID." },
      { name: "MCP_GRAPH_CLIENT_SECRET", need: "required", secret: true, about: "Its client secret. It expires: diary it." },
      { name: "MCP_KEYS", need: "required", check: "json", secret: true, about: "Every bot's key entry, as made by api/mcp/make-key.js." },
      { name: "MCP_PRACTICE_ID", need: "advanced", about: "Leave unset (default)." },
    ],
  },
  {
    key: "address", heading: "17. Address finder (postcode lookup)", title: "Address finder (postcode lookup)",
    what: "Pick a client's address from their postcode.",
    settings: [{ name: "IDEAL_POSTCODES_KEY", need: "required", secret: true, about: "Your Ideal Postcodes API key (pay-as-you-go)." }],
  },
  {
    key: "filing", heading: "Not available yet: HMRC returns", title: "HMRC returns (not available yet)", later: true, guide: "hmrc-filing.md",
    what: "Sending SA100, SA800 and CT600 returns. Not switched on yet: nothing to set up.",
    settings: [
      { name: "FILING_SECRETS", need: "advanced", check: { oneOf: ["settings", "keyvault"] }, about: "For later." },
      { name: "FILING_KV_VAULT", need: "advanced", check: "https", about: "For later." },
      { name: "FILING_KV_TENANT_ID", need: "advanced", check: "guid", about: "For later." },
      { name: "FILING_KV_CLIENT_ID", need: "advanced", check: "guid", about: "For later." },
      { name: "FILING_KV_CLIENT_SECRET", need: "advanced", secret: true, about: "For later." },
      { name: "FILING_LIVE_ENABLED", need: "advanced", check: { oneOf: ["1"] }, about: "For later." },
      { name: "FILING_LIVE_APPROVED_BY", need: "advanced", about: "For later." },
    ],
  },
];

/** Settings Azure sets itself (managed identity); never ask for these. */
const PROVIDED_BY_AZURE = ["IDENTITY_ENDPOINT", "IDENTITY_HEADER"];

/** GitHub secrets the timed jobs need. The server can't see these, so the guide lists them to check by hand. */
const GITHUB_SECRETS = [
  { name: "PORTAL_BASE_URL", group: "server", about: "Your site's address. Every timed job uses it." },
  { name: "PORTAL_SWEEP_KEY", group: "portal", about: "The same string as the Azure setting." },
  { name: "RTI_SWEEP_KEY", group: "rti", about: "The same string as the Azure setting." },
  { name: "DIGEST_KEY", group: "digest", about: "The same string as the Azure setting." },
];

const NEED_LABEL = {
  required: "Required", recommended: "Recommended", optional: "Optional", live: "When going live", domain: "Only with your own domain", advanced: "Leave unset",
};

/** GitHub's anchor for a heading: "3. Companies House (company data)" -> "3-companies-house-company-data". */
const anchor = (heading) => heading.toLowerCase().replace(/[^a-z0-9 -]/g, "").trim().replace(/ /g, "-");

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What's wrong with a value, or "" if it's fine. Says nothing about the value itself. */
function problemWith(setting, raw) {
  const v = String(raw || "").trim();
  if (!v) return "";
  if (raw !== v) return "Has spaces or a line break at the start or end. Remove them.";
  const c = setting.check;
  if (!c) return "";
  if (typeof c === "object" && c.oneOf) return c.oneOf.includes(v.toLowerCase()) ? "" : `Should be ${c.oneOf.map((x) => `"${x}"`).join(" or ")}.`;
  switch (c) {
    case "guid": return GUID.test(v) ? "" : "Should be an ID like 12345678-abcd-1234-abcd-123456789abc.";
    case "email": return EMAIL.test(v) ? "" : "Should be an email address.";
    case "https": return /^https:\/\/[^\s/]+\.[^\s]+$/.test(v) ? "" : "Should be a web address starting https://.";
    case "random": return v.length >= 32 ? "" : `Too short to be safe (${v.length} characters). Use a random string of 48 or more.`;
    case "number": return /^\d+(\.\d+)?$/.test(v) && Number(v) > 0 ? "" : "Should be a number.";
    case "json": try { JSON.parse(v); return ""; } catch { return "Isn't valid JSON. Paste the line make-key.js printed."; }
    default: return "";
  }
}

const isSet = (env, name) => !!String(env[name] || "").trim();

/**
 * Every connection's state from the settings that are there: ready, partly set up (some required ones missing), not set up,
 * or later (not available yet). Names and states only: values never leave the server.
 */
function review(env) {
  const groups = GROUPS.map((g) => {
    const settings = g.settings.map((s) => ({
      name: s.name, need: s.need, about: s.about, set: isSet(env, s.name), problem: isSet(env, s.name) ? problemWith(s, env[s.name]) : "",
      ...(s.never ? { never: true } : {}), ...(s.github ? { github: true } : {}),
    }));
    const req = settings.filter((s) => s.need === "required");
    const have = req.filter((s) => s.set).length;
    const anyProblem = settings.some((s) => s.problem);
    let state = g.later ? "later" : have === req.length ? "ready" : have > 0 || settings.some((s) => s.set && s.need !== "advanced") ? "partial" : "off";
    if (state === "ready" && anyProblem) state = "check";
    return { key: g.key, title: g.title, what: g.what, ...(g.usedBy ? { usedBy: g.usedBy } : {}), needs: g.needs || [], doc: g.heading, anchor: anchor(g.heading), ...(g.guide ? { guide: g.guide } : {}), state, settings };
  });
  // a connection that needs the server app can't work until that's ready too
  const ready = new Set(groups.filter((g) => g.state === "ready" || g.state === "check").map((g) => g.key));
  for (const g of groups) g.waitingFor = g.needs.filter((n) => !ready.has(n));
  return groups;
}

module.exports = { GROUPS, PROVIDED_BY_AZURE, GITHUB_SECRETS, NEED_LABEL, anchor, problemWith, review };
