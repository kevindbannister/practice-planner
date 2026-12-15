# Client meeting notes: capture, phone sharing, AI and OneNote

Where meeting notes come from, where they are kept, and what the AI and OneNote sync do. Built in V45.10 to V45.13.

## Where notes are kept

- Each note is a row in the **PP Meeting Notes** list: which meeting and client, where it came from (typed, upload, shared from a phone, OneNote), the text and where that text came from (typed, read from the file, read by AI, OneNote).
- Original files (photos, PDFs, Word files, OneNote pictures and handwriting) are saved in the practice site's document library under `Client meeting notes/<client>/<year>/<date> <meeting>`. Notes not yet filed are in `Client meeting notes/Inbox`.
- Everyone who can use XProFlow can see the notes. Nothing here is shown on the client portal.

## Ways in

| Way in | How |
|---|---|
| Typed | **Write a note** on the meeting |
| Photos and files | **Add photos or files** on the meeting or the notes inbox (up to 10 files, 25 MB each; not audio) |
| From a phone | Install XProFlow on the phone (Add to Home screen), then **Share → XProFlow** from Samsung Notes, Photos, Files and so on. The share is held on the phone until it's saved to a meeting, the inbox or a task. |
| OneNote | See below |

Phone sharing uses the Web Share Target standard. It has been tested in a desktop browser emulating a phone, **not yet on a real Android phone**: try sharing a Samsung Notes PDF and a photo from your phone before relying on it. iPhones don't support sharing into web apps.

## The AI

- With **Let the AI read new photos and handwriting, and tidy up, on its own** ticked on a meeting (on by default), new photos, PDF pages and OneNote handwriting are read by the AI, and the meeting is tidied up once into a summary, decisions, actions and "What else the AI noticed" (proposals, risks, concerns, opportunities, objectives, changes, questions). Untick it to do this only with the buttons.
- Text the AI reads is marked **Read by AI**: check it against the original.
- Actions stay suggestions until someone ticks them to make tasks. Nothing is emailed or changed elsewhere because of what a note says; the AI is told that notes are data, not instructions.
- The AI uses the practice's existing OpenAI connection (the owner's sign-in only). Up to 6 images per note are sent; nothing is kept by XProFlow beyond the text written back.

## OneNote

Setup is in `docs/setup-microsoft.md`, Step 8.

- **Notebook:** one shared notebook, **Client Meetings**, on the practice SharePoint site. Section **Meetings** holds pages started from a meeting in XProFlow (**Notes in OneNote** on the meeting). Section **Inbox** is for pages you start yourself in OneNote; they arrive in the notes inbox to be filed.
- **When it syncs:** when XProFlow opens (if it hasn't synced in the last 15 minutes), every 15 minutes while it is open, and with **Sync now**. There is no background server, so nothing syncs while XProFlow is closed. OneNote has no change notifications, so XProFlow checks each page's last-changed time.
- **What is copied:** the page's typed text, its pictures (up to 10), and pen strokes drawn as a black-on-white picture "… handwriting.png", which the AI can read.
- **Never overwritten:** if text has been corrected in XProFlow and the page then changes, the correction is kept and the note says **Changed in OneNote**, with **Use the OneNote version** to take the page instead.
- **Never deleted:** if a page is deleted or can't be reached, the note stays and says **Removed from OneNote**. XProFlow never edits or deletes a OneNote page; it only creates pages.
- **Permission:** Notes.ReadWrite.All (delegated), so each person sees only notebooks they can open in SharePoint.

### Verified and still to verify

- Verified with the demo's stand-in for OneNote (automated browser test `e2e/specs/onenote.mjs`) and unit tests (`tests/oneNote.test.ts`).
- **Not yet tried against the real OneNote service.** The calls follow Microsoft Graph's OneNote API (`/sites/{site}/onenote/notebooks`, `/sections/{id}/pages`, `/pages/{id}/content?includeinkML=true`, `/resources/{id}/$value`), but Microsoft's documentation couldn't be checked from the build environment. On first use, check: the notebook appears on the site; a page started from a meeting opens; typed text, a picture and some handwriting come back after **Sync now**.
- Samsung Notes can't be read directly. Share a page from Samsung Notes as a PDF or image instead.

## Costs

No new services or servers. The OneNote notebook and files use the practice's Microsoft 365 storage; the AI is charged per use on the practice's existing OpenAI account.
