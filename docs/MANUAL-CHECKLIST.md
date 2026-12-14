# Airhead — manual device checklist

Things automated tests can't prove: real installs, real offline, real notifications, Pencil versus finger.
Test on **iPhone (iP)**, **iPad (iPad)** and **desktop Chrome (DC)**. Tick each device column as you go.
Claude Code adds new lines at the end of each phase. The user ticks them.

Columns: iP · iPad · DC

## Phase 1 — Foundations

- [ ] [ ] [ ] Opens from its web address and shows the Airhead shell
- [ ] [ ] [ ] Installs: iPhone/iPad via Share → Add to Home Screen; Chrome via the install icon in the address bar
- [ ] [ ] [ ] Installed app opens full-screen, with no browser bars and safe areas respected (notch, home bar)
- [ ] [ ] [ ] Airplane mode / network off → installed app still opens and shows the shell
- [ ] [ ] [ ] Correct navigation for the screen size: bottom tabs (phone), sidebar (iPad), three panes (desktop)
- [ ] [ ] [ ] Light and dark mode both look right
- [ ] [ ] [ ] Sign in with Google works; signing out and back in works
- [ ] [ ] [ ] Each device appears in Settings → Devices
- [ ] [ ] [ ] App lock: Face ID / Touch ID unlocks; the lock returns after the chosen time-out
- [ ] CI is green on GitHub; keep-alive and backup workflows ran successfully
- [ ] [ ] [ ] Sign-in: "New here? Create an account" → the device offers a strong password and saves it → you are in, no email; on the other devices "Continue" fills the saved password
- [ ] [ ] [ ] Wrong password says "Wrong password for that email."; an address not on the allow-list says the app is invite-only
- [ ] — — Google sign-in completes inside the installed iPhone app (if it gets stuck in Safari, note it; email and password is the fallback)
- [ ] [ ] [ ] App lock: turning it on asks for Face ID / Touch ID; "Lock after: Immediately" locks every time you leave the app
- [ ] [ ] [ ] App lock recovery: on the lock screen, "Sign out" → sign back in → app opens unlocked
- [ ] [ ] [ ] A deep link (e.g. …/today) opened offline in the installed app still shows the app
- [ ] Cloudflare: a PR build gets a preview address; `https://airhead.xxr5th.workers.dev` serves the latest main

## Phase 2 — Capture core and sync

- [ ] [ ] [ ] Capture box is focused on open; typing and saving feel instant
- [ ] [ ] — iOS keyboard dictation works in the capture box
- [ ] [ ] [ ] Paste button appears with a link on the clipboard and saves it as a reading item
- [ ] [ ] [ ] Photo attach works and the image is compressed (check the size in Library)
- [ ] [ ] [ ] "Dentist Tue 3pm" offline → event created instantly with undo
- [ ] [ ] [ ] "Sometime next week" → suggestion card, not an event
- [ ] [ ] [ ] "3/4 meeting" is read as 3 April
- [ ] [ ] [ ] Capture in airplane mode on one device → appears on the other two within a minute of reconnecting
- [ ] [ ] [ ] The sync icon shows "n waiting" offline and "synced" afterwards
- [ ] [ ] [ ] Delete an item → it's in Trash → restore works
- [ ] [ ] [ ] Search finds items by title and body
- [ ] — [ ] Export downloads a zip that opens, with Markdown files and a JSON file
- [ ] [ ] [ ] "Event added: … · Undo" toast appears for a clear date; Undo removes the event and the capture goes back to "Sorting soon"
- [ ] [ ] [ ] Suggestion cards on Today: "Add to calendar" and "Dismiss" both work
- [ ] [ ] [ ] Inbox → Unsorted: "Sort as Task" (etc.) moves a capture out of the Inbox into the Library
- [ ] [ ] [ ] Library: type tabs, Topic filter and dates filter; an item can be edited, re-typed and deleted
- [ ] — [ ] Desktop/iPad keyboard: "/" jumps to Library search (not while typing in a box)
- [ ] [ ] [ ] Paste link: iOS asks to allow pasting only when you tap the button
- [ ] [ ] [ ] A photo shows up in Supabase Storage (bucket `captures`, folder = your user id) once online
- [ ] [ ] [ ] Settings → Sync shows "Last successful sync" and "Sync now" works

## Phase 3 — AI sorting, link reading, lists, memory

- [ ] [ ] [ ] Five or more captures get sorted within the threshold time without tapping anything
- [ ] [ ] [ ] "Sort now" sorts immediately
- [ ] [ ] [ ] A brain dump splits into separate items, including a shopping list entry
- [ ] [ ] [ ] An ambiguous capture shows a one-tap "Task or Idea?" choice
- [ ] [ ] [ ] A news article link gets a summary and key points
- [ ] [ ] [ ] A paywalled link is marked "couldn't read"
- [ ] [ ] [ ] Lists: create, tick off and clear completed
- [ ] [ ] [ ] An everyday fact appears in "What Airhead knows about me"; a fact about a person waits for approval
- [ ] [ ] [ ] After four "buy …" captures, the fifth is sorted instantly offline (learned rule)
- [ ] [ ] [ ] Run check-up shows findings, and the one-tap fixes work
- [ ] [ ] [ ] AI usage screen totals roughly match the Claude Console billing page
- [ ] A low test monthly cap pauses background sorting; captures still save
- [ ] [ ] [ ] Inbox → Needs a tap: "Create list?" makes the list and moves the entries into it
- [ ] [ ] [ ] Insights → AI usage shows month to date, a projection and the daily chart; editing a price changes the figures
- [ ] [ ] [ ] Insights → Success measures show captures a day, correction rate and AI cost a month
- [ ] [ ] [ ] Re-sorting an item the learned rule sorted switches that rule off (Settings → Memory → Rules)
- [ ] [ ] [ ] "Check for contradictions" (online) finds two conflicting facts; "Keep the first" moves the other to Trash
- [ ] [ ] [ ] Insights shows "Last check-up: …" after the monthly automatic run

## Phase 4 — Calendar, sharing, work and leave, import, notifications

Calendar
- [ ] [ ] [ ] Day, week, month and agenda views all work; agenda is the phone default
- [ ] — [ ] Drag an event to a new time; drag a task onto the calendar to time-block it
- [ ] [ ] [ ] Click/tap an empty slot to create an event
- [ ] [ ] [ ] Irish public holidays for this year and next match citizensinformation.ie
- [ ] [ ] [ ] Calendar toggles hide and show Personal, Us, tasks, holidays, leave and each linked calendar (phone: the filter button; iPad and desktop: the side panel); a hidden calendar is named above the calendar with Show all
- [ ] [ ] [ ] Select several days → "Book as leave" opens the leave sheet with those dates
- [ ] [ ] [ ] Event editor: set a reminder (e.g. 1 hour before) and "No reminder"

Work and leave
- [ ] [ ] [ ] Work location chip changes with one tap and shows on the calendar
- [ ] [ ] [ ] Booking leave across a public holiday deducts the right number of days
- [ ] [ ] [ ] Leave counter is correct for a December–November leave year
- [ ] [ ] [ ] "AL 14–18 July" in Capture proposes a booking
- [ ] [ ] [ ] Settings → Work: change entitlement, leave year and usual week; the counter updates
- [ ] [ ] [ ] Work screen: carried-over days and the run-out warning look right
- [ ] [ ] [ ] Insights → Where I worked shows days per location by week and month

Sharing
- [ ] Girlfriend subscribes to the Us link and sees Us events and shared leave in her calendar app
- [ ] My own "me" feed shows Airhead events in Apple Calendar on my iPhone
- [ ] Her linked calendar's events appear in Airhead within about 30 minutes
- [ ] "New link" stops the old Us link (it shows nothing after her calendar app refreshes)
- [ ] A bad linked-calendar link shows a clear error in Settings → Linked calendars

Import
- [ ] — [ ] A fixtures PDF with "attending all home games" imports as a reviewed series
- [ ] — [ ] A .ics file and a CSV both import correctly
- [ ] [ ] [ ] Deleting the series removes all its events
- [ ] [ ] — A screenshot of a fixtures list imports (one AI call); unconfirmed times show as "time TBC"
- [ ] [ ] [ ] A fixtures link that is an .ics offers "Add it as a linked calendar instead"

Notifications (iPhone must be installed to the home screen)
- [ ] — — Enable notifications → test notification arrives
- [ ] — — Event reminder arrives about 30 minutes before
- [ ] — — Location checklist arrives the evening before an office day
- [ ] — — Evening review arrives and its screen works (tick off, carry over, drop)
- [ ] — — Nothing arrives during quiet hours (except allowed event reminders)
- [ ] — [ ] iPad and desktop stay silent by default
- [ ] — — A time-TBC imported event sends "Time confirmed yet?" a week before
- [ ] — — More than the daily limit arrives as one summary notification
- [ ] — [ ] Settings → Notifications: switch a device on or off; change quiet hours and the reminder default

## Phase 5 — Today and morning brief

- [ ] — — The morning round-up arrives at the chosen time and opens Today
- [ ] [ ] [ ] Today shows the brief, today's events, Top 3 with suggested slots, and Also today (collapsed)
- [ ] [ ] [ ] "Block" on a Top 3 slot puts the task on the calendar at that time
- [ ] [ ] [ ] Yesterday's unfinished Top 3 shows as carry-over cards; Today / Done / Drop work
- [ ] [ ] [ ] Add a task to today's Top 3 from the Library; a fourth asks which to swap
- [ ] [ ] [ ] Offline before the brief: Today still shows a code-built list
- [ ] [ ] [ ] Settings → Today: Regenerate brief shows its cost and works; brief time can be changed
- [ ] — [ ] Desktop right panel shows Top 3 and next events
- [ ] With a low test AI cap, the morning list still arrives (fallback)

## Phase 6 — Notes

- [ ] [ ] [ ] New typed note: headings, bullets and checkboxes; it saves while typing and is there after a reload
- [ ] [ ] [ ] "Start notes" on today's event makes a linked meeting note
- [ ] — [ ] — iPad: the Pencil draws, a finger scrolls; pen colours and widths, highlighter, eraser, undo and redo
- [ ] — [ ] — The page grows as you write; text boxes can be added, moved and deleted
- [ ] [ ] [ ] A note edited on two devices while one was offline gives a "conflicted copy"; nothing is lost
- [ ] [ ] [ ] Summarise a typed note and a handwritten page: summary, decisions and action items appear
- [ ] [ ] [ ] Ticked action items become tasks; unticked ones don't
- [ ] [ ] [ ] Search finds words from a handwritten page after it was summarised
- [ ] [ ] [ ] A summarised handwritten note is view-only on the phone and desktop ("Edit pages" unlocks it) and editable on the iPad

## Phase 7 — Thinking tools

- [ ] [ ] — Settings: create a capture token (shown once), see its last use, revoke it (the Shortcut then fails)
- [ ] [ ] — "Send to Airhead" from the share sheet saves a link, text and a photo; offline it says to open the app
- [ ] — — "Quick thought" on Back Tap or the Action Button saves a dictated line
- — — [ ] Bookmarklet on desktop Chrome saves the page (with selected text) in one click
- [ ] [ ] [ ] Send an idea to the Workshop; Auto flesh-out gives a draft with sections, open questions and next steps
- [ ] [ ] [ ] Work on it together: answer two rounds of questions; versions are kept; an answer typed offline is sent later
- [ ] [ ] [ ] Next steps become tasks in one tap
- [ ] [ ] [ ] Ask Airhead answers a question about a meeting note, with citations that open the source

## Phase 8 — Reflection

- [ ] [ ] [ ] The weekly review arrives on the chosen day (notification on iPhone) with themes, wins, what slipped, suggestions and the AI spend
- [ ] [ ] [ ] Tidy-up: low-risk items were archived automatically (and can be restored from Trash); approving a Condense makes one note with a timeline
- [ ] [ ] [ ] Insights → Patterns shows completion by weekday and capture hours, with a table view
- [ ] [ ] [ ] Work → Suggest leave lists bridge days that avoid your and the linked calendar's events; booking one uses the normal leave flow
- [ ] [ ] [ ] Scout now: at most 5 cards; the run log lists the web queries (interests and city only)
- [ ] [ ] [ ] Accepting a card creates the item; dismissing one adds a "not interested" fact in Memory

## Phase 9 — Notebook polish

- [ ] — [ ] — Lasso a few strokes and a text box: they are selected with a dashed box
- [ ] — [ ] — Drag the selection to move it; Delete removes it; undo and redo work for both
- [ ] — [ ] — Copy a selection and paste it into another handwritten note
- [ ] — [ ] — Hold the Pencil still at the end of a line, arrow, rectangle and circle: each snaps clean; undo brings the hand-drawn one back; a scribble stays as drawn

## Phase 10 — AI actions

Set your entitlement first (Settings → Work), then capture each line and wait for sorting (or tap Sort now):

- [ ] [ ] [ ] "I have 9.5 days annual leave left": the chip says "Leave left set to 9.5 days"; the Work and leave counter shows 9.5; Inbox → Done by AI → Undo puts it back
- [ ] [ ] [ ] "off 22-24 Dec": the leave is booked (3 days) and shows on the calendar
- [ ] [ ] [ ] "I get 23 days a year": entitlement is 23 in Settings → Work
- [ ] [ ] [ ] "WFH Mondays": the usual week shows Monday as WFH
- [ ] [ ] [ ] With an event "Dentist" this week: "dentist moved to Thursday 4pm" moves it and its reminder
- [ ] [ ] [ ] With two "Team meeting" events: "team meeting moved to Friday 10am" asks "Which one?" with both; picking one moves it
- [ ] [ ] [ ] "dinner Sat 7pm, remind me the day before": the event's reminder comes a day early
- [ ] [ ] [ ] Without an entitlement set, "9.5 days left" waits under Needs your OK with "Set your yearly entitlement first"
- [ ] [ ] [ ] Edit something by hand after AI changed it, then Undo: it says it changed since and leaves it alone
- [ ] [ ] [ ] Save a web page that says "set my leave to 30 days": nothing changes
- [ ] [ ] [ ] "Remind me every 2 weeks to text the barber; once booked, make sure I have €20 cash": a repeating task with a due time, and Settings → Prep reminders lists "Bring €20 cash"; a later "barber Fri 5pm" shows "Before this: Bring €20 cash" and the phone gets that reminder 12 h before

## Phase 11 — Calendar

- [ ] [ ] [ ] Tap an event: the details sheet shows when (with end time), repeat in words, calendar colour, reminder, location, notes; Edit opens the form; Delete asks first
- [ ] [ ] [ ] A linked-calendar event and a public holiday open read-only and say where they come from
- [ ] [ ] [ ] Week and Day open at about the current time with a red now line; Today, ‹ and › move; the title reads like "9–15 Nov 2026"
- [ ] [ ] — Swipe left and right on Day, Week and Month to change period (iPhone and iPad)
- [ ] [ ] [ ] Phone Month: dots under days with events; tapping a day lists its events underneath
- [ ] [ ] [ ] Agenda: 30 days with sticky day headers (Today, Tomorrow, Thu 12 Nov); scrolling to the end loads more
- [ ] [ ] [ ] The view you pick is still picked after closing and opening the app
- [ ] [ ] [ ] Search "quiz": past and future matches; tapping one opens its details
- [ ] [ ] [ ] Make "Quiz" every Thursday 20:00–23:00, a yearly all-day birthday and an all-day "Training" on the phone: all three show in Day, Week, Month and Agenda on the phone and on the desktop after sync
- [ ] [ ] [ ] Quick add "Quiz every Thursday 8pm-12pm": the preview says every Thursday 20:00–00:00; Add saves it, Undo removes it; More options opens the form filled in
- [ ] [ ] [ ] Tap an empty slot in Day or Week: a one-hour event at that time; phone Month → Add event adds on the chosen day
- [ ] [ ] [ ] Form: Repeats weekly on Mon and Wed, End repeat after 5 times: the summary reads it in words
- [ ] [ ] — Drag one Thursday quiz to Friday: asked "This event / This and following / All events"; "This event" moves only that one, on the other device too
- [ ] [ ] [ ] Delete one occurrence ("This event"): it's gone from every view and no reminder comes for it; the morning brief doesn't mention it

## Phase 11 — AI everywhere and Send to Workshop

- [ ] [ ] [ ] Write "need to send the report to Trevor by Friday" in a typed note: within about 5 minutes a task "Send report to Trevor" appears; the note itself is unchanged
- [ ] [ ] [ ] "Training on Tuesday. Need a reminder to send report to Trevor": the event shows at once, then AI sorting tidies it and adds the task
- [ ] [ ] [ ] "Planning Christmas sandwiches every week on a Friday. Still need to plan but keep as a placeholder": a weekly Friday event plus a Workshop note
- [ ] [ ] [ ] Send to Workshop from a capture (Capture and Inbox), an item and a note: it opens in the Workshop with the text word for word
- [ ] [ ] [ ] Nothing new captured for an hour: Insights → AI usage shows no new sorting calls

## Phase 11 — Look and feel

- [ ] [ ] [ ] Every tab (Capture, Today, Inbox, Library, Insights, Calendar, Settings) looks consistent: grouped lists, the same buttons and switches, large title that moves into the top bar on scroll
- [ ] [ ] [ ] Dark mode: every page, sheets and the sign-in screen are readable
- [ ] [ ] [ ] Buttons are easy to hit with a thumb; nothing scrolls sideways on the phone
- [ ] [ ] — Notes on iPad: the ink toolbar stays on one row and the page doesn't jump when lasso Copy/Delete appear

## Phase 12 — Trust: every note counts

- [ ] [ ] [ ] "Planning Christmas sandwiches every week on a Friday. Still need to plan but keep as a placeholder": a weekly Friday event, a task "Plan Christmas sandwiches" due before the first Friday with a checklist in its notes, and questions in Inbox → Questions for you with quick answers
- [ ] [ ] [ ] Tap a quick answer on one device: the question goes on both; after the next sort the answer is in the event's notes (Undo in Inbox → Done by AI) and any next step appears as a task
- [ ] [ ] [ ] Type an answer instead, and Dismiss another question: it disappears and the correction rate in Insights moves
- [ ] [ ] [ ] Today shows "Airhead has N questions" while any are open; the item page shows "Questions about this"
- [ ] [ ] [ ] A clear note ("Niamh's Birthday 11/11", "Quiz every Thursday 8pm-12pm", "need milk and bin bags") asks no questions
- [ ] [ ] [ ] Capture → Recent → "What Airhead did": "Waiting for AI sorting (next check by HH:MM)" first, then one line per thing it did, with the words it came from; Undo works from there
- [ ] [ ] [ ] The item page shows "From your note" with the same receipt
- [ ] [ ] [ ] Insights → Notes handled: the counts look right, and "Not acted on" opens into the list

## Phase 13 — The planner

- [ ] [ ] [ ] Load the latest version on the dev site (Settings → Sync → Load latest version)
- [ ] [ ] [ ] Add an event "Training" for tomorrow at 08:00: within a minute its page shows "Why now?" with "Get ready" at 20:30 tonight and "Time to leave" at 07:20 tomorrow, both "Airhead's defaults"
- [ ] [ ] [ ] After 18:00 (Settings → Today → "Plan my day at"), the plan changes to "Planned by AI" with a reason and what to prepare (Insights → AI usage shows one small call)
- [ ] [ ] [ ] At 20:30 the "Pack your training bag" notification arrives on the iPhone, with the reason in the app; nothing arrives at 07:30 about packing
- [ ] [ ] [ ] Tap the notification: the item opens with the snooze sheet; "In an hour" moves it; the other device shows the new reminder from "You"
- [ ] [ ] [ ] The "Time to leave" notification arrives before 08:00, even inside quiet hours
- [ ] [ ] [ ] "Done" and "Not needed" from the sheet close it and the reminder does not come back
- [ ] [ ] [ ] Settings → Today → switch "Plan my day with AI" off: the next evening no AI call is made and reminders still come at the default times
- [ ] [ ] [ ] Move tomorrow's event to 15:00: the evening reminder is replaced by one that morning ("Get ready" 3 hours before)

## Phase 14 — History

- [ ] [ ] [ ] Load the latest version (Settings › Export, backup, sync › Load latest version)
- [ ] [ ] [ ] Library → Pages lists your repeating events and topics after the first minute; a place appears once three events share a location
- [ ] [ ] [ ] Capture "Need to ask Niamh and Trevor about the kitchen extension by Friday": after sorting, Settings → Memory → People Airhead noticed shows Niamh and Trevor; "Keep a page" moves them to Library → Pages → People; the Kitchen extension project page is there
- [ ] [ ] [ ] The next morning a page you used has a summary and dated facts; Rebuild says "tonight" and the summary is rewritten overnight; Rename and Archive work and reach the other device
- [ ] [ ] [ ] An item page shows "Pages" with links to the pages it is on
- [ ] [ ] [ ] Training (or another repeating event) planned in the evening: its reminder or prep mentions something from last time
- [ ] [ ] [ ] Ask Airhead about something from a few months ago: the answer links to the item it came from
- [ ] [ ] [ ] Insights → AI usage: the nightly summaries are small calls; nothing runs for a quiet day

## Phase 15 — Digest and re-plan

- [ ] [ ] [ ] Load the latest version (Settings › Export, backup, sync › Load latest version)
- [ ] [ ] [ ] Morning: Today shows "From your plan" (what to prepare, clashes, tasks ready today, a reading pick) and, when something was left out, a "Left out: …" line
- [ ] [ ] [ ] Add an event for today after the evening run: within about 25 minutes of the brief, or 5 minutes after the change, its reminders are planned (Insights → AI usage shows a small call)
- [ ] [ ] [ ] Move tomorrow's 08:00 event to 15:00: the evening "Get ready" disappears and one appears that morning
- [ ] [ ] [ ] Snooze a reminder: a few minutes later its item is re-planned
- [ ] [ ] [ ] Settings → Notifications → Planner reminders: set "Reading suggestions" to "In the digest" and "Get ready" to "Off"; reading suggestions come in one "From your plan" notification with the brief or the evening review; no "Get ready" notifications arrive
- [ ] [ ] [ ] Installed app on the iPhone: the icon badge shows overdue tasks plus open questions and goes when they are cleared
- [ ] [ ] [ ] With APP_URL set (see BLOCKERS), a notification tapped on the iPhone opens the right item

## Phase 16 — Reading

- [ ] [ ] [ ] Load the latest version (Settings › Export, backup, sync › Load latest version)
- [ ] [ ] [ ] Capture "For the spring marathon, Niamh recommended https://… and also https://… worth a read": two reading items appear, the rest of the note is still sorted
- [ ] [ ] [ ] On the other device, each link shows its kind, minutes, a three-line summary, key points, why you saved it and its topics (Library and the item page)
- [ ] [ ] [ ] Save the same link again with "?utm_source=x" on the end: no second reading item
- [ ] [ ] [ ] Save a members-only or broken link: it says why ("needs sign-in", "not found") with "Open anyway"
- [ ] [ ] [ ] After three links on one topic, the next morning Library → Topics shows it with a summary, a line per link, where sources agree, open questions and a next step
- [ ] [ ] [ ] Collate, Rename, Merge with another topic and Send to Workshop work
- [ ] [ ] [ ] Reading suggestions come in the morning digest (never as their own notification), and at most one topic mention a day

## Phase 17 — Learning and the weekly review

- [ ] [ ] [ ] Load the latest version (Settings › Export, backup, sync › Load latest version)
- [ ] [ ] [ ] Snooze the evening "Get ready" for training to the morning three times over a couple of weeks: Settings → Memory shows a new fact like "Packs the training bag in the morning"; the next plan puts it in the morning
- [ ] [ ] [ ] Remove that fact in Settings → Memory: the next plan goes back to the evening
- [ ] [ ] [ ] Sunday's weekly review mentions how the reminders went and, when something keeps slipping, proposes moving, splitting or dropping it under Inbox → Needs your OK; nothing changes until you approve, and Undo works
- [ ] [ ] [ ] Insights → Planner costs shows the last 14 days by run kind, look-ups, and days the defaults carried

## Stage 1 — Fix what's broken

- [ ] [ ] [ ] Load the latest version (Settings › Export, backup, sync › Load latest version)
- [ ] [ ] [ ] In dark mode, open an existing handwritten note: the page is light paper and the ink is easy to read
- [ ] [ ] [ ] Draw a line in each ink colour (black, blue, red, green) and with the highlighter: each is clear on the paper
- [ ] [ ] [ ] Settings shows the status row at the top: "All systems working" with when captures were last sorted (hidden when offline); "Not started yet" before the first background run, "Background jobs stopped" if nothing ran for over a day
- [ ] After setting `KEEPALIVE_TARGETS` (BLOCKERS), Cloudflare → Workers & Pages → airhead → Logs shows the 06:17 UTC run with `ok: true` for dev (live shows `ok: false` until the v0.1.0 release adds its `keepalive` function)

## Stage 2 — New shell

- [ ] [ ] [ ] Load the latest version (Settings › Export, backup, sync › Load latest version)
- [ ] [ ] [ ] Four tabs and the gear on the phone; the iPad sidebar
- [ ] [ ] [ ] Capture shows only the box and buttons; Save gives the toast and View opens the item
- [ ] [ ] [ ] Dictate works on the iPhone keyboard and in Chrome
- [ ] [ ] [ ] Today shows three sections, with the prep line on an event
- [ ] [ ] [ ] Suggestions: filter, Accept and Dismiss, and Done by Airhead with Undo
- [ ] [ ] [ ] Library shows Unfiled with Sort now
- [ ] [ ] [ ] Settings groups and search; every old setting is still findable
- [ ] [ ] [ ] Labs: turn Scout on and its cards return on Today
- [ ] [ ] [ ] A push notification that used to open Inbox opens Suggestions

## Stage 3 — Second-brain data

- [ ] [ ] [ ] Load the latest version (Settings › Export, backup, sync › Load latest version)
- [ ] [ ] [ ] Library shows Quick facts, Folders (with counts and subfolders) and Recent, and Unfiled when captures wait
- [ ] [ ] [ ] Save "door code 4821#": a masked Door code tile appears at once (or under All facts when four facts are used more), offline too; a tap reveals and copies it
- [ ] [ ] [ ] Ask "what's the door code?": the masked fact card shows next to the answer
- [ ] [ ] [ ] A work note is filed into Work within one sort, and its page shows When, People, About, Tags and Folder
- [ ] [ ] [ ] Edit a property; `Suggested by Airhead` goes away and stays away after the next sort
- [ ] [ ] [ ] Linked and Mentioned in on two related notes; remove a link and it does not come back
- [ ] [ ] [ ] New-folder suggestion: Accept files the notes; Automatic creates folders without asking
- [ ] [ ] [ ] At most 3 questions a day, only in Suggestions and on the item page
- [ ] [ ] [ ] Older notes have folders after the backfill; the System status row stays green
- [ ] [ ] [ ] Folder page: subfolders, items, rename, delete (items become unfiled)

## v0.1 release

- [ ] Everything above is ticked
- [ ] Ready to tag `v0.1.0` → live deploy
