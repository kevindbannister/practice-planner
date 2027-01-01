# Client portal: setup and design

The client portal lets clients register, sign in once, and see only the businesses you give them access to. It is part of xproflow, not a separate app.

## How it fits together

- **Clients' browsers talk only to the portal server** (`/api/portal`, an Azure function in this repository). They never reach SharePoint, Microsoft Graph or any list. The server checks who they are and what they may see on every request.
- **Sign-in** is Microsoft Entra External ID, Microsoft's customer sign-in service. Clients register themselves (email confirmed by a one-time code). No passwords are stored by xproflow. The server verifies the signed token the provider issues.
- **Registering gives a login and nothing else.** A person sees a business only when staff add them to it, at one of four levels: Administrator, Standard, Restricted, Signatory. Being listed as a director or contact grants nothing. Signing always needs the person to be named on the document, whatever their level.
- **One login per person.** One record per email address; each business they can see is a separate access record. Inviting the same person again adds businesses, never a second account.
- **Staff screens** are Portal (top bar), the Portal tab on each client, and Client portal access on an individual's page. They call `/api/portal/admin/...` with the staff member's Microsoft 365 sign-in.
- **Data** is kept in `PP Portal …` SharePoint lists, written only by the portal server with its own credentials. All reads and writes go through one small storage interface (`api/portal/lib/store.js`) bound to a single practice, so the store can move to a database later by writing another implementation. Every record carries a practice id and a bound store cannot see another practice's records.
- **The audit trail** (`PP Portal Audit`) is append-only. Each event is signed with a key only the server holds; an event edited afterwards in SharePoint shows as "Altered" in Portal › Activity.
- **Clients never see internal information.** The server answers from a fixed list of client fields (name, number, addresses, contact details, VAT and PAYE references and so on). Job statuses, working papers, tasks, staff, notes, fees, tax references and identity numbers are never read for portal answers.

## One-off setup

Do these in order. About an hour. Portal › Set-up in the app shows which settings are still missing, and **Test the connections** there tries each part for real.

### 1. An external tenant for clients
1. In the Microsoft Entra admin centre (entra.microsoft.com), create an **external tenant** (Entra External ID, customers). It is separate from your Microsoft 365 tenant, so clients never become users in it. Switch into it for the rest of this step.
2. **App registrations › New registration**, name "xproflow client portal", accounts in this organisational directory only. Platform **Single-page application**, redirect URI `https://<your app address>/portal` (for example `https://kind-smoke-0153bb410.5.azurestaticapps.net/portal`). Add `http://localhost:5174/portal` only if you want to test locally. Copy the **Application (client) ID**.
3. In that app, **Authentication**: under *Front-channel logout URL* nothing is needed; make sure *Allow public client flows* is **No** (the portal uses the authorisation-code flow with PKCE, which a single-page application platform allows).
4. **Put the email address in the sign-in token.** In the app, **Token configuration › Add optional claim › ID › email**, and tick the box to turn on the Microsoft Graph email permission if asked. The portal matches each invitation to the person by their email address; without this claim every client is refused with "Your sign-in didn't include an email address".
5. **User flows › New user flow**: sign up and sign in, identity provider **Email one-time passcode** (or email with password), and under *User attributes* collect **Display Name**. Save it, open it, then **Applications › Add application** and pick "xproflow client portal".
6. Back in the app, **Overview › Endpoints** and open the **OpenID Connect metadata document**. Copy the `issuer` and `jwks_uri` values exactly. The issuer looks like `https://<tenant id>.ciamlogin.com/<tenant id>/v2.0`.

### 2. A server identity for the portal (your Microsoft 365 tenant)
1. Switch back to your own Microsoft 365 tenant. **App registrations › New registration**, name "xproflow portal server", single tenant. **Certificates & secrets › New client secret**; copy the secret's *value* (shown once) and note its expiry date: when it expires the portal stops until you add a new one.
2. **API permissions › Add a permission › Microsoft Graph › Application permissions**: add **Sites.Selected** and **Mail.Send**, then **Grant admin consent**.
3. **Give it write on the Practice Planner site only.** Sites.Selected grants nothing until a site is named. In Graph Explorer (developer.microsoft.com/graph/graph-explorer), signed in as a global or SharePoint administrator with the *Sites.FullControl.All* permission consented:
   - `GET https://graph.microsoft.com/v1.0/sites/insightinformation.sharepoint.com:/sites/PracticePlanner?$select=id` and copy the `id`.
   - `POST https://graph.microsoft.com/v1.0/sites/{that id}/permissions` with the body
     ```json
     { "roles": ["write"], "grantedToIdentities": [{ "application": { "id": "<portal server client ID>", "displayName": "xproflow portal server" } }] }
     ```
   **Test the connections** later shows "Reading your clients" and "Saving portal records" as working once this is right.
4. **Limit email to one mailbox.** Create a shared mailbox such as `portal@yourpractice.co.uk`, and a mail-enabled security group containing only it. In Exchange Online PowerShell:
   ```powershell
   New-ApplicationAccessPolicy -AppId <portal server client ID> -PolicyScopeGroupId <group email> -AccessRight RestrictAccess -Description "Client portal sends only as the portal mailbox"
   ```
   Without this, Mail.Send lets the app send as anyone in your tenant.

### 3. Azure application settings (Static Web App › Settings › Environment variables)

| Setting | Value | Needed? |
|---|---|---|
| `PORTAL_IDP_ISSUER` | the `issuer` from step 1.6 | required |
| `PORTAL_IDP_JWKS_URL` | the `jwks_uri` from step 1.6 | required |
| `PORTAL_IDP_CLIENT_ID` | the client portal app's Application (client) ID | required |
| `PORTAL_GRAPH_TENANT_ID` | your Microsoft 365 tenant ID | required |
| `PORTAL_GRAPH_CLIENT_ID` | the portal server app's client ID | required |
| `PORTAL_GRAPH_CLIENT_SECRET` | its secret | required |
| `PORTAL_AUDIT_KEY` | a long random string. Keep it: changing it makes older audit events show as Altered | required |
| `PORTAL_MAIL_FROM` | the mailbox from step 2.4. Without it no invitation or reminder is emailed | before inviting |
| `PORTAL_URL` | `https://<your app address>/portal`, the link in every email. If it isn't set, the address staff use to open Portal › Set-up is used instead; if neither is known, invitations are saved but not sent, and staff are told why | before inviting |
| `PORTAL_ID_KEY` | a long random string that encrypts identity documents. Set it before anyone uploads one and never change it (without it the audit key is used) | before inviting |
| `PORTAL_SWEEP_KEY` | a long random string for the hourly reminders (see *Scheduler* below) | before inviting |
| `PORTAL_PRACTICE_NAME` | your practice name (until branding is set) | optional |
| `PORTAL_NOTIFY_EMAIL` | where the practice is told about client activity (uploads, answers, signatures) | optional |
| `VIRUSTOTAL_API_KEY` | checks uploaded files against VirusTotal's list of known bad files | optional |
| `PORTAL_ADMINS_MANAGE_ACCESS` | `true` lets a business's Administrators invite and remove people for that business | optional |

To make a long random string: `openssl rand -base64 48`, or any password manager's generator at 48+ characters. Keep a copy of `PORTAL_AUDIT_KEY` and `PORTAL_ID_KEY` somewhere safe.

### 4. Reminders on a timer
In GitHub › the repository › Settings › Secrets and variables › Actions, add `PORTAL_BASE_URL` (the site's address, without `/portal`) and `PORTAL_SWEEP_KEY` (the same value as in Azure). The *Portal reminders* workflow then runs every hour; you can start it by hand from the Actions tab to try it.

### 5. First run and checks
1. Open xproflow as staff once. It creates the `PP Portal …` lists automatically (like every other list).
2. Portal › Set-up: everything should show **Set**. Press **Test the connections**: each line should say *Works*. A *Problem* line says what to fix.
3. **Send a test email** to yourself and check it arrives (and isn't in junk).
4. Portal › Branding: logo, colours, welcome message and contact details. Saving is refused if the colours aren't readable.
5. Try it as a client: invite yourself on a personal email address (see below), register, and check you see the business, then share a document, send a test PDF for signing and send a message.

## Inviting a client

1. Portal › People › **Invite someone** (or a client's Portal tab, or Client portal access on an individual's page).
2. Enter their email address and name, link them to their person record if they have one, and choose each business they should see with a level: **Administrator** (everything, and can manage the business's details), **Standard** (documents, requests, messages), **Restricted** (only what is assigned to them) or **Signatory** (only documents they are named on to sign).
3. They get an email with the link. They choose **Create an account**, register with **that same email address** and confirm it with a one-time code. Their login becomes active and they see only the businesses you chose.
4. If they register with a different address, they get a login with no access; it appears on Portal › Overview as waiting, and you can give it access there.
5. Invitations last a limited time; **Resend invitation** sends a new one and renews it. Inviting the same email again adds businesses to the one login, never a second account.

## Two-step sign-in (MFA): what the provider offers

As checked in October 2026, an external tenant offers **email one-time code, SMS (a paid add-on) and passkeys** as second factors. Authenticator-app codes (TOTP) are not in Microsoft's documentation for external tenants. Microsoft enforces two-step with a Conditional Access policy for chosen apps and users, not as a per-person switch. The portal reads whether a sign-in used two-step (the token's `amr` claim) and shows it to staff, who can see adoption but cannot bypass it or see anything used to sign in. A per-person opt-in would be an "opted-in" group the policy targets; making it mandatory is one policy change. The identity provider is replaceable: the server only needs signed tokens (`PORTAL_IDP_*`), so a provider with authenticator-app support could be swapped in.

## Limits to know about

- The server's rate limit is in memory on each server instance. It slows floods but the provider's own sign-in protections are the real brute-force defence.
- Audit events can't be silently edited, but deleting one is only caught by SharePoint's version history and recycle bin.
- Permissions are enforced by the portal server; staff screens are for people who already have full access to the planner's site.

## Document centre (phase 4)

- Staff add a document on a client's **Portal** tab. It stays a draft until published; clients see only published documents. Optionally name the people it is for (otherwise all administrators and standard users), and ask for the client's approval.
- Restricted and Signatory people see only documents assigned to them. Client uploads by a restricted person are visible to that person and administrators/standard users; a signatory can't upload.
- Files live in a `Client Portal/<practice>/<client>/<document>/` folder of the planner site's document library, written with the same app-only Graph access as the lists. There is no public link: every download is a signed-in call that is permission-checked and audited, and the file is returned inside the response.
- Checks before storing: size (10 MB, `PORTAL_MAX_UPLOAD_MB`), an allow-list of types (PDF, DOCX, XLSX, PNG, JPG, CSV, TXT), the file's first bytes must match its extension, no double extensions, no macro-enabled Office files, no PDFs with scripts/launch actions. This is format checking, not antivirus. A real scanner can be passed to the handler as `scanner(bytes, info) -> {ok}`; until then the staff screen says "no virus scanner connected".
- Emails only say a document is waiting; they never carry its name or contents.
- Versions are never overwritten. A new version resets approval. Approval records who, when and the SHA-256 of the exact version approved.
- Preview uses the browser's own PDF viewer (blob address); phones that can't show PDFs inline fall back to Download.
- Not yet: retention/deletion, virus scanning, identity documents (own module, phase 6).

## E-signing (phase 5)

- Staff pick a PDF from a client's documents, name the people who must sign (and whether in order), and send it. Only a **named** person can sign it. Being an administrator, or having portal access at any level, never gives that right. They also need active access to the business. A person who isn't named gets the same "not found" as for a request that doesn't exist.
- The signer reads the PDF in the portal, ticks a consent statement, and types their name or draws a signature (finger, pen or mouse; a blank drawing is refused by checking the image has ink). They can decline with a reason.
- At signing the server re-checks the document's SHA-256 against the one recorded when it was sent, and records: time, network address, browser/device, whether the sign-in used two-step, the verified email, the consent text and the document fingerprint.
- When the last person signs, the server writes a **signed copy** (original pages, a reference footer on each, and a signature page) and an **evidence certificate**, files both in the document centre (locked, assigned to the signatories), and records their SHA-256 in the audit trail. "Check integrity" on the staff screen re-reads the files and the record and says if anything has changed.
- Emails say only that a document is waiting. Reminders can be sent by staff; the automatic schedule comes with the reminder engine.
- **What this is not.** These are simple electronic signatures with an evidence trail. The sealed PDF has no cryptographic certificate from a trust service provider, so it isn't a "qualified" signature, and the certificate says so. Whether an electronic signature is suitable for a given document (for example deeds, or anything requiring witnesses) is for the practice to decide. Do not describe it as more than this.
- **Dependency.** The API now has one dependency, `pdf-lib` 1.17.1. The GitHub workflow installs it into `api/node_modules` and deploys with `skip_api_build`, so Azure does not need to build the functions. If the deploy ever drops `node_modules`, signing (and only signing) fails with a clear server error.

## Identity documents and renewals (phase 6)

- **Belongs to the person.** Identity documents are tied to a portal login, not to a business. The portal has no business in the route and no way for anyone else (an administrator, another user of the same business, someone at another business) to see them: they get the same "not found" as for something that doesn't exist. Only the practice can open them.
- **Types:** passport, driving licence, national identity card, proof of residential address, or a custom named document. The practice chooses which each person must provide, which businesses it covers, and whether it renews automatically.
- **Reuse, not duplicate.** Asking for a document the person already has accepted and valid is refused, and the business is added to the existing one. "Ask again anyway" overrides it. An open request can't be duplicated.
- **Checking.** The practice has to open the file (logged) before it can accept it, confirm they've checked it, and enter the expiry date or say it has none. If `PORTAL_ID_VERIFIERS` is set (comma-separated emails or display names), only those people can accept or reject. Accepting records who and when; **it does not complete the practice's AML identity verification**, and the screens say so.
- **Rejecting** reopens the request with the reason shown to the client, keeps the rejected file in history and lets them send another.
- **Renewal rule.** The next request date is one calendar month before expiry (15 Sep 2027 gives 15 Aug 2027; a 31 March expiry gives 28/29 February). With no expiry date, an optional "review every N months" applies. Accepting a replacement moves the old one to history and recalculates the next date, so it repeats. Cancelling a renewal request stops the automatic rule until a replacement is accepted.
- **Reminders** (defaults: 7 and 14 days after asking, and 7 days before expiry; each sent once; one email per run even if several are due). They stop when the request is completed or cancelled, or when paused. An internal alert appears if a document expires without an accepted replacement.
- **Running the date rules.** `identity.sweep` does the renewals and reminders and is safe to run as often as you like. For now staff can press "Run date checks now" on Portal › Identity. Nothing runs it automatically yet; the scheduled trigger comes with the reminder engine (phase 7). Until then renewals and reminders only happen when someone presses the button.
- **Security.** Files are encrypted (AES-256-GCM) before they're stored, with a key derived from `PORTAL_ID_KEY` (or, if that isn't set, from `PORTAL_AUDIT_KEY`). Lose the key and the files can't be read, so keep it safe and don't change it. Uploads are limited to PDF, JPG and PNG and are format-checked; a virus scanner can be plugged in the same way as for documents. Every opening is audited. Dates are compared in UTC.
- **Not yet:** retention and deletion (including removing old identity files), specialist ID-verification providers, and the scheduled trigger above.

## Information requests, notifications and reminders (phase 7a)

**Information requests.** Staff ask a client for something from the client's Portal tab ("Ask for information"), optionally for named people only (restricted users see only requests assigned to them). The client answers on the Requests page with words and/or files; files go through the normal upload checks into the document centre ("From you"). Status: waiting for the client, answered (needs staff), complete, cancelled. Staff can reply and complete. The email only says something is waiting, never what.

**Notifications.** Short in-portal lines (new request, question, document to approve, etc.) shown on the client's home page, with "Mark all as read". They never contain document contents.

**Reminders.** One central engine chases signing, information requests, document approvals and change-request questions. Per kind: first reminder after N days, repeat every N days, at most N. Items can be paused, stopped or rescheduled; everything can be paused globally (always respected, including by "Run now"). Reminders go 07:00–19:00 UK time, as one email per person per run, and stop by themselves when the thing is done. Every sent reminder is in the audit trail. The same run also asks for identity renewals one calendar month before expiry.

**Scheduler.** Azure Static Web Apps' built-in functions can't run on a timer, so `.github/workflows/portal-reminders.yml` calls `POST /api/portal/system/sweep` hourly. Set repository secrets `PORTAL_BASE_URL` and `PORTAL_SWEEP_KEY`, and the same `PORTAL_SWEEP_KEY` as an app setting in Azure (a long random string). Until then nothing runs automatically; Portal > Reminders shows when it last ran and warns if that's more than 3 hours ago, and "Run now" works by hand.

## Secure messaging (phase 7b)

Conversations belong to one business and live in the `messages` list (thread records and message records). Staff start or reply from the client's Portal tab; clients use the Messages page. Rules:

- **Who sees what.** Administrators and standard users see the business's conversations (same rule as documents and requests). Restricted users see only conversations they are named in, and conversations they start are private to them and the practice. Signatories and people outside the business get the same "not found" as for a conversation that doesn't exist.
- **Unread** is per person and counted in messages (not timestamps). Opening a conversation marks it read for that person only; a colleague's reply is unread for the others. The client sees a badge on the Messages menu and a line on the home page; staff see conversations waiting on them in Portal > Overview (filterable by type, searchable) and in the client's Portal tab.
- **Notifications** say that a message is waiting ("New message from ..."), never what it says. Emails say the same; the message is never in an email. Colleagues get an in-portal line only.
- **No internal notes.** A conversation has only the written messages, names and times; there is nowhere to store a staff-only note, so none can be shown. The staff box says so.
- **Attachments** are real documents in the document centre (same type, size and content checks; refused files leave no empty conversation). People who can't upload can't attach. Staff attachments are published to the people the conversation is for.
- **Search** covers subjects and message text among conversations the person may see.
- **History** is kept; nothing is deleted from the portal. The audit trail records that a conversation started or a message was sent (with counts), never the text.

## Reports online, with comments

Staff publish a report from the planner (Reporting › Reports › Share on the portal, with "Also online, where they can comment" ticked). It lives in the `reports` list (report records and comment records); the page itself is kept as a file, one per version. Rules:

- **Who sees what.** The business's administrators and standard users; not restricted users or signatories. Anyone else gets "not found".
- **The page is shown in a sandboxed frame with no scripts**, and scripts, inline event handlers and `javascript:` links are removed by the server before it is kept and again when it is read.
- **Comments** are on a section or the whole report, seen by the practice and those people. They never change the report. Staff read and reply from the report's "Online" button in the planner; waiting comments appear in Portal › Overview.
- **Notifications and emails** say a report or a reply is waiting, never what it says. The practice's email (PORTAL_NOTIFY_EMAIL) says a client commented, without the comment.
- **Publishing again** makes a new version of the same record and keeps the comments. **Take off the portal** hides it from the client; the comments stay for the practice.
- **Data requests.** A person's comments are in their data export; erasing them leaves the comment with the name "Former user".

## Branding (phase 7c)

Portal > Branding lets a practice set its own look without a developer: practice name, logo, optional separate sign-in logo, eight colours (primary, secondary, accent, page background, button, button text, header background, header text), welcome message, contact details (telephone, hours, address), support email and an email footer. Saved per practice on the portal server (list **PP Portal Settings**, record `branding`; create the list from the app's set-up screen on existing installs). "Start from my document branding" copies the name, logo, primary colour, phone, email and address from Documents > Branding as a starting point; nothing is shared afterwards.

- **Live preview.** The editor shows the real portal (same components and stylesheet, made-up sample data, no server calls) in a frame: Home page, Sign-in page, and the Email, each at desktop or mobile width. Unsaved changes appear as you type.
- **Contrast.** Ten checks (WCAG AA: 4.5:1 for text, 3:1 for focus outline and secondary colour) are shown live. Saving is refused by the server, not just the screen, if any fails, so the portal cannot be published unreadable. "Fix colours automatically" picks readable text colours and darkens colours that are too light. Body and secondary text colours are fixed by the portal; the header uses only the header colours.
- **Restore defaults** deletes the saved look (two-step confirmation); clients get the standard portal again.
- **Where it applies.** Sign-in page (logo, welcome, support contact), header logo, welcome message and contact card on the home page, footer support email, browser tab title, and every portal email (branded header, footer with contact details, replies go to the support email, logo sent inside the email for PNG/JPEG/WebP; SVG logos are shown in the portal but not in emails, because many mail programs don't draw them). Plain-text versions are always sent too.
- **Safety.** Colours must be plain `#rrggbb`; logos must be small PNG/JPEG/WebP/SVG pictures (SVG is only ever shown as a picture, so nothing inside can run); text is length-limited and shown as text, never as HTML; email content is escaped. Only signed-in staff can read or change branding (portal logins cannot). Changes and resets are in the audit trail by field name, never holding the logo.
- **Timing.** The sign-in page's look is cached on the server for up to 30 seconds, so a saved change can take that long to reach every visitor.
- **Framing.** The site now allows itself (and nothing else) to frame its pages (`frame-ancestors 'self'`), which the preview needs.

## Personal data: export, erasure and retention (GDPR)

In Portal > People, each person's card has **Download their data** (a JSON file: their account, access, identity documents described but not included, messages and answers they wrote, uploads, notifications and activity) and **Erase personal data** (type their email to confirm; cannot be undone).

Erasure **removes** the name, email, link to the sign-in provider, all access, identity documents and their stored files, and notifications. It **anonymises** their name on messages, request answers and uploads ("Former user") so the business's records still make sense. It **keeps** the audit trail (tamper-evident; ids, types and times, no contents), sealed signed copies with certificates (legal records), and documents they sent to the business. Both actions are in the audit trail (`gdpr.exported`, `gdpr.erased`, with counts only).

Suggested retention (the practice decides; nothing here deletes automatically): identity documents are kept while the person is a client plus the period your AML policy requires (commonly five years after the relationship ends), then erase the person; revoke access when a client leaves; sealed signed copies follow your normal records retention. **Limitation:** there is no automatic retention timer; erasure is a deliberate staff action. A person who is erased and later signs in with the same provider account gets a new empty login with no access.

## Tests

`cd api && node --test test/*.test.js` (run `node app/tools/build-server-lib.mjs` and `npm install` in `api` first; in-memory store with a fake identity provider using real signatures) and `cd app && node --import tsx --test tests/*.test.ts`. `api/test/portalAcceptance.test.js` holds the cross-cutting checks from the specification (internal-information sweep over every portal screen at every level, cross-business and cross-practice isolation across all modules, audit accuracy over a whole journey, GDPR). Browser walk-throughs run against `api/portal/dev.js` (a local server with a stand-in sign-in).
