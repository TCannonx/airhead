-- Tests for migration 0062: system_status() (Task 19.6).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated');

insert into public.job_runs (user_id, job, local_date, status, attempts, last_error) values
  ('00000000-0000-0000-0000-00000000000a', 'morning_brief', '2026-12-05', 'done', 1, null),
  ('00000000-0000-0000-0000-00000000000a', 'weekly_review', '2026-12-05', 'failed', 2, 'boom'),
  ('00000000-0000-0000-0000-00000000000a', 'morning_brief', '2026-12-01', 'done', 1, null),
  ('00000000-0000-0000-0000-00000000000b', 'morning_brief', '2026-12-05', 'done', 1, null);

insert into public.captures (user_id, kind, text, status, sorted_at) values
  ('00000000-0000-0000-0000-00000000000a', 'text', 'x', 'sorted', '2026-12-05 09:00+00'),
  ('00000000-0000-0000-0000-00000000000a', 'text', 'y', 'sorted', '2026-12-04 09:00+00');

insert into public.ai_usage (user_id, task, tier, model, cost_eur, ok) values
  ('00000000-0000-0000-0000-00000000000a', 'x', 'small', 'm', 0.25, true),
  ('00000000-0000-0000-0000-00000000000a', 'x', 'small', 'm', 0.50, true),
  ('00000000-0000-0000-0000-00000000000b', 'x', 'small', 'm', 9.00, true);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select is(jsonb_array_length(public.system_status() -> 'jobs'), 2,
  'A sees only A''s jobs from the last 3 local dates (not B''s, not the old one)');
select is((public.system_status() -> 'jobs' -> 0 ->> 'job'), 'morning_brief', 'newest date first, then by job');
select is((select j ->> 'last_error' from jsonb_array_elements(public.system_status() -> 'jobs') j
  where j ->> 'job' = 'weekly_review'), 'boom', 'the failed job carries its error');
select is((public.system_status() ->> 'ai_spend_month_eur')::numeric, 0.75::numeric,
  'A''s spend is only A''s usage rows');
select is((public.system_status() ->> 'last_sorted_at')::timestamptz, '2026-12-05 09:00+00'::timestamptz,
  'last_sorted_at is the newest sorted_at');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
select is(jsonb_array_length(public.system_status() -> 'jobs'), 1, 'B sees only B''s job');
select is(public.system_status() -> 'last_sorted_at', 'null'::jsonb, 'B has no sorted captures');
select is((public.system_status() ->> 'ai_spend_month_eur')::numeric, 9.00::numeric, 'B sees only B''s spend');

reset role;
select * from finish();
rollback;
