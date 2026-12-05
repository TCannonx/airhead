# Airhead overhaul: a light-touch second brain — design

5 December 2026. Status: draft for the owner's approval.

This spec supersedes `docs/DESIGN.md` and `docs/superpowers/specs/2026-11-16-ai-brain.md` wherever they disagree, and replaces the Phase 18 outline in `docs/PLAN.md`.

Visual reference (the owner reviewed and approved the screens): design canvas
https://claude.ai/artifact/3xHoottKzBQZSj7Qvorpd7 — boards Capture, Today, Suggestions, Task, Settings,
Settings › Airhead and AI, Library, Note, Link, Ask, Idea, iPad handwritten note, Browser.

## 1. Intent and why

After two weeks of device testing the owner found Airhead hard to use and not worth opening:

- After saving a note or comment there was no way to tell what Airhead did with it. Results were hidden behind a vague "Sorted" chip and a collapsed receipt, decisions were spread over Capture, Today and Inbox, and the Notes box on an item did nothing at all.
- The app grew to 21 routes, 15 settings sections, up to 13 blocks on Today and about 20 concepts, built phase by phase overnight without anyone using it in between.
- Handwritten notes were unreadable in dark mode (black ink on a #1c1c1e page, about 1.03:1 contrast) and shapes could only be made by an undiscoverable hold-to-snap gesture.
- The live keep-alive has failed every day since 16 Nov (no functions were ever deployed to live), and scheduled AI jobs are silently lost for the day when one call fails.

The owner's direction for the overhaul, in their words where possible:

> The app should act as an easily used second brain. I can dump thoughts, notes, links or everyday bits of info that can be recalled upon very easily. It should create reading lists, source info based on context and structure information to be relayed based on learned and built context. It should be light touch for capturing and then easy to access information and tasks, and really provide value beyond just being a fancy notes app.

So Airhead becomes **a second brain that also handles tasks**, not a planner that happens to keep notes. The loop is:

1. **Dump.** Capture is only capture: one empty box, Save, a one-line "Saved".
2. **Airhead structures it afterwards.** Every note (handwritten too) gets a date, people, a short "about", tags, a folder and links to related notes, Obsidian-style. Pasted links are read and summarised and kept as context. Missing details become gentle, optional questions.
3. **Recall and use.** Folders, quick facts and search; Ask answers questions from your own history with dates and sources ("what did I speak with John about last week?"); Today shows events, tasks and suggestions; ideas grow into a brief that can be exported to Claude Code.

## 2. Goals

1. Capturing anything takes seconds on phone, iPad and browser and never asks a question at capture time.
2. Every capture visibly becomes something: it is findable in Library within one sort cycle, with its metadata shown.
3. Rare facts (door codes, Wi-Fi, reg numbers) come back in two taps or one search.
4. Ask answers time- and person-scoped questions from the owner's notes and cites the notes it used.
5. Pasted links become researched reading items that say why they matter to the owner.
6. An idea's collected notes, links and sketches can be exported as a project brief for Claude Code.
7. Handwritten notes are readable in any theme, easy to draw in, and get the same metadata as typed notes.
8. The pipelines run every day without the owner noticing failures; when something does fail, Settings shows it.
9. The UI has four tabs and a Settings screen of three groups; everything else is in Labs, off by default.

## 3. Non-goals

- Sharing notes or folders with other people (the app stays single-user for now; RLS stays per user).
- A general graph view of all notes. Links are shown per note (Linked, Mentioned in); a graph can come later.
- Replacing the calendar. Events, linked calendars and leave keep working; Calendar opens from Today.
- Full Obsidian compatibility (vault sync, plugins). Export already writes Markdown with front matter; that is enough.
- New AI autonomy. The AI does not gain new powers to change events or tasks on its own in this overhaul.

## 4. Anti-goals (would make this a failure even if it works)

- Capture shows anything other than the box, the capture buttons, Save and a one-line confirmation.
- Airhead edits or deletes what the owner wrote. Originals stay exactly as written (existing principle: originals are sacred).
- Questions nag: more than the daily cap, push notifications for questions, or a question that blocks saving.
- A screen where the owner cannot tell what Airhead did with a capture.
- Silent failures: a scheduled job that fails without retry and without showing up in System status.
- Losing data while hiding features. Moving a feature to Labs hides its UI; it never drops tables or rows.

## 5. Product shape

### 5.1 Navigation

- Phone: bottom tab bar with **Capture · Today · Library · Ask**. Settings opens from a gear in the header of Capture, Today and Library. Calendar opens from Today's Events section.
- iPad (768–1279 px): sidebar with the same four destinations plus Settings; one content pane.
- Browser (≥ 1280 px): three panes — sidebar (quick-capture box with Ctrl/Cmd+K, Today, Ask, Calendar, the folder tree, Settings at the bottom), a list pane (notes in the selected folder), and the open note with its properties and links.
- Routes that stay: capture, today, calendar (+ import), library, folder/:id, item/:id, notes/:id, ask, settings (+ sub-pages), trash, share (share target). Routes whose features move to Labs (insights, review, pages, topics, workshop, work) stay reachable only when the Lab is on.

### 5.2 Capture (board "Capture")

- One large text area, autofocused, placeholder "Dump it here. A thought, a note, a link, a door code…".
- Buttons: Handwrite (opens a new ink note), Dictate (iOS keyboard dictation / Web Speech where available), Photo, Paste link (shown always; pastes from the clipboard), Save.
- After Save: the box clears and a toast "Saved. Airhead will file it · View" appears for 4 s. View opens the capture's item in Library (or the Library inbox if it is not sorted yet).
- Nothing else on the screen: no recent list, no chips, no suggestions, no receipts. Today's "What Airhead did" receipt moves to the item page (5.6).
- The existing free on-device rules (link detection, confident dates) still run on save; their results appear in Library/Today, not on Capture.

### 5.3 Today (board "Today")

Three sections, in this order, each a grouped list:

- **Events**: today's events with time, colour bar and one line of prep or "leave by" when the planner has one. Header link "Calendar ›".
- **Tasks**: today's tasks (due today, overdue, Top 3 first), with a done count. "N more" expands.
- **Suggestions**: at most 2 cards inline, header "All N ›" opens the Suggestions screen. Card kinds: a question for missing detail (follow_ups), a suggested event (needs_review), an AI action needing approval, a reading suggestion for a free slot. Every card uses the same buttons: Accept / Change / Dismiss (questions show answer chips instead).

Removed from Today: brief text block, location picker, carry-over block, leave counter, Scout ideas, Evening review link, "From your plan" round-up (its lines become Suggestions or event prep lines).

### 5.4 Suggestions (board "Suggestions")

Full list of what needs the owner, with a filter (All · Questions · Suggested · Approve). Replaces Inbox's "Questions for you", "Needs your OK", "Needs a tap" and Today's suggestion and leave cards. Each card says where it came from ("From your capture: …") and why. A row at the bottom: "Done by Airhead this week · N changes · each can be undone" (the existing ai_actions log with Undo).

### 5.5 Library (board "Library")

- Search across everything (notes, people, links, quick facts, handwriting transcriptions).
- **Quick facts**: tiles with a label and a value; tap copies the value. Shows the 4 most used; "All" lists them.
- **Folders**: a list of the owner's folders with item counts and up to three subfolder names; "New folder". Built-in smart folders sit in the same list: People, Ideas, Reading list (with unread count), Meetings.
- **Recent**: the latest notes with date, folder and link count.
- A folder page lists its subfolders, then its items newest first.
- "Unfiled" (captures not yet sorted) appears at the top of Library only when non-empty.

### 5.6 Note / item page (boards "Note", "Task", "Link", "Idea")

Common layout for every item:

- Breadcrumb (folder path), title.
- **Properties**: When (the moment it happened, defaults to capture time), People (person pages), About (one line), Tags, Folder. Each is editable; AI-proposed values the owner has not confirmed show as suggestions.
- **What you wrote**: the original capture text or note, unchanged.
- **Airhead asks · optional**: at most one open question for this item, with an input and Skip.
- **Linked**: related items (task, person, note, link) with their type; **Mentioned in** for backlinks.
- **What Airhead did**: the receipt (created items, actions, with Undo), collapsed into one line once older than a day.

Type-specific additions:

- **Task**: a conversation thread. "Tell Airhead" sends a message that is sorted with the item as context (e.g. "move this to next week"), and Airhead's reply states what changed, with Undo. "Private note" adds a note Airhead won't act on (stored on the item, autosaved, shown with a dashed border).
- **Link (reading item)**: source, minutes, saved date, summary, key points, **Why it matters to you** (links to the notes it relates to), **Airhead also found** (up to 2 related sources, only when the setting is on), tags and folder, Open article / Mark read.
- **Idea**: a brief built from its linked notes (Problem, Must-haves, Open questions, Decisions so far), counts of notes, links and sketches, and **Export to Claude Code** (5.9).

### 5.7 Ask (board "Ask")

A chat-style page. Answers group facts by date when the question is about time, name the people involved, end with what is still open, and cite sources as numbered links to items (handwritten ones say so). Suggested follow-up chips. The input placeholder rotates through examples ("What's the office door code?").

### 5.8 Settings (boards "Settings", "Settings › Airhead and AI")

- Search box; Account card (sign-in, devices, Face ID); **System status** as one row (green "All systems working · sorted N min ago"; amber or red with the failing job and opens details).
- **Your second brain**: Airhead and AI · Folders and quick facts · Capture shortcuts.
- **Your day**: Notifications · Calendars · Work and leave.
- **Data and more**: Export, backup, sync · Labs.
- Every row shows its current value. Today's 15 sections map into these sub-pages; nothing is removed, only regrouped.
- **Airhead and AI** sub-page: Filing (file captures into folders; new folders: Ask me first / Automatic), Structure and questions (ask for missing details; at most N questions a day, default 3; shown only under Today › Suggestions), Links and reading (summarise pasted links; find related sources), Monthly AI budget (usage bar, cap; at the cap sorting pauses and captures wait).
- **Labs**: one toggle per hidden feature: Insights and AI costs, Scout ideas, Pages and Topics, Memory check-up, Workshop, Planner costs, Weekly review. Default off.

### 5.9 Export to Claude Code

From an Idea page (or any folder): produce a zip and a copyable prompt.

- `project-brief.md`: title, Problem, Users, Must-haves, Decisions so far, Open questions, Constraints, written by the large model from the idea's linked items; every statement ends with a source reference like `[n3]`.
- `sources.md`: numbered list of the source notes and links with dates, each with the original text.
- `sketches/`: ink pages rendered to PNG (existing `render.ts`, white paper).
- "Copy as prompt": the brief plus "Start by reading project-brief.md; ask me before deciding anything listed under Open questions."
- No direct integration with Claude Code beyond the files and the prompt.

### 5.10 Handwritten notes (board "iPad handwritten note")

- The paper is always light (#fdfcf7, dot grid) in both themes; the app chrome follows the theme. Ink colours are chosen for the light paper (black #111827, blue #1d4ed8, red #b91c1c, green #166534), all ≥ 4.5:1.
- Typed notes get the paper surface `.ah-note-page` was meant to have.
- Input: the Pencil (pointerType pen) draws; touch scrolls with native momentum and pinch-zooms; touch never draws when a pen has been seen in the session (palm rejection). With a mouse, the mouse draws.
- Performance: finished strokes are cached as paths and not recomputed per pointer move; use coalesced pointer events; only the live stroke re-renders.
- Toolbar: a vertical icon toolbar on iPad/desktop (pen, highlighter, shape, text, eraser, select, 4 colours, undo, redo at the bottom), a compact horizontal one on phone; it never scrolls out of view.
- **Shape tool** with rectangle, ellipse, triangle, line and arrow; shapes are objects with handles to move, resize and rotate. Hold-to-snap stays as a shortcut for pen strokes.
- Eraser tests the segment between samples, not just points. Text boxes become multi-line. Undo/redo covers strokes, shapes, text boxes and moves, with Cmd/Ctrl+Z.
- "Saved" indicator in both editors; titles save as you type.
- Metadata for handwriting: after 2 minutes without edits, a changed ink note is transcribed (vision, small tier, one call per changed page) so people, tags, folder and links are derived the same way as for typed notes. The summary panel shows "Read from your handwriting".

## 6. Data model changes

All migrations additive, following existing patterns (sync columns, RLS per user, Dexie version bump, SYNC_TABLES entry, pgTAP tests).

| Change | Shape | Notes |
| --- | --- | --- |
| `folders` (synced) | id, name, parent_id null, icon text, color text, sort_order, kind (`user`, `smart`) + sync columns | Smart folders (People, Ideas, Reading list, Meetings) are rows with `kind='smart'` and a `rule` jsonb so they sort with the rest. Seeded on first open: Work, Home, plus the smart ones. Max depth 3. |
| `items.folder_id` | uuid null | Set by sorting or by the owner. |
| `items.occurred_at` | timestamptz null | "When" — the moment the conversation or event happened; defaults to the capture time; AI may set it from text ("yesterday's call"). Used by Ask's date filter. |
| `items.about` | text null | One-line subject. |
| `items.meta_status` | text: `pending`, `proposed`, `confirmed` | Whether the owner has seen/confirmed AI metadata. |
| `items.type` check | add `fact` | Quick facts: `title` = label, `data.value` = value, `data.secret` boolean. Non-secret facts are searchable and used by Ask like any item. **Secret facts never reach the AI or the search index** (section 7). |
| `item_links` (synced, server-written) | id, from_item_id, to_item_id, kind (`related`, `derived_from`, `source`, `answers`), reason text, confidence, created_by (`ai`, `user`) + sync columns; unique (from, to, kind) | Backlinks = rows where `to_item_id` = this item. Owner can add or remove links (device writes allowed for `created_by='user'` only). |
| `item_messages` (synced) | id, item_id, role (`user`, `airhead`, `private`), text, capture_id null, action_ids uuid[] + sync columns | Task conversation and private notes. A `user` message creates a capture with `payload.item_id`; sorting handles it with the item as context and writes the `airhead` reply. |
| `data.link.related[]` | `{title, url, host, why}` ≤ 2 | Filled only when "Find related sources" is on. |
| `job_runs` (server only) | id, job, user_id, local_date, status (`pending`, `running`, `done`, `failed`), attempts, next_attempt_at, last_error, started_at, finished_at | Replaces claim-before-run; see section 8. |

People stay as `pages` of kind `person` linked through `page_items` (existing). Tags stay as `topics`/`topic_ids`. `memory_facts` stays as Airhead's learned memory (moves under Labs › Memory); quick facts are owner-captured `fact` items.

## 7. AI behaviour

All calls go through `_shared/ai.ts`, log to `ai_usage` and respect the monthly cap.

- **Sorting (existing `sort-batch`, extended):** for each capture, in addition to today's output, propose folder (existing folders only; a new folder is proposed as a Suggestion unless "Automatic" is set), occurred_at, about, people (existing person pages or a pending new one), tags, item type `fact` for label/value captures, and up to 5 related item ids chosen from a candidate list the function supplies (top hybrid_search hits for the capture text). The model never invents item ids; unknown ids are dropped (existing validation pattern).
- **Questions:** when "who" or "what about" is missing and the note looks like a conversation or work info, write one `follow_ups` row (existing table) with up to 3 answer options. Respect the daily cap (default 3) and never ask twice about the same item.
- **Links (existing `read-link`, extended):** keep current enrichment; add `why_it_matters` computed against the owner's notes (top related items via hybrid_search, passed as data, not instructions) and, if enabled, up to 2 related sources via the web search tool, capped per day (default 5 link researches a day).
- **Ask (existing `ask`, extended):** a first small-tier step extracts `{from, to, people[], folder}` from the question in the owner's time zone; retrieval filters chunks by `items.occurred_at` (or created time) and by person pages through `page_items`; quick facts are included. Answer schema unchanged (`answer`, `citations`), with dates grouped in the prompt instructions.
- **Handwriting:** transcription on idle (5.10) feeds the same sorting path as typed notes.
- **Idea brief:** large tier, on demand only.
- **Secret facts (owner's decision):** a fact with `data.secret = true` never has its value sent to any AI call, embedded, or written to `chunks`, `ai_usage` or logs. Only its label is sent or embedded. Capture: when the on-device rules see a label-plus-code pattern ("door code 4821#", "wifi pw …"), or the owner marks it secret, the value is moved to `data.value` before sorting and the capture text sent to AI is replaced by the label. Sorting can still file it by label. Ask and search answer secret facts on the device: a label match shows the fact card (masked until tapped) next to the AI answer; the AI never sees the value.
- **Backfill (owner's decision):** a one-off job runs existing items (and ink notes, via transcription) through the new metadata step in batches through the job ledger, within the monthly cap and logged to `ai_usage`. Results are written with `meta_status = 'confirmed'` (no review queue), stay editable, and no follow-up questions are created for backfilled items. Expected cost around €1–3.
- Untrusted content (web pages, imports) stays data, never instructions, as now.

## 8. Reliability

- **Job ledger:** scheduled jobs (brief, plan, digests, page summaries, weekly review, embeddings, link reading) are written to `job_runs` as `pending` and claimed by `scheduler-tick` one at a time. Done only after success. On failure: `attempts + 1`, `next_attempt_at` with backoff (2, 10, 30 min), at most 4 attempts, then `failed`.
- **One job per invocation:** `scheduler-tick` starts each job in its own function call (fan-out via `net.http_post`), so no invocation risks the Edge Function wall-clock limit.
- **Timeouts:** the Anthropic client gets `timeout: 60s` and `maxRetries: 2`; thinking effort set explicitly to low for small-tier structured calls.
- **Sort lock:** captures are claimed with `status = 'sorting'` + `claimed_at` (stale after 5 min) so a cron run and "Sort now" never process the same capture twice.
- **Keep-alive:** move from GitHub Actions to a Cloudflare Worker cron (free) that runs a cheap REST query against each project's database daily. Remove the live function ping until live is deployed. Keeps working without repo activity.
- **System status:** a `system_status` view (last success and last failure per job kind, AI spend this month) read by Settings; any `failed` job in the last 24 h turns the row amber, a job failed for 2 days turns it red.
- Fix BLOCKERS: replace the stale "live secrets" entry with the real cause (no release tag yet).

## 9. Build and CI changes

- CI on PRs: checks, unit, e2e (Playwright) and database tests. The `e2e sync` job (≈ 6 billed minutes) runs on merge to main and nightly, not on every PR push. Path filters skip e2e for docs-only PRs.
- The owner chose to have all six stages built unattended, back to back, in the usual CLAUDE.md way (one task per PR, auto-merge when the rules allow). CLAUDE.md's release gate (section 4b) still applies to every stage, and each stage ends with a release PR to dev and a BLOCKERS entry for device testing.

## 10. What moves, what stays, what goes

- **Moved to Labs (UI hidden, data and jobs kept, jobs paused when the Lab is off where it saves AI cost):** Insights and AI costs, Scout, the Pages index with project/place/series pages, Memory check-up, Planner costs, Weekly review. (Workshop is folded into Idea pages, 5.6 and 13.)
- **Kept, folded in:** planner reminders (prep and leave-by lines on Today events and notifications), follow-up questions (as Suggestions), AI actions (Approve cards and Done by Airhead), lists (as a smart folder "Lists"), calendar import, leave.
- **Removed from the UI:** the Inbox tab (replaced by Suggestions and Library's Unfiled), Capture's recent list and chips, Today's extra blocks (5.3).
- No tables are dropped.

## 11. Stages (order to build; each ships to dev, all built in one unattended run)

1. **Fix what's broken:** ink paper and colours, keep-alive to Cloudflare, job ledger with retries, timeouts, sort lock, System status row.
2. **New shell:** four tabs, capture-only Capture, Today with three sections, Suggestions screen, grouped Settings with Labs.
3. **Second-brain data:** folders, quick facts, metadata columns, item_links, sorting that fills them, Library and the note page (properties, Linked, Mentioned in, one question), then a one-off **backfill** of existing items through the job ledger (section 7).
4. **Recall:** Ask with date/person filters and facts; search across everything; browser three-pane layout and Ctrl/Cmd+K capture.
5. **Links and handwriting:** link "why it matters" and related sources; ink transcription on idle; shape tool, palm rejection and performance work.
6. **Task conversation and Idea export:** item_messages, Tell Airhead / Private note, idea brief and Export to Claude Code.

## 12. Success criteria

- The owner captures daily for two weeks after stage 3 and can find any captured fact in under 10 seconds.
- Every capture shows folder, date and at least one of people/about/tags within 10 minutes of saving when online.
- Ask answers "what did I talk about with <person> last <period>" correctly on the owner's real data, with citations, in the ai-eval suite.
- Zero days with a lost scheduled job in System status over two weeks; keep-alive green every day.
- Handwriting has ≥ 4.5:1 contrast in both themes (automated check), and the shape tool works with Pencil and mouse (manual checklist).

## 13. Calls made by Claude (not yet confirmed by the owner)

- New folders: Airhead **asks first** by default (a Suggestion), with a setting for automatic.
- Four tabs (Capture, Today, Library, Ask); Calendar opens from Today; Settings opens from a header gear.
- The existing planner, autonomous AI actions and weekly review are kept but secondary; Weekly review and the cost screens go to Labs.
- Notes stay private to the owner; no sharing in this overhaul.
- Quick facts are a new item type `fact` rather than `memory_facts`.
- Daily caps: 3 questions, 5 link researches with web search.
- The Phase 18 outline is replaced. Its items not covered here (Shortcuts capture pack, place-based automations, Today timeline) are dropped for now and listed as later ideas in PLAN.md.
- "Find related sources" uses the Anthropic web search tool and is on by default within the cap.
- Ink transcription runs automatically after 2 minutes idle (small vision call per changed page).
- Person pages and topic (tag) pages stay core: tapping a person or tag opens its page (summary, linked items, collated reading). The "Pages and Topics" Lab hides only the Pages index and project, place and series pages; their nightly jobs keep running.
- The Idea brief replaces the Workshop: it reuses Workshop code and data, existing drafts show on their Idea page, and sorting's "workshop this?" suggestion becomes "Add to idea". The Workshop Lab is dropped.

## 14. Left to the builder

- Exact component structure, file names and state management.
- Icons, spacing and copy within docs/UI.md's rules.
- Prompt wording and schema field names, following existing `_shared/prompts` and `_shared/schemas` patterns.
- Whether smart folders are rows or computed views, as long as they appear in the same list.
- The Cloudflare Worker's exact query and secret handling (no secrets in the repo).
