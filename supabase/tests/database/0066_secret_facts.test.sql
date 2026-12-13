-- Tests for migration 0066: secret facts never reach the AI (Task 21.3):
-- items_secret_fact_guard, apply_sort_batch v9 (the guarded capture keeps only
-- its label), drain_page_queue (facts are never linked to pages),
-- notes_waiting_for_ai, and the canary over every digest function.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated');

-- items_secret_fact_guard -----------------------------------------------------

insert into public.items (id, user_id, type, title, body, data) values
  ('f5000000-0000-4000-8000-000000000661', '00000000-0000-0000-0000-00000000000a', 'fact',
   'Alarm PIN', 'B0DY-9921', '{"secret": true, "uses": 0}'),
  ('f5000000-0000-4000-8000-000000000662', '00000000-0000-0000-0000-00000000000a', 'fact',
   'Safe code', 'stray body', '{"secret": "true", "value": "K33P-1111", "uses": 0}'),
  ('f5000000-0000-4000-8000-000000000663', '00000000-0000-0000-0000-00000000000a', 'fact',
   'Bin day', 'Tuesday', '{"secret": false, "value": "Tuesday", "uses": 0}');

select is(
  (select coalesce(body, 'null') || ' ' || (data ->> 'value') from public.items
    where id = 'f5000000-0000-4000-8000-000000000661'),
  'null B0DY-9921', 'a secret fact''s body moves to data.value');
select is(
  (select coalesce(body, 'null') || ' ' || (data ->> 'value') || ' ' || jsonb_typeof(data -> 'secret')
     from public.items where id = 'f5000000-0000-4000-8000-000000000662'),
  'null K33P-1111 boolean',
  'a value already there is kept, the body is cleared and secret is stored as a boolean');
select is(
  (select body from public.items where id = 'f5000000-0000-4000-8000-000000000663'),
  'Tuesday', 'a fact that is not secret is left alone');

-- A fact marked secret after it was indexed loses its chunks at once (I21).
insert into public.items (id, user_id, type, title, data) values
  ('f5000000-0000-4000-8000-000000000664', '00000000-0000-0000-0000-00000000000a', 'fact',
   'Gym locker', '{"secret": false, "value": "L0CK-4417", "uses": 0}');
insert into public.chunks (user_id, item_id, chunk_index, content, content_hash) values
  ('00000000-0000-0000-0000-00000000000a', 'f5000000-0000-4000-8000-000000000664', 0,
   'Gym locker L0CK-4417', 'h0');
update public.items set data = data || '{"secret": true}'::jsonb
  where id = 'f5000000-0000-4000-8000-000000000664';
select is(
  (select count(*)::integer from public.chunks where item_id = 'f5000000-0000-4000-8000-000000000664'),
  0, 'a fact marked secret has its chunks deleted');
select is(
  (select data ->> 'value' from public.items where id = 'f5000000-0000-4000-8000-000000000664'),
  'L0CK-4417', 'and keeps its value');

-- A device push is never refused, whatever the fact looks like.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select lives_ok($$ insert into public.items (id, user_id, type, title, body, data) values
  ('f5000000-0000-4000-8000-000000000665', '00000000-0000-0000-0000-00000000000a', 'fact',
   'Door code', '4821#', '{"secret": true, "uses": 0}'),
  ('f5000000-0000-4000-8000-000000000666', '00000000-0000-0000-0000-00000000000a', 'fact',
   'Odd', 'x', '{"secret": "maybe", "value": 12}') $$,
  'a device insert of a secret fact (and an odd one) is never refused');
select lives_ok($$ update public.items set body = 'again 4821#'
                    where id = 'f5000000-0000-4000-8000-000000000665' $$,
  'nor is a device update that sends a body');
select is(
  (select coalesce(body, 'null') || ' ' || (data ->> 'value') from public.items
    where id = 'f5000000-0000-4000-8000-000000000665'),
  'null 4821#', 'the device''s body never stays on a secret fact (the first value is kept)');
-- Another person cannot see the fact.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
select is((select count(*)::integer from public.items where type = 'fact'), 0,
  'second user cannot read the facts');
reset role;

-- apply_sort_batch v9: a secret the server guard found (I2) ------------------

insert into public.captures (id, user_id, text, status, source) values
  ('c5000000-0000-4000-8000-000000000661', '00000000-0000-0000-0000-00000000000a',
   'wifi pw: Blue-Fox-77', 'unsorted', 'shortcut'),
  ('c5000000-0000-4000-8000-000000000662', '00000000-0000-0000-0000-00000000000a',
   'alarm pin 5555', 'unsorted', 'shortcut');

select is(
  public.apply_sort_batch('00000000-0000-0000-0000-00000000000a', $json$
  {
    "captures": [
      {"id": "c5000000-0000-4000-8000-000000000661", "status": "sorted",
       "text": "Wifi pw", "fact_item_id": "f5000000-0000-4000-8000-000000000667"},
      {"id": "c5000000-0000-4000-8000-000000000662", "status": "sorted",
       "text": "Alarm pin", "fact_item_id": "f5000000-0000-4000-8000-000000000668"}
    ],
    "items": [
      {"id": "f5000000-0000-4000-8000-000000000667", "capture_id": "c5000000-0000-4000-8000-000000000661",
       "type": "fact", "title": "Wifi pw", "body": null, "status": "open", "all_day": false,
       "topic_names": [], "confidence": 1,
       "data": {"value": "Blue-Fox-77", "secret": true, "uses": 0},
       "folder_id": null, "occurred_at": null, "about": null, "meta_status": "pending"}
    ]
  }
  $json$::jsonb),
  '{"items": 1, "captures": 2, "links": 0, "actions": 0}'::jsonb,
  'apply_sort_batch v9 sorts the guarded captures');
select is(
  (select text || ' ' || (payload ->> 'fact_item_id') || ' ' || status from public.captures
    where id = 'c5000000-0000-4000-8000-000000000661'),
  'Wifi pw f5000000-0000-4000-8000-000000000667 sorted',
  'the guarded capture keeps only the label and points at its fact');
select ok(
  position('Blue-Fox-77' in (select row_to_json(c)::text from public.captures c
                              where id = 'c5000000-0000-4000-8000-000000000661')) = 0,
  'the secret value is nowhere in the capture row');
select is(
  (select data ->> 'value' from public.items where id = 'f5000000-0000-4000-8000-000000000667'),
  'Blue-Fox-77', 'the value lives in the fact''s data.value');
select is(
  (select text || ' ' || coalesce(payload ->> 'fact_item_id', 'none') from public.captures
    where id = 'c5000000-0000-4000-8000-000000000662'),
  'alarm pin 5555 none',
  'without its fact item the capture text is never replaced, so the value is never lost');

-- drain_page_queue: a fact is never linked to a page (I1) ---------------------

insert into public.topics (id, user_id, name) values
  ('70000000-0000-4000-8000-000000000661', '00000000-0000-0000-0000-00000000000a', 'House');
insert into public.pages (id, user_id, kind, key, name) values
  ('9a000000-0000-4000-8000-000000000661', '00000000-0000-0000-0000-00000000000a', 'person',
   'person:niamh', 'Niamh');
insert into public.items (id, user_id, type, title, topic_ids, data) values
  ('f5000000-0000-4000-8000-000000000669', '00000000-0000-0000-0000-00000000000a', 'fact',
   'Niamh''s door code', '{70000000-0000-4000-8000-000000000661}',
   '{"secret": true, "value": "N1AMH-0001", "uses": 0, "mentions": [{"kind": "person", "name": "Niamh"}]}');
-- Linked before this migration's drain existed.
insert into public.page_items (user_id, page_id, item_id) values
  ('00000000-0000-0000-0000-00000000000a', '9a000000-0000-4000-8000-000000000661',
   'f5000000-0000-4000-8000-000000000669');
select lives_ok($$ select public.drain_page_queue(500) $$, 'the drain runs');
select is(
  (select count(*)::integer from public.page_items
    where item_id = 'f5000000-0000-4000-8000-000000000669' and deleted_at is null),
  0, 'a fact is never linked to a page, and an old link is removed');

-- The secret fact canary ------------------------------------------------------
-- A secret fact and its non-secret twin, both shaped to reach every digest
-- (created today, typed doc, linked to a stale page). The secret value must
-- never come out of any digest; the twin proves the digests do see these rows.

insert into public.items (id, user_id, type, title, body, data) values
  ('f5000000-0000-4000-8000-00000000066a', '00000000-0000-0000-0000-00000000000a', 'fact',
   'Front door code', 'S3CR3T-4821', '{"secret": true, "uses": 0, "doc_kind": "typed"}'),
  ('f5000000-0000-4000-8000-00000000066b', '00000000-0000-0000-0000-00000000000a', 'fact',
   'Back gate code', null, '{"secret": false, "value": "PL41N-7777", "uses": 0, "doc_kind": "typed"}');
insert into public.note_docs (id, user_id, kind, doc) values
  ('f5000000-0000-4000-8000-00000000066a', '00000000-0000-0000-0000-00000000000a', 'typed',
   '{"html": "<p>Front door code</p>"}'),
  ('f5000000-0000-4000-8000-00000000066b', '00000000-0000-0000-0000-00000000000a', 'typed',
   '{"html": "<p>Back gate code</p>"}');
insert into public.pages (id, user_id, kind, key, name, item_count, summary_stale) values
  ('9a000000-0000-4000-8000-000000000662', '00000000-0000-0000-0000-00000000000a', 'project',
   'project:house', 'House', 2, true);
insert into public.page_items (user_id, page_id, item_id) values
  ('00000000-0000-0000-0000-00000000000a', '9a000000-0000-4000-8000-000000000662',
   'f5000000-0000-4000-8000-00000000066a'),
  ('00000000-0000-0000-0000-00000000000a', '9a000000-0000-4000-8000-000000000662',
   'f5000000-0000-4000-8000-00000000066b');

-- A legacy capture (saved before ingest-capture guarded secrets), unsorted for 31 days.
insert into public.captures (id, user_id, text, status, source, captured_at) values
  ('c5000000-0000-4000-8000-000000000669', '00000000-0000-0000-0000-00000000000a',
   'wifi pw: L3GACY-5150', 'unsorted', 'shortcut', now() - interval '31 days');

create temporary table canary (fn text primary key, out text) on commit drop;
insert into canary
select 'morning_digest',
       public.morning_digest('00000000-0000-0000-0000-00000000000a',
         (now() at time zone public.user_time_zone('00000000-0000-0000-0000-00000000000a'))::date)::text
union all
select 'weekly_digest',
       public.weekly_digest('00000000-0000-0000-0000-00000000000a',
         date_trunc('week', now() at time zone public.user_time_zone('00000000-0000-0000-0000-00000000000a'))::date)::text
union all
select 'plan_digest',
       public.plan_digest('00000000-0000-0000-0000-00000000000a',
         (now() at time zone public.user_time_zone('00000000-0000-0000-0000-00000000000a'))::date)::text
union all
select 'day_digest_source',
       public.day_digest_source('00000000-0000-0000-0000-00000000000a',
         (now() at time zone public.user_time_zone('00000000-0000-0000-0000-00000000000a'))::date)::text
union all
select 'tidy_candidates',
       (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)::text
          from public.tidy_candidates('00000000-0000-0000-0000-00000000000a') t)
union all
select 'notes_for_sorting',
       (select coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb)::text
          from public.notes_for_sorting('00000000-0000-0000-0000-00000000000a', 20) n)
union all
select 'pages_to_summarise',
       (select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb)::text
          from public.pages_to_summarise('00000000-0000-0000-0000-00000000000a', 20) p);

select is((select count(*)::integer from canary where out is not null), 7,
  'the canary ran every digest function');
select is(
  (select coalesce(string_agg(fn, ', ' order by fn), 'none') from canary
    where position('S3CR3T-4821' in out) > 0),
  'none', 'the secret fact canary: no digest function ever returns the secret value');
-- Positive controls: the facts are in scope, so the absence above means something.
select ok(position('PL41N-7777' in (select out from canary where fn = 'notes_for_sorting')) > 0,
  'the non-secret twin''s value does reach notes_for_sorting');
select ok(position('Front door code' in (select out from canary where fn = 'day_digest_source')) > 0
          and position('Back gate code' in (select out from canary where fn = 'day_digest_source')) > 0,
  'both facts are read by day_digest_source, by label');
select ok(position('9a000000-0000-4000-8000-000000000662' in (select out from canary where fn = 'pages_to_summarise')) > 0,
  'the page holding both facts is due for a summary');
select is(
  (select data ->> 'value' from public.items where id = 'f5000000-0000-4000-8000-00000000066a'),
  'S3CR3T-4821', 'the secret value is stored (in data.value), so the canary had something to find');
-- Documented, not a pass: SQL cannot detect a secret in a capture's own words,
-- so tidy_candidates still lists the legacy capture as written. It is guarded
-- downstream: weekly-review redacts every capture candidate (Deno test "a stale
-- capture holding a secret reaches the review by its label only"), and new
-- Shortcut captures never hold the value (ingest-capture guard).
select ok(position('L3GACY-5150' in (select out from canary where fn = 'tidy_candidates')) > 0,
  'tidy_candidates lists a legacy secret capture as written (redacted downstream by weekly-review)');

select * from finish();
rollback;
