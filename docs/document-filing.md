# Document Filing (Files > Scan filing)

Scanned post goes into intake folders on the practice Mac. A small agent on that Mac reads each scan (local OCR, local
Ollama), suggests a type, client, date, destination and filename, and sends Xproflow **metadata only**. You review the
suggestions in **Files > Scan filing**. Nothing moves until you approve it; then the agent moves the file on the Mac,
into folders that already exist.

## How it fits together

```
 Xproflow app (browser)  --X-PP-Token-->  /api/docfiling/*        ("PP Filing ..." SharePoint lists)
                                               ^
 Mac filing agent  ---X-PP-Device, outbound-----┘   polls; nothing ever calls in to the Mac
   reads intake folders, OCR + Ollama on the Mac, moves files after approval
```

- **Server:** `api/docfiling/` (Azure Function). Staff routes need the normal Microsoft sign-in. Agent routes
  (`/api/docfiling/agent/...`) need the device credential from pairing.
- **Storage:** five SharePoint lists on the Practice Planner site: PP Filing Config, PP Filing Devices,
  PP Filing Jobs, PP Filing Items and PP Filing Audit. The app creates them the first time it opens after this
  deployment, like every other list. Records are scoped to `PORTAL_PRACTICE_ID`.
- **Agent:** `filing-agent/` (Node 20, no dependencies). See `filing-agent/README.md`.
- **App:** `app/src/ui/DocFiling.tsx` (review queue) and `app/src/ui/DocFilingSettings.tsx` (types, client aliases,
  agent and settings, history).

## What reaches the cloud, and what doesn't

The cloud receives:

- the file name, intake stream, size, scan date and a SHA-256 fingerprint;
- the suggested type, client, dates, reference and confidence;
- each root's status (set or reachable), never its path;
- the client folder names under the Clients root;
- the Ollama status and the agent's version.

It **never** receives:

- scans, or OCR text (unless you choose OpenAI to read the letters; see below);
- absolute paths;
- credentials.

The audit trail records who did what, plus the before and after filenames and the destination. It holds no document contents.
Server logs hold error codes only.

## Who reads the letters: Ollama or OpenAI

Under **Agent & settings > Who reads the letters** you choose what reads each letter's OCR text:

- **Ollama on the Mac** (the default). The text never leaves the Mac.
- **OpenAI**, using the same `OPENAI_API_KEY` as the assistant and letter drafting.
  - The agent sends up to 6,000 characters of each letter's text to `/api/docfiling/agent/classify`. The server passes it to OpenAI and stores and logs none of it.
  - The prompt is built on the server from your document types and client names. The agent can't supply its own.
  - Switching to OpenAI needs an explicit "I agree" tick, and the change is recorded in History.
  - The model is the one set on this page, else `OPENAI_MODEL`, else `gpt-4.1-mini`.

Fallbacks:

- If OpenAI isn't set up or fails, the Mac reads the letter itself (Ollama, then a keyword match).
- The Mac never switches to OpenAI on its own.
- `xpf-filing-agent cloud block` on a Mac stops it ever sending text to OpenAI, whatever the app says. `cloud allow` undoes it.

Each item shows **Read by** (OpenAI, Ollama, or the keyword match).

## Rules the code enforces

- **The intake stream decides where a file can go.**
  - Client: `Clients/<Client>/<Year>/<Area>`.
  - Practice: `Practice/<Area>/<Year>`. A client named in the letter is noted as linked metadata only, and the file stays practice.
  - Private: `Private/<Area>/<Year>`, in the Google Drive desktop folder only.
- **No folders are ever created.** If the folder is missing, the item goes back to review with "Folder not found on the Mac".
- **Filenames start with the date:** `YYYY-MM-DD - Party - Type - Ref.ext`, or `YYYY-MM-DD to YYYY-MM-DD - …` for a period.
  - Each type has a date rule, and the default is the issue date.
  - If the scan date has to be used, the item is flagged.
- **Nothing is overwritten.** A name clash or a duplicate fingerprint is flagged.
- **Low-confidence items stay in review** until someone ticks "I have checked this". The threshold is set under Agent & settings.
- **Approval is explicit and idempotent.** Each approval carries an id, and repeating it changes nothing.
  - The agent moves only approved items.
  - Before every move, the agent re-checks the paths against its own configured roots: no traversal, no symlink escapes, no other roots.
  - It also checks the scan hasn't changed since it was read.
- **Pairing codes** are single use and expire after 10 minutes.
  - The device credential is stored as a hash on the server and in the login Keychain on the Mac.
  - Revoke the device in the app, rotate the credential with `xpf-filing-agent rotate`, or pair again with a new code.
- **Checking is manual.** "Check folders" queues a job that the agent picks up on its next poll. The job model can take
  a background mode later.

## Setup

**No new Azure settings.** Filing reuses the client portal's server sign-in, and, only if you choose OpenAI as the reader, the existing `OPENAI_API_KEY` (and optional `OPENAI_MODEL`):

| Setting | Notes |
|---|---|
| `PORTAL_GRAPH_TENANT_ID` | already set if the client portal is set up |
| `PORTAL_GRAPH_CLIENT_ID` | the portal server app |
| `PORTAL_GRAPH_CLIENT_SECRET` | its secret |
| `PORTAL_PRACTICE_ID` | optional; defaults to `default` |

If these settings are missing, the page shows "Document filing needs …". See `docs/client-portal.md` and
`docs/connections-setup.md`.

Steps:

1. Deploy as usual (the push to main does this).
2. Open Xproflow once while signed in so it creates the PP Filing lists.
3. On the Mac, follow `filing-agent/README.md`:
   1. Install poppler and tesseract.
   2. Install Ollama and pull a model.
   3. Run `npm link` in `filing-agent/`.
   4. Set the six roots with `xpf-filing-agent roots set …`.
4. In Xproflow, go to **Files > Scan filing > Agent & settings > Create pairing code**, then run the
   `xpf-filing-agent pair …` command it shows on the Mac.
5. Run `xpf-filing-agent run` on the Mac.
6. Click **Check folders** in Xproflow, review the suggestions and approve.

Until those steps are done, nothing is connected: there's no paired Mac and no Ollama, and OneDrive and Google Drive
aren't being read. The Agent & settings tab shows what the agent actually reports.

## Not done yet

- **Sync confirmation.** The agent can report that OneDrive or Google Drive has finished uploading a moved file (`agent/sync`),
  but nothing checks this yet. Moved items show "Moved on the Mac, sync not confirmed".
- **Background checking** on a schedule. Today checking is manual only.
- **A LaunchAgent** so the agent starts at login. You set this up by hand for now.
- **Duplicate checking** covers this practice's filing records only. It doesn't search the destination folders' history.
