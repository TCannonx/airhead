# Stage 1 — Fix what's broken: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. In this repo, CLAUDE.md's loop also applies: one task = one branch = one PR, tick the task in docs/PLAN.md and add a CHANGELOG line in the same PR, ship with `python scripts/dev/ship.py`.

**Goal:** Make handwriting readable in every theme, stop scheduled AI jobs being lost, stop double sorting, keep both Supabase projects awake, show failures in Settings, and cut CI minutes.

**Architecture:** Ink paper and colours move into one shared module used by the canvas, the viewer and the PNG renderer. The existing `job_runs` table grows into a ledger (status, attempts, retry time) behind two SQL functions that `scheduler-tick` calls. Sorting claims captures through a skip-locked SQL function. Keep-alive moves into the existing Cloudflare Worker as a cron handler. Settings reads a `system_status()` SQL function and classifies it on the device.

**Tech Stack:** React 19 + TypeScript + Vitest (device), Deno Edge Functions + `deno test` (server), Postgres migrations + pgTAP (database), Cloudflare Workers (wrangler.jsonc), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-05-second-brain-overhaul-design.md` (sections 5.10, 8, 9, 11 stage 1)

## Global Constraints

- Migrations are additive only; next numbers start at `20261205000060`. pgTAP tests go in `supabase/tests/database/00NN_<name>.test.sql`.
- Every AI call still goes through `supabase/functions/_shared/ai.ts` and logs to `ai_usage`.
- Paper colour `#fdfcf7`, dot colour `#d9d6cc`; ink colours black `#111827`, blue `#1d4ed8`, red `#b91c1c`, green `#166534`; every ink colour ≥ 4.5:1 against the paper.
- Retry backoff after attempt 1, 2, 3: 2, 10, 30 minutes; at most 4 attempts; a `running` row older than 10 minutes counts as failed.
- A sort claim is stale after 5 minutes.
- Keep-alive cron: `17 6 * * *` (same time as today's workflow).
- No secrets in the repo. Owner-only steps go in `docs/BLOCKERS.md` with click-by-click instructions.
- Deviation from the spec, record in DECISIONS: the spec says each job runs in its own function call; this plan instead runs **at most one AI job per scheduler tick** (the next one runs a minute later), which gives the same protection against the wall-clock limit without a fan-out mechanism.
- Deviation from the spec, record in DECISIONS: the spec says a 60 s timeout and 2 retries; this plan uses **40 s and 1 retry** so that the worst case (gateway retry × SDK retry × timeout = 160 s) stays near Supabase's 150 s wall-clock limit, and relies on the ledger to retry the job.

## Review Focus

1. A job that keeps failing must stop after 4 attempts and show as red in Settings, never retry forever (Task 2 pgTAP `claim refused after 4 attempts`, Task 6 `classifyStatus` error case).
2. A function killed mid-call leaves a `running` row; it must be retried after 10 minutes (Task 2 `stale running is reclaimed`).
3. A cron sort and a "Sort now" at the same moment must get disjoint captures (Task 5 `two claims are disjoint`).
4. Existing ink notes drawn in the old colours (`#2563eb`, `#dc2626`, `#15803d`) must stay readable on the new paper (Task 1 legacy colours in the contrast test).
5. A missing or malformed `KEEPALIVE_TARGETS` secret must not throw or break the site; it logs and skips (Task 7 `parseTargets` cases).

---

### Task 1: Ink on light paper

**Files:**
- Create: `src/lib/ink/paper.ts`, `src/lib/ink/contrast.ts`, `src/lib/ink/paper.test.ts`
- Modify: `src/features/notes/InkCanvas.tsx:41-51,424,444,473-541` (colours, page background, text-box colour), `src/features/notes/InkView.tsx:17`, `src/lib/ink/render.ts:59`, `src/index.css` (add `.ah-note-page`), `docs/UI.md` (paper note)
- Test: `src/lib/ink/paper.test.ts`, `src/features/notes/notes.test.tsx`

**Interfaces:**
- Produces: `PAPER = '#fdfcf7'`, `PAPER_DOT = '#d9d6cc'`, `INK_COLORS: readonly [hex: string, name: string][]`, `HIGHLIGHTER = { color: '#facc15', width: 18, opacity: 0.35 }` from `src/lib/ink/paper.ts`; `contrastRatio(a: string, b: string): number` (WCAG relative luminance, hex `#rrggbb`) from `src/lib/ink/contrast.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/ink/paper.test.ts
import { contrastRatio } from './contrast';
import { INK_COLORS, PAPER } from './paper';

test('contrastRatio matches WCAG for black on white', () => {
  expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
});
test.each(INK_COLORS)('ink %s (%s) is at least 4.5:1 on the paper', (hex) => {
  expect(contrastRatio(hex, PAPER)).toBeGreaterThanOrEqual(4.5);
});
test.each(['#2563eb', '#dc2626', '#15803d', '#111827'])(
  'legacy stroke colour %s stays readable (>= 4.5:1) on the paper',
  (hex) => expect(contrastRatio(hex, PAPER)).toBeGreaterThanOrEqual(4.5),
);
```

In `notes.test.tsx` add `ink page uses light paper in dark mode`: render the handwritten note page inside `<div data-theme="dark">`, find the page element (`data-testid="ink-page"`, add it), and assert `getComputedStyle(el).backgroundColor === 'rgb(253, 252, 247)'`. Add the same assertion for `InkView` (read-only view).

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run src/lib/ink/paper.test.ts src/features/notes/notes.test.tsx`
Expected: FAIL (modules missing; background is the theme surface).

- [ ] **Step 3: Implement**

Create the two modules. In `InkCanvas.tsx` and `InkView.tsx`, replace `bg-surface` on the page with an inline `style={{ backgroundColor: PAPER, backgroundImage: 'radial-gradient(PAPER_DOT 1px, transparent 1px)', backgroundSize: '24px 24px' }}`, import `INK_COLORS`/`HIGHLIGHTER` instead of the local constants, and give text boxes `color: INK_COLORS[0][0]` instead of `text-fg`. In `render.ts` fill with `PAPER` instead of white. Add to `src/index.css`: `.ah-note-page { background: var(--color-surface); border-radius: var(--radius-card); padding: 1.5rem; }` (typed notes keep the theme; only ink paper is fixed). If any legacy colour in the test fails, keep the test and darken nothing: report it in DECISIONS (it means existing strokes need a render-time mapping, which this task then adds in `paper.ts` as `legacyInk(hex): string`).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run src/lib/ink src/features/notes`
Expected: PASS

- [ ] **Step 5: Full suite and commit**

Run: `npm run lint && npm run typecheck && npm test` (exit code 0).
Commit: `fix(notes): handwriting on light paper with readable ink in every theme (Task 19.1)`

---

### Task 2: Job ledger in the database

**Files:**
- Create: `supabase/migrations/20261205000060_job_ledger.sql`, `supabase/tests/database/0060_job_ledger.test.sql`

**Interfaces:**
- Produces (SQL, service role only, `security definer`, `set search_path = ''`):
  - columns on `public.job_runs`: `status text not null default 'done' check (status in ('running','done','failed'))`, `attempts int not null default 1`, `next_attempt_at timestamptz`, `last_error text`, `started_at timestamptz`, `finished_at timestamptz`. Existing rows stay `done`.
  - `public.claim_job(p_user uuid, p_job text, p_date date) returns boolean` — inserts `status='running', attempts=1, started_at=now()`; on conflict re-claims (`attempts+1`, `running`, `started_at=now()`, `next_attempt_at=null`) only when `attempts < 4` and either (`status='failed'` and `next_attempt_at <= now()`) or (`status='running'` and `started_at < now() - interval '10 minutes'`). Returns true when it inserted or re-claimed.
  - `public.finish_job(p_user uuid, p_job text, p_date date, p_ok boolean, p_error text default null) returns void` — ok: `status='done', finished_at=now(), last_error=null`; not ok: `status='failed', finished_at=now(), last_error=left(p_error, 500)`, `next_attempt_at = now() + (array['2 minutes','10 minutes','30 minutes'])[attempts]::interval` when `attempts < 4`, else `null`.

- [ ] **Step 1: Write the failing pgTAP tests** (`0060_job_ledger.test.sql`), each with the exact expectation:
  - `first claim wins`: `claim_job(u,'morning_brief','2026-12-05')` → true; second call → false.
  - `done job is never reclaimed`: after `finish_job(..., true)`, claim → false.
  - `failed job waits for backoff`: after `finish_job(..., false, 'boom')`, claim → false; `next_attempt_at` between now()+1m55s and now()+2m05s; `last_error = 'boom'`.
  - `failed job is reclaimed when due`: set `next_attempt_at = now() - interval '1 second'`, claim → true, `attempts = 2`.
  - `claim refused after 4 attempts`: set `attempts = 4, status='failed', next_attempt_at = now() - interval '1 second'` → claim false; and `finish_job` at attempt 4 leaves `next_attempt_at` null.
  - `stale running is reclaimed`: `status='running', started_at = now() - interval '11 minutes'` → claim true.
  - `owner can read, cannot write; anon/authenticated cannot execute claim_job/finish_job`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx supabase test db` (local stack running: `npx supabase start`)
Expected: FAIL (functions and columns missing).

- [ ] **Step 3: Write the migration** as specified in Interfaces (`alter table … add column if not exists`, functions, `revoke all … from public, anon, authenticated`, `grant execute … to service_role`).

- [ ] **Step 4: Run to verify they pass** — `npx supabase test db` → all pass.

- [ ] **Step 5: Commit** — `feat(scheduler): job ledger with retries and backoff (Task 19.2)`

---

### Task 3: scheduler-tick runs jobs through the ledger

**Files:**
- Modify: `supabase/functions/scheduler-tick/tick.ts:80-90` (store interface), `:255-350` (job runner), `supabase/functions/scheduler-tick/index.ts:100-110` (store implementation)
- Test: `supabase/functions/scheduler-tick/tick.test.ts`

**Interfaces:**
- Consumes: `claim_job`, `finish_job` (Task 2).
- Produces: `TickStore.claimJob(userId, job, localDate): Promise<boolean>` (now calls `rpc('claim_job')`), `TickStore.finishJob(userId: string, job: string, localDate: string, ok: boolean, error?: string): Promise<void>`; exported constant `AI_JOBS = ['morning_brief','weekly_review','day_digest','month_digest','page_summaries','plan_evening','plan_morning'] as const`.

- [ ] **Step 1: Write the failing tests** (fake store as the existing tests do):
  - `a failed brief is recorded as failed`: `extras.brief` rejects with `Error('529')` → `finishJob` called with `(user,'morning_brief',date,false,'529')`; the tick still completes.
  - `a successful job is recorded as done`: `finishJob(..., true)`.
  - `only one AI job runs per tick`: with brief, day_digest and page_summaries all due and claimable, exactly one of them runs and only that one is claimed; the next tick runs the next.
  - `non-AI jobs are not limited`: `evening_review` and `nudge_stats` still run in the same tick as one AI job.

- [ ] **Step 2: Run to verify they fail**

Run: `DENO_NO_PACKAGE_JSON=1 npx -y deno@2.9.6 test --node-modules-dir=none --allow-env supabase/functions/scheduler-tick`
Expected: FAIL

- [ ] **Step 3: Implement** a local `runJob(name, fn)` inside the per-user loop: claim (skipping when `name` is in `AI_JOBS` and an AI job already ran in this tick), run `fn`, then `finishJob` with `ok` or the error message. Replace every `.catch(() => undefined)` in the job section with it. The `job_runs` upsert in `index.ts` becomes `db.rpc('claim_job', …)`; add `finishJob` via `db.rpc('finish_job', …)`.

- [ ] **Step 4: Run to verify they pass** — same command → PASS, including the existing tick tests.

- [ ] **Step 5: Commit** — `fix(scheduler): retry failed jobs and run one AI job per tick (Task 19.3)`

---

### Task 4: AI client time limits and low effort for small calls

**Files:**
- Modify: `supabase/functions/_shared/anthropic.ts`, `supabase/functions/_shared/ai.ts:120-140,265-275`
- Test: `supabase/functions/_shared/ai.test.ts`, create `supabase/functions/_shared/anthropic.test.ts`

**Interfaces:**
- Produces: `AI_TIMEOUT_MS = 40_000`, `AI_MAX_RETRIES = 1` exported from `anthropic.ts`; `anthropicClient(apiKey)` passes both to the SDK constructor.

- [ ] **Step 1: Write the failing tests**
  - `anthropic.test.ts`: `const c = anthropicClient('k'); assertEquals(c.timeout, 40_000); assertEquals(c.maxRetries, 1);`
  - `ai.test.ts`: `small tier defaults to low effort`: a small-tier request without `effort` sends `effort: 'low'` in the captured request; `explicit effort wins`: `effort: 'high'` is sent unchanged; large tier without effort sends none.

- [ ] **Step 2: Run to verify they fail** — `… deno test … supabase/functions/_shared/anthropic.test.ts supabase/functions/_shared/ai.test.ts` → FAIL.

- [ ] **Step 3: Implement** the constructor options and, in `ai.ts`, `const effort = req.effort ?? (tier === 'small' ? 'low' : undefined)` used at both call sites.

- [ ] **Step 4: Run to verify they pass**; also run `tests/mock-ai` contract tests (`ai.contract.test.ts`) → PASS.

- [ ] **Step 5: Commit** — record the 40 s / 1 retry deviation in DECISIONS. `fix(ai): 40 s timeout, one SDK retry, low effort for small calls (Task 19.4)`

---

### Task 5: Sorting claims its captures

**Files:**
- Create: `supabase/migrations/20261205000061_sort_claim.sql`, `supabase/tests/database/0061_sort_claim.test.sql`
- Modify: `supabase/functions/sort-batch/run.ts:42-50` (load), `:290-300` (failure path), `src/lib/schemas/records.ts` (capture schema: accept optional `sort_claimed_at` if the schema is strict)
- Test: `supabase/functions/sort-batch/run.test.ts`

**Interfaces:**
- Produces: column `captures.sort_claimed_at timestamptz null`; `public.claim_captures_for_sort(p_user uuid, p_limit int) returns setof public.captures` — selects `status='unsorted' and deleted_at is null and (sort_claimed_at is null or sort_claimed_at < now() - interval '5 minutes')` ordered by `captured_at`, `for update skip locked`, sets `sort_claimed_at = now()`, returns them; `public.release_sort_claim(p_ids uuid[]) returns void` sets it back to null. Service role only.

- [ ] **Step 1: Write the failing tests**
  - pgTAP `two claims are disjoint`: 6 unsorted captures; `claim(u,4)` returns 4, a second `claim(u,4)` returns the other 2.
  - pgTAP `stale claim is reclaimed`: `sort_claimed_at = now() - interval '6 minutes'` → claimed again.
  - pgTAP `released captures are claimable at once`.
  - Deno `run.test.ts` `a failed batch releases its claim`: when the AI call fails, `release_sort_claim` is called with the batch ids and captures stay `unsorted`.

- [ ] **Step 2: Run to verify they fail** — `npx supabase test db` and the sort-batch deno test → FAIL.

- [ ] **Step 3: Implement**: the migration; `run.ts` loads via `db.rpc('claim_captures_for_sort', { p_user: userId, p_limit: BATCH_SIZE })` and calls `release_sort_claim` in its failure path. Sorted captures need no release (status leaves `unsorted`).

- [ ] **Step 4: Run to verify they pass**, plus `npm run test:e2e-sync` if it exists locally (else rely on CI) → PASS.

- [ ] **Step 5: Commit** — `fix(sort): claim captures so two sorts never overlap (Task 19.5)`

---

### Task 6: System status in Settings

**Files:**
- Create: `supabase/migrations/20261205000062_system_status.sql`, `supabase/tests/database/0062_system_status.test.sql`, `src/lib/status/systemStatus.ts`, `src/lib/status/systemStatus.test.ts`, `src/features/settings/SystemStatusRow.tsx`, `src/features/settings/status.test.tsx`
- Modify: `src/features/settings/SettingsPage.tsx` (row at the top, above Account)

**Interfaces:**
- Consumes: ledger columns (Task 2).
- Produces:
  - SQL `public.system_status() returns jsonb` (security invoker, for `auth.uid()`): `{ "jobs": [{job, local_date, status, attempts, last_error, finished_at}] for the last 3 local dates, "last_sorted_at": max(captures.sorted_at), "ai_spend_month_eur": sum of this month's ai_usage cost }`.
  - `type JobRow = { job: string; local_date: string; status: 'running'|'done'|'failed'; attempts: number; last_error: string|null; finished_at: string|null }`
  - `classifyStatus(jobs: JobRow[], today: string): { level: 'ok'|'warning'|'error'; failing: { job: string; error: string|null }[] }` — `error` when a job has a failed row with `attempts >= 4` (or failed rows on two different dates) and no later `done` for the same job; `warning` when any job failed in the last day but can still retry; else `ok`.
  - `fetchSystemStatus(): Promise<SystemStatus | null>` (null offline or not signed in).
  - `<SystemStatusRow />`.

- [ ] **Step 1: Write the failing tests**
  - `classifyStatus`: all done → ok; one failed with attempts 2 → warning naming the job; failed with attempts 4 → error; failed yesterday then done today → ok.
  - `status.test.tsx`: ok renders "All systems working" and "sorted N min ago" from `last_sorted_at`; warning renders the job's plain name ("Morning brief") and "retrying"; error renders "Needs attention"; offline renders nothing.
  - pgTAP: `system_status()` returns only the caller's rows; another user sees none.

- [ ] **Step 2: Run to verify they fail** — `npx vitest run src/lib/status src/features/settings/status.test.tsx` and `npx supabase test db` → FAIL.

- [ ] **Step 3: Implement** the SQL function, the pure classifier, the fetch (through the existing Supabase client in `src/lib/auth`), and the row (a `ListRow` with a coloured dot: green `success`, amber `warning`, red `danger` tokens; job names mapped to plain words in one table in `systemStatus.ts`).

- [ ] **Step 4: Run to verify they pass** → PASS.

- [ ] **Step 5: Commit** — `feat(settings): system status row (Task 19.6)`

---

### Task 7: Keep-alive from Cloudflare, honest live check

**Files:**
- Create: `worker/index.ts`, `worker/keepalive.ts`, `worker/keepalive.test.ts`
- Modify: `wrangler.jsonc` (add `"main": "worker/index.ts"`, `"assets.binding": "ASSETS"`, `"triggers": { "crons": ["17 6 * * *"] }`), `vitest.config.ts` (include `worker/**/*.test.ts`), `tsconfig.*` if the worker needs its own include, `.github/workflows/keepalive.yml` (skip live while no `v*` tag exists), `docs/BLOCKERS.md` (replace the stale "live secrets" entry; add the owner step)

**Interfaces:**
- Produces: `type Target = { name: string; url: string; key: string }`; `parseTargets(raw: string | undefined): Target[]` (JSON array; invalid or missing → `[]` and never throws); `keepAlive(targets: Target[], fetchFn: typeof fetch): Promise<{ name: string; ok: boolean; status: number }[]>` — `GET ${url}/rest/v1/settings?select=id&limit=1` with headers `apikey` and `Authorization: Bearer <key>`; 2 attempts per target, 20 s apart is not needed in a Worker, use one retry immediately. `worker/index.ts`: `fetch` delegates to `env.ASSETS.fetch(request)`; `scheduled` runs `keepAlive(parseTargets(env.KEEPALIVE_TARGETS), fetch)` inside `ctx.waitUntil` and `console.log`s each result.

- [ ] **Step 1: Write the failing tests** (`worker/keepalive.test.ts`):
  - `parseTargets(undefined)` → `[]`; `parseTargets('not json')` → `[]`; `parseTargets('[{"name":"dev","url":"https://x.supabase.co","key":"k"}]')` → one target; entries missing a field are dropped.
  - `keepAlive` calls `https://x.supabase.co/rest/v1/settings?select=id&limit=1` with `apikey: k`; a 200 → `ok: true`; a 500 then 200 → `ok: true` after the retry; two 500s → `ok: false, status: 500`; a thrown fetch → `ok: false, status: 0`.

- [ ] **Step 2: Run to verify they fail** — `npx vitest run worker` → FAIL.

- [ ] **Step 3: Implement** the modules and wrangler config (declare the minimal `Env`/`ScheduledController`/`ExecutionContext` types locally rather than adding a dependency). In `keepalive.yml`, before the live ping: if `git ls-remote --tags https://github.com/${{ github.repository }} 'refs/tags/v*'` is empty, print `::notice::Skipped live: no release yet (live has no functions until v0.1.0)` and exit 0. In BLOCKERS: remove the "Update the live secrets" entry's wrong cause; add "Keep-alive secret" with steps: Cloudflare dashboard → Workers & Pages → airhead → Settings → Variables and Secrets → Add → type Secret → name `KEEPALIVE_TARGETS` → value `[{"name":"dev","url":"https://<dev ref>.supabase.co","key":"<dev anon key>"},{"name":"live","url":"https://qqobvcelbzhrcehqukrs.supabase.co","key":"<live anon key>"}]` → Deploy; then "tell Claude Code to remove keepalive.yml".

- [ ] **Step 4: Run to verify they pass**; `npm run build` then `npx wrangler deploy --dry-run` → exits 0 and lists the cron trigger.

- [ ] **Step 5: Commit** — `fix(keepalive): Cloudflare cron keep-alive; skip live until released (Task 19.7)`

---

### Task 8: Run the slow sync tests only when they can matter

**Files:**
- Modify: `.github/workflows/ci.yml` (triggers; `e2e-sync` job at line 73)

**Interfaces:** none (the job keeps its name `e2e sync tests`; `ship.py` already accepts `skipped`/`success`).

- [ ] **Step 1: Change triggers**: add `schedule: - cron: '30 2 * * *'` to `on:`.
- [ ] **Step 2: Gate the job's steps**: first step checks out with `fetch-depth: 0`; a `decide` step sets `run=true` when the event is not `pull_request`, or when `git diff --name-only origin/${{ github.base_ref }}...HEAD` matches `^(supabase/|src/lib/(sync|db|schemas)/|tests/(e2e-sync|mock-ai)/|package-lock\.json$)`; every later step has `if: steps.decide.outputs.run == 'true'`. The job always completes, so the required check still reports success.
- [ ] **Step 3: Verify**: this PR touches only `.github/` → the PR's `e2e sync tests` finishes in under a minute with its steps skipped (`python scripts/dev/ship.py wait <pr>` shows it passed). Note in DECISIONS: nightly run catches anything the filter misses.
- [ ] **Step 4: Commit** — `ci: run e2e sync tests only for sync-related changes and nightly (Task 19.8)`

---

### Task 9: Stage 1 release

**Files:**
- Modify: `docs/TEST-MATRIX.md` (rows for 19.1–19.7), `docs/MANUAL-CHECKLIST.md` (new section "Stage 1 — Fix what's broken"), `docs/BLOCKERS.md` ("Stage 1 ready for device testing on dev"), `docs/CHANGELOG.md`, `docs/PLAN.md` (tick 19.9)

- [ ] **Step 1:** Add TEST-MATRIX rows naming the test that proves each feature (ink contrast and dark-mode test; ledger pgTAP + tick tests; sort-claim pgTAP; status classifier + component; keep-alive unit tests with "manual only: cron firing on Cloudflare").
- [ ] **Step 2:** MANUAL-CHECKLIST lines: open an existing handwritten note in dark mode on the iPhone and iPad (ink readable on light paper); draw in each colour; Settings shows the status row; after setting `KEEPALIVE_TARGETS`, Cloudflare → airhead → Logs shows the 06:17 UTC run with `ok: true` for dev and live.
- [ ] **Step 3:** Confirm the release gate (CLAUDE.md §4b): every CI job green on the last merged PR, including e2e sync (trigger it with `workflow_dispatch` if the filter skipped it).
- [ ] **Step 4: Commit** — `release: stage 1 (fix what's broken) on dev (Task 19.9)`
