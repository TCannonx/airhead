-- Tests for migration 0060: job ledger with retries and backoff (Task 19.2).
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated');

-- An old-style row (the existing scheduler upsert) stays done.
insert into public.job_runs (user_id, job, local_date) values
  ('00000000-0000-0000-0000-00000000000a', 'legacy', '2026-12-05');
select is((select status from public.job_runs where job = 'legacy'), 'done', 'existing-style rows are done');
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'legacy', '2026-12-05'), false,
  'a legacy done row is not reclaimed');

-- first claim wins
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'morning_brief', '2026-12-05'), true,
  'first claim wins');
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'morning_brief', '2026-12-05'), false,
  'second claim loses');

-- done job is never reclaimed
select public.finish_job('00000000-0000-0000-0000-00000000000a', 'morning_brief', '2026-12-05', true);
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'morning_brief', '2026-12-05'), false,
  'done job is never reclaimed');

-- failed job waits for backoff
select public.claim_job('00000000-0000-0000-0000-00000000000a', 'weekly_review', '2026-12-05');
select public.finish_job('00000000-0000-0000-0000-00000000000a', 'weekly_review', '2026-12-05', false, 'boom');
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'weekly_review', '2026-12-05'), false,
  'failed job waits for backoff');
select ok((select next_attempt_at between now() + interval '1 minute 55 seconds' and now() + interval '2 minutes 5 seconds'
  from public.job_runs where job = 'weekly_review'), 'first retry is due in about 2 minutes');
select is((select last_error from public.job_runs where job = 'weekly_review'), 'boom', 'the error is kept');

-- failed job is reclaimed when due
update public.job_runs set next_attempt_at = now() - interval '1 second' where job = 'weekly_review';
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'weekly_review', '2026-12-05'), true,
  'failed job is reclaimed when due');
select is((select attempts from public.job_runs where job = 'weekly_review'), 2, 'the attempt is counted');

-- claim refused after 4 attempts
update public.job_runs set attempts = 4, status = 'failed', next_attempt_at = now() - interval '1 second'
  where job = 'weekly_review';
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'weekly_review', '2026-12-05'), false,
  'claim refused after 4 attempts');
update public.job_runs set status = 'running' where job = 'weekly_review';
select public.finish_job('00000000-0000-0000-0000-00000000000a', 'weekly_review', '2026-12-05', false, 'again');
select is((select next_attempt_at from public.job_runs where job = 'weekly_review'), null,
  'no retry is scheduled after attempt 4');

-- stale running is reclaimed
select public.claim_job('00000000-0000-0000-0000-00000000000a', 'day_digest', '2026-12-05');
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'day_digest', '2026-12-05'), false,
  'a fresh running job is not reclaimed');
update public.job_runs set started_at = now() - interval '11 minutes' where job = 'day_digest';
select is(public.claim_job('00000000-0000-0000-0000-00000000000a', 'day_digest', '2026-12-05'), true,
  'stale running is reclaimed');

-- privileges: owner reads, cannot write; users cannot execute the functions
select ok(not has_function_privilege('authenticated', 'public.claim_job(uuid, text, date)', 'execute')
  and not has_function_privilege('anon', 'public.claim_job(uuid, text, date)', 'execute')
  and not has_function_privilege('authenticated', 'public.finish_job(uuid, text, date, boolean, text)', 'execute')
  and not has_function_privilege('anon', 'public.finish_job(uuid, text, date, boolean, text)', 'execute'),
  'anon and authenticated cannot execute claim_job or finish_job');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select ok((select count(*) from public.job_runs where job = 'day_digest') = 1, 'owner can read own job rows');
select throws_ok($$ update public.job_runs set status = 'done' where job = 'day_digest' $$,
  '42501', null, 'owner cannot write job rows');

select * from finish();
rollback;
