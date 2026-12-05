-- Tests for migration 0063: Stage 1 final-review fixes (claim_job, keepalive, system_status).
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated');

-- A stale running row at its 4th attempt ends as failed, 'timed out', with no retry.
insert into public.job_runs (user_id, job, local_date, status, attempts, started_at, last_error) values
  ('00000000-0000-0000-0000-00000000000a', 'morning_brief', '2026-12-05', 'running', 4,
   now() - interval '11 minutes', 'boom');
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'morning_brief', '2026-12-05'), false,
  'a stale running job with no attempts left is not reclaimed');
select is((select status from public.job_runs where job = 'morning_brief'), 'failed',
  'a stale running job at attempt 4 becomes failed');
select is((select last_error from public.job_runs where job = 'morning_brief'), 'timed out',
  'its error says it timed out');
select is((select next_attempt_at from public.job_runs where job = 'morning_brief'), null,
  'no retry is scheduled');
select ok((select finished_at is not null from public.job_runs where job = 'morning_brief'),
  'it is marked finished');

-- A running job at attempt 4 that is still within its 10 minutes is left alone.
insert into public.job_runs (user_id, job, local_date, status, attempts, started_at) values
  ('00000000-0000-0000-0000-00000000000a', 'day_digest', '2026-12-05', 'running', 4,
   now() - interval '2 minutes');
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'day_digest', '2026-12-05'), false,
  'a fresh running job at attempt 4 is not claimed');
select is((select status from public.job_runs where job = 'day_digest'), 'running',
  'a fresh running job at attempt 4 stays running');

-- A stale running job with attempts left is still reclaimed (0060 behaviour).
insert into public.job_runs (user_id, job, local_date, status, attempts, started_at) values
  ('00000000-0000-0000-0000-00000000000a', 'month_digest', '2026-12-05', 'running', 2,
   now() - interval '11 minutes');
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'month_digest', '2026-12-05'), true,
  'a stale running job with attempts left is reclaimed');
select is((select attempts from public.job_runs where job = 'month_digest'), 3, 'the attempt is counted');

-- A stale running row from an earlier date (never claimed again) is closed as failed too.
insert into public.job_runs (user_id, job, local_date, status, attempts, started_at) values
  ('00000000-0000-0000-0000-00000000000a', 'weekly_review', '2026-12-04', 'running', 1,
   now() - interval '1 day');
select public.claim_job('00000000-0000-0000-0000-00000000000a', 'checklist', '2026-12-05');
select is((select status from public.job_runs where job = 'weekly_review'), 'failed',
  'a stale running row from an earlier date becomes failed');

-- Grants are unchanged.
select ok(not has_function_privilege('authenticated', 'public.claim_job(uuid, text, date)', 'execute')
  and not has_function_privilege('anon', 'public.claim_job(uuid, text, date)', 'execute'),
  'anon and authenticated still cannot execute claim_job');
select ok(has_function_privilege('anon', 'public.keepalive()', 'execute'),
  'anon can execute keepalive');
select ok(not has_function_privilege('anon', 'public.system_status()', 'execute')
  and has_function_privilege('authenticated', 'public.system_status()', 'execute'),
  'system_status is still for authenticated only');

-- keepalive answers anon with 1.
set local role anon;
select is(public.keepalive(), 1, 'keepalive returns 1 for anon');
reset role;

-- system_status: last_run_at is the newest start or finish across the caller's rows.
insert into public.job_runs (user_id, job, local_date, status, attempts, started_at, finished_at) values
  ('00000000-0000-0000-0000-00000000000b', 'slip', '2026-12-03', 'done', 1,
   '2026-12-03 07:00+00', '2026-12-03 07:01+00'),
  ('00000000-0000-0000-0000-00000000000b', 'checklist', '2026-12-03', 'running', 1,
   '2026-12-03 19:00+00', null);
update public.job_runs set ran_at = '2026-12-03 06:00+00'
  where user_id = '00000000-0000-0000-0000-00000000000b';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
select is((public.system_status() ->> 'last_run_at')::timestamptz, '2026-12-03 19:00+00'::timestamptz,
  'last_run_at is the newest started_at or finished_at');

-- A user with no job rows gets null.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ff","role":"authenticated"}', true);
select is(public.system_status() -> 'last_run_at', 'null'::jsonb, 'no job rows: last_run_at is null');

reset role;
select * from finish();
rollback;
