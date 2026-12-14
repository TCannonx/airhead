# Changelog

One line per merged PR, newest first.

- release: Stage 3 (second-brain data) on dev: TEST-MATRIX, MANUAL-CHECKLIST, BLOCKERS and UI.md for folders, quick facts, item properties, links and the backfill (Task 21.9)
- feat(backfill): older notes are filed as confirmed by the scheduler, one batch of 25 an hour through the job ledger (folder, about, when, tags, people, links; never a question); unreadable ink notes are set pending; secrets stay out of the AI and older captures are masked; System status shows "Filing older notes"; Settings shows how many are left (Task 21.8)
- feat(item): the item page shows a breadcrumb, Properties (When, People, About, Tags, Folder, each editable and confirmed on save; "Suggested by Airhead" with Looks right while proposed; a person with a page opens it), What you wrote (the capture text unchanged), "Airhead asks · optional" (one question at most, with Skip), Linked and Mentioned in (both directions with type and reason, Remove, Link to…) and What Airhead did folded to one line after a day; note pages get the breadcrumb, Properties (folded above the editor), the question and links; a fact page shows its card and a Secret switch (Task 21.7)
- feat(folders): a folder page at `/library/folder/:id` (breadcrumb, subfolders, items newest first; Rename, New subfolder above depth 3, Delete for your own folders; smart folders list by rule, People lists person pages), Settings › Folders and quick facts (tree with Rename, Move limited by depth and cycles, reorder, Delete, and a link to the quick facts), Filing and "Structure and questions" in Airhead and AI, and a "New folder: <path>" Suggestion card per proposed path with Accept, Change (edit the path) and Dismiss (Task 21.6)
- feat(facts): quick facts in Library (the 4 most used as tiles: a tap copies the value, a secret tile shows •••• until tapped and then shows it for 10 s; New quick fact with a Secret switch; All facts at `/library/facts`), in search (a fact card, found by its value only when it is not secret) and in Ask (matching fact cards shown next to the answer, matched on the device; the question goes to the server alone) (Task 21.5)
- feat(library): Library shows Folders (the six starting folders seeded on first open after the first pull, each with its item count and up to three subfolder names, Reading list with its unread count, and New folder with only parents that have room), Recent (the 10 newest items by When with date, folder and link count, and All ›), and the old Everything list with its filters moves to `/library/all` (Task 21.4)
- feat(facts): secret facts stay off the AI: "door code 4821#" is saved on the device as a secret quick fact and the capture keeps only its label (answers to questions too); sort-batch checks Shortcut and bookmarklet captures and the corrections block before any search, embedding or prompt and makes the fact from code (`fact="true"` captures get meta only); embeddings index a secret fact by its label alone; facts are never linked to pages or read by page summaries; `items_secret_fact_guard`, `apply_sort_batch` v9, a canary over every digest function ; a photo caption, a link's words or several lines of text keep their text with the value masked (never inside a link) ("wifi pw: •••") beside the fact, on the device, at ingest and in sort-batch; read-link masks the note (migration 0066, Task 21.3)
- feat(sorting): sorting files each capture (an existing folder, or a new-folder proposal under "Ask me first" / new folders under "Just do it"), gives it an about line, when it happened and up to 5 related links from search candidates, links items found in a note back to it, reads quick facts, and asks at most one question per capture (3 options, never after an answer, within the daily cap); prompt sort-batch.v9, `apply_item_meta` and `apply_sort_batch` v8, device writes keep proposed metadata too (migration 0065, Task 21.2)
- feat(data): folders (seeded Work, Home and smart People, Ideas, Reading list, Meetings), item links, item `folder_id` / `occurred_at` / `about` / `meta_status`, the `fact` type, Dexie v16, shared `linkId` and brain settings readers; device pushes are repaired, never refused (migration 0064, Task 21.1)
- fix: Stage 2 final review: the evening review push opens Today; Weekly review and Planner costs open Insights on their own; person and topic pages stay core and Pages links follow the Lab; Today and Suggestions always lead to Done by Airhead; every capture has a receipt screen (`/library?capture=`); toasts pause on hover and focus, Undo keeps 8 s; Dictate says it is listening; Today waits for the day before showing sections; Suggestions goes back to Today; more Notifications search words; a test that every push url opens a real page
- release: Stage 2 (new shell) on dev: test matrix rows, manual checklist section and BLOCKERS entry (Task 20.8)
- feat(settings): Settings is three groups (Your second brain, Your day, Data and more) with search, an Account card, the system status row, current values on every row and eight sub-pages; the monthly AI budget moves to Airhead and AI, Scout and Check-up sit under their Labs, Work and leave links to the leave page and holds the location picker, the AI limit message points to Settings › Airhead and AI (Task 20.7)
- feat(library): Library gets Unfiled (captures waiting to be filed, Sort now, Sort as, Retry, changed-notes count) at the top and To flesh out below it; the Inbox feature folder goes, Suggestions no longer lists waiting captures, the Saved toast's View opens Library when there is no item yet (Task 20.6)
- feat(today): Today is three sections: Events (Calendar ›, one prep line per event), Tasks (Top 3, due today, overdue; done count and N more) and Suggestions (two cards, All N ›); the brief, location picker, carry-over, leave counter and Evening review link leave Today, Scout ideas sit below when that Lab is on (Task 20.5)
- feat(suggestions): one list of what needs you (questions, suggested, approve) with Accept / Change / Dismiss, a filter, and Done by Airhead this week with Undo; sidebar Suggestions entry, Today badge read aloud (Task 20.4)
- feat(capture): Capture is only capture: one box, Handwrite, Dictate, Photo, Paste link and Save, a 4 s "Saved. Airhead will file it" toast with View; the receipt moves to the item page (Task 20.3)
- feat(shell): four tabs (Capture, Today, Library, Ask), Settings gear in the header, Today badge counts suggestions and unfiled captures, `/inbox` redirects to `/suggestions` (Task 20.2)
- feat(labs): six Labs toggles (off by default) gate Insights, Pages, the weekly review page, Scout, Memory check-up and Planner costs, and pause the Scout and weekly review jobs (Task 20.1)
- fix(stage1): final-review fixes: AI failures make scheduled jobs fail and retry, a dead last attempt ends failed, per-call AI timeouts within the wall clock, nudge stats, Scout and re-planning under the one-AI-job-per-tick guard, keep-alive calls a `keepalive` RPC anon may run, the status row warns when background jobs stop, and e2e sync tests skip only docs-only PRs (migration 0063)
- release: Stage 1 (fix what's broken) on dev: test matrix rows, manual checklist section and BLOCKERS entry (Task 19.9)
- ci: e2e sync tests run only when a PR touches sync-related paths (steps skipped otherwise, required check still passes) and nightly on main (Task 19.8)
- fix(keepalive): Supabase keep-alive now runs from a Cloudflare Worker cron (secret `KEEPALIVE_TARGETS`, see BLOCKERS) and the GitHub check skips live until a `v*` release exists (Task 19.7)
- feat(settings): system status row at the top of Settings shows whether background jobs, sorting and AI are working, from a new `system_status()` function (migration 0062, Task 19.6)
- fix(sort): sorting claims its captures so two runs never overlap (Task 19.5)
- fix(ai): AI client waits at most 40 s with one SDK retry, and small-tier calls default to low effort (Task 19.4)
- fix(scheduler): scheduler-tick runs jobs through the ledger so a failed job is retried, and runs at most one AI job per tick (Task 19.3)
- feat(scheduler): job ledger in the database: scheduled jobs are running, done or failed with attempts and a retry time (2, 10, 30 minutes, 4 tries), via `claim_job` and `finish_job` (migration 0060, Task 19.2)
- fix(notes): handwriting is drawn on light paper in every theme, so black ink no longer vanishes in dark mode; ink colours and the paper live in `src/lib/ink/paper.ts` (Task 19.1)
- fix(test): agenda empty-state test pins its date, so Christmas no longer breaks it every December.
- release: phase 16 (every link becomes an explained reading item, unreadable ones say why, topics that collate themselves, Library → Topics, reading suggestions in free slots) on dev
- test(ai-eval): reading cases for the real model on dev: a link inside a sentence is explained with type, summary, topics and why it was saved; a fifth link updates its topic page with a note for every link; an unreadable link says why (Task 16.8)
- feat(library): Library → Topics: every topic with three or more saved links, newest first; a topic shows its summary, each link with what it adds, where sources agree or differ, open questions and a next step, with Collate, Send to Workshop, Rename and Merge (Task 16.6)
- release: phase 17 (outcome statistics, timing preferences learned from snoozes, the weekly review on planner data with proposals for your OK, planner costs in Insights) on dev
- feat(reading): a topic you keep feeding collates itself: from 3 saved links its page gets a running summary, one line per link on what it adds, where sources agree or repeat, open questions and a next step; each new link updates it, removing one rebuilds it (migration 0055, Task 16.5)
- feat(learning): when you keep moving the same reminder the same way (3 of the last 5 times), Airhead learns it as an everyday fact you can see and remove in Settings → Memory, e.g. "Packs the training bag in the morning, not the evening before"; the planner uses it, and a fact contradicted three times is archived (migration 0058, Task 17.2)
- feat(insights): Planner costs: the last 14 days of planning cost by day and run kind (evening, morning, re-plan), look-ups used, and how many days the defaults carried (Task 17.4)
- feat(review): the weekly review now looks at how the planner did (its runs, what you did with its reminders, what slipped and why) and next week's commitments against free time, and may propose moving, splitting or dropping a task; each waits under "Needs your OK" and nothing changes until you approve (prompt review.v2, migration 0059, Task 17.3)
- feat(reading): a saved link joins your existing topics by name, then by meaning, and only makes a new topic when nothing is close (Task 16.4)
- feat(reading): every saved link is read and explained: kind, reading minutes, a three-line summary, up to five key points, why it was probably saved (from your own words around it), up to three topics and who or what it mentions; a page that cannot be read says why in plain words and costs no AI call (Task 16.2)
- release: phase 15 (morning refresh, the brief from the plan with "Left out", re-plan on change, digest delivery with per-kind settings, app badge and declarative push) on dev
- feat(learning): each night Airhead counts what you did with its reminders over the last 8 weeks (acted, snoozed, dismissed, ignored, and how far you usually snooze), per kind and per repeating event, place and person; no AI (migration 0057, Task 17.1)
- feat(plan): the evening planner suggests up to two saved links to read in a free slot that suits their length (commute, lunch, evening or weekend), always in the digest, and may mention one topic you keep feeding in the morning digest (prompt plan.v3, migration 0056, Task 16.7)
- feat(reading): a reading item shows what kind of page it is, its minutes, summary, key points, why you saved it and its topics, in the Library list and on its page; an unreadable link shows why, with "Open anyway" (Task 16.3)
- feat(capture): every link in a note becomes its own reading item, wherever it sits in the text, while the rest of the note is still sorted as written; the same link saved again (even with tracking parameters) joins the first item and records the new capture (Task 16.1)
- feat(notifications): the installed app's badge shows overdue tasks plus open questions; push messages also carry WebKit's Declarative Web Push fields so Safari can show them without the service worker (needs the APP_URL secret) (Task 15.5)
- feat(notifications): digest delivery: reading suggestions and open-ended follow-ups never arrive as their own notification; they are listed in one "From your plan" round-up with the morning brief or the evening review, whichever comes first; Settings → Notifications → Planner reminders sets each kind to as planned, notification, digest or off (Task 15.4)
- feat(plan): re-plan on change: an event or task that is changed, snoozed or whose reminder was missed gets new defaults at once and, when the planner is on and it has been quiet for 5 minutes, a small re-plan of just those items (at most 10 a run, 6 runs a day; beyond that the defaults stand until the evening) (migration 0054, Task 15.3)
- feat(brief): the morning brief is built with the plan: Today shows "From your plan" (what to prepare, clashes, tasks ready today, one reading pick) and a "Left out: …" line whenever the planner had to leave something out; the code-built fallback keeps it (prompt brief.v2, Task 15.2)
- feat(plan): a morning refresh 20 minutes before the brief re-plans only what changed since the evening (and new events from linked calendars); when nothing changed it makes no AI call (migration 0053, Task 15.1)
- release: phase 14 (history: day and month summaries, pages for series, topics, places, people and projects with nightly summaries, look-ups for the planner, Ask Airhead reads pages, Library → Pages) on dev
- feat(ask): Ask Airhead also reads the running pages of the people, places, projects and topics its sources belong to, for background over time; answers still cite your own items (prompt ask.v2, Task 14.9)
- feat(plan): the evening planner reads recent history (the last 3 day summaries, 2 weekly and 1 month summary) and may look up up to 4 things: what was prepared last time for a repeating event, the page about a named person, place or project, or anything done before (prompt plan.v2, Task 14.8)
- feat(ai): an AI call can now use look-ups: the model may ask for up to 4 searches of the person's own history before it answers; each result goes back as a data block, every round is logged in AI usage, and a failing look-up is told to the model rather than stopping the call (Task 14.7)
- feat(library): Library → Pages: every page by kind (repeating events, topics, places, people, projects) with its summary, dated facts and items, and Rebuild, Rename and Archive; an item shows the pages it belongs to (Task 14.10)
- feat(history): three look-ups the planner can call: search history (by meaning and keyword, with dates and types), a page by kind and name, and earlier occurrences of an event with what was prepared and what was done with its reminders; compact rows only (migration 0052, Task 14.6)
- feat(history): page summaries: each night at 03:30 pages whose items changed get a refreshed summary (at most 150 words) and up to 8 dated facts from one small AI call, built on the existing summary; a Rebuild request starts from every item; at most 20 pages a night; people only once approved (migration 0051, Task 14.5)
- feat(history): sorting notices the people and projects a note is about (up to 5 per capture, prompt sort-batch.v8) and links the items to a page for each by name; a new person page waits under Settings → Memory → "People Airhead noticed" (Keep a page / Not a person) (migration 0050, Task 14.4)
- feat(history): pages built by code: one per repeating event or series, per topic, and per place with 3 or more events, kept in step as items change (a queue drained every minute); synced, and the owner may rename or archive one (migration 0049, Task 14.3)
- feat(history): month summaries: after a month ends, a short record of it (at most 150 words) from its weekly digests in one small AI call, or "Nothing recorded." with no call; a month is rebuilt from its weeks when one of their digests changes (migration 0048, Task 14.2)
- feat(history): day summaries: each night at 03:10 a short record of yesterday (what was captured, done, attended and missed, at most 120 words, with the items it came from) from one small AI call, or "Nothing recorded." with no call; a summary whose items change within 30 days is rebuilt from sources the next night (migration 0047, Task 14.1)
- release: phase 13 (the planner: default timings on save, the evening AI planner with checked nudges, "Why now?", snooze from a notification, real-model timing cases) on dev
- fix(plan): moving, closing or deleting an event or task cancels the AI's reminders worked out for the old time, and the defaults for the new time take over within a minute (no "time to leave" for an hour that no longer holds); a dismissed reminder is never brought back (migration 0046)
- test(ai-eval): the real-model check on dev now also runs five planner timing cases in the owner's words (training bag the evening before, dentist at 2, a Friday form with no time, an early leave in quiet hours, an empty day), checking kinds and time windows; still only when a prompt or case changes, or once a day (Task 13.9)
- feat(plan): "Why now?" on the item page and event details (what to prepare, each upcoming reminder with its time, reason and whether it came from Airhead's defaults, the AI or you); a tapped planner notification opens the item with a snooze sheet (in an hour, this evening, tomorrow morning, pick a time, Done, Not needed); a reminder untouched for 12 hours counts as ignored (migration 0045, Task 13.8)
- feat(plan): the evening planner runs each day at 18:00 local (Settings → Today: "Plan my day at" and a switch to turn it off; defaults still apply); 90 minutes later, a day with no successful plan is recorded as carried by the defaults (Task 13.7)
- feat(plan): the evening planner (`plan-day`): one small AI call plans tomorrow and anything that needs lead time, its nudges checked in code (no prepare inside 45 minutes, no pushes in quiet hours except leave and do, at most 3 per occurrence, the daily cap) and applied in one transaction with reasons; a daily planning cap (€0.15) leaves the defaults standing (migration 0044, Task 13.6)
- feat(plan): planner digest: tomorrow in full plus anything later in the week that needs lead time (prep, a prep rule, travel, over an hour of effort), with linked calendars, work location, pending nudges and current plans, soonest 60 kept (migration 0043, Task 13.5)
- fix(brief): the morning brief no longer sends a same-day prep nudge for anything starting within 2 hours of the brief (no more 07:30 "pack your bag" for 08:00), nor for anything the planner already prepared the evening before; the brief text still mentions it (Task 13.4)
- fix(dev): `ship.py logs` follows the log redirect without the token (it got HTTP 401) and shows the lines around each error instead of the job's teardown; Python caches are ignored
- feat(plan): defaults applied on save: a new or changed event or task gets its prepare, leave and do nudges within a minute (plan queue drained by the scheduler tick), never replacing an AI or owner nudge; time-to-leave and do-now nudges come through quiet hours (migration 0042, Task 13.3)
- feat(plan): plan tables: `item_plans` (synced, read-only on the device), `plan_runs` with a daily view for Insights, nudges gain reason, source, delivery, run and outcome columns and the kinds prepare, leave, do, follow_up, reading; nudges now mirror to the device (migration 0041, Task 13.2)
- feat(plan): default nudge timings in code: prepare the evening before (20:30) for anything before noon, 3 hours before otherwise, never inside 45 minutes of the start; leave at start minus travel minus 10; do at a task's due time (Task 13.1)
- chore(dev): `scripts/dev/ship.py` opens, watches, reads logs of and squash-merges PRs through the GitHub REST API without `gh`, with its own tests in CI (Task 13.0)
- fix(sync): a sync run stuck far past its time limit is dropped by the next trigger of any kind (app open, the minute timer, a write), not only by Sync now; each device keeps a sync log (Settings → Sync → Sync log) and sends it to the server so a quiet sync can be diagnosed without asking (migration 0040)
- release: phase 12 (trust: questions, planning steps, receipts, Notes handled) on dev
- fix(sorting): a full batch now has room for its answer (16,000 output tokens, was 8,000); with Phase 12's steps, quotes and questions a big batch could be cut off and fail every time, leaving captures unsorted; an unreadable answer is now logged with its reason
- test(ai-eval): a new owner-style case for the real-model check ("Need to get Mam a birthday present before the 20th, not sure what yet" needs a planning task due before the 20th and a question)
- fix(sorting): a planning task always comes with a question; a placeholder on stated days is a confident event; an unclear move is still a move with choices, never a question; the evaluator counts a suggestion as not dropped (Phase 12 tuning)
- feat(insights): "Notes handled": notes acted on of all captured in 30 days, questions open, answered and dismissed, the correction rate, and "Not acted on: N" that opens into the list with Send to Workshop (Task 12.5)
- test(ai-eval): completeness checks on the real-model evaluator (Christmas: event, planning task before the first Friday, a specific question, nothing dropped; haircut, birthday, quiz and shopping ask nothing) and two new owner-style cases (car insurance, team night out); sorting no longer asks beside a clear action, and the prompt says never to ask instead of acting (Task 12.4)
- feat(capture): "What Airhead did" on every capture (Capture → Recent, Inbox, the item page's "From your note"): one line per item made, action (with Undo), question, Workshop note, or "Kept as written, not acted on", each with the words it came from; "Waiting for AI sorting (next check by HH:MM)" before sorting (Task 12.3)
- feat(inbox): "Questions for you" in the Inbox (quick answers, a text box, Dismiss), open questions on the item page and a Today card; an answer is a capture linked to its question that the next batch adds to the item (with Undo) and acts on, one more round at most; Dismiss records a correction (Task 12.2)
- feat(sorting): a note that implies more work gets a planning task with checklist steps, due before the first occurrence (or in 3 days), and up to 3 specific questions with quick answers in the new synced `follow_ups` table; clear notes get none; prompt `sort-batch.v7`, `apply_sort_batch` v7 (Task 12.1)
- docs: Phase 12 spec and plan, "Trust: every note counts" (questions, planning steps, receipts, completeness checks)
- release: phase 11 (calendar, AI everywhere, Send to Workshop, new look) on dev
- feat(ui): Settings panels (Work, Memory, Today, linked calendars, capture tokens, sharing, notifications, Scout, app lock), sign-in, lock screen, loading screen and Share page on the shared components; on/off settings are switches, working days are chips, small fields are 44 px on phones; e2e at phone and desktop with axe, sign-in and signed-in Settings checked against the real server (Task 11.U4)
- feat(ui): Library (items, search, item page, lists, trash, Ask), Insights, notes (a paper-like note surface, a calmer ink toolbar with 44 px tools), the Workshop and Work and leave on the shared components; the leave form opens in the shared sheet on the Work page too; e2e at phone and desktop with axe (Task 11.U3)
- test(e2e-sync): a row in every synced table goes from device A through real PostgREST to device B (taken from the sync engine's table list, so a new table without coverage fails), and a capture token made in Settings saves a capture through the real ingest-capture until it is revoked, then gets 401 (TEST-MATRIX gaps 12 and 16)
- test(e2e-sync): background sorting with no tap (the scheduler's SQL → pg_net → sort-batch with the Vault service key → the other device) and the monthly AI limit end to end (batch skipped, capture stays Unsorted, Sort now explains); CI puts the local URL and demo service key in Vault and stops pg_cron's own schedules (TEST-MATRIX gaps 6 and 19)

- feat(ui): Capture, Today, Inbox (AI actions, proposals, Undo) and the Evening review on the shared components: grouped lists, shared buttons, empty states, 44 px touch targets on phones, calmer colours in light and dark; e2e at phone and desktop with an axe check (Task 11.U2)
- test(functions): handler tests for every Edge Function: request handling moved from each `index.ts` into a tested `handler.ts` (behaviour unchanged), covering CORS preflight, methods, missing tokens, service-only refusal of user tokens, other users' ids and bad JSON (TEST-MATRIX gap 8)
- test(ai): contract test for every AI call: ask, workshop flesh-out and turn, morning brief, weekly review, import, summarise (typed and handwritten), suggest-leave, check-contradictions and Scout's web search now go through the real SDK to the stand-in AI, which answers each from the saved fixtures and refuses a saved answer that no longer fits the schema (TEST-MATRIX gap 2)
- fix(brief): the morning brief no longer mentions an occurrence of a repeating event that was deleted or changed on its own (migration 0038 passes the series' exceptions)
- feat(calendar): repeating events done right: editing, moving (drag) or deleting one occurrence asks "This event / This and following / All events", as in Google and Apple Calendar; one event becomes an exception plus a one-off linked to the series, "this and following" ends the old series the day before and starts a new one; the details sheet's Delete asks the same instead of deleting the whole series; reminders and the calendar feed skip deleted occurrences; repeat in words everywhere ("Every Thursday until 31 Dec") in details and agenda rows; e2e proof that a change made on one device shows on the other (Task 11.5)
- feat(calendar): faster adding: a quick-add box on the calendar reads "Quiz every Thursday 8pm-12pm", "Dentist Fri 3pm" or "Niamh's birthday 11/11 every year" with the same rules as Capture and shows a live preview (title, when, repeat in words, calendar) before Enter saves it (with Undo); More options opens the form filled in; one tap on an empty slot in Day or Week makes an hour-long event there (phone too), and the phone month has Add event for the chosen day; the form now sets repeat (daily, weekly on chosen days, monthly, yearly, every N), when it ends (never, on a date, after N times) and shows the rule in words (Task 11.4)
- fix(sorting): birthdays and anniversaries always repeat every year, even when the AI leaves the repeat out (seen in the real-model check: "Niamh's Birthday 11/11" once came back as a one-off)
- fix(sorting): from the first real-model check of the owner's requests (13/14 passed): "8pm-12pm" always sets an end time (midnight); a placeholder on set days becomes a repeating event; a repeating task with set days is first due on one of those days ("every Friday" no longer starts on a Tuesday); the dev evaluator now saves its report (cost was not a number) so it stops re-calling the model every 30 minutes
- feat(calendar): easier viewing, find and filter: tapping an event opens its details first (when, repeat in words, calendar, reminder, prep reminders, location, notes, Open notes; Edit, Delete with a check, Send to Workshop; linked calendars and holidays read-only); Day / Week / Month / Agenda switcher remembered per device; red now line, opens at the current time, Today, previous / next and swipe; period titles ("9–15 Nov 2026"); phone month with dots and the day's list; 30-day agenda with sticky day headers that loads more; event search past and future; a Calendars panel with colours and a visible "hidden" notice; e2e proof that events made on one device show in every view on both (Tasks 11.3, 11.6, 11.7)
- feat(ui): UI foundation, part 2: new app shell (iOS-style tab bar with an Inbox count badge, sidebar on iPad and desktop, grey canvas and white panels in light and dark), every page title uses the shared header and moves into the phone's top bar once scrolled, Settings rebuilt on the shared components (Task 11.U1)
- feat(ui): UI foundation, part 1: design tokens for light and dark (grey canvas, white surfaces, indigo accent, SF Pro type scale), shared components (buttons, grouped lists and rows, sheets, segmented control, fields, switches, chips, toast, empty state, page header) and a design kit in Settings → About; the Capture Undo toast uses the shared toast (Task 11.U1)
- test: dev-only `ai-eval` function runs the owner's example requests through the real sorting model and planner and reports pass/fail per request (writes nothing)
- feat(workshop): Send to Workshop on every capture (Capture and Inbox), item and note; a capture becomes a Workshop note with its text kept word for word; AI sorting sends what it cannot place to the Workshop instead of dropping it, e.g. "Planning Christmas sandwiches every week on a Friday. Still need to plan…" → a weekly event plus a Workshop note "Still need to plan"; chip "Sent to Workshop" (Task 11.2)
- feat(sorting): AI sorting now reads your notes too: typed notes, meeting notes and ideas changed since it last looked (new text only, up to 5 per batch) can add tasks, events and actions, e.g. "need to send the report to Trevor by Friday" becomes a task; the note itself is never changed; Sort now offers itself for a changed note; each batch can leave a short memory digest; a reminder set on a tidied instant event now lands on that event (Task 11.0)
- feat(sorting): nothing lost from longer dated notes: the event still shows at once, then AI sorting tidies it (clean title, end time, repeat; Undo in the Inbox) and adds what else the note asked for, e.g. "Training on Tuesday. Need a reminder to send report to Trevor" → event "Training" + task "Send report to Trevor"; time ranges ("8pm-12pm", "20:00-23:00") set the end time (Task 11.1)
- feat(sorting): new captures are sorted at the next 5-minute check once 2 minutes old (was: 5 waiting or an hour); still no AI call when nothing is new
- fix(sync): Sync now always kicks sync (a run stuck for more than a few seconds is abandoned and a fresh one starts); the button is never disabled; Settings shows the step and start time while syncing, and a "Load latest version" button
- fix(sync): a sync run that stops responding is abandoned after 90 s and retried, and Settings shows the step it was stuck on
- feat(reminders): prep rules: "once booked, ensure I have cash" becomes a standing reminder before every matching event (e.g. barber/haircut → "Bring €20 cash", 12 h before), shown on the event and listed in Settings → Prep reminders
- feat(tasks): repeating tasks work: "remind me every 2 weeks to …" gets a first due time (tomorrow 09:00 unless stated) so its reminder fires; ticking it off moves it to the next date; the task page shows "Due … · repeats every 2 weeks"
- feat(settings): the app version (commit and build time) shows under Sync, to check a phone runs the latest build
- test: the e2e sync job now runs the real Edge Functions against a stand-in AI; new end-to-end tests for Sort now, AI actions on two devices, Undo, a stalled connection and a stuck sync; AI contract test; feature-to-test matrix and a release gate. Fixes found by them: "moved to …" and time-off notes now reach AI sorting instead of becoming a new event
- fix(sync): every server request has a time limit, so a stalled one fails and is retried instead of freezing sync; the sync screen shows what failed
- fix(sorting): AI sorting works again; the action fields had pushed the output schema past the API limit, so every sorting call was rejected ("The AI service is not available right now")
- fix(sorting): Sort now no longer waits forever on a slow sync, and always shows a message (it could silently do nothing)
- release: phase 10 (AI actions) on dev
- feat(sorting): the model is told your leave types and leave year; undoing or dismissing an AI action counts as a correction (Phase 10 follow-up)
- feat(inbox): "Done by AI" with Undo and "Needs your OK" with Apply / pick one / Fix / Dismiss; capture chips say what AI did (Task 10.6)
- feat(sorting): clear AI actions are applied in the sorting transaction (leave, settings, moves, reminders), with a check that nothing changed meanwhile (Task 10.5)
- feat(sorting): AI actions are checked in code (applied, proposed or skipped) before anything changes (Task 10.4)
- feat(sorting): the sorting model can return actions and sees your upcoming events and tasks (prompt v4; Task 10.3)
- feat(sync): ai_actions table, synced to devices (Task 10.2)
- feat(leave): "Used before Airhead" days count as taken, so the counter can match HR (Task 10.1)
- fix(rules): "this year", a bare year, "9.5 days" or a one-off date already gone no longer become calendar events; such captures go to sorting instead
- fix(functions): service-only calls accept any real service key of the project (checked with Supabase), so the dashboard's service_role key works in Vault
- fix(functions): background calls accept the new `sb_secret_` keys as well as the legacy service key, so the Vault key works on dev
- fix: the app tidies VITE_SUPABASE_URL (spaces, a pasted `/rest/v1/`), which made every sign-in on the dev site a 404
- fix(auth): sign-in says when the server couldn't be reached, and shows the status for other unknown failures
- feat(auth): email-and-password sign-in with instant, invite-only sign-up (no emails); Google button only when switched on
- fix: unknown sign-in failures show the server's error code; email-sender errors get plain messages
- fix: sign-in errors say what failed (sending, the code, or the email link) instead of always blaming the code
- fix: docs point at the real dev site `https://airhead.xxr5th.workers.dev` (a Cloudflare Worker)
- fix: docs point at the dev site `airhead-dev.pages.dev` (`airhead.pages.dev` belongs to someone else)
## Phase 9 — Notebook polish (ready for device testing, not yet released)

Handwritten pages gain:
- a Lasso: select strokes and text boxes, drag to move, delete, copy and paste between notes, each with undo;
- hold-to-snap: hold the Pencil still at the end of a stroke to turn it into a clean line, arrow, rectangle or circle (undo restores the drawn one).

No server changes. Device checks: `docs/MANUAL-CHECKLIST.md` → Phase 9.

All nine phases in `docs/PLAN.md` are now built. The app is ready for the v0.1 device run-through and live release.

- release: phase 9
- Task 9.4: hold the pen still to snap a stroke into a clean line, arrow, rectangle or circle (undo restores the drawn one)
- Task 9.3: copy a lasso selection and paste it into the same or another handwritten note
- Task 9.2: move a lasso selection by dragging, delete it, undo and redo both
- Task 9.1: lasso selection on handwritten pages
- plan: phase 9 (Notebook polish, tasks 9.1–9.4)

## Phase 8 — Reflection (ready for device testing, not yet released)

Once a week (Sunday 19:00 by default) the weekly review looks back over a SQL-built digest:
- It gives themes, wins, what slipped, a few suggestions and the AI spend.
- Low-risk clutter goes to the Trash on its own.
- Everything else waits on a Tidy-up card: keep, archive, delete, or condense notes into one dated timeline.
- It proposes memory merges and retirements.
- Each week's digest feeds later briefs and reviews.

Insights → Patterns shows habits from those digests, with charts and tables and no AI.

Work → Suggest leave finds bridge days from your own data (offline) and can ask Airhead to pick two or three.

Scout runs with the review and on "Scout now":
- It makes cards from your own data (meeting follow-ups, birthdays, overdue routines, stalled ideas, weekends free for you both).
- It runs up to 3 web searches built from interests and city only, with every query logged.
- At most 5 cards, created only when accepted. Web ideas teach memory.

Needs BLOCKERS items 8 and 9 in dev. Device checks: `docs/MANUAL-CHECKLIST.md` → Phase 8.

- release: phase 8
- Task 8.12: Scout cards on Today and Insights (accept creates the item, dismiss hides it; web ideas teach memory; Scout now)
- Task 8.11: Scout (own-data cards in code, plus capped web search from interests and city only; at most 5 cards; weekly with the review)
- Task 8.10: Scout findings from your own data (meeting follow-ups, birthday and event prep, overdue routines, stalled ideas, weekends free for you both)
- Task 8.9: Scout data (run log, suggestion cards) and Settings → Scout (city, searches per run, last run's queries)
- Task 8.8: Suggest leave on Work (bridges from local data, offline; optional AI picks with reasons; book in one tap) and a bridge hint in the weekly review
- Task 8.7: bridge-day finder (1–2 leave days that give 4+ days off, ranked; shared by the app and the server)
- Task 8.6: Insights → Patterns (done by weekday, capture and completion hours, carry-overs, notifications, slipping topics, returning ideas; tables too)
- Task 8.5: the morning brief reads the last 4 weekly digests instead of raw history
- Task 8.4: Insights → This week: the weekly review with Tidy-up (keep, archive, delete, condense into a dated timeline) and memory changes, each on a tap
- Task 8.3: weekly review function (themes, wins, slips, suggestions, Tidy-up proposals, fact changes, digest; low-risk tidying done automatically; scheduled with its notification)
- Task 8.2: Tidy-up candidates found in SQL (low-risk ones marked auto; notes and ideas always ask)
- Task 8.1: weekly digest in SQL (tasks, slips, hours, returning ideas, notifications, AI spend)
- plan: phase 8 (Reflection, tasks 8.1–8.12)

## Phase 7 — Thinking tools (ready for device testing, not yet released)

Capture from anywhere:
- iOS Shortcuts post with a personal, revocable capture token (hashed, rate limited) to `ingest-capture`.
- A "Send to Airhead" bookmarklet and the PWA share target open Airhead's own `/share` page, so no token enters web pages.

The Workshop:
- Auto flesh-out turns an idea into a structured draft.
- "Work on it together" asks two or three questions at a time and updates the draft as a new version. An answer typed offline is sent later.
- Next steps become tasks in one tap.

Ask Airhead:
- Every item's text is embedded with Supabase's gte-small model.
- Questions run a hybrid keyword and vector search and get a short answer with citations that open the source.
- Memory facts are now chosen by relevance too.

Needs BLOCKERS items 8 (Vault secrets, for the embedder) and 9 (Anthropic key) in dev. Device checks: `docs/MANUAL-CHECKLIST.md` → Phase 7.

- release: phase 7
- Task 7.11: memory by relevance (facts embedded; sorting and the Workshop add the most similar facts, with a keyword fallback)
- Task 7.10: Ask Airhead (hybrid keyword and vector search, cited answers in the Library)
- Task 7.9: embeddings (gte-small, 384 dimensions) for every item's text, kept up to date by the scheduler
- Task 7.8: a draft's next steps become tasks in one tap (linked to the idea)
- Task 7.7: Work on it together (two or three questions per turn, draft updated as a new version; answers typed offline are sent later)
- Task 7.6: Workshop page and Auto flesh-out (structured draft, saved as a new version; older versions one tap away)
- Task 7.5: Workshop data (draft versions numbered by the server, sessions, Send to the Workshop)
- Task 7.4: "Send to Airhead" bookmarklet and PWA share target (both land on /share; no token in web pages)
- Task 7.3: iOS Shortcuts guide (Send to Airhead from the share sheet, Quick thought on Back Tap or the Action Button), in the docs and in Settings
- Task 7.2: ingest-capture function for Shortcuts (text, links and photos saved Unsorted; token checked and rate limited)
- Task 7.1: capture tokens for iOS Shortcuts (create once, last use, revoke; hashed; 60 an hour)
- plan: phase 7 (Thinking tools, tasks 7.1–7.11)

## Phase 6 — Notes (ready for device testing, not yet released)

Typed notes (headings, lists, checklists) and handwritten pages: the Pencil draws, a finger scrolls, there are pens, a highlighter, an eraser, undo and redo, and text boxes, and the page grows as you write. Notes save while you type and sync as whole documents. If two devices edit the same note offline, a "conflicted copy" keeps both versions. Meetings get a date, attendees and Start notes from a calendar event. Done → Summarise makes one large-tier AI call that reads the typed text, or the pages as images, and returns a summary, decisions and action items. Ticked action items become tasks. Summaries, transcriptions and note text are searchable, and summarised pages are view-only on phone and desktop. Summarise needs BLOCKERS item 9 in dev. Device checks: `docs/MANUAL-CHECKLIST.md` → Phase 6.

- release: phase 6
- Task 6.9: notes in the Library: summary above the original, view-only pages on phone and desktop, search over typed text, text boxes, summaries and transcriptions
- Task 6.8: action items from a summary become tasks (ticked ones only, linked to the note, due dates read by the free rules)
- Task 6.7: Summarise notes (typed text or handwritten pages as images): summary, decisions and action items, stored on the note and searchable
- Task 6.6: text boxes on handwritten pages (add, move, delete)
- Task 6.5: handwritten page (perfect-freehand, Pencil draws and fingers scroll, pens, highlighter, eraser, undo and redo, grows as you write)
- Task 6.4: meeting details (date, attendees) and Start notes / Open notes on events
- Task 6.3: typed notes (TipTap editor with headings, lists and checklists; saved while typing; New note and New meeting note)
- Task 6.2: conflicted copies for notes edited on two devices (on the server and on pull); nothing is lost
- Task 6.1: note documents (typed or handwritten, one per note, server-numbered versions)
- plan: phase 6 (Notes, tasks 6.1–6.9)

## Phase 5 — Today and morning brief (ready for device testing, not yet released)

Each morning, one large-tier AI call (with a server-side refusal fallback) turns a SQL digest into a short brief, a Top 3 with free time slots found in code, Also today and prep nudges. If the AI isn't available, a code-built list goes out instead. A round-up notification arrives at the chosen time. Today shows the brief, events, Top 3 (Block a slot; add, swap or remove by hand), Also today and From yesterday cards; the desktop panel shows Today at a glance; Settings → Today sets the time and day window and can regenerate the brief. Needs BLOCKERS items 8–10 in dev. Device checks: `docs/MANUAL-CHECKLIST.md` → Phase 5.

- release: phase 5
- Task 5.9: Settings → Today (brief time, day window for slots, Regenerate with its cost)
- Task 5.6: the morning brief runs from the scheduler at the chosen time (default 07:30) with its round-up; one switch for both
- Tasks 5.7 and 5.8: Today tab (brief, events, Top 3 with Block slots, Also today, desktop glance), Top 3 by hand with swap, From yesterday cards
- Task 5.4: morning-brief function (one large-tier call with server-side refusal fallback, validated Top 3 with code-found slots, prep nudges, round-up; code-built list on any failure)
- Tasks 5.3 and 5.5: free time slots and the code-built daily list (shared by the app and the server)
- Task 5.2: morning digest in SQL (events, tasks, yesterday, leave, ideas; titles only)
- Task 5.1: morning briefs table (one per day, server-written, synced read-only)
- plan: phase 5 (Today and morning brief, tasks 5.1–5.9)

## Phase 4 — Calendar, sharing, work and leave, import, notifications (ready for device testing, not yet released)

- **Calendar**: day, week, month and agenda views (FullCalendar 7). Personal, Us, time-blocked tasks, linked calendars, Irish holidays and leave each have a colour and a show/hide toggle. Drag to reschedule, drag tasks in to time-block, tap a slot to create.
- **Work and leave**: settings, an on-device leave engine (half days, carry-over and expiry, weekend holidays), booking from the calendar or "AL 14–18 July" captures, a leave counter, and a work-location chip with Insights.
- **Sharing**: private Us and my-phone subscribe links (hashed tokens), and linked calendars refreshed every 30 minutes.
- **Import**: .ics, CSV and Excel exactly on the device; PDFs, screenshots, links and text with one AI call; a review table with clashes and leave; saved as a series you can recolour or delete.
- **Notifications**: Web Push with Home Screen guidance; reminders generated in the database; a minute-by-minute scheduler (quiet hours, daily cap with summaries, evening review, checklist, slip and leave run-out); notification settings.

Needs BLOCKERS items 8–10 (Vault secrets, Anthropic key, VAPID keys) in dev. Device checks: `docs/MANUAL-CHECKLIST.md` → Phase 4.

- release: phase 4
- Fix: imported schedules can be recoloured or deleted as a whole from Calendar → Import
- Task 4.15: notification settings (per-type switches, quiet hours, daily cap, reminder default, job times, per-device on/off)
- Task 4.14: evening review screen (tick off, carry over with carry count, drop, carry all)
- Task 4.13: scheduler tick every minute (recurring reminders, evening review, location checklist, slip and leave run-out nudges once a day, quiet hours, daily cap with summaries)
- Task 4.12: reminders generated in the database from items (event reminders with per-event choice, task due reminders, time-TBC checks; moved, cancelled or re-armed as items change)
- Task 4.11: push notifications setup (VAPID via secrets, Settings → Notifications with Home Screen guidance, one receiving device, test notification, `send-push` clearing expired subscriptions, service worker show and open)
- Task 4.10: import a schedule (.ics, CSV and Excel exactly on device; PDFs, screenshots, links and pasted text with one AI call; instruction filters; review with clashes and leave; saved as a series with the original file)
- Task 4.9: linked calendars (check and add a secret iCal link, server fetch every 30 minutes with recurrences expanded 12 months ahead, removals and errors tracked)
- Task 4.8: outgoing calendar feeds (Us and my-phone links with hashed tokens, `calendar-feed` iCalendar with stable UIDs, recurrences, shared leave as Off and work locations)
- Task 4.7: work location chip on Today and the desktop panel (one-tap change, one row per day across devices), Insights days per location by week and month
- Task 4.6: leave UI (book from the calendar or the Work screen, half days, statuses, share to Us; "AL 14–18 July" proposals on Today; leave counter on Today and Work; nightly Taken job)
- Task 4.2: Calendar (FullCalendar 7): day, week, month and agenda; Personal, Us, tasks, linked calendars, holidays and leave with toggles; location badges; create, drag, resize and time-block tasks
- Task 4.5: leave engine (leave years, working-day counting with half days, balances, carry-over and expiry, weekend-holiday days, closures, pace, run-out)
- Task 4.4: Settings → Work (working days and hours, leave year, entitlement and carry-over, weekend holiday rule, closure days, one-off holidays, leave types, weekly locations, checklists, Us sharing)
- Task 4.3: Irish public holidays on device (Easter computus, St Brigid's Day rule, common days off, manual one-offs)
- Task 4.1: calendar tables (series, feeds, linked events, work days, leave bookings, nudges, job runs) with RLS, sync and Dexie v4

## Phase 3 — AI sorting, link reading, lists, memory (ready for device testing, not yet released)

Captures are sorted by AI in batches through a logged, capped gateway (Haiku/Sonnet, prompt caching, structured output): brain dumps split into items, topics and lists, unsure items get one-tap choices, links are read safely and summarised, Lists with a default Shopping list, AI usage and success measures on Insights, memory facts with approval and learned rules applied offline, and a memory check-up with one-tap fixes. Needs the Anthropic key and Vault secrets (BLOCKERS 8 and 9). Device checks: `docs/MANUAL-CHECKLIST.md` → Phase 3.

- release: phase 3
- Task 3.10: memory check-up (code checks with one-tap fixes and savings, contradictions check, monthly run on Insights)
- Task 3.9: memory facts (approval for people/personal, ~400-word cached profile, 180-day archive) and learned rules applied instantly on the device
- Task 3.8: success measures on Insights (captures/day, correction rate, AI cost per month)
- Task 3.7: Insights → AI usage (month to date, projection, daily chart, by task, monthly limit, editable prices)
- Task 3.6: Lists (default Shopping, create/rename/reorder, tick off, clear completed) and "Create list?" from sorting
- Task 3.5: link reading (safe fetch, readable text, couldn't-read fallback) and summaries in the next sort batch
- Task 3.4: Inbox "Needs a tap" one-tap choices for unsure AI sorting; re-sorts recorded as corrections
- Task 3.3: sorting triggers (app open, Sort now, 5-minute scheduler with thresholds)
- Task 3.2: sort-batch function (brain-dump splitting, topics, lists, review routing) applied atomically
- Task 3.1: AI gateway (usage log, editable prices, monthly cap, structured output with one retry, prompt caching)

## Phase 2 — Capture core and sync (ready for device testing, not yet released)

Usable offline from here: Capture tab (box, paste link, compressed photos), free on-device rules (links → reading list, British dates, instant events with Undo, suggestions, recurrence), local database per user with an outbox, two-way sync with Supabase (Realtime nudges, late-commit overlap, offline queue, photo upload), Inbox with one-tap sorting and corrections, Library with filters, item editing, Trash, on-device search, export everything, and a sync status indicator. Device checks: `docs/MANUAL-CHECKLIST.md` → Phase 2.

## Phase 1 — Foundations (ready for device testing, not yet released)

Installable, signed-in app shell for iPhone, iPad and desktop Chrome: offline shell, responsive layouts, Google / email-code sign-in, device list, optional Face ID / Touch ID lock, Supabase schema with RLS, CI with database and function tests, dev deploy, live release, keep-alive and backup workflows. Device checks: `docs/MANUAL-CHECKLIST.md` → Phase 1.

- Task 2.10: sync status indicator (synced / n waiting / offline) and last sync + Sync now in Settings
- Task 2.9: Settings → Export everything (zip with full JSON backup, one Markdown file per item, photos)
- Task 2.8: on-device search (MiniSearch, incremental) in the Library, "/" shortcut on desktop
- Task 2.7: Inbox (Unsorted with one-tap sorting, To flesh out), Library tabs and filters, item edit/re-sort/delete, Trash with restore
- Task 2.6: confident dates become events instantly (8 s Undo toast), fuzzy ones become suggestion cards on Today; event chips
- Task 2.5: free on-device rules (links → reading items, British date parsing, confidence rule, recurrence → RRULE) with a 36-phrase test table
- Task 2.4: Capture tab (autofocused box, Enter/Save, Paste link, compressed photo attach with upload queue, recent captures with chips); offline-capture cross-device e2e
- Task 2.3: sync engine (outbox push, overlapping keyset pull, merge, triggers, Realtime), local-first device registration, cross-device e2e against local Supabase
- Task 2.2: local Dexie database per user, outbox and sync state, shared Zod schemas, persistent storage request
- Task 2.1: captures, items, lists, topics, corrections tables with RLS, Realtime, nightly purge, private captures bucket
- Task 1.8: health function, function tests in CI, deploy-dev, release, keep-alive and weekly backup workflows
- Task 1.7: Cloudflare Pages hosting files (SPA mode, `_headers`, Node version) and setup steps
- Task 1.6: optional app lock with Face ID / Touch ID (WebAuthn), inactivity time-out, sign-out recovery
- Task 1.5: sign-in (Google login only, emailed 6-digit code fallback), device registration, Settings account and devices, local mode without a server
- Task 1.4: Supabase project files, migration 0001 (settings, devices, capture_tokens, RLS, sync trigger), pgTAP RLS tests, CI workflow
- Task 1.3: responsive layout (phone tabs, iPad sidebar, desktop three panes), routes for all six screens, light/dark, safe areas
- Task 1.2: installable PWA shell (manifest, iOS tags, placeholder icons, offline app-shell service worker)
- Task 1.1: scaffold (Vite + React + TypeScript strict, Tailwind, ESLint, Prettier, Vitest, Testing Library, Playwright)
