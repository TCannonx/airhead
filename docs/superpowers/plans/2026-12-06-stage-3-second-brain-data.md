# Stage 3: Second-brain data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every note gets a folder, a "When", people, a one-line "about", tags and links to related notes. Quick facts come back in two taps, and secret values never leave the device for the AI. Library and the note page show all of this, and a one-off backfill files the notes that already exist.

**Architecture:**
- **Data.** One additive migration adds the synced `folders` and `item_links` tables, four `items` columns and the `fact` type. Dexie v16 and `SYNC_TABLES` mirror them.
- **Sorting.** `sort-batch` gains a per-capture `meta` block. The planner checks it in code: only existing folder paths, only candidate ids, and the question cap. A new SQL function, `apply_item_meta`, writes metadata, new folders and AI links. `apply_sort_batch` v8 uses it, and so does the backfill.
- **Secret facts.** Secret facts are created on the device. The capture keeps only the label. Each server path that builds AI input or embeddings has a redaction step and a test.
- **Backfill.** The backfill runs one batch per local hour through the job ledger (`backfill:HH`) until no unprocessed items are left.

**Tech Stack:** React 19 + TypeScript, react-router, Dexie (`useLiveQuery`), Tailwind v4 and `src/ui`, Vitest + Testing Library, Playwright (e2e and e2e-sync), Supabase Postgres with RLS and pgTAP, and Deno Edge Functions (`_shared/ai.ts`, `_shared/prompts`, `_shared/schemas`).

**Spec:** `docs/superpowers/specs/2026-12-05-second-brain-overhaul-design.md`. The sections are §5.5 Library and §5.6 (the common layout only). From §6: folders, `items.folder_id`, `occurred_at`, `about`, `meta_status`, the `fact` type and `item_links`. Also §7 (sorting, questions, secret facts, backfill) and §13 (new folders ask first, the fact type, 3 questions a day). The visual reference is design canvas boards Library and Note.

## Global Constraints

- Migrations are additive only. Every new synced table gets the standard sync columns, the `set_server_updated_at` trigger, a `(user_id, server_updated_at)` index, the four RLS rules `user_id = (select auth.uid())`, `revoke delete` from authenticated, realtime, and a pgTAP file named after the migration number that includes a second-user RLS test.
- Migrations: `20261206000064_second_brain_data.sql`, `20261206000065_sort_metadata.sql`, `20261206000066_secret_facts.sql`, `20261206000067_backfill.sql`. Their pgTAP files are `supabase/tests/database/0064_second_brain_data.test.sql` … `0067_backfill.test.sql`.
- No foreign keys from `items.folder_id` or `item_links.*_item_id`, because push order between tables must never matter (the same as `items.list_id` and `page_items.item_id`).
- **A device push must never be rejected.** Any server rule on a device-writable column repairs the row instead of raising an error, because a refused upsert blocks sync for good (`push` throws and keeps the queue).
- `meta_status` values are `pending`, `proposed` and `confirmed`. **NULL means "never processed"** (every row that exists before migration 0064), and NULL is what the backfill selects. New rows default to `pending`. Sorting writes `proposed`. Any owner edit, and the backfill, write `confirmed`. **Nothing the server writes may overwrite a `confirmed` item's metadata.**
- Folders: maximum depth **3**. Kinds are `user` and `smart`. Seeded folders, in order: Work, Home (user); People, Ideas, Reading list, Meetings (smart). Only `user` folders are filing targets for the AI.
- Quick facts: `type = 'fact'`, `title` = label, `data.value` = value, `data.secret` boolean, `data.uses` integer (taps). A secret fact's value is **never** sent to any AI call, embedded, or written to `chunks`, `ai_usage`, `captures` or logs. Only its label is.
- Questions: at most **1** per capture or note, with at most **3** answer options. The default cap is **3** new questions per local day (`settings.data.questions.daily_cap`). Never ask twice about the same item. Questions show only under Today › Suggestions and on the item page, and never as push notifications.
- Sorting proposes at most **5** related items per capture, and only from the candidate list the function supplies. Unknown ids are dropped. `about` is one line of at most **80** characters.
- Settings keys:
  - `settings.data.filing = { enabled: boolean (default true), new_folders: 'ask' | 'auto' (default 'ask') }`
  - `settings.data.questions = { enabled: boolean (default true), daily_cap: integer 0–10 (default 3) }`
- Code shared by the app and the functions lives in `src/lib/brain/` with byte-identical copies in `supabase/functions/_shared/brain/`. These files have no imports, and a Deno test checks each copy (the same pattern as `src/lib/today/slots.ts`). Task 21.1 adds `src/lib/brain,supabase/functions/_shared/brain` to `--allow-read` in `.github/workflows/ci.yml` and CLAUDE.md §8.
- AI output schemas stay within `MAX_UNION_PARAMS` (16). New fields are non-nullable strings, with `''` meaning none, so the sorting schema's union count does not grow.
- Any change to the sorting schema updates `tests/mock-ai/server.mjs` in the same PR. The mock checks every answer against the request's schema, so a stale mock fails every e2e-sync AI test.
- e2e-sync specs cannot run on this machine. CI runs them on every PR that touches non-doc files. Write them against existing helpers (`tests/e2e-sync/helpers.ts`, `db.ts`) only, and read the job log with `python scripts/dev/ship.py logs <pr>`.
- UI: `docs/UI.md` and `src/ui` only. Tap targets are at least 44 px, pages work at 390 px, and copy is in plain sentence case. Lists use `GroupedList` + `ListRow`, and forms use `Sheet`.
- Each task is its own branch and PR off main. It ticks its line in `docs/PLAN.md`, adds one line to `docs/CHANGELOG.md`, records deviations in `docs/DECISIONS.md`, and uses Conventional Commits with the task number and the `Co-Authored-By` line.

## Calls made in this plan (recorded in DECISIONS by Task 21.1)

- **Backfill (owner's decision).** Existing items get AI metadata marked `confirmed`. There is no review queue and there are no follow-ups. It runs in batches through the job ledger, within the monthly cap.
  - With "Ask me first", the backfill drops new-folder proposals instead of making Suggestions, because a Suggestion is a review queue.
  - Ink notes with no readable text yet (no text boxes or summary) are set to `pending` without an AI call. Stage 5's transcription fills them.
- **Secret facts (owner's decision).** The device saves the fact item, and the capture keeps only the label (`text = label`, `payload.fact_item_id`).
  - This is a deliberate exception to "the capture's own text is never altered": the value is moved, not dropped, and lives only in the fact's `data.value`.
  - Detection covers captures (on the device, and again in `sort-batch` for Shortcut and bookmarklet captures). It does not cover the bodies of typed notes.
- **Smart folders are rows** (`kind='smart'`, `rule` jsonb), seeded with deterministic ids `seedFolderId(userId, n)`.
  - Migration 0064 seeds every existing user server-side.
  - A device seeds a new user on first Library open, but only after `folders` has been pulled once. Two devices therefore write the same rows, and a seed the owner deleted is never brought back.
  - "Lists" (spec §10) stays the existing Library row and is not seeded.
- **item_links are server-written.** A device may insert only `created_by='user'` rows. The owner may remove any link, AI-made links included, by soft delete: an owner-edits trigger keeps every other column as the server wrote it. A removed AI link stays removed (unique `(user_id, from_item_id, to_item_id, kind)`, and the server inserts with `do nothing`). Link ids are deterministic (`linkId`), so a device re-adding a link it had removed restores the same row.
- **A new-folder proposal is a Suggestion card**, `source.type = 'folder'`, built by `buildSuggestions`. It is stored the way `proposed_list` is: `items.data.proposed_folder = "<path>"`, one card per path. Accept creates the folders (reusing any with the same name), files the items and clears the key. Dismiss clears the key.
- **Routes.** `library/folder/:id` (the folder page), `library/facts`, `library/all` (the old "Everything" list with its filters, moved off the Library front page), and `settings/folders`. Person pages use the existing `library/pages/:id`, which the Stage 2 final fix (fix/stage-2-final-review) made core for `kind='person'` (and topic) pages: spec §13. No new person route.
- **One question per item, ever.** `MAX_FOLLOW_UPS = 1` and `MAX_OPTIONS = 3`. `MAX_ROUNDS = 1`: an answer is always final and never brings a second question (spec §7 "never ask twice about the same item").
- **Quick facts in Ask, on the device only.** Ask shows matching fact cards (masked when secret) next to the AI answer, matched by label words. The full Ask filters are Stage 4.
- **"When" defaults to the capture time.** It is shown as `occurred_at ?? capture.captured_at ?? created_at`. Sorting may set it only to a time that is not in the future.
- **Deleting a folder** soft-deletes it and its subfolders and unfiles their items. Smart folders can be renamed and reordered, but not deleted.

## Review Focus

1. **A secret value reaches the AI or the index by a path nobody listed.** Examples: a Shortcut capture "wifi pw: Blue-Fox-77", the corrections block in the sort prompt, a digest or summary SQL function, or a fact marked secret after it was embedded. Expect the value to appear in no AI request body, chunk, `ai_usage` row or digest output. Test owner: Task 21.3 (`no request body contains a secret value`, the `0066` canary, `a fact marked secret is re-embedded by label only`).
2. **The owner fixes a note's folder or "about", then a later sort of the note or the backfill puts the old value back.** Expect `confirmed` metadata never to be overwritten by the server. Test owner: Task 21.2 (`apply_item_meta leaves confirmed items alone`) and Task 21.8 (`backfill never selects a confirmed item`).
3. **Two devices, or an old device, make a row the server would refuse.** Examples: both devices seed folders, two devices nest folders past depth 3 or into a cycle, or a device re-adds a link it removed. Expect no duplicate seeds, a depth or cycle repaired by flattening (never an error), and a re-added link to restore the same row. Test owner: Task 21.1 (`folders_guard flattens instead of refusing`, `seed ids are deterministic`, `re-adding a removed link restores the same row`).
4. **The backfill hits the monthly cap halfway through, or the model skips some items.** Expect it to stop without a `failed` ledger row, resume next month where it stopped, mark every item it sent so it always moves forward, and never create a follow-up. Test owner: Task 21.8 (`cap reached is not a failure`, `every item sent is stamped`, `no follow-ups`).
5. **Many captures in one batch late in the day, a cap of 0, or questions switched off.** Expect at most `daily_cap` new questions per local day across batches, none when questions are off, and none about an item that already had one. Test owner: Task 21.2 (`daily cap counts questions asked earlier today`, `questions off asks none`, `an item already asked about is never asked again`).

---

### Task 21.1: Folders, links and metadata columns

**Files:**
- Create:
  - `supabase/migrations/20261206000064_second_brain_data.sql`, `supabase/tests/database/0064_second_brain_data.test.sql`
  - `src/lib/brain/linkId.ts`, `src/lib/brain/brainSettings.ts`, `src/lib/brain/brain.test.ts`
  - `supabase/functions/_shared/brain/linkId.ts`, `supabase/functions/_shared/brain/brainSettings.ts`, `supabase/functions/_shared/brain/copies.test.ts`
  - `src/lib/db/folders.ts`, `src/lib/db/folders.test.ts`, `src/lib/db/links.ts`, `src/lib/db/links.test.ts`
- Modify:
  - `src/lib/schemas/records.ts`: `folderSchema`, `itemLinkSchema`, the item fields, `'fact'` in `ITEM_TYPES`, and `SYNC_TABLES` + `schemas` + `RowTypes` (append `folders`, `item_links`).
  - `src/lib/db/db.ts`: v16.
  - `src/lib/db/repository.ts`: `newItem` defaults.
  - `src/lib/sorting/labels.ts`: `TYPE_LABELS.fact = 'Quick fact'`.
  - `src/lib/schemas/records.test.ts`, `src/lib/db/db.test.ts`
  - `tests/e2e-sync/tables.spec.ts`: fixtures for `folders` (a user folder) and `item_links` (a `created_by:'user'` row between the fixture note and capture item).
  - `.github/workflows/ci.yml` and `CLAUDE.md` §8: `--allow-read` gains `src/lib/brain,supabase/functions/_shared/brain`.
  - `docs/DECISIONS.md`: the calls above.

**Interfaces:**
- Produces (SQL):
  - The `folders` table:
    - `id, user_id, name text not null, parent_id uuid null, icon text null, color text null, sort_order int default 0, kind text check in ('user','smart') default 'user', rule jsonb null`, plus the sync columns.
    - Trigger `folders_guard` (before insert or update). When `parent_id` would make depth > 3 or a cycle, it sets `parent_id = null`. For the `authenticated` role it keeps `kind` and `rule` as they were on update.
  - The `items` columns:
    - `folder_id uuid null`, `occurred_at timestamptz null`, `about text null`.
    - `meta_status text null check (meta_status in ('pending','proposed','confirmed'))`. Add it without a default first, so existing rows stay NULL, then `set default 'pending'`.
    - The type check is replaced to add `'fact'`. This only widens the check.
    - Index `items_folder_idx (user_id, folder_id)`.
  - The `item_links` table:
    - `id, user_id, from_item_id uuid, to_item_id uuid, kind text check in ('related','derived_from','source','answers'), reason text null, confidence real null, created_by text check in ('ai','user')`, plus the sync columns.
    - Constraints: `unique (user_id, from_item_id, to_item_id, kind)` and `check (from_item_id <> to_item_id)`.
    - Insert policy `with check (user_id = auth.uid() and created_by = 'user')`.
    - Trigger `item_links_owner_edits` (authenticated): keeps every column except `deleted_at`, plus `reason` on `user` rows.
  - `seed_folders(p_user uuid) returns void` (security definer, service only). It inserts the six seeds with ids `('f01d00' || lpad(to_hex(n),2,'0') || '-' || substr(p_user::text, 10))::uuid`, `on conflict (id) do nothing`. The migration runs it for every user in `public.settings`.
- Produces (TS):
  - `FOLDER_KINDS`, `LINK_KINDS`, `META_STATUSES` and their types; `Folder`, `ItemLink`.
  - `Item` gains `folder_id?`, `occurred_at?`, `about?` and `meta_status?`, each `.nullish()`.
  - `ITEM_TYPES` includes `'fact'`.
  - `export type SmartRule = { type: ItemType } | { pages: 'person' }`; `readRule(rule: unknown): SmartRule | null`.
  - `SEED_FOLDERS: { n: number; name: string; kind: 'user'|'smart'; rule: SmartRule | null }[]` (n 1–6, in the order in Global Constraints).
  - `seedFolderId(userId: string, n: number): string`.
  - `ensureSeedFolders(db: AirheadDb, userId: string, opts: { pulled: boolean }): Promise<number>`. It writes only ids absent from Dexie (deleted rows count as present), and nothing when `!pulled`.
  - `createFolder(db, userId, name: string, parentId: string | null): Promise<Folder>`
  - `renameFolder(db, id, name)`
  - `moveFolder(db, id, parentId): Promise<boolean>` (false when `!canNest`)
  - `deleteFolder(db, id): Promise<void>` (the folder, its subfolders and the `folder_id` of their items)
  - `canNest(folders: Folder[], id: string | null, parentId: string | null): boolean`
  - `folderPath(folders: Folder[], id: string | null): Folder[]` (root first)
  - `findFolderByPath(folders: Folder[], path: string): Folder | null` (case-insensitive, `/`-separated)
  - `fileItem(db, itemId: string, folderId: string | null): Promise<void>`, which sets `meta_status='confirmed'`.
  - `linkId(userId: string, from: string, to: string, kind: string): Promise<string>`: SHA-256 of `${userId}|${from}|${to}|${kind}`, formatted as a UUID with version nibble 8 and variant 10. Shared copy.
  - `addLink(db, userId, fromId, toId): Promise<ItemLink>`: kind `related`, `created_by 'user'`, id `linkId(...)`. It un-deletes the row if it exists.
  - `removeLink(db, linkId: string): Promise<void>` (soft delete).
  - `readFiling(data: Record<string, unknown> | undefined): { enabled: boolean; new_folders: 'ask' | 'auto' }` and `readQuestions(data): { enabled: boolean; daily_cap: number }`. Shared copies. Anything invalid gives the defaults; `daily_cap` is clamped to 0–10.
- Dexie v16:
  - `items: 'id, type, status, capture_id, list_id, folder_id, start_at, due_at, server_updated_at, deleted_at, [type+status]'`
  - `folders: 'id, parent_id, kind, server_updated_at'`
  - `item_links: 'id, from_item_id, to_item_id, server_updated_at'`
  - An upgrade fills `folder_id`, `occurred_at`, `about` and `meta_status` with `null` on existing items.

- [ ] **Step 1: Write the failing tests**
  - pgTAP `0064`:
    - `second user cannot read or write folders or item_links`.
    - `existing items keep meta_status null; a new item defaults to pending`.
    - `type fact is accepted`.
    - `seed ids are deterministic`: `seed_folders('11111111-2222-3333-4444-555555555555')` creates `f01d0001-2222-3333-4444-555555555555` named `Work`, and running it twice leaves 6 rows.
    - `folders_guard flattens instead of refusing`: a 4th level and a cycle both end with `parent_id` null, and no error is raised.
    - `a device cannot change a smart folder's kind or rule`.
    - `a device insert with created_by ai is refused`.
    - `a device upsert of an existing ai link changes only deleted_at`: reason, kind and created_by are unchanged.
  - `brain.test.ts`:
    - `linkId is stable and a valid uuid`.
    - `readFiling defaults to enabled and ask`.
    - `readQuestions clamps daily_cap to 0–10, default 3`.
  - `copies.test.ts`: `the server copy of linkId.ts and brainSettings.ts is identical to the app's`.
  - `folders.test.ts`:
    - `seedFolderId matches the SQL formula` (the same example as above).
    - `ensureSeedFolders writes six once, and nothing before the first pull`.
    - `a deleted seed is not re-created`.
    - `canNest refuses depth 4 and cycles`.
    - `deleteFolder unfiles items in it and its subfolders`.
    - `fileItem confirms metadata`.
  - `links.test.ts`: `re-adding a removed link restores the same row` (same id, `deleted_at` null).
  - `db.test.ts`: `v16 upgrade gives old items null metadata`.
  - `records.test.ts`: `an item row without the new columns still parses`.
- [ ] **Step 2: Run them to see them fail**:
  - `npx vitest run src/lib/brain src/lib/db/folders.test.ts src/lib/db/links.test.ts src/lib/db/db.test.ts src/lib/schemas`
  - `DENO_NO_PACKAGE_JSON=1 npx deno@2.9.6 test --node-modules-dir=none --allow-read=src/lib/brain,supabase/functions/_shared/brain supabase/functions/_shared/brain`
  - pgTAP runs in CI only (`npm run test:db`).
- [ ] **Step 3: Implement** the migration (copy the RLS block from `20261116000049_pages.sql`) and the TS. Then fix `TYPE_LABELS` and any switch that `npm run typecheck` flags for `'fact'`.
- [ ] **Step 4: Run them to see them pass**, plus `npm run lint && npm run typecheck && npm test` and the full deno line. CI runs `e2e-sync/tables.spec.ts` with the two new fixtures.
- [ ] **Step 5: Commit**: `feat(data): folders, item links and metadata columns (Task 21.1)`

### Task 21.2: Sorting fills metadata, links and the one question

**Files:**
- Create:
  - `supabase/functions/_shared/prompts/sort-batch.v9.ts` (v8 plus folders, meta, related candidates, the fact type and the new question rules)
  - `supabase/functions/sort-batch/folders.ts`, `folders.test.ts`, `related.ts`, `related.test.ts`, `meta.test.ts`
  - `supabase/migrations/20261206000065_sort_metadata.sql`, `supabase/tests/database/0065_sort_metadata.test.sql`
- Modify:
  - `supabase/functions/_shared/schemas/sort.ts`: `SortMeta`, the `meta` field on each result, and `'fact'` in `SortedItem.type`.
  - `supabase/functions/sort-batch/plan.ts`, `run.ts`, `followups.test.ts`, `plan.test.ts`, `run.test.ts`
  - `supabase/functions/_shared/schemas/limits.test.ts` (unchanged assertion, re-run)
  - `supabase/functions/_shared/ai.contract.test.ts`
  - `tests/mock-ai/server.mjs`: `sortOne`, `sortNote` and `sortAnswer` return `meta`.
  - `tests/e2e-sync/ai.spec.ts`

**Interfaces:**
- Consumes: the columns and tables from 21.1; `readFiling` and `readQuestions` (shared copy); `linkId` (shared copy); `hybrid_search_for` (0052).
- Produces:
  - The schema:
    ```ts
    export const SortMeta = z.object({
      folder: z.string(),       // an existing path from <folders>, or ''
      new_folder: z.string(),   // a new path ("Work/Clients") only when nothing fits, or ''
      about: z.string(),        // one line, or ''
      occurred_at: z.string(),  // ISO 8601 with offset when the text says when it happened, or ''
      related: z.array(z.object({ id: z.string(), reason: z.string(), confidence: z.number() })),
    });
    ```
    `SortResult.results[]` gains `meta: SortMeta`. `SortAnswer` gains `meta?: SortMetaT`, because older saved answers lack it.
  - In `plan.ts`:
    - Constants: `MAX_FOLLOW_UPS = 1`, `MAX_OPTIONS = 3`, `MAX_ROUNDS = 1`, `MAX_RELATED = 5`, `ABOUT_MAX = 80`.
    - `PlannedItem` gains `folder_id: string | null`, `occurred_at: string | null`, `about: string | null` and `meta_status: 'proposed'`.
    - New types:
      ```ts
      export interface PlannedFolder { id: string; name: string; parent_id: string | null }
      export interface PlannedLink { id: string; from_item_id: string; to_item_id: string; kind: 'related' | 'derived_from'; reason: string | null; confidence: number | null }
      export interface MetaUpdate { item_id: string; folder_id: string | null; proposed_folder: string | null; occurred_at: string | null; about: string | null; topic_names: string[]; mentions: { kind: 'person' | 'project'; name: string }[]; meta_status: 'proposed' | 'confirmed' }
      ```
    - `SortPlan` gains `new_folders: PlannedFolder[]`, `links: PlannedLink[]` and `meta_updates: MetaUpdate[]`.
    - `PlanContext` gains:
      - `folders: { id: string; name: string; parent_id: string | null }[]` (user folders only)
      - `filing: { enabled: boolean; new_folders: 'ask' | 'auto' }`
      - `related: Map<string, Set<string>>` (candidate ids by capture or note id)
      - `questions: { enabled: boolean; left: number }`
      - `askedAbout: Set<string>` (item and note ids with any follow-up)
    - Because `linkId` is async, `planSort` stays sync: link ids are made in `run.ts` before apply, by `withLinkIds(plan, userId): Promise<SortPlan>`.
  - `folders.ts`: `resolveFolder(meta: { folder: string; new_folder: string }, folders, mode: 'ask' | 'auto'): { folder_id: string | null; proposed_folder: string | null; new_folders: PlannedFolder[] }`.
  - `related.ts`: `relatedCandidates(deps: { search(text: string): Promise<{ item_id: string }[]>; items(ids: string[]): Promise<{ id: string; type: string; title: string; created_at: string }[]> }, texts: Map<string, string>, exclude: Set<string>): Promise<Map<string, CandidateItem[]>>`, where `export interface CandidateItem { id: string; type: string; title: string; created_at: string }`. It allows at most 5 per capture, deduped by item.
  - SQL:
    - `apply_item_meta(p_user_id uuid, p_plan jsonb) returns jsonb` (`{folders, updated, links}`), service only. It reads `p_plan.new_folders`, `meta_updates` and `links`:
      - **New folders:** a planned folder that matches a live folder by `lower(name)` and parent is reused, and items pointing at the planned id are moved to it.
      - **Meta updates:** applied only where `meta_status is distinct from 'confirmed'`. Missing topics are created. `data.mentions` is merged, and `data.proposed_folder` is set or cleared.
      - **Links:** inserted with `created_by 'ai'` `on conflict do nothing`, only when both items are the user's and live.
    - `apply_sort_batch` v8: a copy of v7 (0039) whose item insert writes the four new columns. It then performs `apply_item_meta`. The result gains `links` and `folders` counts.

- [ ] **Step 1: Write the failing tests**
  - `folders.test.ts`:
    - `an existing path is matched case-insensitively`.
    - `a smart folder name is never a target`.
    - `a new folder under ask becomes proposed_folder`.
    - `under auto it becomes new folders with their parent chain`.
    - `a path deeper than 3 is cut to 3 levels`.
    - `filing off files nothing`.
  - `meta.test.ts`:
    - `items of a capture get its folder, about and occurred_at with meta_status proposed`.
    - `unknown related ids are dropped` (an id not in `ctx.related`).
    - `at most 5 related, never the item itself or another item from the same capture`.
    - `about is one line cut to 80 characters`.
    - `an occurred_at in the future or unreadable is null`.
    - `note results update the note's own metadata, and items found in it get a derived_from link to it`.
    - `a fact item's body becomes data.value and its title is the label`.
    - `withLinkIds gives every link its linkId`.
  - `followups.test.ts`:
    - `one question per capture with at most 3 options`.
    - `daily cap counts questions asked earlier today` (left = 1 → one question across a 3-capture batch).
    - `questions off asks none`.
    - `an item already asked about is never asked again`.
    - `answers never bring another round`.
    - Update the existing cases that expect 3 questions, 4 options or round 2.
  - `related.test.ts`: `candidates are deduped by item, capped at 5 and exclude the batch's own items`.
  - `run.test.ts`:
    - `the prompt lists user folders as paths and each capture's candidates`.
    - `questions asked today are counted from local midnight`.
  - `ai.contract.test.ts`: `sorting with folders and candidates: the real request is accepted and meta parses`.
  - pgTAP `0065`:
    - `apply_sort_batch writes folder, about, occurred_at and proposed`.
    - `a planned folder that already exists is reused, no duplicate`.
    - `links skip another user's or a deleted item`.
    - `a link the owner removed stays removed when proposed again`.
    - `apply_item_meta leaves confirmed items alone`.
    - `proposed_folder is set in data`.
  - `e2e-sync/ai.spec.ts`: `a work capture is filed into Work with its about line, on both devices`.
    - Capture `Work: send the Q3 numbers to Anna` and Sort now.
    - Device B's item page shows `Folder Work` and the about text.
    - The mock gives `meta.folder = 'Work'` and `about = 'Q3 numbers for Anna'` for any capture starting `Work:`.
- [ ] **Step 2: Run them to see them fail**: `DENO_NO_PACKAGE_JSON=1 npx deno@2.9.6 test … supabase/functions/sort-batch supabase/functions/_shared` (the full flag set from CLAUDE.md §8).
- [ ] **Step 3: Implement.**
  - `run.ts` loads:
    - live `user` folders;
    - `readFiling` and `readQuestions` from settings;
    - the round-1 `follow_ups` created since local midnight (`left = daily_cap - count`);
    - the ids in `askedAbout`;
    - related candidates through `hybrid_search_for`. Pass a zero vector with `semantic_weight 0` when `deps.embed` is missing.
  - The prompt gets `<folders>` (one path per line) and `<related for="<capture id>">` blocks, both marked as data.
  - Keep `SORT_BATCH_VERSION = 'sort-batch.v9'`. Delete `sort-batch.v8.ts` once nothing imports it.
  - The mock's `meta` is empty strings and `[]`, except for the `Work:` case.
- [ ] **Step 4: Run them to see them pass**, plus the full deno line and `npm test`. CI runs pgTAP and e2e-sync.
- [ ] **Step 5: Commit**: `feat(sorting): folders, about, when, related links and one question (Task 21.2)`

### Task 21.3: Secret facts never reach the AI

**Files:**
- Create:
  - `src/lib/brain/secretFact.ts` and its server copy `supabase/functions/_shared/brain/secretFact.ts`
  - `src/lib/brain/secretFact.test.ts`
  - `supabase/migrations/20261206000066_secret_facts.sql`, `supabase/tests/database/0066_secret_facts.test.sql`
- Modify:
  - `src/lib/db/captures.ts`, `src/lib/db/captures.test.ts`
  - `supabase/functions/_shared/brain/copies.test.ts` (adds `secretFact.ts`)
  - `supabase/functions/sort-batch/run.ts`, `plan.ts`, `run.test.ts`, `plan.test.ts`
  - `supabase/functions/_shared/prompts/sort-batch.v9.ts`: one rule for `fact="true"` blocks: "a quick fact whose value is hidden; return no items, only meta".
  - `supabase/functions/embed-items/text.ts`, `index.ts`, `run.test.ts`

**Interfaces:**
- Consumes: `MetaUpdate` and `PlanContext` (21.2).
- Produces:
  - `detectSecret(text: string): { label: string; value: string } | null`.
    - It needs a single line of at most 12 words.
    - The label is 1–4 words ending in or containing one of `code`, `pin`, `password`, `passcode`, `pw`, `pwd`, `passphrase`, `combination`, `combo`.
    - An optional `is`, `:` or `-` follows, then one value token of 3–64 characters containing a digit or a symbol, which ends the text.
    - The label is returned capitalised, without the trailing `is` or `:`.
  - `maskValue(value: string): string`, which is `'••••'` whatever the length.
  - `redactForAI(text: string): string`, which gives the label when `detectSecret` hits and the text unchanged otherwise.
  - In `createCapture`, when `detectSecret(text)` hits (text only, no photo or URL):
    - the capture is saved with `text = label` and `payload.fact_item_id`, and stays `unsorted`;
    - the fact item is saved: `type 'fact'`, `title = label`, `data { value, secret: true, uses: 0 }`, `capture_id`, `meta_status 'pending'`.
  - `CaptureResult` gains `fact: Item | null`.
  - `PlanContext` gains `secrets: Map<string, { label: string; value: string }>` (the server guard's hits, by capture id) and `factItems: Map<string, string>` (capture id → `payload.fact_item_id`).
    - For either kind of capture, the model's items are dropped.
    - A `factItems` capture gets a `MetaUpdate` for its fact item.
    - A `secrets` capture gets one new fact item whose `data.value` comes from code, never from the model.
  - `itemParts` gains `type`:
    - a non-secret fact adds `data.value`;
    - a secret fact adds nothing beyond the title;
    - `body` is never read for a secret fact.
  - SQL: trigger `items_secret_fact_guard` (before insert or update on items). For `type='fact' and (data->>'secret')::boolean`:
    - a non-empty `body` moves into `data.value` (only if `data.value` is empty);
    - `body` is then set to null.
    - It never raises an error.

- [ ] **Step 1: Write the failing tests**
  - `secretFact.test.ts`. These hit:
    - `door code 4821#` → `{ label: 'Door code', value: '4821#' }`
    - `wifi pw: Blue-Fox-77` → `{ label: 'Wifi pw', value: 'Blue-Fox-77' }`
    - `Alarm PIN is 9921` → `{ label: 'Alarm PIN', value: '9921' }`

    These miss (null): `call John about the door code tomorrow`, `pin the poster up`, `password reset email from the bank`, and a 2-line text.
  - `copies.test.ts`: `the server copy of secretFact.ts is identical`.
  - `captures.test.ts`:
    - `a door code capture saves a secret fact and keeps only the label`: the capture text is `Door code`, the payload carries `fact_item_id`, and `JSON.stringify(capture)` does not contain `4821`.
    - `the fact is there offline at once`.
  - `run.test.ts`: `no request body contains a secret value`. A fake AI client records every request. The batch has a Shortcut capture `wifi pw: Blue-Fox-77` with no `fact_item_id`, and the corrections include an earlier capture `door code 4821#`. Assert:
    - `JSON.stringify(requests)` contains neither `Blue-Fox-77` nor `4821`;
    - the plan has one fact item with `data.value = 'Blue-Fox-77'`.
  - `plan.test.ts`: `a capture with fact_item_id makes no new items and files the fact`.
  - `embed-items/run.test.ts`:
    - `a secret fact is embedded by its label only`.
    - `a non-secret fact's value is searchable`.
    - `a fact marked secret is re-embedded by label only` (its chunks are rewritten without the value).
  - pgTAP `0066`:
    - `a secret fact's body moves to data.value`.
    - `the secret fact canary`: with a secret fact whose value is `S3CR3T-4821`, the text of `morning_digest`, `weekly_digest`, `plan_digest`, `day_digest_source`, `tidy_candidates`, `notes_for_sorting` and `pages_to_summarise` never contains it. Use each function's real arguments for the test user.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** If the canary finds a leaking digest, add `and not (i.type = 'fact' and coalesce((i.data->>'secret')::boolean, false))` to that function in migration 0066, as a `create or replace` copy of its latest version.
- [ ] **Step 4: Run them to see them pass**, plus the full checks.
- [ ] **Step 5: Commit**: `feat(facts): secret facts stay on the device; only the label is sent (Task 21.3)`

### Task 21.4: Library with folders and Recent

**Files:**
- Create:
  - `src/features/library/FoldersSection.tsx`, `src/features/library/RecentSection.tsx`, `src/features/library/NewFolderSheet.tsx`
  - `src/features/library/AllItemsPage.tsx` (the old "Everything" section, unchanged, at `library/all`)
  - `src/lib/folders/view.ts`, `src/lib/folders/view.test.ts`, `src/features/library/folders.test.tsx`
- Modify:
  - `src/features/library/LibraryPage.tsx`: the order is search, Unfiled, Quick facts (placeholder slot for 21.5), Folders, Recent, To flesh out, New, and the Lists, Pages, Topics and Trash rows.
  - `src/app/routes.tsx`, `src/features/library/library.test.tsx`
  - `tests/e2e/pageChecks.ts` and `tests/e2e/pages-u4.spec.ts`: `/library/all`.

**Interfaces:**
- Consumes: `Folder`, `SmartRule`, `readRule`, `ensureSeedFolders`, `createFolder` and `canNest` (21.1).
- Produces:
  - `smartMatches(rule: SmartRule, item: Item): boolean`. `{type}` matches live items of that type. `{pages:'person'}` matches no items, because its page lists person pages.
  - `folderCounts(folders: Folder[], items: Item[]): Map<string, number>`: live items, open or done. Smart folders count by rule. Reading list also gives `unread` (open readings).
  - `childNames(folders: Folder[], id: string, max = 3): string[]`.
  - `recentItems(items: Item[], limit = 10): Item[]`: live items, excluding `fact` and `list_entry`, newest by `occurred_at ?? created_at`.
  - `linkCounts(links: ItemLink[]): Map<string, number>`: live links, counted at both ends.
  - `<FoldersSection />` shows root folders sorted by `sort_order`. Each row's subtitle reads `N items · Sub1, Sub2, Sub3`. Reading list shows `N unread`. There is a `New folder` row.
  - `<RecentSection />` rows show the title and `date · folder · N links`, with an `All ›` header link to `/library/all`.

- [ ] **Step 1: Write the failing tests**
  - `view.test.ts`:
    - `smartMatches by type`.
    - `a folder counts its own items; subfolder names show separately`.
    - `Reading list counts unread`.
    - `recent excludes facts and list entries and sorts by When`.
    - `link counts ignore removed links`.
  - `folders.test.tsx`:
    - `Library seeds six folders on first open after the first pull`.
    - `folders list shows counts and up to three subfolder names`.
    - `New folder creates a folder at the top level, or inside the chosen parent`. The parent `Select` lists only folders where `canNest` holds.
    - `Recent shows date, folder and link count`.
    - `All opens the full item list with its filters` (the type chips and topic filter on `/library/all`).
    - `Unfiled still shows at the top when captures wait`.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** `pulled` is `(await db.sync_state.get('folders')) !== undefined`, or `true` in local mode (no remote).
- [ ] **Step 4: Run them to see them pass**, plus the full checks and `npm run test:e2e`.
- [ ] **Step 5: Commit**: `feat(library): folders and Recent (Task 21.4)`

### Task 21.5: Quick facts in Library, search and Ask

**Files:**
- Create:
  - `src/lib/db/facts.ts`, `src/lib/db/facts.test.ts`, `src/lib/facts/match.ts`, `src/lib/facts/match.test.ts`
  - `src/features/library/QuickFacts.tsx` (the section, `FactTile` and `NewFactSheet`), `src/features/library/FactCard.tsx`, `src/features/library/FactsPage.tsx`
  - `src/features/library/facts.test.tsx`
- Modify:
  - `src/features/library/LibraryPage.tsx` (the Quick facts section; fact search results render `FactCard`)
  - `src/lib/search/index.ts`, `src/lib/search/search.test.ts`
  - `src/features/library/AskPanel.tsx`, `src/features/library/ask.test.tsx`
  - `src/app/routes.tsx` (`library/facts`), `tests/e2e/pageChecks.ts`

**Interfaces:**
- Consumes: the `fact` type (21.1); `maskValue` (21.3).
- Produces:
  - `createFact(db, userId, input: { label: string; value: string; secret: boolean }): Promise<Item>`, with `meta_status 'confirmed'` and no capture, so it is never sorted.
  - `updateFact(db, id, patch: Partial<{ label: string; value: string; secret: boolean }>)`
  - `copyFact(db, id): Promise<string>`: copies the value to the clipboard, increments `data.uses`, and returns the value.
  - `topFacts(items: Item[], n = 4): Item[]`: by `data.uses` descending, then `updated_at`.
  - `matchFacts(query: string, facts: Item[], max = 3): Item[]`:
    - label tokens are lowercased words of at least 3 characters, excluding stop words;
    - a fact matches when all its label tokens appear in the query, or 2 or more do;
    - results are ranked by tokens matched.
  - `<FactTile fact />`:
    - a non-secret tap copies the value and toasts `Copied`;
    - a secret tile shows `••••`, and a tap reveals the value for 10 s and copies it.
  - `<FactCard fact />` shows the label, then the value (masked when secret, tap to reveal) and a `Copy` button.
  - Search: a fact's document body is its value only when not secret, and `SearchResult.itemType` is `'fact'`.

- [ ] **Step 1: Write the failing tests**
  - `facts.test.ts`:
    - `createFact saves a confirmed fact with no capture`.
    - `copyFact copies and counts uses`.
    - `topFacts orders by uses`.
  - `match.test.ts`: `What's the office door code?` matches `Office door code` and not `Wifi password`; `door code` matches `Door code`.
  - `search.test.ts`:
    - `a non-secret fact is found by its value`.
    - `a secret fact is found by its label, never by its value`.
  - `facts.test.tsx`:
    - `Library shows the 4 most used facts and All`.
    - `tapping a tile copies the value` (mock `navigator.clipboard.writeText`).
    - `a secret tile is masked until tapped`.
    - `New quick fact with Secret on saves data.secret true`.
    - `search shows a fact card, masked when secret`.
  - `ask.test.tsx`: `Ask shows the matching fact card next to the answer, and the question sent to the server has no fact value`. Assert that the fake ask service received only the question text.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** Facts never go to the server's `ask` call. Matching runs before the call, on the device.
- [ ] **Step 4: Run them to see them pass**, plus the full checks and `npm run test:e2e`.
- [ ] **Step 5: Commit**: `feat(facts): quick facts in Library, search and Ask (Task 21.5)`

### Task 21.6: Folder page, filing settings and new-folder suggestions

**Files:**
- Create:
  - `src/features/library/FolderPage.tsx`, `src/features/library/folderPage.test.tsx`
  - `src/features/settings/pages/FoldersSettingsPage.tsx`, `src/features/settings/folderSettings.test.tsx`
  - `src/lib/db/folderProposals.ts`, `src/lib/db/folderProposals.test.ts`
- Modify:
  - `src/app/routes.tsx`: `library/folder/:id`, and `settings/folders`.
  - `src/features/settings/pages/AiSettingsPage.tsx`: Filing and "Structure and questions" sections.
  - `src/features/settings/settingsIndex.ts`, `useSettingsSummary.ts` and `settings.test.tsx`: a "Folders and quick facts" row in **Your second brain**, between Airhead and AI and Capture shortcuts.
  - `src/lib/suggestions/build.ts`, `build.test.ts`, `src/features/suggestions/useSuggestions.ts`, `SuggestionCard.tsx`, `suggestions.test.tsx`
  - `tests/e2e/pages-u4.spec.ts` (`/settings/folders`)

**Interfaces:**
- Consumes: the folder helpers (21.1), `smartMatches` and `folderCounts` (21.4), `readFiling` and `readQuestions` (21.1), and `data.proposed_folder` (21.2).
- Produces:
  - `<FolderPage />` contains:
    - a breadcrumb (`folderPath`) and the title;
    - a subfolders list, then the items newest first, by `occurred_at ?? created_at`;
    - a menu with Rename, `New subfolder` (hidden at depth 3) and Delete (user folders only, with a confirm sheet).

    Smart folders list `smartMatches` items. People lists active person pages, linking to `/library/pages/:id` (Task 21.7).
  - `SuggestionSource` gains `{ type: 'folder'; id: string }`, where `id` is the lowercased path. `SuggestionInput` gains `proposals: Item[]`, the items with `data.proposed_folder`.
    - One card per path: kind `suggested`, title `New folder: <path>`, and why `Airhead would file N notes here. It asks before making folders.`
    - `from` is the first item's capture.
  - `acceptFolderProposal(db, userId, path: string, itemIds: string[]): Promise<Folder>`. It creates the missing levels, reusing a live folder with the same name under the same parent, and never goes past depth 3. It files the items, clears `data.proposed_folder` and keeps `meta_status`.
  - `dismissFolderProposal(db, itemIds: string[]): Promise<void>` clears `data.proposed_folder`.
  - The card's Change opens a `Sheet` with the path in a `TextField`, then accepts with the edited path.
  - `SettingsSummaryInput` gains `folders: number | undefined` and `facts: number | undefined`. The row value is `7 folders · 4 quick facts`, and the row keywords are `folders`, `facts`, `door code`, `wifi`.
  - Airhead and AI:
    - **Filing:** a `Toggle` "File captures into folders", and a `SegmentedControl` "New folders" with `Ask me first · Automatic`, saved to `filing`.
    - **Structure and questions:** a `Toggle` "Ask for missing details" and a number field "At most N questions a day" (0–10), saved to `questions`. The footnote reads `Questions only appear under Today › Suggestions.`
    - The `Airhead and AI` keywords gain `filing`, `folders`, `questions`.
  - `FoldersSettingsPage`: the folder tree with Rename, Move (a parent `Select` limited by `canNest`), up and down reorder, and Delete. Below it, a link to `/library/facts`.

- [ ] **Step 1: Write the failing tests**
  - `folderPage.test.tsx`:
    - `a folder page lists subfolders then items newest first`.
    - `breadcrumb shows the path`.
    - `New subfolder is hidden at depth 3`.
    - `deleting a folder unfiles its items`.
    - `a smart folder lists items by rule and cannot be deleted`.
    - `People lists person pages, and a tap opens /library/pages/:id with the Pages Lab off`.
  - `folderProposals.test.ts`:
    - `accept creates Work/Clients once and files every item`.
    - `accept reuses an existing folder with the same name`.
    - `dismiss clears the proposal`.
  - `build.test.ts`:
    - `items proposing the same folder make one card`.
    - `a folder card counts its notes`.
  - `suggestions.test.tsx`: `Accept on a folder card files the notes and the card disappears`.
  - `folderSettings.test.tsx`:
    - `Automatic saves filing.new_folders auto`.
    - `questions a day saves questions.daily_cap`.
    - `moving a folder under its own child is not offered`.
  - `settings.test.tsx`:
    - `Your second brain lists Airhead and AI, Folders and quick facts, Capture shortcuts in order`.
    - `search "door code" finds Folders and quick facts`.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them to see them pass**, plus the full checks and `npm run test:e2e`.
- [ ] **Step 5: Commit**: `feat(folders): folder page, filing settings and new-folder suggestions (Task 21.6)`

### Task 21.7: Note page: properties, Linked, Mentioned in and the one question

**Files:**
- Create:
  - `src/features/item/ItemProperties.tsx`, `src/features/item/ItemLinks.tsx`, `src/features/item/ItemQuestion.tsx`, `src/features/item/Breadcrumb.tsx`
  - `src/lib/db/itemMeta.ts`, `src/lib/db/itemMeta.test.ts`
  - `src/features/item/item.test.tsx`
- Modify:
  - `src/features/library/ItemPage.tsx`. The order is Breadcrumb and title, Properties, What you wrote, Airhead asks, Linked and Mentioned in, What Airhead did, then the existing type-specific parts and actions. `FollowUpList` is replaced by `ItemQuestion`.
  - `src/features/notes/NotePage.tsx`: Breadcrumb at the top, Properties above the editor, and Airhead asks and Linked below it.
  - `src/features/capture/receipt.test.tsx`
  - `tests/e2e-sync/ai.spec.ts`

**Interfaces:**
- Consumes:
  - `folderPath` and `fileItem` (21.1); `addLink` and `removeLink` (21.1);
  - `answerFollowUp`, `dismissFollowUp` and `openFollowUps` (`src/lib/db/followUps.ts`);
  - `Receipt` and `SearchIndex`; `FactCard` and `updateFact` (21.5); person pages at `/library/pages/:id`, core for `kind='person'` since the Stage 2 final fix.
- Produces:
  - `whenOf(item: Item, capture: Capture | null): string`, which is `occurred_at ?? capture?.captured_at ?? created_at`.
  - `setItemMeta(db, userId, itemId, patch: { occurred_at?: string | null; about?: string | null; folder_id?: string | null; topic_names?: string[]; people?: string[] }): Promise<void>`.
    - People are written to `data.mentions` as `{kind:'person'}`, keeping project mentions. The page drain then relinks pages.
    - Tags are found or created by name through the existing topics helpers.
    - It always sets `meta_status='confirmed'`.
  - `confirmItemMeta(db, itemId): Promise<void>`.
  - `<ItemProperties item capture />`:
    - rows for When, People, About, Tags and Folder, each editable in a `Sheet`;
    - People open the person page;
    - when `meta_status === 'proposed'`, values show the footnote `Suggested by Airhead` and a `Looks right` button.
  - `<ItemLinks item />`:
    - **Linked** lists live `item_links` with `from_item_id = item.id`, and **Mentioned in** lists those with `to_item_id = item.id`;
    - each row shows the other item's title and type label, plus the reason as its subtitle;
    - each row has a Remove action, and `Link to…` opens a search `Sheet` that calls `addLink`.
  - `<ItemQuestion itemId />` shows the newest open follow-up whose `item_id` or `note_id` is this item (at most one). It has the answer chips, a `TextField`, Send and Skip. The section title is `Airhead asks · optional`, and the section is hidden when no question is open.
  - What Airhead did: the receipt collapses to one line (`What Airhead did · <date>`, which expands on tap) once the capture is more than 24 h old.
  - A fact item's page shows `FactCard` and a `Secret` toggle (`updateFact`) instead of the body field.

- [ ] **Step 1: Write the failing tests**
  - `itemMeta.test.ts`:
    - `editing any property confirms the metadata`.
    - `people edits keep project mentions`.
    - `a new tag creates its topic once`.
    - `whenOf falls back to captured_at then created_at`.
  - `item.test.tsx`:
    - `properties show When, People, About, Tags and Folder in order`.
    - `proposed values show Suggested by Airhead and Looks right confirms them`.
    - `breadcrumb shows the folder path`.
    - `What you wrote shows the capture text unchanged`.
    - `at most one question, and Skip dismisses it`.
    - `answering sends the answer as a capture`.
    - `Linked and Mentioned in show both directions with type labels`.
    - `Remove hides a link`.
    - `Link to adds a user link`.
    - `a note page shows the same properties and links`.
    - `a fact page masks a secret value and Secret toggles it`.
    - `a person on the People row opens /library/pages/:id`.
  - `receipt.test.tsx`: `the receipt is one line after a day and expands on tap`.
  - `e2e-sync/ai.spec.ts`: `a related link made by sorting shows as Linked on one note and Mentioned in on the other, on both devices`.
    - Seed an earlier item via a first capture `Boiler service booked with Pat`.
    - Then capture `Pat says the boiler needs a new valve`.
    - The mock returns, as its one related id, the first `<related>` candidate whose title contains `Boiler`.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** Move nothing type-specific out of `ItemPage`: event times, prep rules, task due, `ReadingDetails`, `PlanPanel`, `ItemPages`, Workshop and Top 3 keep their places below the common sections.
- [ ] **Step 4: Run them to see them pass**, plus the full checks and `npm run test:e2e`.
- [ ] **Step 5: Commit**: `feat(item): properties, Linked, Mentioned in and one question (Task 21.7)`

### Task 21.8: Backfill existing notes as confirmed

**Files:**
- Create:
  - `supabase/functions/sort-batch/backfill.ts`, `supabase/functions/sort-batch/backfill.test.ts`
  - `supabase/functions/_shared/prompts/backfill.v1.ts`
  - `supabase/migrations/20261206000067_backfill.sql`, `supabase/tests/database/0067_backfill.test.sql`
  - `tests/fixtures/ai/backfill.json`
- Modify:
  - `supabase/functions/_shared/schemas/sort.ts` (`BackfillResult`), `limits.test.ts`, `ai.contract.test.ts`
  - `supabase/functions/scheduler-tick/tick.ts`, `tick.test.ts`, `index.ts`
  - `src/lib/status/systemStatus.ts`, `systemStatus.test.ts`
  - `src/features/settings/pages/AiSettingsPage.tsx`, `folderSettings.test.tsx`
  - `tests/mock-ai/server.mjs` (a `backfill_meta` task)
  - `tests/e2e-sync/ai.spec.ts`

**Interfaces:**
- Consumes:
  - `SortMeta`, `resolveFolder`, `relatedCandidates`, `withLinkIds` and `MetaUpdate` (21.2);
  - `apply_item_meta` (21.2);
  - `redactForAI` (21.3) and `itemParts` (21.3);
  - `callAI` and `retryableFailure` (`_shared/ai.ts`); `claim_job` and `finish_job`.
- Produces:
  - The schema: `BackfillResult = z.object({ results: z.array(z.object({ item_id: z.string(), meta: SortMeta, topics: z.array(z.string()), mentions: z.array(z.object({ kind: z.enum(['person','project']), name: z.string() })) })) })`.
  - In `backfill.ts`:
    - `BACKFILL_BATCH = 25`.
    - `runBackfill(deps: { db: SupabaseClient; ai: AIClient; store: UsageStore; embed?: (t: string) => Promise<number[]>; now?: Date }, userId: string): Promise<{ sent: number; updated: number; failure: string | null }>`.
    - `export interface BackfillItem { id: string; type: string; title: string; text: string; created_at: string }` (`text` is already redacted) and `export type BackfillAnswer = z.infer<typeof BackfillResult>`.
    - `planBackfill(items: BackfillItem[], answer: BackfillAnswer, ctx: { folders; filing; related: Map<string, Set<string>> }): { meta_updates: MetaUpdate[]; links: PlannedLink[]; new_folders: PlannedFolder[] }`.
      - Every sent item gets a `MetaUpdate` with `meta_status 'confirmed'`, even if the answer skipped it.
      - Under `ask`, new folders are dropped, and there is no `proposed_folder`.
      - It never creates follow-ups.
    - Selection:
      - items with `meta_status is null`, `deleted_at is null`, `type <> 'list_entry'` and `status in ('open','done')`, newest first;
      - secret facts are sent as their label only;
      - ink notes with no text from `itemParts` are set straight to `pending`, with no AI call.
    - The AI call uses task `backfill_meta`, `tier 'small'`, `effort 'low'` and `background: true`.
  - SQL:
    - The partial index `items_meta_backfill_idx on items (user_id) where meta_status is null and deleted_at is null`.
    - `backfill_users() returns table (user_id uuid, settings jsonb)` (service only): users with at least one eligible item.
    - `mark_meta_pending(p_user uuid, p_ids uuid[]) returns int`.
  - The tick:
    - `TickStore.backfillUsers?(): Promise<{ user_id: string; settings: Record<string, unknown> }[]>` and `TickExtras.backfill?(userId: string) => Promise<JobOutcome>`.
    - After the per-user loop, each backfill user claims `backfill:<HH>` (local hour, 2 digits) for its local date. It is an AI job under the one-AI-job-per-tick rule: `isAi` checks the name before the `:`.
    - `AI_JOBS` gains `'backfill'`.
    - The outcome's `failure` is `retryableFailure(error_code)`. `cap_reached` is a deliberate skip.
  - `jobLabel('backfill:14')` is `Filing older notes`.
  - Settings › Airhead and AI, under Filing: `Filing older notes: N left`. It is shown while N > 0, where N is the local count of eligible items.

- [ ] **Step 1: Write the failing tests**
  - `backfill.test.ts`:
    - `items are stamped confirmed with folder, about, when, tags, people and links`.
    - `every item sent is stamped, even when the answer skips it`.
    - `unknown related ids and folders are dropped; under ask no proposal is made`.
    - `under auto a new folder is created`.
    - `no follow-ups`.
    - `a secret fact is sent as its label only` (the request body has no value).
    - `ink notes without text are marked pending without an AI call`.
    - `cap reached is not a failure` (`failure` null, nothing stamped).
    - `an API timeout is a failure the ledger retries`.
  - `tick.test.ts`:
    - `a backfill user claims backfill:HH once per local hour`.
    - `backfill waits when another AI job ran this tick`.
    - `no claim when backfillUsers is empty`.
  - `systemStatus.test.ts`: `backfill slots read as Filing older notes`.
  - pgTAP `0067`:
    - `backfill_users lists only users with eligible items`.
    - `backfill never selects a confirmed item`: a confirmed or pending item does not make its user eligible.
    - `mark_meta_pending sets pending only on null rows of that user`.
  - `limits.test.ts`: add `BackfillResult` to the list.
  - `ai.contract.test.ts`: `backfill: the real request is accepted and unknown ids are dropped`.
  - `folderSettings.test.tsx`: `Filing older notes shows how many are left and hides at zero`.
  - `e2e-sync/ai.spec.ts`: `an old note is filed by the backfill and shows its folder on the device`.
    - Seed an item `Boiler warranty papers` by SQL with `meta_status` null.
    - Run `select public.dispatch_scheduler_tick()` until `waitForSql` sees `meta_status = 'confirmed'`, at most 3 ticks.
    - Then the item page on the device shows `Folder Home`.
    - The mock answers `folder: 'Home'` for titles containing `Boiler`.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.**
  - `index.ts` wires `backfillUsers` (the RPC) and `backfill` (`runBackfill` with the same deps as `sort-batch`).
  - `runBackfill` applies through `apply_item_meta`, and through `mark_meta_pending` for unreadable ink notes.
  - Add `backfill.json` with a saved answer, for the mock.
- [ ] **Step 4: Run them to see them pass**, plus the full deno line and `npm test`. CI runs pgTAP and e2e-sync.
- [ ] **Step 5: Commit**: `feat(backfill): file existing notes as confirmed through the job ledger (Task 21.8)`

### Task 21.9: Stage 3 release

**Files:** Modify `docs/TEST-MATRIX.md`, `docs/MANUAL-CHECKLIST.md`, `docs/BLOCKERS.md`, `docs/UI.md`, `docs/CHANGELOG.md` and `docs/PLAN.md`:
- TEST-MATRIX gets a "Stage 3 — Second-brain data (Phase 21)" section with one row per task 21.1–21.8, naming the unit, function/DB and e2e tests above.
- MANUAL-CHECKLIST gets a "Stage 3 — Second-brain data" section.
- BLOCKERS gets "Stage 3 ready for device testing on dev".
- UI.md describes the Library sections, the note page layout, fact tiles and masked values.

- [ ] **Step 1:** Add the TEST-MATRIX rows. Name the manual-only items:
  - copying to the clipboard on iOS Safari (a home-screen app);
  - the backfill's real cost on the owner's data (check `ai_usage` for `backfill_meta` on dev; expected €1–3).
- [ ] **Step 2:** Add these MANUAL-CHECKLIST lines (iPhone, iPad, desktop Chrome):
  - Load the latest version.
  - Library shows Quick facts, Folders (with counts and subfolders) and Recent, and Unfiled when captures wait.
  - Save "door code 4821#": a masked Door code tile appears at once, offline too; a tap reveals and copies it.
  - Ask "what's the door code?": the masked fact card shows next to the answer.
  - A work note is filed into Work within one sort, and its page shows When, People, About, Tags and Folder.
  - Edit a property; `Suggested by Airhead` goes away and stays away after the next sort.
  - Linked and Mentioned in on two related notes; remove a link and it does not come back.
  - New-folder suggestion: Accept files the notes; Automatic creates folders without asking.
  - At most 3 questions a day, only in Suggestions and on the item page.
  - Older notes have folders after the backfill; the System status row stays green.
  - Folder page: subfolders, items, rename, delete (items become unfiled).
- [ ] **Step 3:** The release gate (CLAUDE.md §4b): every CI job is green on the last merged PR, including e2e sync. `SortResult` and `BackfillResult` pass `limits.test.ts`, and both have contract tests against `tests/mock-ai`.
- [ ] **Step 4: Commit**: `release: stage 3 (second-brain data) on dev (Task 21.9)`
