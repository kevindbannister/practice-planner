// Writes docs/azure-settings.md from registry.js, so the guide always lists exactly the settings the server reads.
// Run from the repository: node api/setup/make-guide.js   (a test fails if the guide is out of date)
const fs = require("node:fs");
const path = require("node:path");
const { GROUPS, GITHUB_SECRETS, PROVIDED_BY_AZURE, NEED_LABEL, anchor, review } = require("./registry.js");

const SETUP = "connections-setup.md";
const ORDER = ["required", "recommended", "optional", "live", "domain", "advanced"];

function guide() {
  const out = [];
  const p = (...l) => out.push(...l);
  const titleOf = (k) => GROUPS.find((g) => g.key === k).title;
  p(
    "# Azure settings: what each one is and how to set it up",
    "",
    "<!-- Written by `node api/setup/make-guide.js` from `api/setup/registry.js`. Change the registry, not this file. -->",
    "",
    "This is every setting the server reads, grouped by the connection it belongs to. Each group links to its step-by-step instructions in the [set-up guide](" + SETUP + ").",
    "",
    "## Check what's missing",
    "",
    "In the app, open **Settings › Azure settings**. It checks the live settings on the server and shows, for each connection:",
    "",
    "- **Set up**: every required setting is there and looks right.",
    "- **Partly set up**: some settings are there but a required one is missing. Finish these first: the connection won't work yet.",
    "- **Check**: everything required is there, but a value looks wrong (an ID in the wrong shape, a key that's too short, a stray space).",
    "- **Not set up**: nothing there yet. Only set these up if you want what they do.",
    "",
    "It reports names only. The values never leave the server. It can't see GitHub secrets: check those by hand (see the end of this page).",
    "",
    "**Adding a setting:** portal.azure.com › the Static Web App › **Settings › Environment variables** › *Production* › **Add**. Then **Apply** and **Confirm**. It takes effect within a minute. Secrets only ever go here, never in the app's own Settings screens.",
    "",
    "**A long random string** (marked *random* below): run `openssl rand -base64 48`, or use your password manager's generator at 48 characters or more, and keep a copy. Where it says **never change**, changing it makes something already saved unreadable.",
    "",
    "## What each need means",
    "",
    "| Need | Meaning |",
    "|---|---|",
    "| Required | The connection doesn't work without it. |",
    "| Recommended | Works without it, but set it (the note says why). |",
    "| Optional | Only if you want what it does. |",
    "| When going live | Only when you move from the test service to the live one. |",
    "| Only with your own domain | Only if the app moves to your own web address. |",
    "| Leave unset | Advanced: only if told to. |",
    "",
    "## The connections",
    "",
  );
  GROUPS.forEach((g, i) => {
    p(`### ${g.title}`, "", g.what, "");
    if (g.usedBy) p(`Used by: ${g.usedBy}`, "");
    if (g.needs && g.needs.length) p(`Needs: ${g.needs.map((k) => `[${titleOf(k)}](#${anchor(titleOf(k))})`).join(", ")}, set up first.`, "");
    const how = [`[${SETUP} › ${g.heading}](${SETUP}#${anchor(g.heading)})`];
    if (g.guide) how.push(`[${g.guide}](${g.guide})`);
    p(`**How to set it up:** ${how.join(", then ")}`, "");
    p("| Setting | Need | What it is |", "|---|---|---|");
    const sorted = [...g.settings].sort((a, b) => ORDER.indexOf(a.need) - ORDER.indexOf(b.need));
    for (const s of sorted) {
      const tags = [s.check === "random" ? "random" : "", s.secret ? "secret" : "", s.never ? "**never change**" : "", s.github ? "also a GitHub secret" : "", s.check && s.check.oneOf ? `one of: ${s.check.oneOf.map((x) => `\`${x}\``).join(", ")}` : ""].filter(Boolean);
      p(`| \`${s.name}\` | ${NEED_LABEL[s.need]} | ${s.about.replace(/\|/g, "\\|")}${tags.length ? ` (${tags.join("; ")})` : ""} |`);
    }
    p("");
    if (i < GROUPS.length - 1) p("");
  });
  p(
    "## GitHub secrets",
    "",
    "The timed jobs read these from github.com › the `practice-planner` repository › **Settings › Secrets and variables › Actions**. The app can't check them, so tick them off by hand.",
    "",
    "| Secret | For | What it is |",
    "|---|---|---|",
    ...GITHUB_SECRETS.map((s) => `| \`${s.name}\` | ${titleOf(s.group)} | ${s.about} |`),
    "",
    "## Set by Azure itself",
    "",
    `${PROVIDED_BY_AZURE.map((x) => `\`${x}\``).join(" and ")} are added by Azure when the app has a managed identity. Never add them yourself.`,
    "",
  );
  return out.join("\n");
}

// What the app's demo shows on Settings › Azure settings: a made-up mix of finished, half-done and untouched connections.
const G = "00000000-0000-4000-8000-000000000000";
const DEMO_ENV = {
  PORTAL_GRAPH_TENANT_ID: G, PORTAL_GRAPH_CLIENT_ID: G, PORTAL_GRAPH_CLIENT_SECRET: "x", PORTAL_MAIL_FROM: "portal@example.com",
  CH_API_KEY: "x", OPENAI_API_KEY: "x", XERO_CLIENT_ID: "x", HMRC_CLIENT_ID: "x", HMRC_CLIENT_SECRET: "x", HMRC_ENV: "sandbox",
  APPROVAL_SEAL_KEY: "short", DIGEST_KEY: "x".repeat(48),
};
const demo = () => JSON.stringify({ checkedAt: "2026-12-07T09:00:00.000Z", groups: review(DEMO_ENV), githubSecrets: GITHUB_SECRETS }, null, 1) + "\n";

const FILE = path.join(__dirname, "..", "..", "docs", "azure-settings.md");
const DEMO_FILE = path.join(__dirname, "..", "..", "app", "src", "lib", "azureSettingsDemo.json");
if (require.main === module) {
  fs.writeFileSync(FILE, guide());
  fs.writeFileSync(DEMO_FILE, demo());
  console.log(`Wrote ${path.relative(process.cwd(), FILE)} and ${path.relative(process.cwd(), DEMO_FILE)}`);
}
module.exports = { guide, demo, FILE, DEMO_FILE };
