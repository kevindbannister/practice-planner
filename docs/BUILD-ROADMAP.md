# Practice Planner — Build Management
_Last agreed: 6 November 2026 · Status: active working roadmap_

> This is the **single source of truth for scope, priorities and decisions**, with GitHub Issues holding actionable work. Update this document when a decision changes. Do not interpret source-code presence as proof of live readiness.

## Product structure and navigation

**Run Practice** — Home dashboard, planning (day/week/month), Action Centre, clients and groups, jobs, deadlines, checklists, communications, portal, sales, proposals, onboarding, fees, billing and practice operations.

**Deliver Work** — Bookkeeping and month-end, annual working papers, accounts production, personal and corporation tax, VAT/CIS, payroll, company secretarial, document management, review/approval and filing.

**Grow & Advise** — Management reporting, financial analysis, KPIs, profitability, cash flow, forecasting, tax/business planning, client advisory packs, opportunities and expansion of client services.

Navigation: three top-level areas, contextual sidebars; global search, alerts, settings, AI assistant accessible everywhere. Final module placement is subject to UX review; avoid duplicate competing views.

## Agreed priority order

1. **Core reliability:** Entra/M365 access, SharePoint permissions, saving, failed-write recovery, backups/restore, relationships, integrity and real-data workflow tests.
2. **Accounts and working papers:** TB import/mapping, Xero integration, journals and reconciliations, current/prior-year figures, schedules, sign-offs, usable annual accounts preparation and month-end packs.
3. **Practice workflow:** jobs, checklists, deadlines, records requests, Action Centre, cross-module statuses, approvals, follow-up, recurring work and time/billing handoffs.
4. **Reporting and advisory:** Xero-based reporting, management and annual review packs, forecasts, cash-flow, KPI insights, advisory opportunities; commercial differentiation.
5. **Tax and statutory filing:** SA100, SA800, CT600, iXBRL, Companies House filing and corresponding test/live acceptance.

**Parallel track from day one: external access.** Apply for all API credentials, software developer registration, test environments, authorisation and approvals requiring waiting periods now. Never present sandbox/test/mock as live.

## Architecture and database decision

- **Keep SharePoint Lists during iterative development.** Do not migrate yet.
- Use stable app-level identifiers and an explicit entity/relationship map; isolate SharePoint and Microsoft Graph behind repositories/adapters rather than UI.
- Track schema changes, referential integrity, concurrency, multi-list writes, permissions, migrations, restores, data retention and performance.
- **Revisit a proper database (PostgreSQL, Azure SQL or similar) only after the data model and real workflows have stabilised.** Plan migration with export/import, reconciliation and rollback; do not assume it will be a drop-in replacement.

## Definition of feature states

- **Planned:** requirements written, no confirmed implementation.
- **In development:** code exists but workflow not completed.
- **Ready for testing:** end-to-end workflow implemented, tests available, known limitations documented.
- **Ready for live use:** tested with realistic data, permissions and recovery, external services verified where relevant, and acceptance evidence recorded.
- **Blocked:** list specific dependency and next action.

For each issue include: objective; user journey; acceptance criteria; test/verification steps; dependencies; outstanding decisions; references.

## Product-level acceptance journeys

1. Lead → proposal → engagement → onboarding/AML → client/services → jobs.
2. Client records request → receive/import records → working papers → journals/reconciliations → reviewed TB → accounts → client approval → filing evidence → complete job → roll forward.
3. Monthly bookkeeping → month-end reconciliations → management reporting → advice → next actions.
4. Personal tax / CT → computation → review → signed version → supported submission → official acknowledgement.
5. Companies House change → internal checks → client approval → filing/recorded external completion → register updates.
6. Work done → time/fees → invoice → collections → practice KPIs.

## First milestone — usable core with one real test client

- Log in to production tenant and reliably load clients/jobs.
- Create/update records and demonstrate failure recovery without loss or silent corruption.
- Export backup and perform a **restore rehearsal** to test data.
- Prepare one company through trial balance, reconciliations, journals and review.
- Show statuses and overdue actions consistently in the Action Centre and planner.
- Record all missing pieces as Issues; only mark live where verified.

## Parallel external-access applications (start now)

1. HMRC XML software developer: Vendor ID, External Test Service credentials, GovTalk details for SA100/SA800/CT600, recognition/live-route clarification.
2. HMRC Developer Hub: sandbox and production access for relevant APIs, VAT and agent authorisation; agent accounts and client permission checks.
3. Companies House: software filing testing credentials and applicable presenter/credit account; clarify filing routes and transition away from XML gateway.
4. Xero: existing OAuth app, client connections/tier and scopes.
5. Xama: existing API credentials, relevant scopes/commercial entitlement.
6. Other integrations: record any approval or supplier lead times as soon as identified.

Do not store credentials, client data, authentication codes or secrets in GitHub issues.

## Focus mode (ADHD) — part of Priority 3, Practice Workflow

A per-person way of seeing and doing your own work, designed with ADHD in mind. Each person turns it on for themselves; nothing changes for anyone else, and points are private. Tracked in the Development Hub under Practice › Focus mode (ADHD), with the milestone "Focus mode (ADHD) complete". All five parts are built and ready for testing.

1. **Now card, energy matrix and points** — built (V41.1, Ready for testing). One next thing to do with Start / Done / Not now / Snooze; work in Urgent / Deadline / Admin / Creative by how soon and how much energy; My energy steers Now; points for starting and finishing, a daily target and forgiving streaks.
2. **Game, round two** — built (V41.9, Ready for testing). Levels from total points, 12 badges, boss battles for big jobs (3+ stages or 6+ hours; a hit for each stage moved on, a bonus for finishing), and a team leaderboard of this week's points that each person joins for themselves (off by default; shows only once two people have joined).
3. **Calmer screens and kinder deadlines** — built (V41.9, Ready for testing). Personal settings applied across the app while Focus mode is on: hide counts and number badges, no animation, overdue work in a calm colour counted in working days (plan cards and Focus), a Re-plan button on overdue work in Focus (jobs get a planned date; the statutory deadline never moves), larger text and a reading-friendly font (Lexend). Not yet: Show more instead of long lists outside Focus, and hiding non-urgent banners.
4. **Getting started** — built (V41.9, Ready for testing). Focus timer (minutes on and off of your choosing) that runs the job timer for jobs and adds the time to the task for tasks; a nudge anywhere in the app when a timer has run longer than you set (default 90 minutes); pick your top 3 on the first visit each day (they come first on Now, with a bonus for finishing all three); quick capture to the Inbox.
5. **Breaking work down and coming back** — built (V41.9, Ready for testing). Break it down into 5–15 minute steps (the job's remaining stages, then steps for the type of work; each becomes a task on the job or under the task); welcome back after 30 minutes away (carry on with what you started today); an optional end-of-day summary (points, tasks finished, time recorded, focus sessions, top 3).
6. **Your own four boxes** — built (V41.9). Each person names their boxes (three starting sets or their own names), what the two columns mean, and words that put work in each column. Saving warns that all work will be re-sorted and energy choices cleared, then asks them to review.

## AI assistant with memory and voice — Planned, after the current priorities

One assistant across the app that takes in recordings, notes and email, works out whether each item belongs to the person, the practice, a client or a project, keeps a memory with history and sources, and turns things into tasks and drafts for approval. Work first; personal use is limited to private tasks with a Personal label that only their creator can see. Discovery is part done and paused: decisions, research (Samsung recorder, Android sharing, transcription, our own Android app, Soundcore Work) and open questions are in `docs/ai-assistant-discovery.md`. No implementation until the specification and plan are approved.

## HMRC VAT deadlines sync — Planned, not started

Read each VAT-registered client's VAT return periods and due dates from HMRC (Making Tax Digital VAT), for clients who have authorised the practice as their VAT agent, and keep their VAT jobs in step: create or update the job for each period with HMRC's dates, mark periods HMRC shows as filed, and flag where HMRC's quarters differ from the quarter ends set in the app. Read only: nothing is submitted to HMRC. Dates from HMRC are labelled as confirmed by HMRC, separately from dates typed in by hand.

What it needs (none of it built yet): the HMRC connection asking for the read-only VAT permission as well as agent authorisations (the practice signs in to HMRC once more); the fraud prevention headers HMRC requires on every call; testing against HMRC's sandbox, then switching to production before real clients' dates appear. Today the HMRC connection only sends and checks agent authorisation requests, and VAT figures come from Xero.

## Combined inbox (in the style of Akiflow) — Planned, not started

One inbox that brings every to-do into one list to sort. Tracked in the Development Hub under Practice › Combined inbox.

- **Sources the app already has, in separate places today:** quick capture (the Task Inbox), email suggestions on Today, OneNote meeting actions and the notes inbox, client portal requests, items shared from an Android phone, and the For you notifications.
- **New sources, on the same Microsoft sign-in (no new server or cost):** flagged Outlook emails; Microsoft To Do and Planner tasks assigned to you; later, Teams messages that @mention you (needs the practice's IT admin to approve an extra permission).
- **Sorting each item, with keyboard shortcuts:** make it a task (client and due date filled in), plan it for a day, time-block it into a free calendar slot (the Plan page already writes blocks to Outlook), snooze it, or mark it not a task.
- **Plan my day:** clear the inbox, pick today's work, see it fit around meetings; an optional end-of-day check moves unfinished work to tomorrow.
- **Later:** apps outside Microsoft, such as Todoist, each with its own connection and the login kept on the app's server.
- **Rules:** items stay where they came from (sorting never marks an email read, moves it or replies); ticking an item off in To Do or Planner only if that is turned on; imported text is untrusted and shown as plain text; nothing is sent to a client.

## Working together on tasks (ClickUp and Monday.com comparison) — Planned, not started

What ClickUp and Monday.com do for tasks that the app doesn't, chosen for an accounting practice. Tracked in the Development Hub under Practice › Working together on tasks.

| Feature | Seen in | Notes |
|---|---|---|
| Comments and @mentions on tasks and jobs | ClickUp comments, Monday.com Updates | A mention becomes a For you notification with a Done button; assigned comments must be ticked off; files in comments; seen-by. Internal only. |
| Several people on a task, and watchers | Both | Watchers are told when a task changes without owning it. |
| Automations you set up | ClickUp automations, Monday.com recipes | For example: moved to Waiting on client, set a follow-up in 7 days. Internal steps only: never emailing a client, changing client records or touching Xero. |
| Files on the task | Both | Kept in the client's folder; marking up a PDF or picture later. |
| Custom statuses for each type of work | Both | Instead of the fixed set. |
| Duplicate, move and merge tasks | ClickUp | Keeping both histories on a merge. |
| Keyboard shortcuts and a command bar | Both | |
| Your own dashboards from widgets | Monday.com | **Later.** For yourself or shared with the practice. |
| Team workload across jobs and tasks | Monday.com workload view | **Later.** Hours against capacity; drag to rebalance. |

**Already covered by the app:** list, board, timeline, calendar and mind map views; saved views; subtasks; checklists; dependencies; repeating tasks; time tracking; custom fields; tags; change history; bulk changes with undo; templates; quick and voice capture; notifications with buttons (V45.54).

**Not planned:** sprints and story points (for software teams); guest boards for clients (the portal does this, and internal notes never become visible to clients automatically); docs and whiteboards (OneNote does this).

## Operating rhythm

- Track active tasks in GitHub Issues. Use issue titles with [P1] … [P5] and [Access] for parallel applications.
- Suggested workflow status: Backlog → Ready → In progress → Blocked → Review/testing → Done (represent through GitHub Projects when configured).
- Limit simultaneous main development work to 1–2 issues; external access continues concurrently.
- Every weekly review: what was completed; what passed tests; what's blocked; what changed; next 1–3 issues. Link PRs to Issues.
- Before adding modules, check whether an existing module already covers the need.
- Keep this file up-to-date when scope/priority/navigation/architecture decisions change.

## Repository evidence and caveats

Codebase includes substantial modules for planning, client lifecycle, accounts, reporting, portal, payroll, company secretarial, tax, filing adapters and tests. **Not all are live-ready.** In particular, HMRC direct filing, iXBRL and Companies House filing have explicitly documented limitations. Consult `docs/hmrc-filing.md`, `docs/cosec-phases-2-7-report.md`, `docs/client-portal.md`, and relevant tests; recheck the current main branch before relying on statements made in earlier reports.

## Decision log

- 2026-11-06: Organise navigation into **Run Practice / Deliver Work / Grow & Advise**.
- 2026-11-06: Keep SharePoint for development; migrate after database structure is proven.
- 2026-11-06: Priorities set to reliability → accounts/working papers → practice workflows → reporting/advisory → tax/filing.
- 2026-11-06: Start third-party API applications now as a parallel workstream.
- 2026-12-10: Build Focus mode parts 2–5 and personal box names; the leaderboard is opt-in per person and shows only this week's points.
- 2026-12-15: Add the **AI assistant with memory and voice** as Planned. Work first; private tasks only for personal use; any recording device feeds one voice inbox; build waits for an approved specification.
- 2026-12-17: Add **HMRC VAT deadlines sync** as Planned, not started (read-only; waits until the practice asks for it to be built).
- 2026-12-27: Built V45.56–V45.61: comments and @mentions, people and watchers, duplicate/move/merge, keyboard shortcuts and commands, your own task statuses, files on tasks, automations (internal steps only), and the combined inbox with Plan my day (flagged Outlook emails; To Do and Planner read only and opt-in). Teams mentions wait for admin approval; apps outside Microsoft are still planned.
- 2026-12-27: Build the combined inbox and the rest of Working together on tasks now; **your own dashboards** and **team workload** stay on the roadmap for later.
- 2026-12-27: Add the **Combined inbox** (in the style of Akiflow) and **Working together on tasks** (features chosen from a ClickUp and Monday.com comparison) as Planned, under Practice Workflow. Nothing built yet.
- 2026-12-09: Add **Focus mode (ADHD)** as a per-person option under Practice Workflow; points stay private and are never used to judge performance.
