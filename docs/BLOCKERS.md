# Blockers

## Waiting for the user

### Stage 3 ready for device testing on dev

Stage 3 of the second-brain overhaul (Phase 21 in `docs/PLAN.md`) is merged and on dev:
- Folders in Library (with counts, subfolders and a folder page), Recent, and quick facts (secret ones masked, never sent to the AI).
- Sorting files each capture with a folder, an about line, when it happened and links to related notes, and asks at most one question.
- Item and note pages show Properties, Linked and Mentioned in, and one optional question.
- Older notes are filed by a backfill, one batch an hour.

The last merged PR is #247, and every CI job passed on it, including the e2e sync tests.

1. Work through "Stage 3 — Second-brain data" in `docs/MANUAL-CHECKLIST.md`.
2. Manual only:
   - copying a fact on iOS Safari (a home-screen app);
   - the backfill's real cost (`ai_usage` rows for `backfill_meta` on dev; expected €1–3).

Live waits for a `v*` tag, as always.

### Stage 2 ready for device testing on dev

Stage 2 of the second-brain overhaul (Phase 20 in `docs/PLAN.md`) is merged and on dev: four tabs (Capture, Today, Library, Ask) with a gear in the header, a Capture that is only the box and buttons, Today in three sections, one Suggestions page with Done by Airhead and Undo, Unfiled at the top of Library, Settings in three groups with search, and six Labs that are off by default. The last merged PR is #236 and every CI job passed on it, including the e2e sync tests.

1. Work through "Stage 2 — New shell" in `docs/MANUAL-CHECKLIST.md`.
2. Manual only: the real install on the iPhone, the safe areas with four tabs, and keyboard dictation on iOS.

Live waits for a `v*` tag, as always.

### Stage 1 ready for device testing on dev

Stage 1 of the second-brain overhaul (Phase 19 in `docs/PLAN.md`) is merged and on dev: handwritten notes on a light paper page with readable ink, background jobs that retry instead of getting lost, AI calls that fail fast, sorting that never runs twice over the same captures, a status row at the top of Settings, and the keep-alive moved to Cloudflare. The slow sync tests now skip only docs-only changes, and run nightly. The final-review fixes (AI failures retried, per-call AI timeouts, a status row that notices a stopped scheduler, a keep-alive that anon may call) are in the same stage.

1. Work through "Stage 1 — Fix what's broken" in `docs/MANUAL-CHECKLIST.md`.
2. Add the `KEEPALIVE_TARGETS` secret ("Keep-alive secret" below), then check Cloudflare's Logs the next morning.

Live waits for a `v*` tag, as always.

### Overnight build of Phases 13 to 17 finished (2026-11-16)

Every task in Phases 13 to 17 of `docs/PLAN.md` is merged with all required checks green and deployed to dev; Phase 18 is an outline to be detailed after two weeks of use, so it was not built. Nothing is blocked. What needs you, in order of usefulness:

1. **Device testing on dev**: the "Phase 13" to "Phase 17" sections of `docs/MANUAL-CHECKLIST.md` (entries below for each phase).
2. **Real-model results** (this machine has no API key or dev database access, so I could not read them): the `ai-eval` job on dev now runs 25 cases (sorting, planner timing, history, Ask, reading, learning) whenever a prompt changes or once a day, about €0.03–0.05 a run. Please look at the latest rows of `ai_eval_runs` on dev (Supabase → Table editor). The cases only the real model can pass: `people-project`, `plan-repeat-detail`, `plan-dinner-page`, `plan-learned-morning`, `ask-three-months`, `reading-link-in-sentence`, `reading-fifth-link`. If any fail, tell me which and I will tune the prompt.
3. **Optional secret** `APP_URL` on the dev project (Phase 15 entry), for Safari's Declarative Web Push.
4. **Topic matching threshold** (Task 16.4): set at 0.86 cosine similarity on test vectors, because real gte-small vectors can only be made inside the Edge runtime. If two topics that should be one stay apart (or different ones merge), tell me and I will adjust it.
5. **Decision noted, no action needed**: the batch interface is not used (Phase 17 entry).

Live waits for a `v*` tag, as always.

### Phase 16 ready for device testing on dev

Every link in a note becomes its own reading item that explains itself (kind, minutes, summary, key points, why you saved it, topics), an unreadable link says why, a topic you keep feeding collates itself into a page (summary, a line per link, overlaps, open questions, next step) under Library → Topics, and the evening planner suggests reading for free slots in the digest.

1. Work through "Phase 16 — Reading" in `docs/MANUAL-CHECKLIST.md`.
2. Cost: one small call per readable link, and one per topic page that changed, nightly (within the 20-page limit).

Live waits for a `v*` tag, as always.

### Phase 17 ready for device testing on dev

Airhead now learns from what you do with its reminders: nightly outcome statistics, timing habits worded as everyday facts in Settings → Memory (removable; archived after 3 contradictions), a weekly review that reads the planner's week and proposes moving, splitting or dropping tasks for your OK, and Insights → Planner costs.

1. Work through "Phase 17 — Learning and the weekly review" in `docs/MANUAL-CHECKLIST.md` (the timing habit needs a couple of weeks of real use).
2. Decision for you (no action needed now): the Anthropic batch interface is verified 50% cheaper, but it is **not** used for the learning pass and weekly review, because they cost about €0.01–0.03 a week together and batching could make the Sunday review arrive up to a day late. Say if you want it anyway (DECISIONS, Task 17.4).

Live waits for a `v*` tag, as always.

### Phase 15 ready for device testing on dev

The plan now keeps itself right through the day: a morning refresh 20 minutes before the brief, a re-plan of anything changed, snoozed or missed (after 5 quiet minutes, at most 6 runs a day), the morning brief built with the plan, reading and follow-up suggestions gathered into one "From your plan" round-up instead of their own notifications, a per-kind setting for planner reminders, and the app badge.

1. Load the latest version on the iPhone and work through "Phase 15 — Digest and re-plan" in `docs/MANUAL-CHECKLIST.md`.
2. Optional, for Safari's Declarative Web Push: set the function secret `APP_URL` on the dev project to the dev site's https address (Supabase dashboard → Project Settings → Edge Functions → Secrets → Add `APP_URL`, e.g. `https://airhead.xxr5th.workers.dev`). Without it, push works exactly as before.

Live waits for a `v*` tag, as always.

### Phase 14 ready for device testing on dev

History is on the dev site: a short record of each day (03:10) and month, a running page for each repeating event, topic, place you go to often, and the people and projects in your notes (people wait for your OK under Settings → Memory), nightly page summaries with dated facts, Library → Pages, and an evening planner that reads recent history and may look up what you did last time. Ask Airhead reads the pages too.

1. Load the latest version on the iPhone and work through "Phase 14 — History" in `docs/MANUAL-CHECKLIST.md`.
2. Cost: each night a few small calls (one per day summary, one per changed page, at most 20 pages); the planner may add up to 4 look-ups (no AI cost, just database reads, but each round is logged).
3. The real-model check on dev now has 22 cases (sorting, planner timing, history, Ask). Please glance at the latest `ai_eval_runs` row: the cases "people-project", "plan-repeat-detail", "plan-dinner-page" and "ask-three-months" are new and only the real model can pass them.

Live waits for a `v*` tag, as always.

### Phase 13 ready for device testing on dev

The planner is on the dev site: every event and task gets sensible reminder times the moment it is saved (get ready the evening before anything early, time to leave, do it now), and at 18:00 a small AI call plans tomorrow and anything that needs lead time, with a reason on every reminder ("Why now?" on the item and in event details). Tapping a planner notification opens a snooze sheet.

1. Load the latest version on the iPhone (Settings → Sync → Load latest version).
2. Work through "Phase 13 — The planner" in `docs/MANUAL-CHECKLIST.md`. The owner's bag example (training at 08:00) is the first line.
3. Cost: one small call per evening, capped at €0.15 a day (`settings.data.plan.daily_cap_eur`); the monthly cap still applies.
4. Real-model check: `ai-eval` on dev now also runs five planner timing cases (only when a prompt or case changes, or once a day, about €0.01). Results are in the `ai_eval_runs` table on dev; this machine has no dev database access or API key, so I could not read them. Please glance at the latest row (cases with `"kind": "plan"`).

Live waits for a `v*` tag, as always.

### Phase 12 ready for device testing on dev

"Trust: every note counts" is on the dev site: a note that implies more work gets a planning task with steps and up to 3 specific questions (Inbox → Questions for you, the item page, a Today row; no push), answers are acted on by the next sort, every capture has "What Airhead did", and Insights shows Notes handled.

1. Open the dev site on the iPhone, Settings → Sync → **Load latest version** (check the Version line changed).
2. Work through "Phase 12 — Trust: every note counts" in `docs/MANUAL-CHECKLIST.md`.
3. Your example requests are checked against the real AI model on dev (ai-eval): 17/17 on 2026-11-09 18:07 UTC, including Christmas sandwiches (event, planning task, question), car insurance, team night out and Mam's present, and no questions on clear notes. About EUR 0.05 a run, only when the prompt or cases change, or once a day.

Live waits for a `v*` tag, as always.

### Phase 11 ready for device testing on dev

The calendar overhaul (views, details, search, quick add, tap to create, repeating events with "this / following / all"), AI sorting over notes every 5 minutes with Send to Workshop, and the new look on every page are on the dev site.

1. Open the dev site on the iPhone, Settings → Sync → **Load latest version** (check the Version line changed).
2. Work through the three "Phase 11" sections of `docs/MANUAL-CHECKLIST.md`.
3. The owner's example requests are checked against the real AI model on dev by the `ai-eval` job (14/14 passing on 2026-11-09, about €0.03 a run, only when the prompt changes or once a day). New example requests can be added as cases.

Live waits for a `v*` tag, as always.

### Phase 10 (AI actions) ready for device testing on dev

AI sorting can now set your leave left or used, book leave, change five work settings, set reminders and move existing events and tasks. Clear ones are applied with Undo (Inbox → Done by AI); others wait under Needs your OK.

1. Settings → Work: set your **entitlement** and **leave year start** (the AI won't set your leave balance until the entitlement is yours).
2. Try the "Phase 10 — AI actions" lines in `docs/MANUAL-CHECKLIST.md` on the dev site.
3. Insights → correction rate: undoing or dismissing an action counts as a correction. If it climbs, the 0.8 confidence bar may need raising.

Live waits for a `v*` tag, as always.

### Keep-alive secret (Cloudflare cron)

The daily Supabase keep-alive now runs from a Cloudflare Worker cron (`worker/`, 06:17 UTC), so it costs no GitHub minutes. It calls the small `keepalive` database function (`POST /rest/v1/rpc/keepalive`, migration 0063), which the anon key may run. Live gets that function with the v0.1.0 release, so the live line reports `ok: false` until then. It needs one secret before it does anything:

1. Cloudflare dashboard → Workers & Pages → airhead → Settings → Variables and Secrets → Add.
2. Type: Secret. Name: `KEEPALIVE_TARGETS`.
3. Value (one line, replace the placeholders with the projects' anon keys):
   `[{"name":"dev","url":"https://<dev ref>.supabase.co","key":"<dev anon key>"},{"name":"live","url":"https://qqobvcelbzhrcehqukrs.supabase.co","key":"<live anon key>"}]`
4. Deploy.

Then tell Claude Code to remove `keepalive.yml`. Until then the GitHub keep-alive skips live while no `v*` release exists (live has no functions until v0.1.0).

Separately, the live project is now `qqobvcelbzhrcehqukrs` (Frankfurt): update the GitHub secrets `SUPABASE_PROJECT_REF_LIVE` and `SUPABASE_DB_PASSWORD_LIVE` at https://github.com/TCannonx/airhead/settings/secrets/actions before the first release (the live backup job needs them).

### GitHub Actions minutes used up (2026-11-07) — resolved

The account's 2,000 free minutes ran out. On the user's instruction the repo was made **public** (Actions are free for public repos). No secrets are in the history; it was checked before the switch.

To make it private again: GitHub → the repo → Settings → General → Danger Zone → Change visibility. Each merged PR then costs about 12 minutes (after `fix/ci-minutes`), roughly 165 PRs a month. Forks or clones made while it was public stay public.

### Phase 9 ready for device testing — all phases built, v0.1 ready to release

Phase 9 (Notebook polish) is merged and deploys to dev. Every phase in `docs/PLAN.md` is now built. To release v0.1:
1. Run `docs/MANUAL-CHECKLIST.md` on the iPhone, iPad and desktop Chrome against dev (https://airhead.xxr5th.workers.dev).
2. Finish item 7 (live secrets and the `airhead-live` Pages project) and set items 8–10 in the live Supabase project.
3. Create the tag `v0.1.0` (or tell Claude Code to). `release.yml` deploys that commit to `airhead-live`.

### Phase 8 ready for device testing and release

Phase 8 (Reflection) is merged and deploys to dev. The weekly review, Scout's web ideas and "Ask Airhead to pick" need item 9 (Anthropic key). The scheduled review needs item 8 (Vault secrets). Set a city in Settings → Scout for web ideas. Run the Phase 8 section of `docs/MANUAL-CHECKLIST.md`.

### Phase 7 ready for device testing and release

Phase 7 (Thinking tools) is merged and deploys to dev. The Shortcuts need a capture token (Settings → Capture from anywhere) and `docs/SETUP-SHORTCUTS.md`. Flesh-out, sessions and Ask need item 9 (Anthropic key); embeddings need item 8 (Vault secrets) so the scheduler can run `embed-items`. Run the Phase 7 section of `docs/MANUAL-CHECKLIST.md`.

### Phase 6 ready for device testing and release

Phase 6 (Notes) is merged and deploys to dev. Summarise needs item 9 (Anthropic key); everything else works without it. Run the Phase 6 section of `docs/MANUAL-CHECKLIST.md` (the iPad with the Pencil matters most).

### Phase 5 ready for device testing and release

Phase 5 (Today and morning brief) is merged and deploys to dev. The brief needs items 8 (Vault secrets, for the scheduler), 9 (Anthropic key) and 10 (VAPID keys, for the round-up). Without the key, the morning list still arrives as the code-built fallback. Run the Phase 5 section of `docs/MANUAL-CHECKLIST.md`.

### Phase 4 ready for device testing and release

Phase 4 (calendar, sharing, work and leave, import, notifications) is merged and deploys to dev. For the AI import and notifications, dev needs items 8 (Vault secrets), 9 (Anthropic key) and 10 (VAPID keys). Then run the Phase 4 section of `docs/MANUAL-CHECKLIST.md`, then the v0.1 acceptance list in `docs/PLAN.md`. Releasing to live (a `v0.1.0` tag) is still yours; live needs items 7–10 too.

### Phase 3 ready for device testing and release

Phase 3 (AI sorting, link reading, lists, memory) is merged and deploys to dev. AI features need items 8 (Vault secrets) and 9 (Anthropic API key) in the dev project; without them captures still save and free rules still work. Then run the Phase 3 section of `docs/MANUAL-CHECKLIST.md`. Releasing to live is still your tag (live needs items 7–9 as well).

### Phase 2 ready for device testing and release

Phase 2 (capture core and sync) is merged and deploys to dev on every merge. Run the Phase 1 and 2 sections of `docs/MANUAL-CHECKLIST.md` once Cloudflare Pages (item 5) is connected, so the app has a web address for your devices. Releasing to live is still your tag.

### Phase 1 ready for device testing and release

Phase 1 is merged. Once items 1–5 below are done, run the Phase 1 section of `docs/MANUAL-CHECKLIST.md` on iPhone, iPad and desktop Chrome. Release to live by tagging (`v0.0.1`, say) once item 7 is done, or tell Claude Code to tag it. Releases are never made without you.

### 1. Create the Supabase projects (needed from Task 1.4 on)

1. Go to https://supabase.com/dashboard and sign in (GitHub sign-in is fine).
2. **New project** → organisation: your personal one → name `airhead-dev` → set a strong database password and keep it in your password manager → region **West EU (Ireland)** → plan **Free** → **Create new project**.
3. Repeat for `airhead-live`.
4. For each project, open **Project Settings → General** and note the **Project ID** (the "ref", about 20 letters).
5. Create a personal access token: avatar (top right) → **Account preferences → Access Tokens** → **Generate new token** → name `airhead-ci`. Copy it once; it is shown only once.
6. In this terminal, link the dev project yourself so no secret passes through chat:
   - `! npx supabase login` (paste the token when asked)
   - `! npx supabase link --project-ref <airhead-dev ref>` (enter the dev database password when asked)
7. Create `.env.local` in the repo root (git-ignored) using `.env.example`: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` come from the dev project's **Project Settings → API** (the publishable/anon key, not the service key); `SUPABASE_PROJECT_REF_DEV` is the dev ref.
8. Tell Claude Code "Supabase projects are created". GitHub secrets for the deploy workflows are listed in Task 1.8.

**Database password:** keep it in your password manager. You type it at the `supabase link` prompt; Claude Code never needs it. Optionally put `SUPABASE_DB_PASSWORD=` in `.env.local` (git-ignored; Claude Code is blocked from reading `.env*` files) so local commands against dev don't prompt.

### 2. GitHub Actions secrets (needed for Task 1.8 workflows; fine to add now)

`gh` isn't installed, so add them in the browser: https://github.com/TCannonx/airhead/settings/secrets/actions → **New repository secret**, one each:

| Name | Value |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | the personal access token from step 1.5 |
| `SUPABASE_PROJECT_REF_DEV` | dev project ref |
| `SUPABASE_PROJECT_REF_LIVE` | live project ref |
| `SUPABASE_DB_PASSWORD_DEV` | dev database password |
| `SUPABASE_DB_PASSWORD_LIVE` | live database password |

### 3. Email-and-password sign-in, invite-only (replaces email codes) — do this in each Supabase project

Sign-in is email + password with **no emails sent**; new accounts are made on the spot, but only for addresses on the allow-list. In the Supabase project (dev now, live later):

1. **Authentication → Sign In / Providers → Email**: turn **Confirm email** off. Save.
2. **Authentication → Hooks** → add **Before User Created** → type **Postgres** → schema `public`, function `hook_before_user_created` → enable and save. (Without this, anyone with the address could sign up.)
3. **Table Editor → `signup_allowlist` → Insert row**: `entry` = your email in lower case (one row per person; `@domain.com` allows a whole domain). Save.
4. **Authentication → Users**: delete any account left over from the old email-code sign-in (e.g. yours), so you can sign up fresh with a password.
5. On the site, tap **New here? Create an account**, enter your email, and let the iPhone suggest a strong password. You're in; the password is in your Keychain for every device.

Forgotten password: there's no reset email (no email sender is set up). The password lives in iCloud Keychain / Chrome, so this should be rare; if it happens, a reset path can be added then (an email sender such as Resend, or an owner-run reset).

### 4. Google login (Task 1.5)

Optional. Follow `docs/SETUP-GOOGLE-LOGIN.md` for `airhead-dev`; the Google button appears only once Google is switched on in Supabase. New Google accounts also need their address on the allow-list (item 3).

### 5. Cloudflare hosting for the dev site (Task 1.7) — done 2026-11-07

The dev site is a Cloudflare **Worker** connected to `TCannonx/airhead` (Cloudflare's "Create" now makes Workers, not Pages): **https://airhead.xxr5th.workers.dev**. Every merge to `main` rebuilds it; PR builds get `https://<name>-airhead.xxr5th.workers.dev` preview addresses.

- Build variables (Worker → **Settings → Build → Variables and secrets**): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (dev values) and `NODE_VERSION` = `24`. `VITE_SUPABASE_URL` is the bare project address `https://<ref>.supabase.co` (not the Data API address ending `/rest/v1/`; the app now tidies that anyway). Names must be exact; a misspelt `VITE_SUPABASE_URL` silently builds a local-only app. Changes apply from the next build (**Deployments → ⋯ → Retry build**). PR preview builds keep **their own copy** of the build variables: pick a preview branch in the picker at the top of the Worker page, then **Settings → Build → Variables and secrets**. A build's own page (**Build settings → Build variables**) shows the names it used.
- Checked: the build carries the dev project's URL and anon key, deep links like `/share` serve the app, and `public/_headers` is applied.
- Still to do: Supabase dev → **Authentication → URL Configuration** → Site URL `https://airhead.xxr5th.workers.dev`, Redirect URLs add `https://airhead.xxr5th.workers.dev/**` and `https://*-airhead.xxr5th.workers.dev/**`. If Google login is set up, add `https://airhead.xxr5th.workers.dev` to the OAuth client's JavaScript origins.

- For the live release workflow (Task 1.8), still create a Cloudflare API token: **My Profile → API Tokens → Create Token → "Edit Cloudflare Workers"** template (it includes Pages), and add GitHub secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (the account ID is on the Workers & Pages overview page).

### 6. Branch protection (Task 1.8) — now possible: the repo is public

Public repos get branch protection on the free plan. Claude Code's permission check blocked it from changing protection itself, so either run this once (`!` prefix in Claude Code) or tell Claude Code it may:

```
gh api -X PUT repos/TCannonx/airhead/branches/main/protection --input - <<'JSON'
{"required_status_checks":{"strict":true,"checks":[{"context":"checks"},{"context":"unit tests"},{"context":"e2e tests"},{"context":"e2e sync tests"},{"context":"database tests"}]},
 "enforce_admins":true,"required_pull_request_reviews":{"required_approving_review_count":0},
 "restrictions":null,"allow_force_pushes":false,"allow_deletions":false,"required_linear_history":true}
JSON
```

Or in the browser: Settings → Branches → Add classic branch protection rule for `main` → require a pull request (0 approvals), require these status checks (strict), include administrators, block force pushes and deletions. Until then, the merge script merges only when all five CI jobs have passed. If the repo goes private again, the protection is suspended on the free plan.

### 7. Secrets for the live release (before the first `v*` tag)

Add to https://github.com/TCannonx/airhead/settings/secrets/actions: `VITE_SUPABASE_URL_LIVE`, `VITE_SUPABASE_ANON_KEY_LIVE` (live project → Project Settings → API), plus `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (item 5, step 8). In Cloudflare create a second Pages project named `airhead-live` using **Direct Upload** (not Git), since the release workflow uploads to it. The release workflow fails loudly, before touching anything, if any secret is missing.

### 8. Background sorting: two Vault secrets (Task 3.3)

The scheduler calls `sort-batch` every 5 minutes, but only once it knows the project address and service key. In **each** project: dashboard → **SQL Editor** → New query, paste and run (replace the two values). For the key use either a **Secret key** (`sb_secret_…`) or the legacy **`service_role`** key, both under **Project Settings → API Keys**. The functions check any of them with Supabase, so a dashboard copy that differs from the injected one still works. An empty result after running the query means it worked.

```sql
select vault.create_secret('https://tfxpbxmkvlwxybaysjxy.supabase.co', 'project_url');
select vault.create_secret('<the sb_secret_ key>', 'service_role_key');
```

To replace a key already stored: `select vault.update_secret((select id from vault.secrets where name = 'service_role_key'), '<the sb_secret_ key>');`. Delete the query afterwards (it contains the key). For live, use `https://qqobvcelbzhrcehqukrs.supabase.co` and the live key. Until then, sorting still runs when the app opens and from **Sort now** in the Inbox.

### 9. Anthropic API key with a spend limit (needed from Phase 3)

Plan setup step 2. In the Claude Console (https://platform.claude.com): **Settings → Limits** set a monthly spend limit, then **API keys → Create key** (name `airhead-dev`). Put it straight into Supabase, never into chat or the repo: dashboard → project **airhead-dev** → **Edge Functions → Secrets** → **Add new secret**: name `ANTHROPIC_API_KEY`, value: the key. (Repeat with a separate `airhead-live` key in the live project before the first release.) Until then, AI sorting simply waits: captures stay in Unsorted and nothing breaks.


### 10. Push notification keys (Task 4.11; needed for reminders)

VAPID keys let Airhead's server send notifications. Make them on this computer so the private key never passes through chat or the repo:

1. In the repo folder: `npx deno@2.9.6 run scripts/generate-vapid-keys.ts > vapid.env`
2. Open `vapid.env` and change `VAPID_SUBJECT` to `mailto:` plus your own email address.
3. `npx supabase secrets set --env-file vapid.env --project-ref tfxpbxmkvlwxybaysjxy` (dev). Before the first release, do the same for live (`qqobvcelbzhrcehqukrs`); using the same keys keeps existing subscriptions working after the release.
4. Delete `vapid.env`.
5. On the iPhone: open Airhead from the Home Screen → Settings → Notifications → **Turn on notifications** → **Send test notification**.

Until the keys are set, the Notifications section says the server isn't set up yet; nothing else is affected.
