# Connecting everything: a set-up guide

This guide lists every outside service xproflow connects to, what each one needs from you, and where to check that it works. Work down the list in order. Each section stands on its own, so you can stop after any of them. Anything you haven't connected simply says "not set up" in the app; nothing breaks.

Two places come up again and again:

- **Azure settings**: portal.azure.com › the Static Web App › **Settings › Environment variables** › *Production*. Add each setting, then **Apply** and **Confirm**. Changes take effect within a minute or so; no redeploy is needed.
- **GitHub secrets**: github.com › the `practice-planner` repository › **Settings › Secrets and variables › Actions › New repository secret**. These are only for the jobs that run on a timer.

**Making a long random string** (several settings ask for one): run `openssl rand -base64 48`, or use your password manager's generator at 48 characters or more. Keep a copy of each one in your password manager. Where this guide says **never change it**, changing the string makes something already saved unreadable.

**What's missing?** In the app, **Settings › Azure settings** checks the server's live settings and shows which connections are set up, which are partly set up and which settings are missing or look wrong. [azure-settings.md](azure-settings.md) explains every setting and links back to the steps here.

Secrets (keys, passwords, client secrets) only ever go in Azure settings or GitHub secrets. Never put them in the app's own Settings screens, in SharePoint, in an email or in the repository.

---

## At a glance

| # | Connection | What it gives you | Time | Who you need |
|---|---|---|---|---|
| 1 | Microsoft 365 and hosting | The app itself | Done | – |
| 2 | Server app and mailbox | Emails, the portal, approvals, payroll filing on a timer | 30 min | Microsoft 365 admin |
| 3 | Companies House (data) | Company details, officers, filing history, deadlines | 5 min | – |
| 4 | Client portal | Clients' documents, signing, requests, messages | 1 hour | – (full guide: `client-portal.md`) |
| 5 | Xero | Clients' accounts data, your own invoices | 15 min | – |
| 6 | HMRC agent authorisation | Send VAT authorisation requests to clients | 30 min, then HMRC review for live | Your agent Government Gateway |
| 7 | HMRC payroll filing (RTI) | File FPS and EPS | Weeks (HMRC test credentials) | HMRC's software developer team |
| 8 | Companies House filing (Co Sec) | File AD01 from the app | Weeks (Companies House approval) | Companies House XML team (full guide: `co-sec-filing.md`) |
| 9 | Xama | AML checks and ID verification | 10 min | Xama account admin |
| 10 | Adfin | Recurring invoices and direct debits | 15 min | Adfin (API access) |
| 11 | OpenAI | Drafting letters and emails | 5 min | – |
| 12 | Morning email | Each person's daily list | 5 min | – (needs 2) |
| 13 | Sealed approvals | Tamper-evident AML and Co Sec approvals | 2 min | – (needs 2) |
| 14 | Outlook calendar | Meetings and planned work in your calendar | 2 min | – |
| 15 | Development Hub | GitHub issues and changes inside the app | 5 min | – |
| 16 | Bots (MCP) | Lets your own AI bots read and change planner data | 20 min | Microsoft 365 admin |
| 17 | Address finder | Pick a client's address from their postcode | 5 min | – (pay-as-you-go account) |
| – | HMRC returns (SA100, SA800, CT600) | Not available yet: nothing to set up | – | – |

The full list of Azure settings and GitHub secrets is at the end.

---

## 1. Microsoft 365 and hosting

Already done: the SharePoint site, the app registration and the Azure Static Web App. The steps are in `setup-microsoft.md` if you ever need to redo them. The site address below is `https://kind-smoke-0153bb410.5.azurestaticapps.net`; if you add your own domain later, use that instead wherever this guide says "your site".

**OneDrive** comes with this: signing in with Microsoft already gives the planner access to your OneDrive, so there is nothing to connect. Letters, documents, AML files, tax return copies and backups are saved in folders named "Practice Planner …" at the top of your OneDrive. **Files** in the main menu has two views. **Client folders** lists every client with the OneDrive folder linked to them (with **Match folders** to link many at once, by matching the folders inside a folder such as "Clients" to client names). **OneDrive** is a file browser over your whole OneDrive: folders down the side, a list or tiles, sorting, and search across everything, with the planner's own folders a click away. The planner looks for the folder where you keep a folder per client (one called "Clients" at the top of OneDrive, or the one you choose in **Match folders**) and suggests each client's folder from it, even when the name is written differently ("ACME LIMITED (C001)" for Acme Ltd, "Smith, John" for Mr John Smith). On a client's **Files** tab, use **Link this folder** to accept the suggestion, or **Choose a folder** to link the OneDrive folder where you keep that client's documents and correspondence (the planner suggests folders named like the client). The folder then shows on their Files tab, and each PDF in it has **Send to sign**, which puts a copy in the client portal for the people you pick to sign; any file can also be **Shared** in the portal. The planner's own folders for the client are listed below it. Files open in OneDrive or download; nothing is moved or deleted from the planner. If a file won't open there, sign out and back in so Microsoft can ask for OneDrive permission again.

---

## 2. The server app and the practice mailbox

Several parts of the app run on the server without anyone signed in: the client portal, the morning email, sealed approvals and payroll filing on a timer. They share one Microsoft app registration that can reach **only** the Practice Planner site, and one mailbox they send from. Set this up once.

1. **entra.microsoft.com** (your own Microsoft 365 tenant) › **App registrations › New registration**. Name it "xproflow portal server", *single tenant*, no redirect URI. Register.
2. Copy the **Application (client) ID** and the **Directory (tenant) ID**.
3. **Certificates & secrets › New client secret**, 24 months. Copy the secret's **Value** (it's shown once). Put the expiry date in your diary: when it lapses, everything in this section stops until you add a new secret.
4. **API permissions › Add a permission › Microsoft Graph › Application permissions**: add **Sites.Selected** and **Mail.Send**. Then **Grant admin consent**.
5. **Give it the Practice Planner site, and nothing else.** Sites.Selected grants no site until you name one. Open **Graph Explorer** (developer.microsoft.com/graph/graph-explorer), sign in as an admin and consent to *Sites.FullControl.All* when asked. Then:
   - Run `GET https://graph.microsoft.com/v1.0/sites/insightinformation.sharepoint.com:/sites/PracticePlanner?$select=id` and copy the `id` from the answer.
   - Run `POST https://graph.microsoft.com/v1.0/sites/<that id>/permissions` with this body:
     ```json
     { "roles": ["write"], "grantedToIdentities": [{ "application": { "id": "<client ID from step 2>", "displayName": "xproflow portal server" } }] }
     ```
6. **A mailbox to send from.** In the Microsoft 365 admin centre, create a **shared mailbox** such as `portal@yourpractice.co.uk` (shared mailboxes need no licence). Create a **mail-enabled security group** with only that mailbox in it.
7. **Stop the app sending as anyone else.** Mail.Send on its own would let the app send as any person in your tenant. In Exchange Online PowerShell (`Connect-ExchangeOnline`):
   ```powershell
   New-ApplicationAccessPolicy -AppId <client ID> -PolicyScopeGroupId <group's email address> -AccessRight RestrictAccess -Description "xproflow sends only as the portal mailbox"
   ```
   It can take an hour to apply. `Test-ApplicationAccessPolicy -AppId <client ID> -Identity <mailbox>` should say *Granted*; trying any other mailbox should say *Denied*.
8. **Azure settings:**

   | Setting | Value |
   |---|---|
   | `PORTAL_GRAPH_TENANT_ID` | the Directory (tenant) ID |
   | `PORTAL_GRAPH_CLIENT_ID` | the Application (client) ID |
   | `PORTAL_GRAPH_CLIENT_SECRET` | the secret's value |
   | `PORTAL_MAIL_FROM` | the mailbox address |
9. **GitHub secret** `PORTAL_BASE_URL` = your site's address, without anything after `.net` (for example `https://kind-smoke-0153bb410.5.azurestaticapps.net`). The timed jobs in sections 4, 7 and 12 all use it.

**Check it:** once the client portal settings are in (section 4), Settings › Client portal › Set-up › **Test the connections** should show *Reading your clients* and *Saving portal records* as *Works*, and **Send a test email** should arrive.

---

## 3. Companies House (company data)

Company details, officers, PSCs, filing history and accounts and confirmation statement dates. Read-only and free.

1. Go to **developer.company-information.service.gov.uk**, sign in or register, then **Your applications › Create an application**. Choose *Live*, give it any name.
2. In the application, **Create new key** › type **REST**. Copy the key.
3. Azure setting `CH_API_KEY` = the key.

**Check it:** Settings › Connections › **Companies House** › **Test connection**.

To change the key later, create a new one, update `CH_API_KEY`, then delete the old key on the developer hub.

---

## 4. Client portal

Follow **`client-portal.md` › One-off setup**. In short: a separate Entra External ID tenant for clients' sign-ins (with the **email claim** added to the token), the server app from section 2, and these Azure settings: `PORTAL_IDP_ISSUER`, `PORTAL_IDP_JWKS_URL`, `PORTAL_IDP_CLIENT_ID`, `PORTAL_AUDIT_KEY`, `PORTAL_ID_KEY`, `PORTAL_URL`, `PORTAL_SWEEP_KEY` (also as a GitHub secret).

**Check it:** Settings › Client portal › Set-up: every setting *Set*, every line of **Test the connections** *Works*. Then invite yourself on a personal email before inviting a client.

---

## 5. Xero

Reads your clients' Xero organisations (trial balance, reports, contacts) and your own practice's invoices. Read-only: the server refuses any change to Xero.

1. Go to **developer.xero.com › My Apps › New app**.
   - Integration type: **Web app**
   - Company or application URL: your site
   - Redirect URI: `https://<your site>/api/xero/callback`
2. Open the app › **Configuration**: copy the **Client id**, then **Generate a secret** and copy it.
3. Azure settings:

   | Setting | Value |
   |---|---|
   | `XERO_CLIENT_ID` | the client id |
   | `XERO_CLIENT_SECRET` | the secret |
   | `XERO_TOKEN_KEY` | a long random string (**never change it**: you'd have to reconnect) |
   | `XERO_REDIRECT_URI` | optional: only if you use a custom domain, `https://<domain>/api/xero/callback` |
4. In the app: Settings › Connections › **Xero** › **Connect to Xero**. Sign in to Xero and tick **every organisation** you want the app to see: your own practice's and each client's you have access to. To add more later, connect again.

**Check it:** the Xero screen lists the organisations. In Settings › Connections › Xero, choose **Our own practice** for your firm's organisation so invoices show on each client's Fees page.

---

## 6. HMRC agent authorisation (VAT)

Sends a client HMRC's own authorisation request for MTD VAT, follows its status and checks whether you're authorised. Built from HMRC's documentation but **not yet tried against HMRC**, so start in the sandbox.

**Sandbox first:**
1. Register at **developer.service.hmrc.gov.uk** and sign in. **Applications › Add an application to the sandbox**.
2. Subscribe it to: **Agent Authorisation**, **Agent Authorisation Test Support**, **Create Test User** and **VAT (MTD)**.
3. **Redirect URIs**: add `https://<your site>/api/hmrc/callback`.
4. **Client ID** and **Client secrets › Generate**: copy both.
5. Create a test agent with the **Create Test User** API (on the developer hub's API documentation page) and note its user ID, password and ARN.
6. Azure settings:

   | Setting | Value |
   |---|---|
   | `HMRC_CLIENT_ID` | the client ID |
   | `HMRC_CLIENT_SECRET` | the secret |
   | `HMRC_ENV` | `sandbox` |
   | `HMRC_TOKEN_STORE` | `sealed` |
   | `HMRC_STATE_KEY` | a long random string |
   | `HMRC_REDIRECT_URI` | optional: only with a custom domain |
7. In the app: Settings › Connections › **HMRC** › **Connect to HMRC**, sign in as the test agent, enter the ARN. Send a test request, then **Accept as the test client** and **Check status with HMRC** on the same screen.

**Going live:**
1. On the developer hub, **request production credentials** for the application. HMRC reviews it (it asks about the software, your business, data protection and fraud prevention headers). This can take a few weeks.
2. Once approved: a production client ID and secret, the production redirect URI, and change the settings to the production values with `HMRC_ENV` = `production`.
3. Connect with your **real agent Government Gateway** sign-in (the one for HMRC Online Services for Agents) and enter your real ARN.

Corporation Tax and PAYE authorisations aren't available through HMRC's API; the app guides you through doing those on HMRC's site.

---

## 7. HMRC payroll filing (RTI)

Sends Full Payment Submissions and Employer Payment Summaries to HMRC from the Payroll screen, and on the day they're due. Starts on **HMRC's test service**; nothing reaches the live service until you switch it on.

1. **Get a Vendor ID and test credentials.** Email HMRC's Software Developer Support Team (`SDSTeam@hmrc.gov.uk`): say you're a practice developing in-house software to file PAYE RTI (FPS and EPS), and ask for a **vendor ID** and **test credentials** for the External Test Service. HMRC's "Guide for XML software developers" on GOV.UK describes the process.
2. Azure settings while testing:

   | Setting | Value |
   |---|---|
   | `RTI_VENDOR_ID` | the vendor ID HMRC gives you |
   | `RTI_SENDER_ID` | the test user ID |
   | `RTI_PASSWORD` | the test password |
   | `RTI_SWEEP_KEY` | a long random string |
   | `RTI_LIVE` | leave unset (test service) |
3. GitHub secret `RTI_SWEEP_KEY` = the same string. (`PORTAL_BASE_URL` is already set from section 2.) The *RTI payday* job then runs every half hour in the working day.
4. Send test submissions for a test employer from **Payroll** and check they're accepted.
5. **Going live:** replace `RTI_SENDER_ID` and `RTI_PASSWORD` with your **agent Government Gateway** user ID and password (the account each employer has authorised for PAYE), and set `RTI_LIVE` = `1`. Each client's PAYE reference and Accounts Office reference must be on their record.

The server app from section 2 is needed for the timed filing (it reads and updates the *PP RTI Submissions* list).

**Check it:** the **Payroll** page says whether filing as agent is set up, and shows *HMRC test service* or *Live*. To check the timed job, run *RTI payday* by hand from GitHub's Actions tab (see the end of this guide).

---

## 8. Companies House filing (Co Sec)

Filing changes (AD01 first) with Companies House directly from Co Sec. Companies House must approve the software first, which takes weeks. Follow **`co-sec-filing.md` › Setup › 4**: ask `xml@companieshouse.gov.uk` for a test presenter account, then set `CH_PRESENTER_ID`, `CH_PRESENTER_AUTH` and optionally `CH_PRESENTER_EMAIL`. Going live later adds `CH_GATEWAY_LIVE` = `1` and `CH_LIVE_FORMS` = `AD01`.

Until then, Co Sec works fully: prepare and approve the change in the app, file it at Companies House yourself, then press **Mark as already filed externally**.

Each company's six-character **authentication code** goes on its client record (Details › Company profile). Co Sec won't submit without it.

---

## 9. Xama (AML)

Reads AML check results and ID verification, and can start a check, invite a contact to verify their ID, or create the client in Xama. It cannot delete or change anything else.

1. In Xama, as an admin: **Settings › Open API** (or *API access*). Create an application and copy the **Application ID** and **Application Secret**.
2. Azure settings:

   | Setting | Value |
   |---|---|
   | `XAMA_CLIENT_ID` | the Application ID |
   | `XAMA_CLIENT_SECRET` | the Application Secret |
   | `XAMA_READONLY` | optional: `1` to stop the app starting checks or sending ID requests |

   Leave the other `XAMA_*` settings unset unless Xama gives you different addresses.

**Check it:** Settings › Connections › **Xama** › **Test connection**. It shows each step (getting a token, then one read).

---

## 10. Adfin (recurring invoices and direct debit)

Creates customers and recurring invoices and asks clients for a direct debit mandate. It cannot delete anything, void an invoice, mark one paid or change a mandate. Starts on Adfin's **staging** service.

1. Ask Adfin (your account manager or support) for **API access**: an OAuth client ID and secret, first for **staging**. Give them the redirect URI `https://<your site>/api/adfin/callback`.
2. Azure settings:

   | Setting | Value |
   |---|---|
   | `ADFIN_CLIENT_ID` | the client ID |
   | `ADFIN_CLIENT_SECRET` | the secret |
   | `ADFIN_TOKEN_KEY` | a long random string (**never change it**: you'd have to reconnect) |
   | `ADFIN_ENV` | leave unset (staging) |
   | `ADFIN_REDIRECT_URI` | optional: only with a custom domain |
3. Settings › Connections › **Adfin** › **Connect to Adfin**, and sign in to Adfin staging.
4. **Going live:** production credentials from Adfin, the same redirect URI, replace the two client settings, set `ADFIN_ENV` = `production`, and connect again.

Adfin's connection lapses if it isn't used for 5 days; the app keeps it alive while it's open, and you can reconnect at any time.

---

## 11. OpenAI (drafting letters and emails)

Drafts and rewrites letters and emails, powers the assistant, and transcribes voice in the letter and email editor (see [voice.md](voice.md)). What's sent to OpenAI: your instructions, the text being changed, and the client details the screen passes in (names, addresses, jobs and deadlines). Don't paste anything into a brief that you wouldn't send to OpenAI.

1. **platform.openai.com › API keys › Create new secret key**. Restrict it to *Model capabilities* if offered. Add billing and set a monthly limit.
2. Azure setting `OPENAI_API_KEY` = the key. Optional: `OPENAI_MODEL` to pick a model; otherwise the app picks one, and you can choose in Settings › Letters and email.
3. Check your organisation's data controls on the OpenAI platform for how long API data is kept.

**Check it:** Settings › Letters and email shows whether drafting is available. Try **Write with AI** on a letter.

---

## 12. Morning email

Each person gets their own work at 9am UK time, every day including weekends (or Monday to Friday, if chosen in Settings). It is laid out like the app: overdue work, the next 7 days, their tasks, and what's coming up in the next 30 days. GitHub calls the server at 08:03 and 09:03 UTC, and the server sends on the first call at or after 9am UK time, so it is 9am in summer and winter. GitHub can start scheduled runs a few minutes late. Needs section 2.

1. Azure setting `DIGEST_KEY` = a long random string. Optional: `PLANNER_URL` if the link in the email should go somewhere other than your site.
2. GitHub secret `DIGEST_KEY` = the same string.
3. Settings › Your firm › **Morning email**: switch it on and choose who gets it. Each person's address comes from the staff list.

**Check it:** **Preview what each person would get** shows each email as it will look, without sending; **Send me a test** sends yours.

---

## 13. Sealed approvals

AML and Co Sec approvals are checked and recorded by the server, then sealed. If someone edits an approved record directly in SharePoint, the app shows it as changed. Needs section 2.

1. Azure setting `APPROVAL_SEAL_KEY` = a long random string. **Never change it**: earlier approvals would all show as changed.

**Check it:** approve an AML assessment; it should say "Approved and sealed by the server". If it says "isn't sealed", a setting is missing.

---

## 14. Outlook calendar

Shows your meetings in the planner and puts planned work in your calendar. Settings › **Calendar** › **Connect Outlook calendar**, and accept Microsoft's request. If Microsoft says it needs admin approval, follow `setup-microsoft.md` › Step 7.

---

## 15. Development Hub

See and raise GitHub issues and recent changes from inside the app (Settings › Development Hub).

1. github.com › your profile › **Settings › Developer settings › Fine-grained tokens › Generate new token**. Repository access: **Only select repositories** › `practice-planner`. Permissions: **Issues** read and write, **Pull requests** read, **Contents** read. Set an expiry and note it.
2. Azure settings: `GITHUB_TOKEN` = the token. Optional: `DEVHUB_ADMINS` = the Microsoft sign-in names (comma-separated) of the people allowed to use it.

---

## 16. Bots (MCP)

Lets your own AI assistants (Claude, for example) read and, if you allow it, change the planner's data through `/api/mcp`. Each bot has its own key.

1. A **separate** app registration, set up like section 2 steps 1 to 5 (Sites.Selected with write on the Practice Planner site only; no Mail.Send). Name it "xproflow MCP".
2. Make a key for each bot: on your computer, in the repository, run `node api/mcp/make-key.js <bot name>` (add `write` to let it change data). It prints the bot's key (give it to the bot) and a line for `MCP_KEYS`.
3. Azure settings: `MCP_GRAPH_TENANT_ID`, `MCP_GRAPH_CLIENT_ID`, `MCP_GRAPH_CLIENT_SECRET`, and `MCP_KEYS` (the JSON with every bot's entry).
4. In the bot, add the server `https://<your site>/api/mcp` with the header `x-api-key: <the bot's key>`.
5. **ChatGPT** (and other apps that can't send a header): make its key with `node api/mcp/make-key.js chatgpt url`. Add the printed entry to `MCP_KEYS`. In ChatGPT, add a custom MCP server with the address `https://<your site>/api/mcp/<the key>`, and set Authentication to **No authentication**. A `url` key can only read. The address contains the key, so keep it private. To revoke it, remove its entry from `MCP_KEYS`.
6. **Letting a bot add tasks.** Every bot with a `write` key has a `create_task` tool. To let a read-only key (such as ChatGPT's) add tasks without any other write access, add `"tasks":true` to its entry in `MCP_KEYS`, for example `"chatgpt":{"sha256":"…","url":true,"tasks":true}`, or make it with `node api/mcp/make-key.js chatgpt url tasks`. Tasks a bot adds go to the client's Tasks tab, or the planner's Inbox when no client is given, and are recorded on the timeline under the bot's name.

---

## 17. Address finder (postcode lookup)

Every address box in the app (Settings › Client details, a client's Addresses card and its + buttons, Co Sec's change of address) has a postcode box and **Find address**. The list of addresses at a postcode comes from Royal Mail's address file, which is licensed, so it needs a paid lookup service: the app uses **Ideal Postcodes**, which charges per lookup. Check their current prices. A postcode looked up again within a day is free, because the server remembers it.

1. Go to **ideal-postcodes.co.uk**, create an account and buy some lookups (pay-as-you-go).
2. In the dashboard, copy your **API key** (it starts `ak_`).
3. Azure setting `IDEAL_POSTCODES_KEY` = the key.

**Check it:** open Settings › Client details, choose Address, type a postcode you know and press **Find address**.

Until the key is added, the finder still checks and tidies the postcode and offers to add it to the address, and you type the rest. Only the postcode is sent to Ideal Postcodes; the key stays on the server.

---

## Not available yet: HMRC returns

Self Assessment (SA100), partnership (SA800) and Corporation Tax (CT600) returns are built up to HMRC's own validation checks, but sending them isn't switched on: HMRC hasn't published the message details the software needs, and the app has no way to make iXBRL accounts yet. There's nothing to set up. The `FILING_*` settings in the code are for when it is. `hmrc-filing.md` has the detail, including the HMRC registration you'd need.

---

## Every Azure setting

The full list, including the advanced ones you normally leave unset, with what each is for: [azure-settings.md](azure-settings.md). To see which are missing on the live site, open **Settings › Azure settings** in the app.

| Setting | Section | Notes |
|---|---|---|
| `CH_API_KEY` | 3 | |
| `PORTAL_GRAPH_TENANT_ID`, `PORTAL_GRAPH_CLIENT_ID`, `PORTAL_GRAPH_CLIENT_SECRET` | 2 | the secret expires: diary it |
| `PORTAL_MAIL_FROM` | 2 | |
| `PORTAL_IDP_ISSUER`, `PORTAL_IDP_JWKS_URL`, `PORTAL_IDP_CLIENT_ID` | 4 | |
| `PORTAL_AUDIT_KEY`, `PORTAL_ID_KEY` | 4 | random; never change |
| `PORTAL_URL`, `PORTAL_SWEEP_KEY` | 4 | sweep key also a GitHub secret |
| `PORTAL_PRACTICE_NAME`, `PORTAL_NOTIFY_EMAIL`, `PORTAL_ADMINS_MANAGE_ACCESS`, `PORTAL_ID_VERIFIERS`, `PORTAL_MAX_UPLOAD_MB`, `VIRUSTOTAL_API_KEY` | 4 | optional |
| `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET`, `XERO_TOKEN_KEY` | 5 | token key random; never change |
| `HMRC_CLIENT_ID`, `HMRC_CLIENT_SECRET`, `HMRC_ENV`, `HMRC_TOKEN_STORE`, `HMRC_STATE_KEY` | 6 | |
| `RTI_VENDOR_ID`, `RTI_SENDER_ID`, `RTI_PASSWORD`, `RTI_SWEEP_KEY`, `RTI_LIVE` | 7 | sweep key also a GitHub secret |
| `CH_PRESENTER_ID`, `CH_PRESENTER_AUTH`, `CH_PRESENTER_EMAIL`, `CH_GATEWAY_LIVE`, `CH_LIVE_FORMS` | 8 | |
| `XAMA_CLIENT_ID`, `XAMA_CLIENT_SECRET`, `XAMA_READONLY` | 9 | |
| `ADFIN_CLIENT_ID`, `ADFIN_CLIENT_SECRET`, `ADFIN_TOKEN_KEY`, `ADFIN_ENV` | 10 | token key random; never change |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_TRANSCRIBE_MODEL` | 11 | the last is optional, for voice |
| `DIGEST_KEY`, `PLANNER_URL` | 12 | digest key also a GitHub secret |
| `APPROVAL_SEAL_KEY` | 13 | random; never change |
| `GITHUB_TOKEN`, `DEVHUB_ADMINS` | 15 | the token expires: diary it |
| `MCP_GRAPH_TENANT_ID`, `MCP_GRAPH_CLIENT_ID`, `MCP_GRAPH_CLIENT_SECRET`, `MCP_KEYS` | 16 | |
| `IDEAL_POSTCODES_KEY` | 17 | |
| `XERO_REDIRECT_URI`, `HMRC_REDIRECT_URI`, `ADFIN_REDIRECT_URI` | 5, 6, 10 | only with a custom domain |

## Every GitHub secret

| Secret | Section | Used by |
|---|---|---|
| `AZURE_STATIC_WEB_APPS_API_TOKEN_…` | 1 | deploying the app (Azure added it) |
| `PORTAL_BASE_URL` | 2 | portal reminders, morning email, payroll filing |
| `PORTAL_SWEEP_KEY` | 4 | portal reminders (hourly) |
| `RTI_SWEEP_KEY` | 7 | payroll filing (every half hour, 06:07 to 19:37) |
| `DIGEST_KEY` | 12 | morning email (daily) |

You can run any of these jobs by hand from the repository's **Actions** tab (choose the job › **Run workflow**) to check it straight away.

## Things that expire

Put these in your diary when you create them:

- The section 2 server app's client secret (and the section 16 one): everything server-side stops when it lapses.
- The Development Hub GitHub token.
- Xero, HMRC and Adfin connections can need reconnecting if unused for a long time; their Settings screens say when.
