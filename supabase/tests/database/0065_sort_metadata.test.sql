-- Tests for migration 0065: sorting fills metadata (Task 21.2): apply_sort_batch v8,
-- apply_item_meta and the simplified items_meta_guard.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated');

-- Work f01d0001-…0a and Home f01d0002-…0a, plus a live Work/Clients.
select public.seed_folders('00000000-0000-0000-0000-00000000000a');
insert into public.folders (id, user_id, name, parent_id) values
  ('f0000000-0000-4000-8000-000000000651', '00000000-0000-0000-0000-00000000000a', 'Clients',
   'f01d0001-0000-0000-0000-00000000000a');

insert into public.captures (id, user_id, text, status) values
  ('c0000000-0000-4000-8000-000000000651', '00000000-0000-0000-0000-00000000000a',
   'Work: send the Q3 numbers to Anna', 'unsorted');
insert into public.items (id, user_id, capture_id, type, title, meta_status, about, data) values
  -- The capture's own instant event, still pending.
  ('e0000000-0000-4000-8000-000000000651', '00000000-0000-0000-0000-00000000000a',
   'c0000000-0000-4000-8000-000000000651', 'event', 'Call Anna', 'pending', null, '{}'),
  -- The owner already set this one (a rule item of the same capture).
  ('e0000000-0000-4000-8000-000000000652', '00000000-0000-0000-0000-00000000000a',
   'c0000000-0000-4000-8000-000000000651', 'note', 'Owner filed', 'confirmed', 'Owner''s line', '{}'),
  -- Never processed (NULL), with mentions (another item of the same capture).
  ('e0000000-0000-4000-8000-000000000653', '00000000-0000-0000-0000-00000000000a',
   'c0000000-0000-4000-8000-000000000651', 'note', 'Shed', null, null,
   '{"mentions": [{"kind": "person", "name": "Niamh"}]}'),
  -- Pending with nothing set yet.
  ('e0000000-0000-4000-8000-000000000657', '00000000-0000-0000-0000-00000000000a',
   null, 'note', 'Blank', 'pending', null, '{}'),
  -- Link targets: the owner's live item, another person's, a deleted one.
  ('e0000000-0000-4000-8000-000000000654', '00000000-0000-0000-0000-00000000000a',
   null, 'task', 'Q2 numbers', 'confirmed', null, '{}');
insert into public.items (id, user_id, type, title, deleted_at) values
  ('e0000000-0000-4000-8000-000000000655', '00000000-0000-0000-0000-00000000000b', 'task', 'Not yours', null),
  ('e0000000-0000-4000-8000-000000000656', '00000000-0000-0000-0000-00000000000a', 'task', 'Gone', now());
-- The owner removed an AI link earlier.
insert into public.item_links (id, user_id, from_item_id, to_item_id, kind, created_by, deleted_at) values
  ('a0000000-0000-4000-8000-000000000651', '00000000-0000-0000-0000-00000000000a',
   'e0000000-0000-4000-8000-000000000651', 'e0000000-0000-4000-8000-000000000654', 'related', 'ai', now());

select is(
  public.apply_sort_batch('00000000-0000-0000-0000-00000000000a', $json$
  {
    "captures": [{"id": "c0000000-0000-4000-8000-000000000651", "status": "sorted"}],
    "items": [
      {"id": "10000000-0000-4000-8000-000000000651", "capture_id": "c0000000-0000-4000-8000-000000000651",
       "type": "task", "title": "Send the Q3 numbers to Anna", "status": "open", "all_day": false,
       "topic_names": [], "confidence": 0.9, "data": {},
       "folder_id": "f01d0001-0000-0000-0000-00000000000a", "occurred_at": "2026-11-08T15:00:00Z",
       "about": "Q3 numbers for Anna", "meta_status": "proposed"},
      {"id": "10000000-0000-4000-8000-000000000652", "capture_id": "c0000000-0000-4000-8000-000000000651",
       "type": "task", "title": "Book a room", "status": "open", "all_day": false,
       "topic_names": [], "confidence": 0.9, "data": {},
       "folder_id": "f1000000-0000-4000-8000-000000000651", "occurred_at": null,
       "about": null, "meta_status": "proposed"}
    ],
    "new_folders": [
      {"id": "f1000000-0000-4000-8000-000000000651", "name": "clients",
       "parent_id": "f01d0001-0000-0000-0000-00000000000a"},
      {"id": "f1000000-0000-4000-8000-000000000652", "name": "Garden",
       "parent_id": "f01d0002-0000-0000-0000-00000000000a"}
    ],
    "meta_updates": [
      {"item_id": "e0000000-0000-4000-8000-000000000651", "folder_id": "f1000000-0000-4000-8000-000000000652",
       "proposed_folder": null, "occurred_at": null, "about": "Call about Q3",
       "topic_names": ["Gardening"], "mentions": [], "meta_status": "proposed"},
      {"item_id": "e0000000-0000-4000-8000-000000000652", "folder_id": "f01d0002-0000-0000-0000-00000000000a",
       "proposed_folder": "Home/Shed", "occurred_at": null, "about": "AI line",
       "topic_names": [], "mentions": [], "meta_status": "proposed"},
      {"item_id": "e0000000-0000-4000-8000-000000000653", "folder_id": null,
       "proposed_folder": "Home/Shed", "occurred_at": "2026-11-01T09:00:00Z", "about": "Shed things",
       "topic_names": [], "mentions": [{"kind": "person", "name": "Anna"}], "meta_status": "proposed"}
    ],
    "links": [
      {"id": "a0000000-0000-4000-8000-000000000652", "from_item_id": "10000000-0000-4000-8000-000000000651",
       "to_item_id": "e0000000-0000-4000-8000-000000000654", "kind": "related",
       "reason": "Same report", "confidence": 0.8},
      {"id": "a0000000-0000-4000-8000-000000000653", "from_item_id": "10000000-0000-4000-8000-000000000651",
       "to_item_id": "e0000000-0000-4000-8000-000000000655", "kind": "related", "reason": "x", "confidence": 0.8},
      {"id": "a0000000-0000-4000-8000-000000000654", "from_item_id": "10000000-0000-4000-8000-000000000651",
       "to_item_id": "e0000000-0000-4000-8000-000000000656", "kind": "related", "reason": "x", "confidence": 0.8},
      {"id": "a0000000-0000-4000-8000-000000000655", "from_item_id": "e0000000-0000-4000-8000-000000000651",
       "to_item_id": "e0000000-0000-4000-8000-000000000654", "kind": "related", "reason": "Again", "confidence": 0.9}
    ]
  }
  $json$::jsonb),
  '{"items": 2, "captures": 1, "links": 0, "actions": 0, "folders": 1, "meta": 2, "item_links": 1}'::jsonb,
  'apply_sort_batch v8 inserts, files and links, and counts what it did');

select is(
  (select folder_id::text || ' ' || (occurred_at = '2026-11-08T15:00:00Z')::text || ' ' || about || ' ' || meta_status
     from public.items where id = '10000000-0000-4000-8000-000000000651'),
  'f01d0001-0000-0000-0000-00000000000a true Q3 numbers for Anna proposed',
  'apply_sort_batch writes folder, about, occurred_at and proposed');

select is((select count(*)::integer from public.folders
            where user_id = '00000000-0000-0000-0000-00000000000a' and lower(name) = 'clients'), 1,
  'a planned folder that already exists is reused, no duplicate');
select is((select folder_id::text from public.items where id = '10000000-0000-4000-8000-000000000652'),
  'f0000000-0000-4000-8000-000000000651', 'and items pointing at the planned id are moved to it');
select is((select name || ' ' || parent_id::text || ' ' || kind from public.folders
            where id = 'f1000000-0000-4000-8000-000000000652'),
  'Garden f01d0002-0000-0000-0000-00000000000a user', 'a new planned folder is created under its parent');

select is(
  (select folder_id::text || ' ' || about || ' ' || meta_status || ' ' ||
          (select count(*)::text from public.topics t where t.id = any (i.topic_ids) and t.name = 'Gardening')
     from public.items i where id = 'e0000000-0000-4000-8000-000000000651'),
  'f1000000-0000-4000-8000-000000000652 Call about Q3 proposed 1',
  'the capture''s pending item gets its metadata; a missing topic is created');
select is(
  (select about || ' ' || meta_status || ' ' || coalesce(folder_id::text, 'none') || ' ' || (data ? 'proposed_folder')::text
     from public.items where id = 'e0000000-0000-4000-8000-000000000652'),
  'Owner''s line confirmed none false', 'apply_item_meta leaves confirmed items alone');
select is(
  (select data ->> 'proposed_folder' from public.items where id = 'e0000000-0000-4000-8000-000000000653'),
  'Home/Shed', 'proposed_folder is set in data');
select is(
  (select jsonb_array_length(data -> 'mentions') from public.items where id = 'e0000000-0000-4000-8000-000000000653'),
  2, 'mentions are merged, not replaced');

select is(
  (select string_agg(to_item_id::text || ' ' || created_by || ' ' || (deleted_at is null)::text, ', ' order by to_item_id)
     from public.item_links where from_item_id = '10000000-0000-4000-8000-000000000651'),
  'e0000000-0000-4000-8000-000000000654 ai true',
  'links skip another user''s or a deleted item');
select is(
  (select count(*)::text || ' ' || bool_and(deleted_at is not null)::text from public.item_links
    where from_item_id = 'e0000000-0000-4000-8000-000000000651'
      and to_item_id = 'e0000000-0000-4000-8000-000000000654'),
  '1 true', 'a link the owner removed stays removed when proposed again');

-- Called again with nothing new: no duplicate links, the old result shape.
select is(
  public.apply_item_meta('00000000-0000-0000-0000-00000000000a', $json$
  {"meta_updates": [{"item_id": "e0000000-0000-4000-8000-000000000652", "folder_id": null,
     "proposed_folder": null, "occurred_at": null, "about": "Again", "topic_names": [], "mentions": [],
     "meta_status": "proposed"}],
   "links": [{"id": "a0000000-0000-4000-8000-000000000652", "from_item_id": "10000000-0000-4000-8000-000000000651",
     "to_item_id": "e0000000-0000-4000-8000-000000000654", "kind": "related", "reason": "Same report", "confidence": 0.8}]}
  $json$::jsonb),
  '{"folders": 0, "updated": 0, "links": 0}'::jsonb,
  'apply_item_meta on a confirmed item and an existing link changes nothing');

-- A planned folder with a gone parent goes to the top; a folder id that is not
-- the owner's live user folder files nothing (mentions that are not a list are none).
select public.apply_item_meta('00000000-0000-0000-0000-00000000000a', $json$
  {"new_folders": [{"id": "f1000000-0000-4000-8000-000000000653", "name": "Loose",
                    "parent_id": "f9999999-0000-4000-8000-000000000000"}],
   "meta_updates": [{"item_id": "e0000000-0000-4000-8000-000000000657",
     "folder_id": "f01d0004-0000-0000-0000-00000000000a", "proposed_folder": null, "occurred_at": null,
     "about": "Smart folders are not targets", "topic_names": "Garden", "mentions": {"kind": "person"},
     "meta_status": "proposed"}]}
  $json$::jsonb);
select ok((select parent_id is null from public.folders where id = 'f1000000-0000-4000-8000-000000000653'),
  'a planned folder whose parent is gone is created at the top');
select is((select coalesce(folder_id::text, 'none') || ' ' || about || ' ' || (data ? 'mentions')::text
             from public.items where id = 'e0000000-0000-4000-8000-000000000657'),
  'none Smart folders are not targets false',
  'a smart folder (or anyone else''s) is never set as an item''s folder; non-list mentions are ignored');

-- A later look (a note's newest words) only fills what is empty.
select public.apply_item_meta('00000000-0000-0000-0000-00000000000a', $json$
  {"meta_updates": [
    {"item_id": "e0000000-0000-4000-8000-000000000651", "folder_id": "f01d0001-0000-0000-0000-00000000000a",
     "proposed_folder": null, "occurred_at": "2026-11-05T09:00:00Z", "about": "Something else",
     "topic_names": [], "mentions": [], "meta_status": "proposed"},
    {"item_id": "e0000000-0000-4000-8000-000000000653", "folder_id": null, "proposed_folder": "Elsewhere",
     "occurred_at": null, "about": null, "topic_names": [], "mentions": [], "meta_status": "proposed"}]}
  $json$::jsonb);
select is(
  (select folder_id::text || ' ' || about || ' ' || (occurred_at = '2026-11-05T09:00:00Z')::text
     from public.items where id = 'e0000000-0000-4000-8000-000000000651'),
  'f1000000-0000-4000-8000-000000000652 Call about Q3 true',
  'a second meta update with a different folder and about keeps the first ones and fills the empty when');
select is(
  (select data ->> 'proposed_folder' || ' ' || about || ' ' || (occurred_at is not null)::text
     from public.items where id = 'e0000000-0000-4000-8000-000000000653'),
  'Home/Shed Shed things true',
  'NULLs never clear a value and a proposal is never replaced or stripped');

-- A capture sorted meanwhile: its items get no metadata and no links; an
-- inserted item's folder that is not a live user folder is cleared.
insert into public.captures (id, user_id, text, status) values
  ('c0000000-0000-4000-8000-000000000652', '00000000-0000-0000-0000-00000000000a', 'Sorted meanwhile', 'sorted'),
  ('c0000000-0000-4000-8000-000000000653', '00000000-0000-0000-0000-00000000000a', 'Still open', 'unsorted');
insert into public.items (id, user_id, capture_id, type, title, meta_status) values
  ('e0000000-0000-4000-8000-000000000658', '00000000-0000-0000-0000-00000000000a',
   'c0000000-0000-4000-8000-000000000652', 'task', 'Late', 'pending');
select is(
  public.apply_sort_batch('00000000-0000-0000-0000-00000000000a', $json$
  {
    "captures": [{"id": "c0000000-0000-4000-8000-000000000652", "status": "sorted"},
                 {"id": "c0000000-0000-4000-8000-000000000653", "status": "sorted"}],
    "items": [
      {"id": "10000000-0000-4000-8000-000000000653", "capture_id": "c0000000-0000-4000-8000-000000000653",
       "type": "task", "title": "Filed into a smart folder", "status": "open", "all_day": false,
       "topic_names": [], "confidence": 0.9, "data": {},
       "folder_id": "f01d0004-0000-0000-0000-00000000000a", "about": "x", "meta_status": "proposed"}
    ],
    "meta_updates": [
      {"item_id": "e0000000-0000-4000-8000-000000000658", "folder_id": "f01d0001-0000-0000-0000-00000000000a",
       "proposed_folder": null, "occurred_at": null, "about": "Too late", "topic_names": [], "mentions": [],
       "meta_status": "proposed"}
    ],
    "links": [
      {"id": "a0000000-0000-4000-8000-000000000656", "from_item_id": "e0000000-0000-4000-8000-000000000658",
       "to_item_id": "e0000000-0000-4000-8000-000000000654", "kind": "related", "reason": "x", "confidence": 0.5}
    ]
  }
  $json$::jsonb),
  '{"items": 1, "captures": 1, "links": 0, "actions": 0}'::jsonb,
  'apply_item_meta runs only for captures still open: nothing for the one sorted meanwhile');
select is(
  (select coalesce(about, 'none') || ' ' || meta_status || ' ' ||
          (select count(*)::text from public.item_links l where l.from_item_id = i.id)
     from public.items i where id = 'e0000000-0000-4000-8000-000000000658'),
  'none pending 0', 'the item of a capture sorted meanwhile keeps its metadata and gets no link');
select is(
  (select coalesce(folder_id::text, 'none') from public.items where id = '10000000-0000-4000-8000-000000000653'),
  'none', 'an inserted item''s folder that is not a live user folder is cleared');

-- items_meta_guard: a device write that is not confirmed keeps 'proposed' metadata too.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select lives_ok($$ update public.items set meta_status = 'pending', about = null, folder_id = null,
                     occurred_at = null, title = 'Shed, edited'
                    where id = 'e0000000-0000-4000-8000-000000000653' $$,
  'a stale device write over proposed metadata is not refused');
select is(
  (select meta_status || ' ' || about || ' ' || (occurred_at is not null)::text || ' ' || title
     from public.items where id = 'e0000000-0000-4000-8000-000000000653'),
  'proposed Shed things true Shed, edited',
  'a device write keeps the server''s proposed metadata (its other changes apply)');
select lives_ok($$ update public.items set meta_status = 'confirmed', about = 'Mine now'
                    where id = 'e0000000-0000-4000-8000-000000000653' $$, 'the owner confirms it');
select is((select about || ' ' || meta_status from public.items where id = 'e0000000-0000-4000-8000-000000000653'),
  'Mine now confirmed', 'an owner edit that sets confirmed passes through');

select throws_ok($$ select public.apply_item_meta('00000000-0000-0000-0000-00000000000a', '{}'::jsonb) $$,
  '42501', null, 'devices cannot call apply_item_meta');
select throws_ok($$ select public.apply_sort_batch('00000000-0000-0000-0000-00000000000a', '{}'::jsonb) $$,
  '42501', null, 'nor apply_sort_batch');

-- Another person sees none of it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
select is((select count(*)::integer from public.item_links), 0, 'second user cannot read the AI links');
select is((select count(*)::integer from public.folders), 0, 'nor the new folders');
reset role;

select * from finish();
rollback;
