# Stage 2: New shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the five-tab, 21-route shell with four tabs (Capture · Today · Library · Ask), a capture-only Capture screen, a three-section Today, one Suggestions screen, grouped Settings and Labs, without losing any data or feature.

**Architecture:** This stage changes the UI only. There is no new table. Hidden features stay reachable behind Lab toggles stored in `settings.data.labs`, and the scheduler skips the AI jobs of Labs that are off. The scattered "needs you" cards (follow-ups, suggested events, unsure items, pending memory facts, leave proposals, AI actions awaiting approval) are merged by one pure builder into a single card list. Today shows two of those cards inline and the Suggestions screen shows them all. The Inbox page goes away: its Unsorted list with Sort now, and its To flesh out list, move to the top of Library.

**Tech Stack:** React 19 + TypeScript, react-router, Dexie (`useLiveQuery`), Tailwind v4 tokens and `src/ui` components, Vitest + Testing Library, Playwright (e2e and e2e-sync), and Deno for the scheduler.

**Spec:** `docs/superpowers/specs/2026-12-05-second-brain-overhaul-design.md` (sections 5.1–5.4, 5.8 and 10; section 13 for the calls). The visual reference is design canvas boards Capture, Today, Suggestions, Settings and "Settings › Airhead and AI".

## Global Constraints

- Tabs, in order: **Capture · Today · Library · Ask**. Settings opens from a gear in the header of Capture, Today and Library. Calendar opens from Today's Events section.
- The iPad layout (768–1279 px) has a sidebar with the four destinations plus Settings. The browser layout (≥ 1280 px) keeps today's sidebar shape with the same entries; the full three-pane layout is Stage 4.
- Capture placeholder, verbatim: `Dump it here. A thought, a note, a link, a door code…`. The toast after Save reads `Saved. Airhead will file it` with the action `View`, for 4 s (`TOAST_MS`).
- Capture shows only the box, the buttons Handwrite · Dictate · Photo · Paste link · Save, and the toast. Never a list, chips, suggestions or receipts.
- Today sections, in order: **Events**, **Tasks**, **Suggestions**. Suggestions shows at most 2 cards inline and a header link `All N ›`.
- Suggestion card buttons: **Accept / Change / Dismiss**. Question cards show answer chips instead. Every card says where it came from (`From your capture: …`) and why.
- Suggestions filter: `All · Questions · Suggested · Approve`. Bottom row: `Done by Airhead this week · N changes · each can be undone`.
- Settings groups, in order:
  - Top: search box, Account card, System status row.
  - **Your second brain**: Airhead and AI · Capture shortcuts.
  - **Your day**: Notifications · Calendars · Work and leave.
  - **Data and more**: Export, backup, sync · Labs.
  - Every row shows its current value.
- Labs default **off**. Lab keys: `insights`, `scout`, `pages`, `checkup`, `plan_costs`, `weekly_review`. Labels: Insights and AI costs · Scout ideas · Pages and Topics · Memory check-up · Planner costs · Weekly review.
- Moving a feature to Labs hides its UI only. Never drop tables or rows, and never delete settings.
- UI rules: follow `docs/UI.md` and use `src/ui` components only. Tap targets are at least 44 px, pages work at 390 px wide, copy is plain sentence case.
- Each task is its own branch and PR off main. Commits are conventional, carry the task number, and end with the `Co-Authored-By` line. Each task ticks its line in `docs/PLAN.md`, adds one line at the top of `docs/CHANGELOG.md`, and records deviations in `docs/DECISIONS.md`.

## Calls made in this plan (recorded in DECISIONS by Task 20.1)

- **No Workshop Lab.** Spec 13 says the Idea brief replaces Workshop and "the Workshop Lab is dropped". Until Stage 6, Workshop stays reachable, ungated, from Library's "To flesh out" section.
- **Topic pages stay core** (spec 13). The `pages` Lab gates `/library/pages` and `/library/pages/:id` only.
- `/review` (the evening review page) is gated by the `weekly_review` Lab. `/work` stays ungated and is linked from Settings › Work and leave, because spec 5.8 lists Work and leave as a core row.
- **Settings rows that only later stages can fill are not shown yet.** These are Folders and quick facts (Stage 3), and the Filing, questions and related-sources toggles (Stages 3 and 5). In Stage 2, Airhead and AI holds the monthly AI budget and Memory. Each later stage adds its row.
- **Reading-suggestion cards are not built** in Stage 2: no store holds them yet. They arrive with Stage 5.
- **An instant event keeps its Undo.** When the free rules create an event on save, the toast reads `Saved. Event added: <label>` with the action `Undo`. Otherwise it is `Saved. Airhead will file it · View`.

## Review Focus

1. **An existing user with Scout or the weekly review in use loses them silently when Labs default off.** Expect the Labs page to say what each Lab does and that turning it on brings back the data that is already there. Test owner: Task 20.1 (`labs page explains that data is kept`).
2. **Deep links and bookmarks to `/inbox` or `/insights` (push notifications, the PWA start URL, iOS Shortcuts).** Expect `/inbox` to redirect to `/suggestions`, and a Lab-gated route with its Lab off to redirect to `/settings/labs` instead of a blank page. Test owners: Tasks 20.2 and 20.1.
3. **The Save toast's View on a capture that is not sorted yet.** Expect View to open Library with the Unfiled section in view, never a 404. Test owner: Task 20.3.
4. **Suggestions while offline, and the same item reached from two sources** (an unsure item that also has a follow-up). Expect each underlying record to appear once, and Accept/Dismiss to work offline, because they are local writes that sync later. Test owner: Task 20.4 (`each record appears once`).
5. **Push notifications and the app badge still point at the right place.** Expect the badge to count suggestions plus Unfiled captures, and a notification path `/inbox` to land on `/suggestions`. Test owner: Task 20.2 (`badge counts suggestions and unfiled`).

---

### Task 20.1: Labs

**Files:**
- Create: `src/lib/labs.ts`, `src/lib/labs.test.ts`, `src/app/LabRoute.tsx`, `src/features/settings/LabsPage.tsx`, `src/features/settings/labs.test.tsx`
- Modify:
  - `src/app/routes.tsx`: wrap `insights`, `review`, `library/pages` and `library/pages/:id`; add `settings/labs`.
  - `src/features/insights/InsightsPage.tsx`: show `PlanCosts` only with `plan_costs`.
  - `src/features/settings/SettingsPage.tsx`: show Scout settings and the Check-up panel only when their Labs are on, for now; Task 20.7 moves them.
  - `supabase/functions/scheduler-tick/tick.ts`: gate `weekly_review` and `scout`.
  - `supabase/functions/scheduler-tick/tick.test.ts`
  - `docs/DECISIONS.md`: the calls above.

**Interfaces:**
- Produces:
  - `export const LAB_KEYS = ['insights','scout','pages','checkup','plan_costs','weekly_review'] as const; export type LabKey = typeof LAB_KEYS[number];`
  - `export const LAB_INFO: Record<LabKey, { label: string; about: string }>`
  - `readLabs(data: Record<string, unknown> | undefined): Record<LabKey, boolean>`: only `true` counts, and anything missing or invalid is `false`.
  - `useLab(key: LabKey): boolean`, which is `false` while loading.
  - `setLab(db: AirheadDb, userId: string, key: LabKey, on: boolean): Promise<void>`, via `updateSettingsData` merging into `labs`.
  - `<LabRoute lab={LabKey}>{children}</LabRoute>`: renders the children when the Lab is on, and otherwise `<Navigate to="/settings/labs" replace />`.

- [ ] **Step 1: Write the failing tests**
  - `labs.test.ts`:
    - `readLabs(undefined)` is all false.
    - `readLabs({ labs: { scout: true, insights: 'yes' } })` gives `scout: true` and `insights: false`.
    - `setLab` merges and keeps the other keys in `settings.data`.
  - `labs.test.tsx`:
    - `labs page lists six toggles, all off` (the labels from Global Constraints).
    - `toggling Scout ideas saves labs.scout`.
    - `labs page explains that data is kept`: the text includes `Turning a Lab off hides it. Nothing is deleted.`
    - `a gated route redirects to Labs when off` (render `/insights` and expect the Labs heading).
    - `a gated route renders when on`.
  - `tick.test.ts`:
    - `scout and weekly review are skipped when their Labs are off` (the settings have no `labs`, so `report.jobs` contains neither).
    - `they run when labs.scout and labs.weekly_review are true`.
- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run src/lib/labs.test.ts src/features/settings/labs.test.tsx` and the scheduler-tick deno test. Expect FAIL.
- [ ] **Step 3: Implement.**
  - The Labs page uses one `Toggle` row per Lab, with `LAB_INFO.about` as the subtitle.
  - In `tick.ts`, add `labOn(u.settings, 'scout')` and `labOn(u.settings, 'weekly_review')` (a local helper: `(settings.labs as Record<string, unknown> | undefined)?.[key] === true`) to the existing conditions. Keep the `scout.enabled !== false` check.
- [ ] **Step 4: Run them to see them pass**, plus `npm run lint && npm run typecheck && npm test`.
- [ ] **Step 5: Commit**: `feat(labs): Labs toggles gate hidden features and their jobs (Task 20.1)`

### Task 20.2: Four tabs, header gear, Ask tab

**Files:**
- Modify:
  - `src/app/nav.ts`: `TABS` becomes Capture, Today, Library, Ask.
  - `src/app/AppLayout.tsx`:
    - phone: a gear `HeaderLink` on Capture, Today and Library, and no Calendar header button;
    - tablet and desktop sidebar: four tabs plus Settings, with Calendar under Today;
    - the badge moves to Today.
  - `src/app/routes.tsx`: `ask` → `AskPage`; `inbox` → `<Navigate to="/suggestions" replace />`.
  - `src/app/useAppBadge.ts`
  - `src/features/library/LibraryPage.tsx`: remove `AskPanel`.
  - `src/app/AppLayout.test.tsx`
  - `tests/e2e/shell.spec.ts`, `tests/e2e/pageChecks.ts`, `tests/e2e/pages*.spec.ts`
- Create: `src/features/ask/AskPage.tsx` (a `Page` titled "Ask" containing the existing `AskPanel`), `src/features/ask/ask.test.tsx`, and `src/features/suggestions/useSuggestionCount.ts`.

**Interfaces:**
- Consumes: none from earlier tasks.
- Produces:
  - `useSuggestionCount(): number`, which counts open suggestion records plus captures in `INBOX_WAITING`, and is 0 while loading.
  - Task 20.4 replaces its body with `buildSuggestions(...).length`. Until then it uses the same sources as `useInboxCount`, plus open follow-ups, plus suggested events.
  - `useInboxCount` is deleted; its callers use `useSuggestionCount`.
  - `INBOX_WAITING` moves to `src/lib/db/sorting.ts`.

- [ ] **Step 1: Write the failing tests**
  - `AppLayout.test.tsx`:
    - `phone shows four tabs in order` (`['Capture','Today','Library','Ask']`).
    - `no Inbox or Insights tab`.
    - `settings gear in the header on Capture, Today and Library` (role link, name "Settings").
    - `tablet sidebar has the four tabs, Calendar and Settings`.
    - `badge counts suggestions and unfiled` (seed 1 unsorted capture and 1 suggested event; the Today tab's badge shows 2).
  - `ask.test.tsx`: `/ask renders the Ask box`.
  - The routing test: `/inbox redirects to /suggestions` (assert the location).
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.**
  - Until Task 20.4 lands, `/suggestions` may render a placeholder `Page` titled "Suggestions". Task 20.4 replaces it.
  - Update the e2e page checks so they visit `/ask` and `/suggestions` instead of `/inbox` and `/insights`.
- [ ] **Step 4: Run them to see them pass**, plus `npm run lint && npm run typecheck && npm test && npm run test:e2e`.
- [ ] **Step 5: Commit**: `feat(shell): four tabs, header gear, Ask tab (Task 20.2)`

### Task 20.3: Capture is only capture

**Files:**
- Modify:
  - `src/features/capture/CapturePage.tsx`: remove the recent list, chips, Receipt and the Notes section; add the Handwrite and Dictate buttons; change the toast.
  - `src/features/library/ItemPage.tsx`: render `<Receipt capture={…} />` under a "What Airhead did" section when the item has a `capture_id`.
  - `src/features/capture/capture.test.tsx`, `instant.test.tsx`, `receipt.test.tsx`
- Create: `src/lib/capture/dictation.ts` and `src/lib/capture/dictation.test.ts`

**Interfaces:**
- Produces:
  - `dictationSupported(): boolean`, which checks `SpeechRecognition` or `webkitSpeechRecognition`.
  - `startDictation(onText: (text: string) => void, onEnd: () => void): () => void`, which returns a stop function. It uses `lang = navigator.language` and `interimResults = false`.
- Consumes: `createCapture` (`src/lib/db/captures.ts`), which returns `{ capture, event }`. Check the exact return shape in the file.

- [ ] **Step 1: Write the failing tests** (`capture.test.tsx`)
  - `capture shows only the box and five buttons`: the textbox has the exact placeholder; the buttons are Handwrite, Dictate, Photo, Paste link and Save; there is no list role and no "Recent".
  - `save shows Saved toast with View`: type "call the bank", Save, and expect `Saved. Airhead will file it` and a `View` button.
  - `View opens the item when sorted` (seed an item with that `capture_id`, expect `/library/item/<id>`) and `View opens Library when not sorted yet` (expect `/library`).
  - `instant event toast keeps Undo`: type "dentist tomorrow at 3pm", expect `Saved. Event added:` and `Undo`.
  - `Handwrite opens a new ink note` (expect `/notes/<id>`).
  - `Dictate without speech support focuses the box and shows the keyboard hint` (the text includes `Use the microphone on your keyboard`).
  - `receipt.test.tsx`: the receipt now renders on the item page for a sorted capture.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.**
  - Handwrite reuses whatever `NewNoteButtons` calls to create an ink note.
  - View resolves the item at click time: the first non-deleted item with `capture_id` equal to the capture's id.
  - Dictate appends the recognised text to the box with a space.
- [ ] **Step 4: Run them to see them pass**, plus the full checks.
- [ ] **Step 5: Commit**: `feat(capture): capture-only screen with a clear Saved toast (Task 20.3)`

### Task 20.4: One suggestion list and the Suggestions screen

**Files:**
- Create:
  - `src/lib/suggestions/build.ts`, `src/lib/suggestions/build.test.ts`
  - `src/features/suggestions/useSuggestions.ts`
  - `src/features/suggestions/SuggestionCard.tsx`
  - `src/features/suggestions/SuggestionsPage.tsx`, `src/features/suggestions/DoneByAirheadPage.tsx`
  - `src/features/suggestions/suggestions.test.tsx`
- Modify:
  - `src/app/routes.tsx`: `suggestions` and `suggestions/done`.
  - `src/features/suggestions/useSuggestionCount.ts`: count the built list plus the unfiled captures.
  - `src/features/inbox/FollowUps.tsx` and `src/features/inbox/AiActions.tsx`: export their answer-chip, approve and undo pieces for reuse, or move them under `src/features/suggestions/`. Delete what is no longer used.

**Interfaces:**
- Produces:
  ```ts
  export type SuggestionKind = 'question' | 'suggested' | 'approve';
  export type SuggestionSource =
    | { type: 'follow_up'; id: string }
    | { type: 'event'; id: string }        // items type=event status=suggested
    | { type: 'item'; id: string }         // isInboxSuggestion items
    | { type: 'fact'; id: string }         // memory_facts pending_approval
    | { type: 'leave'; id: string }        // leave proposals (see LeaveProposals.tsx for the record)
    | { type: 'ai_action'; id: string };   // ai_actions awaiting approval
  export interface Suggestion {
    key: string;          // `${source.type}:${source.id}`
    kind: SuggestionKind;
    title: string;
    from: string | null;  // 'From your capture: "<first 60 chars>"' when a capture is known
    why: string;          // one plain sentence
    createdAt: string;
    source: SuggestionSource;
  }
  export function buildSuggestions(input: SuggestionInput): Suggestion[]; // newest first, unique by key
  ```
  `SuggestionInput` holds the raw arrays the hook loads: followUps, events, items, facts, leave, aiActions and captures. They are the records the current Inbox and Today components already query; reuse those queries.
- `useSuggestions(): Suggestion[] | undefined`
- `<SuggestionCard s={Suggestion} />`, which carries the Accept, Change and Dismiss actions for each source. They map to the existing functions:
  - event: `acceptSuggestion` / open `/library/item/:id` / `dismissSuggestion`;
  - item: `resolveSuggestion`-based keep / open item / reject;
  - fact: `approveFact` / open `/settings/ai` / `rejectFact`;
  - leave: the existing book / change / dismiss;
  - ai_action: approve / open item / reject;
  - question: the answer chips plus Skip.
- `<SuggestionsPage />` has the filter `SegmentedControl` (All · Questions · Suggested · Approve) and the bottom row linking to `/suggestions/done`.
- `<DoneByAirheadPage />` is this week's applied `ai_actions`, each with Undo, reusing the AiActions log.

- [ ] **Step 1: Write the failing tests**
  - `build.test.ts`:
    - `each record appears once`: an item that is both `isInboxSuggestion` and the subject of a follow-up yields one card per record key, and keys are unique.
    - `kinds map: follow_up→question, event/item/fact/leave→suggested, ai_action→approve`.
    - `from names the capture`: the capture text "Dentist with Anna Tuesday" gives `From your capture: "Dentist with Anna Tuesday"`; text over 60 characters is cut with `…`.
    - `newest first`.
    - `answered, dismissed, deleted and non-pending records are excluded`.
  - `suggestions.test.tsx`:
    - `filter Questions shows only question cards`.
    - `Accept on a suggested event adds it to the calendar`: the event status becomes `open` and the card disappears.
    - `Dismiss removes the card`.
    - `question card shows answer chips, not Accept`.
    - `bottom row counts this week's changes` (seed 3 applied actions this week and 1 from last month; expect `Done by Airhead this week · 3 changes · each can be undone`).
    - `Undo on the done page reverts the action`.
    - `empty state` reads "Nothing needs you".
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** Keep `build.ts` pure, with no Dexie imports, so it is unit-tested with plain arrays.
- [ ] **Step 4: Run them to see them pass**, plus the full checks.
- [ ] **Step 5: Commit**: `feat(suggestions): one list of what needs you, with Done by Airhead (Task 20.4)`

### Task 20.5: Today in three sections

**Files:**
- Modify:
  - `src/features/today/TodayPage.tsx`: Events, then Tasks, then Suggestions.
  - `src/features/today/TodayParts.tsx`:
    - `TodayEvents` gets the section title "Events", the header link `Calendar ›` to `/calendar`, and one prep or "leave by" line per event from the existing `PlanLines` data;
    - `Top3` and `AlsoToday` merge into `TodayTasks`, with the done count and an `N more` expander.
  - `src/features/today/today.test.tsx`, `top3.test.tsx`, `scout.test.tsx`
- Delete when unused: `BriefLines`, `PlanLines` as a block, `QuestionsCard.tsx`, the Today `Suggestions.tsx` (superseded), and the Today usages of `CarryOverCards`, `LocationPicker`, `LeaveCounter` and `ScoutCards`. Keep the components that other screens still import; check with grep.

**Interfaces:**
- Consumes: `useSuggestions()` and `<SuggestionCard>` (Task 20.4).
- Produces: `TodayTasks({ view })`, where tasks are ordered Top 3 first, then due today, then overdue; the first 5 are shown, with `N more`.

- [ ] **Step 1: Write the failing tests** (`today.test.tsx`)
  - `three sections in order` (headings Events, Tasks, Suggestions).
  - `Events header links to Calendar`.
  - `event shows its prep line` (seed a plan prep line for the event, expect it under the event).
  - `Tasks shows done count and N more` (seed 7 tasks with 2 done, expect `2 done` and `2 more`).
  - `at most two suggestion cards and All N link` (seed 4 suggestions, expect 2 cards and `All 4 ›`, which links to `/suggestions`).
  - `no brief, location picker, carry-over, leave counter, Scout or Evening review on Today`.
  - `Suggestions section hidden when there are none`.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.**
  - Carry-over items still appear because unfinished tasks from yesterday are overdue in Tasks.
  - Scout cards render on Today only when `useLab('scout')` is on. They go below Suggestions, as their own section titled "Scout ideas".
- [ ] **Step 4: Run them to see them pass**, plus the full checks and `npm run test:e2e`.
- [ ] **Step 5: Commit**: `feat(today): Events, Tasks and Suggestions (Task 20.5)`

### Task 20.6: Inbox goes; Library gets Unfiled

**Files:**
- Modify:
  - `src/features/library/LibraryPage.tsx`: at the top, an `Unfiled` section shown only when non-empty. It holds the Inbox's Unsorted rows with the Sort now button, the per-capture Sort as / Retry actions and the "notes waiting" count. Below it goes the `To flesh out` section linking to Workshop.
  - `src/features/library/library.test.tsx`, `lists.test.tsx`
  - `tests/e2e-sync/ai.spec.ts`, `background.spec.ts`, `network.spec.ts`: wherever they open Inbox or press Sort now there, use Library.
  - `src/lib/db/captures.ts` and `src/lib/db/sorting.ts` comments that name Inbox.
- Delete: `src/features/inbox/` (InboxPage, tests, `useInboxCount`), after moving `sortnow.test.tsx` and `review.test.tsx` cases to `src/features/library/unfiled.test.tsx`.

**Interfaces:**
- Consumes: `INBOX_WAITING` from `src/lib/db/sorting.ts` (Task 20.2).
- Produces: `<UnfiledSection />` in `src/features/library/UnfiledSection.tsx`.

- [ ] **Step 1: Write the failing tests** (`unfiled.test.tsx`): port every case in `sortnow.test.tsx` and in the Unsorted part of `review.test.tsx`, rendering Library instead of Inbox. Add:
  - `Unfiled hidden when nothing waits`;
  - `Unfiled shows a failed capture with Retry`;
  - `To flesh out lists workshop items`.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement**, then delete `src/features/inbox/`. `grep -rn "features/inbox" src tests` must return nothing.
- [ ] **Step 4: Run them to see them pass**: the full checks plus `npm run test:e2e`. `npm run test:e2e-sync` runs in CI because this PR touches `src/` and `tests/e2e-sync/`.
- [ ] **Step 5: Commit**: `feat(library): Unfiled and To flesh out replace the Inbox (Task 20.6)`

### Task 20.7: Settings in three groups

**Files:**
- Modify: `src/features/settings/SettingsPage.tsx` (the overview only), `src/app/routes.tsx` (the sub-page routes) and the existing settings tests whose render paths change.
- Create:
  - `src/features/settings/pages/AccountPage.tsx`, holding Account, Security and Devices.
  - `AiSettingsPage.tsx`, holding the monthly AI budget moved from `features/insights/AiUsage.tsx` (cap input and usage bar; Insights keeps the charts), plus Memory.
  - `CaptureShortcutsPage.tsx`, holding CaptureTokens, BookmarkletLink and ShortcutsGuide.
  - `NotificationsPage.tsx`, holding NotificationSettings and TodaySettings.
  - `CalendarsPage.tsx`, holding LinkedCalendars, SharingSettings and PrepRules.
  - `WorkLeavePage.tsx`, holding WorkSettings and a link to `/work`.
  - `DataPage.tsx`, holding Sync, Export, the Version and Load latest version, and Design kit.
  - `src/features/settings/settingsIndex.ts`
  - `src/features/settings/settings.test.tsx`
  - Labs (Task 20.1) gains Scout settings under the Scout ideas toggle and the Check-up panel under Memory check-up, each shown when that Lab is on.

**Interfaces:**
- Produces:
  - `SETTINGS_INDEX: { path: string; title: string; group: 'top'|'brain'|'day'|'data'; keywords: string[]; value: (s: SettingsSummaryInput) => string }[]`. Paths are `/settings/account`, `/settings/ai`, `/settings/capture`, `/settings/notifications`, `/settings/calendars`, `/settings/work`, `/settings/data` and `/settings/labs`.
  - `value()` gives each row's current value. Examples:
    - AI: `€3.20 of €10 this month`, or `No limit`;
    - Notifications: `On · brief 07:30`, or `Off`;
    - Calendars: `2 linked`;
    - Labs: `2 on`, or `All off`;
    - Data: `Synced 2 min ago`.
  - Settings search filters rows by title and keywords (case-insensitive) and shows the matches as one list.

- [ ] **Step 1: Write the failing tests** (`settings.test.tsx`)
  - `overview shows search, account card, status row, then three groups in order` (group titles `Your second brain`, `Your day`, `Data and more`).
  - `every row shows its current value` (each row has non-empty trailing text).
  - `search "door" finds nothing; "budget" finds Airhead and AI; "face id" finds Account`.
  - `nothing removed`: each old section heading (Security, Devices, Notifications, Sync, Today, Work, Prep reminders, Sharing, Capture from anywhere, Linked calendars, Memory, Your data) is rendered on exactly one sub-page. Scout and Check-up appear under Labs when their Lab is on.
  - `monthly AI budget is set from Airhead and AI` (setting the cap writes `ai_monthly_cap_eur`).
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** Keep each panel component unchanged and only re-home it. The sub-pages use `Page` with a back link to `/settings`.
- [ ] **Step 4: Run them to see them pass**, plus the full checks and `npm run test:e2e`.
- [ ] **Step 5: Commit**: `feat(settings): three groups, sub-pages and search (Task 20.7)`

### Task 20.8: Stage 2 release

**Files:** Modify `docs/TEST-MATRIX.md` (a "Stage 2 — New shell" section naming the test for each of 20.1–20.7), `docs/MANUAL-CHECKLIST.md` (a "Stage 2 — New shell" section), `docs/BLOCKERS.md` ("Stage 2 ready for device testing on dev"), `docs/UI.md` (the navigation section now describes four tabs and the gear), `docs/CHANGELOG.md` and `docs/PLAN.md`.

- [ ] **Step 1:** Add the TEST-MATRIX rows. Name the manual-only items: real install on the iPhone, the safe areas with four tabs, and keyboard dictation on iOS.
- [ ] **Step 2:** Add these MANUAL-CHECKLIST lines:
  - Load the latest version.
  - Four tabs and the gear on the phone; the iPad sidebar.
  - Capture shows only the box and buttons; Save gives the toast and View opens the item.
  - Dictate works on the iPhone keyboard and in Chrome.
  - Today shows three sections, with the prep line on an event.
  - Suggestions: filter, Accept and Dismiss, and Done by Airhead with Undo.
  - Library shows Unfiled with Sort now.
  - Settings groups and search; every old setting is still findable.
  - Labs: turn Scout on and its cards return on Today.
  - A push notification that used to open Inbox opens Suggestions.
- [ ] **Step 3:** The release gate (CLAUDE.md §4b): every CI job is green on the last merged PR, including e2e sync.
- [ ] **Step 4: Commit**: `release: stage 2 (new shell) on dev (Task 20.8)`
