-- Tests for migration 0061: sorting claims its captures (Task 19.5).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated');

insert into public.captures (id, user_id, kind, text, status, captured_at)
select ('c0000000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-00000000000a',
       'text', 'capture ' || n, 'unsorted', now() - make_interval(mins => 10 - n)
  from generate_series(1, 6) as n;

-- two claims are disjoint
create temp table first_claim as
  select id from public.claim_captures_for_sort('00000000-0000-0000-0000-00000000000a', 4);
select is((select count(*) from first_claim)::int, 4, 'the first claim takes 4');
create temp table second_claim as
  select id from public.claim_captures_for_sort('00000000-0000-0000-0000-00000000000a', 4);
select is((select count(*) from second_claim)::int, 2, 'the second claim takes the other 2');
select is((select count(*) from first_claim f join second_claim s using (id))::int, 0,
  'the two claims do not overlap');
select is((select count(*) from public.claim_captures_for_sort('00000000-0000-0000-0000-00000000000a', 4))::int, 0,
  'a third claim finds nothing');

-- the oldest captures are claimed first
select ok((select bool_and(text in ('capture 1', 'capture 2', 'capture 3', 'capture 4'))
  from public.captures where id in (select id from first_claim)), 'the oldest captures come first');

-- a stale claim is reclaimed
update public.captures set sort_claimed_at = now() - interval '6 minutes'
  where id = 'c0000000-0000-4000-8000-000000000001';
select is((select count(*) from public.claim_captures_for_sort('00000000-0000-0000-0000-00000000000a', 4))::int, 1,
  'a claim older than 5 minutes is claimed again');

-- released captures are claimable at once
select public.release_sort_claim(array['c0000000-0000-4000-8000-000000000002'::uuid,
                                       'c0000000-0000-4000-8000-000000000003'::uuid]);
select is((select count(*) from public.claim_captures_for_sort('00000000-0000-0000-0000-00000000000a', 4))::int, 2,
  'released captures are claimable at once');

-- sorted and deleted captures are never claimed
update public.captures set sort_claimed_at = null;
update public.captures set status = 'sorted' where id = 'c0000000-0000-4000-8000-000000000001';
update public.captures set deleted_at = now() where id = 'c0000000-0000-4000-8000-000000000002';
select is((select count(*) from public.claim_captures_for_sort('00000000-0000-0000-0000-00000000000a', 10))::int, 4,
  'sorted and deleted captures are not claimed');

-- privileges
select ok(not has_function_privilege('authenticated', 'public.claim_captures_for_sort(uuid, int)', 'execute')
  and not has_function_privilege('anon', 'public.claim_captures_for_sort(uuid, int)', 'execute')
  and not has_function_privilege('authenticated', 'public.release_sort_claim(uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.release_sort_claim(uuid[])', 'execute'),
  'anon and authenticated cannot execute the claim functions');

select * from finish();
rollback;
