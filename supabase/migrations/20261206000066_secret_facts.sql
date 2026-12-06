-- 0066 Secret facts never reach the AI (Task 21.3).
--
-- A quick fact is an item of type 'fact': title = label, data.value = value,
-- data.secret, data.uses. The owner's decision: a secret fact's value is never
-- sent to any AI call, embedded, or written to chunks, ai_usage, captures or
-- logs; only its label is.
--
-- items_secret_fact_guard (before insert or update on items): for a fact whose
--   data.secret is true, a non-empty body moves into data.value (only when
--   data.value is empty) and body is set to null; data.secret is stored as a
--   boolean. When the row is inserted as, or becomes, a secret fact, its chunks
--   are deleted (embed-items re-indexes it by label only, I21). It never raises:
--   a device push is never refused.
-- apply_sort_batch v9: a copy of v8 (0065) whose capture update also writes
--   text = the label and payload.fact_item_id for a capture the server guard
--   found a secret in (plan.captures[].text / fact_item_id), once its fact item
--   was inserted by the same call (I2). A deliberate exception to "the
--   capture's own text is never altered": the value is moved, not dropped.
-- drain_page_queue: a copy of 0050's that never links a fact to a page and
--   unlinks one already linked (I1).
-- notes_waiting_for_ai: a copy of 0035's that never selects a secret fact, so
--   notes_for_sorting cannot send its data (the 0066 canary found this path: a
--   fact carrying data.doc_kind and a typed doc).
--
-- The other digests the canary covers (morning_digest, weekly_digest,
-- plan_digest, day_digest_source, tidy_candidates, pages_to_summarise) read
-- only titles, counts or other item types, so they are unchanged.
-- tidy_candidates also lists a capture unsorted for 30 days by its first 120
-- characters. SQL cannot run detectSecret, so a legacy capture row (written
-- before ingest-capture guarded secrets) is redacted downstream: weekly-review
-- sends and stores every capture candidate through redactForAI.

create or replace function public.items_secret_fact_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.type is distinct from 'fact' or jsonb_typeof(new.data) is distinct from 'object'
     or coalesce(new.data ->> 'secret', '') <> 'true' then
    return new;
  end if;
  new.data := jsonb_set(new.data, '{secret}', 'true'::jsonb);
  if coalesce(btrim(new.body), '') <> '' and coalesce(btrim(new.data ->> 'value'), '') = '' then
    new.data := jsonb_set(new.data, '{value}', to_jsonb(btrim(new.body)));
  end if;
  new.body := null;
  -- Inserted as, or just became, a secret fact: its old chunks may hold the value.
  if tg_op = 'INSERT' or old.type is distinct from 'fact'
     or coalesce(old.data ->> 'secret', '') <> 'true' then
    begin
      delete from public.chunks c where c.item_id = new.id;
    exception when others then
      -- Never refuse the write; embed-items rewrites the chunks by label anyway.
      raise warning 'items_secret_fact_guard: chunk delete failed for %', new.id;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.items_secret_fact_guard() from public, anon, authenticated;

create trigger items_secret_fact_guard
  before insert or update on public.items
  for each row execute function public.items_secret_fact_guard();

create or replace function public.apply_sort_batch(p_user_id uuid, p_plan jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_link_ids uuid[];
  v_open uuid[];
  v_links uuid[];
  v_notes uuid[];
  v_topic text;
  v_item jsonb;
  v_cap jsonb;
  v_fact uuid;
  v_upd jsonb;
  v_topic_ids uuid[];
  v_items integer := 0;
  v_act jsonb;
  v_status text;
  v_reason text;
  v_cur jsonb;
  v_key text;
  v_actions integer := 0;
  v_tidy jsonb;
  v_note jsonb;
  v_route jsonb;
  v_fu jsonb;
  v_follow_ups integer := 0;
  v_meta jsonb;
  v_inserted uuid[] := '{}';
  v_item_id uuid;
  v_live uuid[];
begin
  select coalesce(array_agg((c ->> 'id')::uuid), '{}')
    into v_ids
    from jsonb_array_elements(coalesce(p_plan -> 'captures', '[]'::jsonb)) as c;
  select coalesce(array_agg(x::uuid), '{}')
    into v_link_ids
    from jsonb_array_elements_text(coalesce(p_plan -> 'link_captures', '[]'::jsonb)) as x;

  perform 1 from public.captures
    where user_id = p_user_id and (id = any (v_ids) or id = any (v_link_ids))
    for update;
  select coalesce(array_agg(id), '{}') into v_open
    from public.captures
    where user_id = p_user_id and id = any (v_ids) and status = 'unsorted' and deleted_at is null;
  select coalesce(array_agg(id), '{}') into v_links
    from public.captures
    where user_id = p_user_id and id = any (v_link_ids)
      and (payload ->> 'summary_pending') = 'true' and deleted_at is null;
  -- Notes in this batch that still exist (Task 11.0).
  select coalesce(array_agg(i.id), '{}') into v_notes
    from public.items i
    where i.user_id = p_user_id and i.deleted_at is null
      and i.id in (
        select (n ->> 'id')::uuid
        from jsonb_array_elements(coalesce(p_plan -> 'notes', '[]'::jsonb)) as n
      );

  for v_topic in select jsonb_array_elements_text(coalesce(p_plan -> 'new_topics', '[]'::jsonb)) loop
    if not exists (
      select 1 from public.topics t
      where t.user_id = p_user_id and t.deleted_at is null and lower(t.name) = lower(v_topic)
    ) then
      insert into public.topics (user_id, name) values (p_user_id, v_topic);
    end if;
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_plan -> 'items', '[]'::jsonb)) loop
    continue when not (
      coalesce((v_item ->> 'capture_id')::uuid = any (v_open || v_links), false)
      or coalesce((v_item ->> 'note_id')::uuid = any (v_notes), false)
    );

    select coalesce(array_agg(t.id), '{}') into v_topic_ids
      from public.topics t
      where t.user_id = p_user_id and t.deleted_at is null
        and lower(t.name) in (
          select lower(x) from jsonb_array_elements_text(coalesce(v_item -> 'topic_names', '[]'::jsonb)) as x
        );

    v_item_id := coalesce((v_item ->> 'id')::uuid, gen_random_uuid());
    insert into public.items (
      id, user_id, capture_id, type, title, body, status, start_at, end_at, all_day, due_at,
      rrule, calendar, list_id, topic_ids, confidence, data,
      folder_id, occurred_at, about, meta_status
    ) values (
      v_item_id,
      p_user_id,
      (v_item ->> 'capture_id')::uuid,
      v_item ->> 'type',
      coalesce(v_item ->> 'title', ''),
      v_item ->> 'body',
      coalesce(v_item ->> 'status', 'open'),
      (v_item ->> 'start_at')::timestamptz,
      (v_item ->> 'end_at')::timestamptz,
      coalesce((v_item ->> 'all_day')::boolean, false),
      (v_item ->> 'due_at')::timestamptz,
      v_item ->> 'rrule',
      v_item ->> 'calendar',
      (v_item ->> 'list_id')::uuid,
      v_topic_ids,
      (v_item ->> 'confidence')::real,
      coalesce(v_item -> 'data', '{}'::jsonb),
      -- Task 21.2: the capture's folder (an existing user folder or one planned
      -- in p_plan.new_folders, created or re-pointed by apply_item_meta below),
      -- when it happened, its about line and 'proposed' (or 'pending').
      (v_item ->> 'folder_id')::uuid,
      (v_item ->> 'occurred_at')::timestamptz,
      nullif(v_item ->> 'about', ''),
      case when v_item ->> 'meta_status' in ('pending', 'proposed')
           then v_item ->> 'meta_status' else 'pending' end
    );
    v_items := v_items + 1;
    v_inserted := v_inserted || v_item_id;
  end loop;

  for v_tidy in select * from jsonb_array_elements(coalesce(p_plan -> 'item_updates', '[]'::jsonb)) loop
    continue when not ((v_tidy ->> 'capture_id')::uuid = any (v_open));
    v_status := 'applied';
    v_reason := null;
    update public.items i set
        title = case when v_tidy -> 'after' ? 'title'
                  then coalesce(nullif(v_tidy -> 'after' ->> 'title', ''), i.title) else i.title end,
        status = case when v_tidy -> 'after' ? 'status'
                  then v_tidy -> 'after' ->> 'status' else i.status end,
        start_at = case when v_tidy -> 'after' ? 'start_at'
                  then (v_tidy -> 'after' ->> 'start_at')::timestamptz else i.start_at end,
        end_at = case when v_tidy -> 'after' ? 'end_at'
                  then (v_tidy -> 'after' ->> 'end_at')::timestamptz else i.end_at end,
        all_day = case when v_tidy -> 'after' ? 'all_day'
                  then (v_tidy -> 'after' ->> 'all_day')::boolean else i.all_day end,
        rrule = case when v_tidy -> 'after' ? 'rrule'
                  then v_tidy -> 'after' ->> 'rrule' else i.rrule end,
        -- An answer's details added to the item it was about (Task 12.2).
        body = case when v_tidy -> 'after' ? 'body'
                  then v_tidy -> 'after' ->> 'body' else i.body end,
        -- A reminder the same capture set on this event (Task 11.0 fix).
        data = case when jsonb_typeof(v_tidy -> 'after' -> 'data') = 'object'
                  then v_tidy -> 'after' -> 'data' else i.data end,
        updated_at = now()
      where i.user_id = p_user_id and i.id = (v_tidy ->> 'item_id')::uuid
        and i.deleted_at is null
        and i.updated_at = (v_tidy -> 'before' ->> 'updated_at')::timestamptz;
    if not found then
      v_status := 'proposed';
      v_reason := 'Changed meanwhile; check before applying';
    end if;
    insert into public.ai_actions (
      id, user_id, capture_id, kind, status, reason, summary, quote, confidence, payload,
      target_table, target_id, before, after
    ) values (
      coalesce((v_tidy ->> 'id')::uuid, gen_random_uuid()), p_user_id,
      (v_tidy ->> 'capture_id')::uuid, 'tidy_item', v_status, v_reason,
      coalesce(v_tidy ->> 'summary', ''), coalesce(v_tidy ->> 'quote', ''),
      (v_tidy ->> 'confidence')::real, '{}'::jsonb,
      'items', (v_tidy ->> 'item_id')::uuid,
      v_tidy -> 'before', v_tidy -> 'after'
    );
    v_actions := v_actions + 1;
  end loop;

  for v_act in select * from jsonb_array_elements(coalesce(p_plan -> 'actions', '[]'::jsonb)) loop
    continue when not (
      coalesce((v_act ->> 'capture_id')::uuid = any (v_open), false)
      or coalesce((v_act ->> 'note_id')::uuid = any (v_notes), false)
    );
    v_status := v_act ->> 'status';
    v_reason := v_act ->> 'reason';

    if v_status = 'applied' and v_act ->> 'target_table' = 'settings' then
      select coalesce(s.data -> 'work', '{}'::jsonb) into v_cur
        from public.settings s where s.user_id = p_user_id for update;
      v_cur := coalesce(v_cur, '{}'::jsonb);
      for v_key in select jsonb_object_keys(coalesce(v_act -> 'before', '{}'::jsonb)) loop
        if (v_cur -> v_key) is distinct from nullif(v_act -> 'before' -> v_key, 'null'::jsonb) then
          v_status := 'proposed';
          v_reason := 'Changed meanwhile; check before applying';
        end if;
      end loop;
      if v_status = 'applied' then
        insert into public.settings (id, user_id, data)
          values (p_user_id, p_user_id, jsonb_build_object('work', v_act -> 'after'))
          on conflict (user_id) do update
            set data = jsonb_set(
                  coalesce(public.settings.data, '{}'::jsonb), '{work}',
                  coalesce(public.settings.data -> 'work', '{}'::jsonb) || (v_act -> 'after')),
                updated_at = now();
      end if;

    elsif v_status = 'applied' and v_act ->> 'target_table' = 'leave_bookings' then
      if exists (
        select 1 from public.leave_bookings b
        where b.user_id = p_user_id and b.deleted_at is null
          and b.start_date <= (v_act -> 'after' ->> 'end_date')::date
          and b.end_date >= (v_act -> 'after' ->> 'start_date')::date
      ) then
        v_status := 'proposed';
        v_reason := 'Overlaps leave booked meanwhile';
      else
        insert into public.leave_bookings (
          id, user_id, start_date, end_date, start_half, end_half, leave_type, status, days, capture_id
        ) values (
          (v_act ->> 'target_id')::uuid, p_user_id,
          (v_act -> 'after' ->> 'start_date')::date,
          (v_act -> 'after' ->> 'end_date')::date,
          coalesce((v_act -> 'after' ->> 'start_half')::boolean, false),
          coalesce((v_act -> 'after' ->> 'end_half')::boolean, false),
          coalesce(v_act -> 'after' ->> 'leave_type', 'annual'),
          coalesce(v_act -> 'after' ->> 'status', 'planned'),
          (v_act -> 'after' ->> 'days')::numeric,
          (v_act ->> 'capture_id')::uuid
        );
      end if;

    elsif v_status = 'applied' and v_act ->> 'target_table' = 'items'
          and coalesce(v_act -> 'before', '{}'::jsonb) ? 'updated_at' then
      -- An existing item: only if nobody touched it since the plan was made.
      -- (A reminder on an item new in this batch is already in its insert.)
      update public.items i set
          start_at = case when v_act -> 'after' ? 'start_at'
                       then (v_act -> 'after' ->> 'start_at')::timestamptz else i.start_at end,
          end_at = case when v_act -> 'after' ? 'end_at'
                       then (v_act -> 'after' ->> 'end_at')::timestamptz else i.end_at end,
          all_day = case when v_act -> 'after' ? 'all_day'
                       then (v_act -> 'after' ->> 'all_day')::boolean else i.all_day end,
          due_at = case when v_act -> 'after' ? 'due_at'
                       then (v_act -> 'after' ->> 'due_at')::timestamptz else i.due_at end,
          data = case when v_act -> 'after' ? 'data' then v_act -> 'after' -> 'data' else i.data end,
          updated_at = now()
        where i.user_id = p_user_id and i.id = (v_act ->> 'target_id')::uuid
          and i.deleted_at is null and i.status = 'open'
          and i.updated_at = (v_act -> 'before' ->> 'updated_at')::timestamptz;
      if not found then
        v_status := 'proposed';
        v_reason := 'Changed meanwhile; check before applying';
      end if;
    end if;

    insert into public.ai_actions (
      id, user_id, capture_id, note_id, kind, status, reason, summary, quote, confidence, payload,
      target_table, target_id, before, after
    ) values (
      coalesce((v_act ->> 'id')::uuid, gen_random_uuid()), p_user_id,
      (v_act ->> 'capture_id')::uuid, (v_act ->> 'note_id')::uuid,
      v_act ->> 'kind', v_status, v_reason,
      coalesce(v_act ->> 'summary', ''), coalesce(v_act ->> 'quote', ''),
      (v_act ->> 'confidence')::real, coalesce(v_act -> 'payload', '{}'::jsonb),
      v_act ->> 'target_table', (v_act ->> 'target_id')::uuid,
      v_act -> 'before', v_act -> 'after'
    );
    v_actions := v_actions + 1;
  end loop;

  -- Words the batch could not place went to the Workshop as a note (Task 11.2):
  -- the capture keeps that note's id and the reason, for its chip. Only for a
  -- capture still unsorted, and only once its note was inserted above.
  for v_route in select * from jsonb_array_elements(coalesce(p_plan -> 'workshop', '[]'::jsonb)) loop
    continue when not ((v_route ->> 'capture_id')::uuid = any (v_open));
    continue when not exists (
      select 1 from public.items i
      where i.user_id = p_user_id and i.id = (v_route ->> 'item_id')::uuid
        and i.capture_id = (v_route ->> 'capture_id')::uuid
    );
    update public.captures
      set payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object(
            'workshop_item_id', v_route ->> 'item_id',
            'workshop_reason', coalesce(v_route ->> 'reason', 'unmapped'))
      where user_id = p_user_id and id = (v_route ->> 'capture_id')::uuid;
  end loop;

  -- Questions the batch asks about a note (Task 12.1): only for a capture still
  -- unsorted or a note still there; the item it is about must exist (or be null).
  for v_fu in select * from jsonb_array_elements(coalesce(p_plan -> 'follow_ups', '[]'::jsonb)) loop
    continue when not (
      coalesce((v_fu ->> 'capture_id')::uuid = any (v_open), false)
      or coalesce((v_fu ->> 'note_id')::uuid = any (v_notes), false)
    );
    insert into public.follow_ups (
      id, user_id, capture_id, note_id, item_id, question, options, round
    ) values (
      coalesce((v_fu ->> 'id')::uuid, gen_random_uuid()), p_user_id,
      (v_fu ->> 'capture_id')::uuid, (v_fu ->> 'note_id')::uuid,
      (select i.id from public.items i
        where i.user_id = p_user_id and i.id = (v_fu ->> 'item_id')::uuid),
      coalesce(v_fu ->> 'question', ''),
      coalesce(v_fu -> 'options', '[]'::jsonb),
      coalesce((v_fu ->> 'round')::integer, 1)
    );
    v_follow_ups := v_follow_ups + 1;
  end loop;

  for v_cap in select * from jsonb_array_elements(coalesce(p_plan -> 'captures', '[]'::jsonb)) loop
    -- A secret the server guard found (Task 21.3): once its fact item was
    -- inserted above, the capture keeps only the label and points at the fact,
    -- so the value lives in the fact's data.value alone.
    v_fact := case when coalesce(v_cap ->> 'fact_item_id', '')
                          ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   then (v_cap ->> 'fact_item_id')::uuid end;
    if v_fact is not null and not (v_fact = any (v_inserted)) then
      v_fact := null;
    end if;
    update public.captures
      set status = v_cap ->> 'status',
          sorted_at = case when v_cap ->> 'status' in ('sorted', 'needs_review') then now() end,
          text = case when v_fact is not null and coalesce(v_cap ->> 'text', '') <> ''
                      then v_cap ->> 'text' else text end,
          payload = case when v_fact is not null
                         then coalesce(payload, '{}'::jsonb) || jsonb_build_object('fact_item_id', v_fact)
                         else payload end
      where user_id = p_user_id and id = (v_cap ->> 'id')::uuid and id = any (v_open);
  end loop;

  for v_upd in select * from jsonb_array_elements(coalesce(p_plan -> 'reading_updates', '[]'::jsonb)) loop
    continue when not ((v_upd ->> 'capture_id')::uuid = any (v_links));
    select coalesce(array_agg(t.id), '{}') into v_topic_ids
      from public.topics t
      where t.user_id = p_user_id and t.deleted_at is null
        and lower(t.name) in (
          select lower(x) from jsonb_array_elements_text(coalesce(v_upd -> 'topic_names', '[]'::jsonb)) as x
        );
    update public.items
      set data = data || jsonb_build_object('summary', v_upd -> 'summary', 'key_points', v_upd -> 'key_points'),
          topic_ids = (select coalesce(array_agg(distinct x), '{}') from unnest(topic_ids || v_topic_ids) as x)
      where user_id = p_user_id and capture_id = (v_upd ->> 'capture_id')::uuid
        and type = 'reading' and deleted_at is null;
  end loop;

  -- Summarised (or skipped by the model): the page text is no longer kept.
  update public.captures
    set payload = (payload - 'article_text') || '{"summary_pending": false}'::jsonb
    where user_id = p_user_id and id = any (v_links);

  -- Every note sent was looked at, whatever the answer (Task 11.0). Only the
  -- data keys change; the note's text and title are never touched. The stamp
  -- equals the item's new server_updated_at, so the stamp itself is not a change.
  for v_note in select * from jsonb_array_elements(coalesce(p_plan -> 'notes', '[]'::jsonb)) loop
    continue when not ((v_note ->> 'id')::uuid = any (v_notes));
    update public.items
      set data = data || jsonb_build_object(
            'ai_seen_at', now(),
            'ai_seen_len', coalesce((v_note ->> 'seen_len')::integer, 0),
            'ai_seen_hash', coalesce(v_note ->> 'seen_hash', ''))
            -- Words to plan that fit no item: the note goes to the Workshop (Task 11.2).
            || case when (v_note ->> 'workshop') = 'true'
                 then '{"workshop": true}'::jsonb else '{}'::jsonb end,
          updated_at = now()
      where user_id = p_user_id and id = (v_note ->> 'id')::uuid;
  end loop;

  -- Folders, metadata for existing items and links (Task 21.2), last: the
  -- items above exist by now, and the freshness checks above saw the rows
  -- before this touches their updated_at.
  -- Only for captures still open and notes still there, like every step above:
  -- items of those captures (new or existing), those notes and items found in them.
  select coalesce(array_agg(i.id), '{}') into v_live
    from public.items i
    where i.user_id = p_user_id and i.deleted_at is null
      and (i.capture_id = any (v_open || v_links)
           or i.id = any (v_notes)
           or i.id = any (v_inserted));
  v_meta := public.apply_item_meta(p_user_id, jsonb_build_object(
    'new_folders', case when coalesce(array_length(v_open || v_links || v_notes, 1), 0) > 0
                     then coalesce(p_plan -> 'new_folders', '[]'::jsonb) else '[]'::jsonb end,
    'meta_updates', (select coalesce(jsonb_agg(m), '[]'::jsonb)
                       from jsonb_array_elements(coalesce(p_plan -> 'meta_updates', '[]'::jsonb)) as m
                      where (m ->> 'item_id')::uuid = any (v_live)),
    'links', (select coalesce(jsonb_agg(l), '[]'::jsonb)
                from jsonb_array_elements(coalesce(p_plan -> 'links', '[]'::jsonb)) as l
               where (l ->> 'from_item_id')::uuid = any (v_live))
  ));

  -- An inserted item's folder must be a live user folder of the owner's (it may
  -- have been deleted since the plan was made); otherwise it is unfiled.
  update public.items i set folder_id = null
    where i.id = any (v_inserted) and i.folder_id is not null
      and not exists (
        select 1 from public.folders f
         where f.id = i.folder_id and f.user_id = p_user_id and f.deleted_at is null and f.kind = 'user'
      );

  return jsonb_build_object(
    'items', v_items,
    'captures', coalesce(array_length(v_open, 1), 0),
    'links', coalesce(array_length(v_links, 1), 0),
    'actions', v_actions
  ) || case when v_follow_ups > 0
         then jsonb_build_object('follow_ups', v_follow_ups) else '{}'::jsonb end
    || case when coalesce(array_length(v_notes, 1), 0) > 0
         then jsonb_build_object('notes', array_length(v_notes, 1)) else '{}'::jsonb end
    -- 'links' already counts summarised web pages, so item links are 'item_links'.
    || case when (v_meta ->> 'folders')::integer > 0
         then jsonb_build_object('folders', (v_meta ->> 'folders')::integer) else '{}'::jsonb end
    || case when (v_meta ->> 'updated')::integer > 0
         then jsonb_build_object('meta', (v_meta ->> 'updated')::integer) else '{}'::jsonb end
    || case when (v_meta ->> 'links')::integer > 0
         then jsonb_build_object('item_links', (v_meta ->> 'links')::integer) else '{}'::jsonb end;
end;
$$;

revoke all on function public.apply_sort_batch(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_sort_batch(uuid, jsonb) to service_role;

create or replace function public.drain_page_queue(p_limit integer default 200)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_q record;
  v_item public.items%rowtype;
  v_keys text[];
  v_pages uuid[] := '{}';
  v_page uuid;
  v_topic record;
  v_loc text;
  v_other record;
  v_mention jsonb;
  v_name text;
  v_norm text;
  v_done integer := 0;
begin
  for v_q in select * from public.page_queue order by queued_at limit p_limit loop
    v_keys := '{}';
    select * into v_item from public.items where id = v_q.item_id;
    -- A quick fact is never linked to a page (Task 21.3): its old links are removed below.
    if found and v_item.deleted_at is null and v_item.status in ('open', 'done')
       and v_item.type <> 'fact' then
      if v_item.series_id is not null then
        v_page := public.link_page(v_item.user_id, 'series', 'series:' || v_item.series_id,
          coalesce((select s.name from public.series s where s.id = v_item.series_id), v_item.title),
          v_item.id);
        v_keys := v_keys || ('series:' || v_item.series_id);
        v_pages := v_pages || v_page;
      elsif v_item.type = 'event' and v_item.rrule is not null then
        v_page := public.link_page(v_item.user_id, 'series', 'rrule:' || v_item.id, v_item.title, v_item.id);
        v_keys := v_keys || ('rrule:' || v_item.id);
        v_pages := v_pages || v_page;
      end if;

      for v_topic in select t.id, t.name from public.topics t
                      where t.id = any (v_item.topic_ids) and t.deleted_at is null loop
        v_page := public.link_page(v_item.user_id, 'topic', 'topic:' || v_topic.id, v_topic.name, v_item.id);
        v_keys := v_keys || ('topic:' || v_topic.id);
        v_pages := v_pages || v_page;
      end loop;

      v_loc := lower(btrim(coalesce(v_item.data ->> 'location', '')));
      if v_item.type = 'event' and length(v_loc) >= 2 and (
           select count(*) from public.items i
            where i.user_id = v_item.user_id and i.type = 'event' and i.deleted_at is null
              and lower(btrim(coalesce(i.data ->> 'location', ''))) = v_loc) >= 3 then
        -- Every event at that place belongs to its page (the third one creates it).
        for v_other in select i.id from public.items i
                        where i.user_id = v_item.user_id and i.type = 'event' and i.deleted_at is null
                          and lower(btrim(coalesce(i.data ->> 'location', ''))) = v_loc loop
          v_page := public.link_page(v_item.user_id, 'place', 'place:' || v_loc,
            btrim(v_item.data ->> 'location'), v_other.id);
        end loop;
        v_keys := v_keys || ('place:' || v_loc);
        v_pages := v_pages || v_page;
      end if;

      -- People and projects the item mentions (Task 14.4). A new person page waits
      -- for the owner's approval, as personal facts do.
      for v_mention in select * from jsonb_array_elements(
                         case when jsonb_typeof(v_item.data -> 'mentions') = 'array'
                              then v_item.data -> 'mentions' else '[]'::jsonb end) loop
        continue when v_mention ->> 'kind' not in ('person', 'project');
        v_name := left(regexp_replace(btrim(coalesce(v_mention ->> 'name', '')), '\s+', ' ', 'g'), 60);
        continue when length(v_name) < 2;
        v_norm := public.page_name_key(v_name);
        insert into public.pages (user_id, kind, key, name, status)
        values (v_item.user_id, v_mention ->> 'kind', (v_mention ->> 'kind') || ':' || v_norm, v_name,
                case when v_mention ->> 'kind' = 'person' then 'pending_approval' else 'active' end)
        on conflict (user_id, key) do nothing;
        v_page := public.link_page(v_item.user_id, v_mention ->> 'kind',
          (v_mention ->> 'kind') || ':' || v_norm, v_name, v_item.id);
        v_keys := v_keys || ((v_mention ->> 'kind') || ':' || v_norm);
        v_pages := v_pages || v_page;
      end loop;
    end if;

    -- Unlink the item from code-built pages it no longer belongs to.
    with gone as (
      update public.page_items pi set deleted_at = now(), updated_at = now()
        from public.pages p
       where pi.page_id = p.id and pi.item_id = v_q.item_id and pi.deleted_at is null
         and p.kind in ('series', 'topic', 'place', 'person', 'project')
         and not (p.key = any (v_keys))
      returning pi.page_id)
    select v_pages || coalesce(array_agg(page_id), '{}') into v_pages from gone;

    delete from public.page_queue where item_id = v_q.item_id and queued_at = v_q.queued_at;
    v_done := v_done + 1;
  end loop;

  -- Counts and the latest item for every page touched.
  update public.pages p
     set item_count = c.n, last_item_at = c.last_at, updated_at = now()
    from (select pi.page_id, count(*)::integer as n,
                 max(coalesce(i.start_at, i.due_at, i.created_at)) as last_at
            from public.page_items pi join public.items i on i.id = pi.item_id
           where pi.page_id = any (v_pages) and pi.deleted_at is null and i.deleted_at is null
           group by pi.page_id) c
   where p.id = c.page_id;
  update public.pages p set item_count = 0, updated_at = now()
   where p.id = any (v_pages)
     and not exists (select 1 from public.page_items pi where pi.page_id = p.id and pi.deleted_at is null);
  return v_done;
end;
$$;
revoke all on function public.drain_page_queue(integer) from public, anon, authenticated;

create or replace function public.notes_waiting_for_ai(p_user uuid default null)
returns table (user_id uuid, id uuid, changed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select n.user_id, n.id, n.changed_at
  from (
    select i.user_id, i.id, i.type, i.title, i.body, i.data, d.doc,
           greatest(i.server_updated_at, coalesce(d.server_updated_at, i.server_updated_at)) as changed_at
    from public.items i
    left join public.note_docs d
      on d.id = i.id and d.user_id = i.user_id and d.deleted_at is null
    where (p_user is null or i.user_id = p_user)
      and i.deleted_at is null
      and i.capture_id is null
      and i.status in ('open', 'done')
      and (i.type in ('note', 'meeting', 'idea') or i.data ? 'doc_kind')
      and coalesce(i.data ->> 'doc_kind', 'typed') = 'typed'
      and not (i.data ? 'from_note_id')
      and not (i.data ? 'condensed_from')
      and coalesce(i.data ->> 'archived', 'false') <> 'true'
      -- A secret quick fact is never read for the AI (Task 21.3).
      and not (i.type = 'fact' and coalesce(i.data ->> 'secret', '') = 'true')
  ) n
  where n.changed_at > now() - interval '30 days'
    and n.changed_at > coalesce((n.data ->> 'ai_seen_at')::timestamptz, '-infinity'::timestamptz)
    -- Something to read: a typed document with text, a body, or an idea's title.
    and (
      (n.doc is not null
        and trim(regexp_replace(coalesce(n.doc ->> 'html', ''), '<[^>]*>', '', 'g')) <> '')
      or (n.doc is null and (coalesce(trim(n.body), '') <> '' or n.type = 'idea'))
    );
$$;
revoke all on function public.notes_waiting_for_ai(uuid) from public, anon, authenticated;
