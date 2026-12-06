-- Tests for migration 0064: folders, item links and item metadata (Task 21.1).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated'),
  ('11111111-2222-3333-4444-555555555555', 's@example.test', 'authenticated', 'authenticated');

-- Item metadata ------------------------------------------------------------------
select is((select column_default from information_schema.columns
            where table_schema = 'public' and table_name = 'items' and column_name = 'meta_status'),
  '''pending''::text', 'meta_status defaults to pending for new rows');
select is((select is_nullable from information_schema.columns
            where table_schema = 'public' and table_name = 'items' and column_name = 'meta_status'),
  'YES', 'meta_status is nullable (existing rows stay NULL: never processed)');
insert into public.items (id, user_id, type, title, meta_status) values
  ('10000000-0000-4000-8000-000000000641', '00000000-0000-0000-0000-00000000000a', 'note', 'Old note', null);
insert into public.items (id, user_id, type, title) values
  ('10000000-0000-4000-8000-000000000642', '00000000-0000-0000-0000-00000000000a', 'note', 'New note');
select is((select coalesce(meta_status, 'null') || '/' ||
                  (select meta_status from public.items where id = '10000000-0000-4000-8000-000000000642')
             from public.items where id = '10000000-0000-4000-8000-000000000641'),
  'null/pending', 'existing items keep meta_status null; a new item defaults to pending');
select throws_ok($$update public.items set meta_status = 'maybe'
                    where id = '10000000-0000-4000-8000-000000000642'$$,
  '23514', null, 'meta_status takes only pending, proposed, confirmed');
select lives_ok($$insert into public.items (user_id, type, title, data) values
  ('00000000-0000-0000-0000-00000000000a', 'fact', 'Bin day', '{"value": "Tuesday", "secret": false, "uses": 0}')$$,
  'type fact is accepted');
select throws_ok($$insert into public.items (user_id, type, title) values
  ('00000000-0000-0000-0000-00000000000a', 'gossip', 'x')$$,
  '23514', null, 'other types are still refused');

-- Seeded folders -------------------------------------------------------------------
select public.seed_folders('11111111-2222-3333-4444-555555555555');
select is((select name from public.folders where id = 'f01d0001-2222-3333-4444-555555555555'),
  'Work', 'seed ids are deterministic');
select public.seed_folders('11111111-2222-3333-4444-555555555555');
select is((select count(*)::integer from public.folders
            where user_id = '11111111-2222-3333-4444-555555555555'), 6,
  'seeding twice leaves six rows');
select set_eq(
  $$select id::text || ' ' || name || ' ' || kind || ' ' || coalesce(rule::text, '-') || ' ' || sort_order
      from public.folders where user_id = '11111111-2222-3333-4444-555555555555'$$,
  array[
    'f01d0001-2222-3333-4444-555555555555 Work user - 1',
    'f01d0002-2222-3333-4444-555555555555 Home user - 2',
    'f01d0003-2222-3333-4444-555555555555 People smart {"pages": "person"} 3',
    'f01d0004-2222-3333-4444-555555555555 Ideas smart {"type": "idea"} 4',
    'f01d0005-2222-3333-4444-555555555555 Reading list smart {"type": "reading"} 5',
    'f01d0006-2222-3333-4444-555555555555 Meetings smart {"type": "meeting"} 6'
  ],
  'an existing user gets all six seeded folders with their rules');
update public.folders set deleted_at = now() where id = 'f01d0002-2222-3333-4444-555555555555';
select public.seed_folders('11111111-2222-3333-4444-555555555555');
select ok((select deleted_at is not null from public.folders where id = 'f01d0002-2222-3333-4444-555555555555'),
  'a seed the owner deleted is not brought back');

-- folders_guard ------------------------------------------------------------------
insert into public.folders (id, user_id, name, parent_id) values
  ('f0000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-00000000000a', 'L1', null),
  ('f0000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-00000000000a', 'L2',
   'f0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-00000000000a', 'L3',
   'f0000000-0000-4000-8000-000000000002');
select is((select parent_id::text from public.folders where id = 'f0000000-0000-4000-8000-000000000003'),
  'f0000000-0000-4000-8000-000000000002', 'three levels are kept');

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a"}';
select lives_ok($$insert into public.folders (id, user_id, name, parent_id) values
  ('f0000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-00000000000a', 'L4',
   'f0000000-0000-4000-8000-000000000003')$$, 'a fourth level is not refused');
select ok((select parent_id is null from public.folders where id = 'f0000000-0000-4000-8000-000000000004'),
  'folders_guard flattens instead of refusing: a 4th level goes to the top');
select lives_ok($$update public.folders set parent_id = 'f0000000-0000-4000-8000-000000000002'
                   where id = 'f0000000-0000-4000-8000-000000000001'$$, 'a cycle is not refused');
select ok((select parent_id is null from public.folders where id = 'f0000000-0000-4000-8000-000000000001'),
  'folders_guard flattens instead of refusing: a cycle ends with parent_id null');
-- Moving a folder that has two levels below it under a top folder would make 4 levels.
select lives_ok($$update public.folders set parent_id = 'f0000000-0000-4000-8000-000000000004'
                   where id = 'f0000000-0000-4000-8000-000000000001'$$, 'a deep subtree move is not refused');
select ok((select parent_id is null from public.folders where id = 'f0000000-0000-4000-8000-000000000001'),
  'and its subfolders count towards the depth');

-- A device may rename a smart folder but not change its kind or rule.
reset role;
select public.seed_folders('00000000-0000-0000-0000-00000000000a');
set local role authenticated;
update public.folders set name = 'Thoughts', kind = 'user', rule = '{"type": "task"}'
 where id = 'f01d0004-0000-0000-0000-00000000000a';
select is((select name || ' ' || kind || ' ' || rule::text from public.folders
            where id = 'f01d0004-0000-0000-0000-00000000000a'),
  'Thoughts smart {"type": "idea"}', 'a device cannot change a smart folder''s kind or rule');

-- A device write that is not confirmed keeps the owner's confirmed metadata.
reset role;
update public.items set meta_status = 'confirmed', folder_id = 'f01d0001-0000-0000-0000-00000000000a',
       about = 'Owner''s line', occurred_at = '2026-01-02T10:00:00Z'
 where id = '10000000-0000-4000-8000-000000000642';
set local role authenticated;
select lives_ok($$update public.items set meta_status = 'pending', folder_id = null, about = null,
                    occurred_at = null, title = 'New note, edited'
                   where id = '10000000-0000-4000-8000-000000000642'$$, 'a stale device write is not refused');
select is((select meta_status || ' ' || folder_id::text || ' ' || about || ' ' || title
             from public.items where id = '10000000-0000-4000-8000-000000000642'),
  'confirmed f01d0001-0000-0000-0000-00000000000a Owner''s line New note, edited',
  'a stale device write keeps confirmed metadata (and its other changes apply)');
update public.items set meta_status = null where id = '10000000-0000-4000-8000-000000000642';
select is((select meta_status from public.items where id = '10000000-0000-4000-8000-000000000642'),
  'confirmed', 'a device cannot set confirmed back to null');
update public.items set meta_status = 'confirmed', folder_id = 'f01d0002-0000-0000-0000-00000000000a',
       about = 'Changed'
 where id = '10000000-0000-4000-8000-000000000642';
select is((select folder_id::text || ' ' || about from public.items
            where id = '10000000-0000-4000-8000-000000000642'),
  'f01d0002-0000-0000-0000-00000000000a Changed', 'an owner edit that sets confirmed passes through');

-- item_links -------------------------------------------------------------------------
select lives_ok($$insert into public.item_links (id, user_id, from_item_id, to_item_id, kind, created_by)
  values ('a1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-00000000000a',
          '10000000-0000-4000-8000-000000000641', '10000000-0000-4000-8000-000000000642', 'related', 'ai')$$,
  'a device insert with created_by ai is not refused');
select is((select created_by from public.item_links where id = 'a1000000-0000-4000-8000-000000000001'),
  'user', 'a device insert with created_by ai is stored as user');
select lives_ok($$insert into public.item_links (id, user_id, from_item_id, to_item_id, kind)
  values ('a1000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-00000000000a',
          '10000000-0000-4000-8000-000000000641', '10000000-0000-4000-8000-000000000641', 'related')$$,
  'a link from an item to itself is not refused');
select ok((select deleted_at is not null from public.item_links where id = 'a1000000-0000-4000-8000-000000000002'),
  'a link from an item to itself is stored soft-deleted');
select lives_ok($$insert into public.item_links (id, user_id, from_item_id, to_item_id, kind)
  values ('a1000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-00000000000a',
          '10000000-0000-4000-8000-000000000641', '10000000-0000-4000-8000-000000000642', 'related')
  on conflict (id) do update set deleted_at = excluded.deleted_at$$,
  'a second id for the same link is not refused');
select is((select count(*)::integer from public.item_links
            where from_item_id = '10000000-0000-4000-8000-000000000641'
              and to_item_id = '10000000-0000-4000-8000-000000000642'), 1,
  'and lands on the existing row');

-- The server writes an AI link; the owner removes it from a device.
-- No role claim (like pg_cron or a SQL drain): auth.role() is null, which must count as the server.
reset role;
insert into public.item_links (id, user_id, from_item_id, to_item_id, kind, reason, confidence, created_by)
values ('a1000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-00000000000a',
        '10000000-0000-4000-8000-000000000642', '10000000-0000-4000-8000-000000000641', 'source',
        'Same meeting', 0.8, 'ai');
select is((select created_by || ' ' || reason from public.item_links where id = 'a1000000-0000-4000-8000-000000000004'),
  'ai Same meeting', 'a server insert keeps created_by ai');
set local role authenticated;
select lives_ok($$insert into public.item_links (id, user_id, from_item_id, to_item_id, kind, reason, created_by, deleted_at)
  values ('a1000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-00000000000a',
          '10000000-0000-4000-8000-000000000642', '10000000-0000-4000-8000-000000000641', 'answers',
          'hacked', 'user', now())
  on conflict (id) do update set kind = excluded.kind, reason = excluded.reason,
    created_by = excluded.created_by, deleted_at = excluded.deleted_at$$,
  'a device upsert of an AI link is not refused');
select is((select kind || ' ' || reason || ' ' || created_by || ' ' || (deleted_at is not null)::text
             from public.item_links where id = 'a1000000-0000-4000-8000-000000000004'),
  'source Same meeting ai true', 'a device upsert of an existing ai link changes only deleted_at');
select throws_ok($$delete from public.item_links$$, '42501', null, 'devices cannot hard-delete links');
select throws_ok($$delete from public.folders$$, '42501', null, 'nor folders');
select throws_ok($$select public.seed_folders('00000000-0000-0000-0000-00000000000a')$$, '42501', null,
  'devices cannot run seed_folders');

-- Another person -----------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000b"}';
select is((select count(*)::integer from public.folders), 0, 'second user cannot read folders');
select is((select count(*)::integer from public.item_links), 0, 'second user cannot read item_links');
select throws_ok($$insert into public.folders (user_id, name) values
  ('00000000-0000-0000-0000-00000000000a', 'Mine now')$$, '42501', null,
  'second user cannot write folders for someone else');
select throws_ok($$insert into public.item_links (user_id, from_item_id, to_item_id) values
  ('00000000-0000-0000-0000-00000000000a', gen_random_uuid(), gen_random_uuid())$$, '42501', null,
  'second user cannot write item_links for someone else');
update public.folders set name = 'Taken' where user_id = '00000000-0000-0000-0000-00000000000a';
update public.item_links set deleted_at = null where user_id = '00000000-0000-0000-0000-00000000000a';
reset role;
select is((select count(*)::integer from public.folders where name = 'Taken'), 0,
  'second user cannot change folders');
select ok((select deleted_at is not null from public.item_links where id = 'a1000000-0000-4000-8000-000000000004'),
  'second user cannot change item_links');

select * from finish();
rollback;
