# AI assistant: discovery notes

_Status: **Planned** (on the roadmap, not started). Discovery paused 15 December 2026. Nothing below is built unless the "What exists today" table says so._

The aim is one assistant that takes in what you say, write and receive, works out whether it belongs to you, the practice, a client or a project, remembers what matters (with history and sources), turns it into actions and helps before it's asked. It is a work product first.

## What exists today (checked against the code, 15 Dec 2026)

| Area | State | Where |
|---|---|---|
| AI writing for letters and emails | Exists, OpenAI only | `api/ai/index.js` |
| Voice: Dictate and Draft from voice | Exists. Browser recording up to 5 minutes and 10 MB, transcript untrusted, nothing kept | `api/ai/voice.js`, `docs/voice.md` |
| Who can use the AI | One person: `api/shared/signin.js` accepts only the practice owner's sign-in | |
| Local AI | Ollama and OCR in the Mac filing agent only | `filing-agent/` |
| Tasks, Action Centre, meetings, letters, activities, projects | Exists, professional only | `PP Tasks`, `PP Actions`, `PP Meetings`, `PP Communications`, `PP Activities`, `PP Projects` |
| Outlook calendar and mailbox | Exists, through Microsoft Graph | `app/src/lib/calendar.ts`, `mailbox.ts` |
| Proactive | Morning digest email, run by a scheduled GitHub Action | `api/digest` |
| MCP server | Exists. Practice data, one key per bot, read-only unless allowed, can create tasks | `api/mcp` |
| Memory, embeddings or a search index | Does not exist | |
| Private or personal tasks | Partly. The task model has a Personal area and an owner-only privacy rule; by design nothing stores personal tasks until the private list exists | `app/src/lib/work/model.ts`, `app/src/lib/work/privacy.ts` |
| Choice of AI provider | Does not exist | |
| Background jobs or a queue | Does not exist. Functions stop at 45 seconds | |
| Mobile app, push notifications, location | Does not exist | |

## Decisions made

1. **Work first.** The assistant is a work product. Personal use is limited to a person creating a non-work task.
2. **Private tasks.** A non-work task gets a **Personal** label and goes in its own list (for example `PP Private Tasks`) with SharePoint's "Read items that were created by the user" setting, so only its creator can see it, in or out of the app. Site owners and administrators can still see everything, so nothing sensitive belongs there. The app shows private and work tasks together, to their owner only.
3. **Private means private.** Private tasks are never shared with anyone.
4. **What it does without asking.** Private reminders are created automatically, with undo. Client tasks are created and marked "check me". Nothing outgoing (emails, letters, changes to client records) happens without a click.
5. **First user.** The practice owner alone for the MVP, with user, workspace and organisation built into the data so others can follow without a rebuild.
6. **Parked.** A personal login, a separate personal store and per-user encryption are not needed while personal use is limited to private tasks.

## Recordings: what was researched

- **Samsung Voice Recorder** can share a recording as a voice file, a text file (the transcript) or both from ⋮ › Share. Transcription needs Galaxy AI. There is no public API. Whether watch recordings arrive on the phone with their transcript is only reported by users, so it needs testing on the actual devices.
- **XProFlow in Android's Share menu.** An installed web app (from Chrome) can receive shared audio and text through the Web Share Target API, with no native app. Samsung Internet support is not confirmed.
- **Example recording** (27 Nov 2026): 76 minutes, 74 MB, AAC mono, 48 kHz. Samsung transcribed it on the phone, but the transcript is not in the audio file. Recordings this long need converting to speech quality, cutting into pieces of about 10 minutes, transcribing in the background and joining up.
- **Transcription choices:**
  - Azure AI Speech in UK South: Microsoft terms, UK data, speaker labels. The preferred route for client meetings.
  - OpenAI: already wired in. A fallback.
  - Whisper on the Mac: free, but only while the Mac is on.
- **A shared folder** (Google Drive through a service account, or OneDrive or SharePoint through Graph) can collect recordings. Client recordings belong to the practice, so OneDrive or SharePoint is preferred.
- **Our own Android app** could record, upload with an offline queue, and let you pick the client at recording time. Transcribing on the phone (Whisper) works but is slower and less accurate than the cloud, and Samsung's own transcription is not open to other apps. A Wear OS watch app is possible as a second app. All of this is a few weeks' work or more.
- **Soundcore Work** (Anker): a clip-on recorder with cloud transcription (300 minutes a month free, 1,200 on Pro). It has no public API, and the export formats are unconfirmed. Anker doesn't say which company transcribes or where. It would be used as a microphone only, with XProFlow doing the transcription.

## Recommended direction (not yet agreed)

- **One voice inbox that accepts audio, with or without a transcript, from any device.** Use Samsung's transcript when it comes with the audio; otherwise XProFlow transcribes in the UK.
- **Memory in its own database** (for example Postgres with pgvector, UK region). Practice records stay in SharePoint and are read live, never copied into memory.
- **A small background queue** for long recordings and scheduled reviews.
- **A single orchestrator** with tools and specialised prompts; no multi-agent setup.
- **The MCP server becomes the tool layer** and the optional way in for Claude or ChatGPT.
- **Phases:** the MVP uses Samsung's recorder with sharing. Our own Android app comes later; on-phone transcription and a watch app after that, if still wanted.

## Open questions for when discovery resumes

1. Transcription service: Azure UK, OpenAI or local Mac?
2. Folder or Share menu: OneDrive or SharePoint, or Google Drive?
3. What is kept: the transcript but not the audio, as suggested?
4. Consent: a "client told this is recorded" tick on meetings?
5. Client audio only through XProFlow's UK transcription, never a device maker's cloud?
6. Which phone and watch models, and does a watch recording reach the phone with its transcript?
7. Then the remaining discovery areas: understanding instructions, memory types and consolidation, retrieval, people and entities, skills, the action framework, proactive triggers, AI providers, privacy assessment, interface, integrations, cost model, and the MVP.
