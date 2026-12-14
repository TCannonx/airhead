-- Tests for migration 0067: the backfill (Task 21.8): backfill_users,
-- backfill_items and mark_meta_pending.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test', 'authenticated', 'authenticated');

insert into public.items (id, user_id, type, title, status, meta_status, data, created_at) values
  -- A: two never-processed notes (eligible), one an ink note, one older.
  ('e0000000-0000-4000-8000-000000000671', '00000000-0000-0000-0000-00000000000a',
   'note', 'Boiler warranty papers', 'open', null, '{}', now() - interval '2 days'),
  ('e0000000-0000-4000-8000-000000000672', '00000000-0000-0000-0000-00000000000a',
   'note', 'Sketch', 'open', null, '{"doc_kind": "ink"}', now() - interval '1 day'),
  -- A: never eligible: confirmed, pending, a list entry, dropped.
  ('e0000000-0000-4000-8000-000000000673', '00000000-0000-0000-0000-00000000000a',
   'note', 'Filed', 'open', 'confirmed', '{}', now()),
  ('e0000000-0000-4000-8000-000000000674', '00000000-0000-0000-0000-00000000000a',
   'note', 'Waiting', 'open', 'pending', '{}', now() - interval '3 days'),
  ('e0000000-0000-4000-8000-000000000675', '00000000-0000-0000-0000-00000000000a',
   'list_entry', 'Milk', 'open', null, '{}', now()),
  ('e0000000-0000-4000-8000-000000000676', '00000000-0000-0000-0000-00000000000a',
   'task', 'Dropped', 'dropped', null, '{}', now()),
  -- B: only confirmed and pending items, so B is never a backfill user.
  ('e0000000-0000-4000-8000-000000000677', '00000000-0000-0000-0000-00000000000b',
   'note', 'B filed', 'open', 'confirmed', '{}', now()),
  ('e0000000-0000-4000-8000-000000000678', '00000000-0000-0000-0000-00000000000b',
   'note', 'B waiting', 'open', 'pending', '{}', now());
-- C: one never-processed note, deleted.
insert into public.items (id, user_id, type, title, status, meta_status, deleted_at) values
  ('e0000000-0000-4000-8000-000000000679', '00000000-0000-0000-0000-00000000000c',
   'note', 'C gone', 'open', null, now());
insert into public.note_docs (id, user_id, kind, doc) values
  ('e0000000-0000-4000-8000-000000000672', '00000000-0000-0000-0000-00000000000a',
   'ink', '{"pages": [{"strokes": []}]}');
insert into public.settings (id, user_id, data) values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a',
   '{"time_zone": "Europe/Dublin"}');

select has_index('public', 'items', 'items_meta_backfill_idx', 'the partial index for the backfill exists');

-- backfill_users lists only users with eligible items
select is(
  (select array_agg(user_id::text order by user_id) from public.backfill_users()),
  array['00000000-0000-0000-0000-00000000000a'],
  'backfill_users lists only users with eligible items'
);
select is(
  (select settings ->> 'time_zone' from public.backfill_users()
    where user_id = '00000000-0000-0000-0000-00000000000a'),
  'Europe/Dublin',
  'with their settings'
);

-- backfill never selects a confirmed item
select is(
  (select array_agg(id::text) from public.backfill_items('00000000-0000-0000-0000-00000000000a', 25)),
  array['e0000000-0000-4000-8000-000000000672', 'e0000000-0000-4000-8000-000000000671'],
  'backfill never selects a confirmed item: only never-processed ones, newest first'
);
select is(
  (select note_doc ->> 'kind' from public.backfill_items('00000000-0000-0000-0000-00000000000a', 25)
    where id = 'e0000000-0000-4000-8000-000000000672'),
  'ink',
  'an item comes with its note doc'
);
select is(
  (select count(*)::integer from public.backfill_items('00000000-0000-0000-0000-00000000000a', 1)),
  1,
  'at most p_limit items'
);

-- mark_meta_pending sets pending only on null rows of that user
select is(
  public.mark_meta_pending('00000000-0000-0000-0000-00000000000a', array[
    'e0000000-0000-4000-8000-000000000672',
    'e0000000-0000-4000-8000-000000000673',
    'e0000000-0000-4000-8000-000000000677'
  ]::uuid[]),
  1,
  'mark_meta_pending sets pending only on null rows of that user'
);
select is(
  (select meta_status from public.items where id = 'e0000000-0000-4000-8000-000000000672'),
  'pending', 'the ink note is pending now');
select is(
  (select meta_status from public.items where id = 'e0000000-0000-4000-8000-000000000673'),
  'confirmed', 'a confirmed item is left alone');
select is(
  (select meta_status from public.items where id = 'e0000000-0000-4000-8000-000000000677'),
  'confirmed', 'another person''s item is left alone');

-- The dispatcher wakes the scheduler for older notes even with no push device
-- (vault secrets are absent in tests, so it reports false; the check is the
-- function body: it must look at items to file).
select ok(
  (select prosrc from pg_proc where proname = 'dispatch_scheduler_tick') like '%meta_status is null%',
  'dispatch_scheduler_tick also wakes for items to file'
);

-- Service only.
set local role authenticated;
select throws_ok('select * from public.backfill_users()', '42501', null, 'backfill_users is service only');
select throws_ok(
  $$select * from public.backfill_items('00000000-0000-0000-0000-00000000000a', 25)$$,
  '42501', null, 'backfill_items is service only');
select throws_ok(
  $$select public.mark_meta_pending('00000000-0000-0000-0000-00000000000a', '{}'::uuid[])$$,
  '42501', null, 'mark_meta_pending is service only');
reset role;

select * from finish();
rollback;
