# Azure settings: what each one is and how to set it up

<!-- Written by `node api/setup/make-guide.js` from `api/setup/registry.js`. Change the registry, not this file. -->

This is every setting the server reads, grouped by the connection it belongs to. Each group links to its step-by-step instructions in the [set-up guide](connections-setup.md).

## Check what's missing

In the app, open **Settings › Azure settings**. It checks the live settings on the server and shows, for each connection:

- **Set up**: every required setting is there and looks right.
- **Partly set up**: some settings are there but a required one is missing. Finish these first: the connection won't work yet.
- **Check**: everything required is there, but a value looks wrong (an ID in the wrong shape, a key that's too short, a stray space).
- **Not set up**: nothing there yet. Only set these up if you want what they do.

It reports names only. The values never leave the server. It can't see GitHub secrets: check those by hand (see the end of this page).

**Adding a setting:** portal.azure.com › the Static Web App › **Settings › Environment variables** › *Production* › **Add**. Then **Apply** and **Confirm**. It takes effect within a minute. Secrets only ever go here, never in the app's own Settings screens.

**A long random string** (marked *random* below): run `openssl rand -base64 48`, or use your password manager's generator at 48 characters or more, and keep a copy. Where it says **never change**, changing it makes something already saved unreadable.

## What each need means

| Need | Meaning |
|---|---|
| Required | The connection doesn't work without it. |
| Recommended | Works without it, but set it (the note says why). |
| Optional | Only if you want what it does. |
| When going live | Only when you move from the test service to the live one. |
| Only with your own domain | Only if the app moves to your own web address. |
| Leave unset | Advanced: only if told to. |

## The connections

### Server app and practice mailbox

Lets the server read and write the Practice Planner site and send email from the practice mailbox, with nobody signed in.

Used by: Client portal, morning email, sealed approvals, payroll filing on a timer and Scan filing.

**How to set it up:** [connections-setup.md › 2. The server app and the practice mailbox](connections-setup.md#2-the-server-app-and-the-practice-mailbox)

| Setting | Need | What it is |
|---|---|---|
| `PORTAL_GRAPH_TENANT_ID` | Required | The Directory (tenant) ID of the server app registration. |
| `PORTAL_GRAPH_CLIENT_ID` | Required | The Application (client) ID of the server app registration. |
| `PORTAL_GRAPH_CLIENT_SECRET` | Required | The client secret's value. It expires (24 months at most): diary the date. (secret) |
| `PORTAL_MAIL_FROM` | Required | The shared mailbox the app sends from, e.g. portal@yourpractice.co.uk. |


### Companies House (company data)

Company details, officers, filing history and deadlines.

**How to set it up:** [connections-setup.md › 3. Companies House (company data)](connections-setup.md#3-companies-house-company-data)

| Setting | Need | What it is |
|---|---|---|
| `CH_API_KEY` | Required | A REST key from the Companies House developer hub. (secret) |


### Client portal

Clients' documents, signing, requests and messages.

Needs: [Server app and practice mailbox](#server-app-and-practice-mailbox), set up first.

**How to set it up:** [connections-setup.md › 4. Client portal](connections-setup.md#4-client-portal), then [client-portal.md](client-portal.md)

| Setting | Need | What it is |
|---|---|---|
| `PORTAL_IDP_ISSUER` | Required | The issuer address of the clients' sign-in tenant (Entra External ID). |
| `PORTAL_IDP_JWKS_URL` | Required | Where the clients' sign-in tenant publishes its signing keys. |
| `PORTAL_IDP_CLIENT_ID` | Required | The portal's app registration in the clients' sign-in tenant. |
| `PORTAL_AUDIT_KEY` | Required | Seals the portal's audit trail and signed documents. (random; secret; **never change**) |
| `PORTAL_ID_KEY` | Recommended | Encrypts identity documents. Without it they use the audit key. (random; secret; **never change**) |
| `PORTAL_URL` | Recommended | The portal's address, for links in emails. Otherwise the site's address is used. |
| `PORTAL_SWEEP_KEY` | Recommended | Lets the timed job send reminders and tidy up. (random; secret; also a GitHub secret) |
| `PORTAL_PRACTICE_NAME` | Optional | The practice name clients see. |
| `PORTAL_NOTIFY_EMAIL` | Optional | Who is emailed when a client uploads, signs or messages. |
| `PORTAL_ADMINS_MANAGE_ACCESS` | Optional | 1 lets a client's own admins invite and remove their colleagues. (one of: `1`, `true`, `yes`) |
| `PORTAL_ID_VERIFIERS` | Optional | Who may approve identity documents (comma-separated sign-in names). |
| `PORTAL_MAX_UPLOAD_MB` | Optional | The largest file a client can upload, in MB. |
| `VIRUSTOTAL_API_KEY` | Optional | Checks clients' uploads for viruses with VirusTotal. (secret) |
| `PORTAL_IDP_AUTHORITY` | Leave unset | Worked out from the issuer; set only if sign-in says otherwise. |
| `PORTAL_PRACTICE_ID` | Leave unset | Leave unset (default). |


### Xero

Clients' Xero data and your own practice's invoices (read-only).

**How to set it up:** [connections-setup.md › 5. Xero](connections-setup.md#5-xero)

| Setting | Need | What it is |
|---|---|---|
| `XERO_CLIENT_ID` | Required | The client id of your Xero app. |
| `XERO_CLIENT_SECRET` | Required | The secret of your Xero app. (secret) |
| `XERO_TOKEN_KEY` | Recommended | Locks the saved Xero connection. Without it the client secret is used, so a new secret would mean reconnecting. (random; secret; **never change**) |
| `XERO_REDIRECT_URI` | Only with your own domain | Only with your own domain: https://<domain>/api/xero/callback. |


### HMRC agent authorisation (VAT)

Send clients HMRC's authorisation request for MTD VAT and follow it.

**How to set it up:** [connections-setup.md › 6. HMRC agent authorisation (VAT)](connections-setup.md#6-hmrc-agent-authorisation-vat)

| Setting | Need | What it is |
|---|---|---|
| `HMRC_CLIENT_ID` | Required | The client ID of your HMRC developer hub application. |
| `HMRC_CLIENT_SECRET` | Required | Its client secret. (secret) |
| `HMRC_TOKEN_STORE` | Required | Must be sealed: the HMRC sign-in is kept sealed in your browser. Without it, connecting to HMRC doesn't stick. (one of: `sealed`) |
| `HMRC_ENV` | Recommended | sandbox while testing, production once HMRC approves you. Unset means sandbox. (one of: `sandbox`, `production`) |
| `HMRC_STATE_KEY` | Recommended | Protects the sign-in round trip and the sealed sign-in. Otherwise the client secret is used. (random; secret) |
| `HMRC_REDIRECT_URI` | Only with your own domain | Only with your own domain. |


### HMRC payroll filing (RTI)

File FPS and EPS from Payroll, and on payday by timer.

Needs: [Server app and practice mailbox](#server-app-and-practice-mailbox), set up first.

**How to set it up:** [connections-setup.md › 7. HMRC payroll filing (RTI)](connections-setup.md#7-hmrc-payroll-filing-rti)

| Setting | Need | What it is |
|---|---|---|
| `RTI_VENDOR_ID` | Required | The vendor ID HMRC's Software Developer Support Team gives you. |
| `RTI_SENDER_ID` | Required | The test user ID, then your agent Government Gateway user ID when live. |
| `RTI_PASSWORD` | Required | The matching password. (secret) |
| `RTI_SWEEP_KEY` | Recommended | Lets the payday timer file. (random; secret; also a GitHub secret) |
| `RTI_LIVE` | When going live | 1 to file with HMRC's live service. Unset uses the test service. (one of: `1`) |


### Companies House filing (Co Sec)

File changes (AD01 first) with Companies House from Co Sec. Needs Companies House's approval first.

**How to set it up:** [connections-setup.md › 8. Companies House filing (Co Sec)](connections-setup.md#8-companies-house-filing-co-sec), then [co-sec-filing.md](co-sec-filing.md)

| Setting | Need | What it is |
|---|---|---|
| `CH_PRESENTER_ID` | Required | Your Companies House presenter ID. |
| `CH_PRESENTER_AUTH` | Required | Your presenter authentication code. (secret) |
| `CH_PRESENTER_EMAIL` | Optional | Where Companies House sends filing replies. |
| `CH_GATEWAY_LIVE` | When going live | 1 to file for real. (one of: `1`) |
| `CH_LIVE_FORMS` | When going live | The forms allowed to file live, e.g. AD01. |
| `CH_GATEWAY_URL` | Leave unset | Leave unset (the test gateway until CH_GATEWAY_LIVE is 1). |


### Xama (AML)

AML check results and ID verification.

**How to set it up:** [connections-setup.md › 9. Xama (AML)](connections-setup.md#9-xama-aml)

| Setting | Need | What it is |
|---|---|---|
| `XAMA_CLIENT_ID` | Required | The Application ID from Xama's Open API settings. |
| `XAMA_CLIENT_SECRET` | Required | The Application Secret. (secret) |
| `XAMA_READONLY` | Optional | 1 stops the app starting checks or sending ID requests. (one of: `1`, `true`, `yes`) |
| `XAMA_API_BASE` | Leave unset | Only if Xama gives you a different address. |
| `XAMA_TOKEN_URL` | Leave unset | Only if Xama gives you a different address. |
| `XAMA_AUDIENCE` | Leave unset | Only if Xama tells you to. |
| `XAMA_SCOPE` | Leave unset | Only if Xama tells you to. |
| `XAMA_AUTH_STYLE` | Leave unset | Only if Xama tells you to. (one of: `json`, `body`, `basic`) |


### Adfin (recurring invoices and direct debit)

Recurring invoices and direct debit mandates.

**How to set it up:** [connections-setup.md › 10. Adfin (recurring invoices and direct debit)](connections-setup.md#10-adfin-recurring-invoices-and-direct-debit)

| Setting | Need | What it is |
|---|---|---|
| `ADFIN_CLIENT_ID` | Required | The OAuth client ID Adfin gives you. |
| `ADFIN_CLIENT_SECRET` | Required | Its secret. (secret) |
| `ADFIN_TOKEN_KEY` | Recommended | Locks the saved Adfin connection. Otherwise the client secret is used. (random; secret; **never change**) |
| `ADFIN_ENV` | When going live | production when live. Unset means staging. (one of: `staging`, `production`) |
| `ADFIN_REDIRECT_URI` | Only with your own domain | Only with your own domain. |


### OpenAI (drafting, assistant and voice)

Drafting letters and emails, the assistant, voice dictation, and reading letters in Scan filing if you choose OpenAI.

**How to set it up:** [connections-setup.md › 11. OpenAI (drafting letters and emails)](connections-setup.md#11-openai-drafting-letters-and-emails)

| Setting | Need | What it is |
|---|---|---|
| `OPENAI_API_KEY` | Required | An API key from platform.openai.com. Set a monthly limit there. (secret) |
| `OPENAI_MODEL` | Optional | A model to use. Otherwise the app picks one. |
| `OPENAI_TRANSCRIBE_MODEL` | Optional | The voice transcription model. Otherwise gpt-4o-mini-transcribe. |
| `TAX_AI_IMPORT` | Optional | on lets AI read uploaded tax returns into the planner. (one of: `on`) |


### Morning email

Each person's work for the day, by email at 9am UK time.

Needs: [Server app and practice mailbox](#server-app-and-practice-mailbox), set up first.

**How to set it up:** [connections-setup.md › 12. Morning email](connections-setup.md#12-morning-email)

| Setting | Need | What it is |
|---|---|---|
| `DIGEST_KEY` | Required | Lets the morning timer send. (random; secret; also a GitHub secret) |
| `PLANNER_URL` | Optional | Where the email's link goes. Otherwise your site. |


### Sealed approvals

AML and Co Sec approvals sealed by the server, so a later edit shows.

Needs: [Server app and practice mailbox](#server-app-and-practice-mailbox), set up first.

**How to set it up:** [connections-setup.md › 13. Sealed approvals](connections-setup.md#13-sealed-approvals)

| Setting | Need | What it is |
|---|---|---|
| `APPROVAL_SEAL_KEY` | Required | Seals approvals. Changing it makes every earlier approval show as changed. (random; secret; **never change**) |


### Development Hub

GitHub issues and recent changes inside the app.

**How to set it up:** [connections-setup.md › 15. Development Hub](connections-setup.md#15-development-hub), then [development-hub.md](development-hub.md)

| Setting | Need | What it is |
|---|---|---|
| `GITHUB_TOKEN` | Required | A fine-grained GitHub token for the practice-planner repository. It expires: diary it. (secret) |
| `DEVHUB_ADMINS` | Recommended | Who may use it (comma-separated sign-in names). Unset means everyone in your Microsoft 365. |
| `GITHUB_REPO` | Leave unset | Leave unset (kevindbannister/practice-planner). |


### Bots (MCP)

Lets your own AI bots read and change planner data.

**How to set it up:** [connections-setup.md › 16. Bots (MCP)](connections-setup.md#16-bots-mcp)

| Setting | Need | What it is |
|---|---|---|
| `MCP_GRAPH_TENANT_ID` | Required | The Directory (tenant) ID of the separate MCP app registration. |
| `MCP_GRAPH_CLIENT_ID` | Required | Its Application (client) ID. |
| `MCP_GRAPH_CLIENT_SECRET` | Required | Its client secret. It expires: diary it. (secret) |
| `MCP_KEYS` | Required | Every bot's key entry, as made by api/mcp/make-key.js. (secret) |
| `MCP_PRACTICE_ID` | Leave unset | Leave unset (default). |


### Address finder (postcode lookup)

Pick a client's address from their postcode.

**How to set it up:** [connections-setup.md › 17. Address finder (postcode lookup)](connections-setup.md#17-address-finder-postcode-lookup)

| Setting | Need | What it is |
|---|---|---|
| `IDEAL_POSTCODES_KEY` | Required | Your Ideal Postcodes API key (pay-as-you-go). (secret) |


### HMRC returns (not available yet)

Sending SA100, SA800 and CT600 returns. Not switched on yet: nothing to set up.

**How to set it up:** [connections-setup.md › Not available yet: HMRC returns](connections-setup.md#not-available-yet-hmrc-returns), then [hmrc-filing.md](hmrc-filing.md)

| Setting | Need | What it is |
|---|---|---|
| `FILING_SECRETS` | Leave unset | For later. (one of: `settings`, `keyvault`) |
| `FILING_KV_VAULT` | Leave unset | For later. |
| `FILING_KV_TENANT_ID` | Leave unset | For later. |
| `FILING_KV_CLIENT_ID` | Leave unset | For later. |
| `FILING_KV_CLIENT_SECRET` | Leave unset | For later. (secret) |
| `FILING_LIVE_ENABLED` | Leave unset | For later. (one of: `1`) |
| `FILING_LIVE_APPROVED_BY` | Leave unset | For later. |

## GitHub secrets

The timed jobs read these from github.com › the `practice-planner` repository › **Settings › Secrets and variables › Actions**. The app can't check them, so tick them off by hand.

| Secret | For | What it is |
|---|---|---|
| `PORTAL_BASE_URL` | Server app and practice mailbox | Your site's address. Every timed job uses it. |
| `PORTAL_SWEEP_KEY` | Client portal | The same string as the Azure setting. |
| `RTI_SWEEP_KEY` | HMRC payroll filing (RTI) | The same string as the Azure setting. |
| `DIGEST_KEY` | Morning email | The same string as the Azure setting. |

## Set by Azure itself

`IDENTITY_ENDPOINT` and `IDENTITY_HEADER` are added by Azure when the app has a managed identity. Never add them yourself.
