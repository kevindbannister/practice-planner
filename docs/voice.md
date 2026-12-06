# Voice in letters and emails

The **Dictate** and **Draft from voice** buttons sit in the toolbar above the body of every letter and email (next to Bold, Bullets and Table).

To try it from a client record:

1. Open the client.
2. Go to its letters and emails tab.
3. Click **New email** or **New letter**.

## The two modes

- **Dictate** turns what you say into tidy text: punctuation, paragraph breaks, filler removed, your words, figures and tone kept.
  - The text goes where your cursor was when you started, or over the text you'd selected.
  - If you edit the text while it's being processed, the dictation goes at the end instead (and it says so).
  - It never touches the subject. **Ctrl/Cmd+Z** takes it back.
- **Draft from voice** treats what you say as instructions.
  - **Email:** you get a subject and body.
  - **Letter:** you get the body and a subject line. The address, greeting, sign-off and letterhead come from the letter's own fields, as before.
  - **Blank draft:** the result goes straight in.
  - **Draft with text in it:** you see the proposal first, with **Replace**, **Insert at the cursor** or **Discard**.
  - **Undo AI change** brings back the previous text.
  - Notes on anything to check (placeholders, missing facts) are shown with the draft.
  - If you name someone who doesn't match the client or the email address, it's flagged. The recipient is never changed.

You can **Stop** or **Cancel** at any time. Cancelling, or anything failing, leaves the draft exactly as it was.

- **Transcription fails:** **Try again** reuses the same recording.
- **The browser blocks the microphone:** the message says how to allow it.
- **Moving on mid-way:** if you move to another letter or client while it's processing, the answer is dropped rather than put into the wrong draft.

## How it works

1. The browser records audio (WebM/Opus in Chrome, Edge and Firefox; MP4 in Safari), for up to 5 minutes.
2. `POST /api/ai/transcribe` checks your sign-in, then checks the recording's type, its first bytes and its size (10 MB at most). It then sends it to OpenAI's transcription, `OPENAI_TRANSCRIBE_MODEL`, by default `gpt-4o-mini-transcribe`. If the key can't use that model, it falls back to `whisper-1`.
3. `POST /api/ai/voice` tidies the dictation, or writes the draft. Each mode has its own prompt, and the transcript is fenced off as untrusted text. For a draft, the server first reads the client from SharePoint with **your own sign-in**, and refuses if you can't open it.
   - Only the details a draft needs are sent: name, contact, greeting, open work, the email address and the sender. Tax payments, company numbers and UTRs are not sent.
   - The model returns JSON only and has no tools. The answer is checked on the server and again in the browser before it goes near the editor.
   - Speaking can't send an email, change a recipient or change a client record.
4. **What's kept:** nothing.
   - The recording and transcript exist only in memory for the request and in the open page.
   - Neither is logged or saved.
   - The microphone is released as soon as recording stops, is cancelled or the page closes.
   - Text is saved only when it's in the draft, through the composer's normal saving.

Two calls rather than one keep each step inside Azure's 45-second limit.

## Setup

| Azure setting | Needed | Notes |
|---|---|---|
| `OPENAI_API_KEY` | yes | already set if Write with AI works |
| `OPENAI_TRANSCRIBE_MODEL` | no | defaults to `gpt-4o-mini-transcribe`, then `whisper-1` |
| `OPENAI_MODEL` | no | the model that tidies and drafts, as for Write with AI |

Other requirements:

- The site's `Permissions-Policy` already allows the microphone for the app itself (`microphone=(self)`).
- The browser asks for microphone access the first time.
- On a Mac, the browser also needs microphone access under System Settings › Privacy & Security › Microphone.

## Limits

- There's no separate per-letter template picker in the composer. The "template" is the letter's letterhead, address, greeting and sign-off fields, which voice never changes.
- The demo build uses a stand-in that returns a fixed transcript and draft, so it can't show real transcription.
