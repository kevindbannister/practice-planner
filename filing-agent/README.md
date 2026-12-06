# Xproflow Filing Agent (macOS)

Local companion for Xproflow Document Filing. It reads your scan intake
folders, extracts text and classifies documents **on this Mac** (local OCR and
local Ollama), sends Xproflow only metadata, and moves a file only after it
has been approved in Xproflow. It opens no network ports.

## Requirements

- macOS with Node.js 20 or later
- `brew install poppler tesseract` (PDF text layer and OCR)
- [Ollama](https://ollama.com) running locally with a model pulled, e.g. `ollama pull llama3.1:8b`
  (without Ollama the agent falls back to a local keyword heuristic and marks
  results low confidence)
- OneDrive/SharePoint folders synced locally, and Google Drive for desktop for
  the Private destination

## Install

```bash
cd filing-agent
npm link        # installs the `xpf-filing-agent` command; there are no dependencies
```

## Configure folders (paths stay on this Mac)

Folder paths are saved in
`~/Library/Application Support/Xproflow Filing Agent/config.json` (mode 600).
Xproflow only receives whether each root is set and reachable.

```bash
xpf-filing-agent roots set intake_client   "/path/to/OneDrive/Scans/Client"
xpf-filing-agent roots set intake_practice "/path/to/OneDrive/Scans/Practice"
xpf-filing-agent roots set intake_private  "/path/to/Local/Scans/Private"
xpf-filing-agent roots set dest_clients    "/path/to/SharePoint/Clients"
xpf-filing-agent roots set dest_practice   "/path/to/SharePoint/Practice"
xpf-filing-agent roots set dest_private    "/path/to/Google Drive/My Drive/Personal"
xpf-filing-agent roots list
```

Rules: absolute, existing folders only; an intake root may not sit inside or
contain another root. Destination folders (`Clients/<Client>/<Year>/<Area>`,
`Practice/<Area>/<Year>`, `Private/<Area>/<Year>`) must already exist: the
agent never creates folders.

Optional: `xpf-filing-agent model set llama3.1:8b` (otherwise the model chosen
in Xproflow settings is used).

## OpenAI (opt-in, chosen in Xproflow)

By default letters are read on this Mac. If **Who reads the letters** is set to OpenAI in Xproflow, the agent sends each
letter's OCR text (up to 6,000 characters) to Xproflow's server, which reads it with OpenAI and keeps none of it. If that
fails, the agent reads the letter here instead. To refuse OpenAI on this Mac whatever Xproflow says:

```bash
xpf-filing-agent cloud block     # or: cloud allow
```

## Pair

In Xproflow go to **Files > Scan filing > Agent & settings > Create pairing code**
The code is single use and expires after 10 minutes.

```bash
xpf-filing-agent pair --server https://<your Xproflow address> --code ABCD-EFGH --name "Office Mac"
```

The device credential is stored in the login Keychain (service
"Xproflow Filing Agent"). `xpf-filing-agent rotate` issues a new credential;
`xpf-filing-agent unpair` removes it locally. Revoke the device in Xproflow to
cut it off server-side; pair again with a new code.

## Run

```bash
xpf-filing-agent run      # poll every 15 s until stopped
xpf-filing-agent once     # process pending work once
xpf-filing-agent status   # show roots and send a heartbeat
```

Then use **Check folders** in Xproflow (Files > Scan filing). To keep it running after login, create
a LaunchAgent that runs `xpf-filing-agent run` (not installed automatically).

## What leaves this Mac

File name, intake stream, size, scan (modified) date, SHA-256 digest, the
suggested document type, client name, dates, short reference and a confidence
score; plus agent version, Ollama reachability/model names, root status and the
names of folders directly inside the Clients root. Never: file contents, OCR
text or absolute paths. The only exception is the letters' text when OpenAI is chosen in Xproflow and allowed on this Mac
(see above). Logs contain counts and status codes only.

## Tests

```bash
npm test
```
