-- 0065 Sorting fills metadata (Task 21.2).
--
-- apply_item_meta(p_user_id, p_plan) -> {folders, updated, links}: service only.
--   p_plan.new_folders [{id, name, parent_id}] (root first): a planned folder
--     that matches a live folder by lower(name) and parent is reused, and items
--     already pointing at the planned id are moved to it; otherwise it is
--     created (kind 'user', last among its siblings; folders_guard keeps the
--     depth at 3).
--   p_plan.meta_updates [{item_id, folder_id, proposed_folder, occurred_at,
--     about, topic_names, mentions, meta_status}]: applied only where the
--     item's meta_status is distinct from 'confirmed', and only filling empty
--     fields: folder, about and occurred_at are never replaced or set back to
--     NULL (a later look at a note sees only its newest words), and
--     data.proposed_folder is added only to an item with no folder and no
--     proposal yet, never stripped. A folder must be a live user folder of the
--     owner's (or one planned above), else none. Missing topics are created;
--     data.mentions is merged.
--   p_plan.links [{id, from_item_id, to_item_id, kind, reason, confidence}]:
--     inserted with created_by 'ai' "on conflict do nothing", only when both
--     items are the owner's and live, so a link the owner removed stays removed
--     (ids are deterministic: linkId).
-- apply_sort_batch v8: a copy of v7 (0039) whose item insert writes folder_id,
--   occurred_at, about and meta_status, then performs apply_item_meta on the
--   part of the plan whose capture is still open (or note still there): meta
--   updates and links from items of those captures and notes, new folders only
--   when any is. An inserted item's folder that is not a live user folder of
--   the owner's is cleared. The result gains folders, meta and item_links
--   counts when any ('links' already counts summarised web pages).
-- items_meta_guard (0064) simplified: a device write that is not itself
--   'confirmed' keeps the server's metadata columns (meta_status, folder_id,
--   about, occurred_at) whatever they are, so a device can no longer wipe a
--   'proposed' value either. An owner edit (which writes 'confirmed') passes.
--
-- Everything here runs as the Edge Function's service role: the 0064 guards
-- treat any authenticated write as a device write.

create or replace function public.items_meta_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- No role claim (pg_cron, SQL drains): auth.role() is null, which counts as the server.
  if (current_user = 'authenticated' or coalesce((select auth.role()), '') = 'authenticated')
     and new.meta_status is distinct from 'confirmed' then
    new.meta_status := old.meta_status;
    new.folder_id := old.folder_id;
    new.about := old.about;
    new.occurred_at := old.occurred_at;
  end if;
  return new;
end;
$$;

create or replace function public.apply_item_meta(p_user_id uuid, p_plan jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_f jsonb;
  v_m jsonb;
  v_l jsonb;
  v_map jsonb := '{}'::jsonb;
  v_parent uuid;
  v_found uuid;
  v_folder uuid;
  v_topic text;
  v_topic_ids uuid[];
  v_topics jsonb;
  v_mentions jsonb;
  v_rows integer;
  v_folders integer := 0;
  v_updated integer := 0;
  v_links integer := 0;
begin
  -- New folders, root first: reuse a live one with the same name and parent.
  for v_f in select * from jsonb_array_elements(coalesce(p_plan -> 'new_folders', '[]'::jsonb)) loop
    continue when coalesce(trim(v_f ->> 'name'), '') = '' or (v_f ->> 'id') is null;
    v_parent := null;
    if (v_f ->> 'parent_id') is not null then
      v_parent := coalesce((v_map ->> (v_f ->> 'parent_id'))::uuid, (v_f ->> 'parent_id')::uuid);
      if not exists (
        select 1 from public.folders f
         where f.id = v_parent and f.user_id = p_user_id and f.deleted_at is null and f.kind = 'user'
      ) then
        v_parent := null;
      end if;
    end if;
    select f.id into v_found from public.folders f
     where f.user_id = p_user_id and f.deleted_at is null and f.kind = 'user'
       and lower(f.name) = lower(trim(v_f ->> 'name'))
       and f.parent_id is not distinct from v_parent
     order by f.created_at
     limit 1;
    if found then
      v_map := v_map || jsonb_build_object(v_f ->> 'id', v_found);
      update public.items set folder_id = v_found, updated_at = now()
       where user_id = p_user_id and folder_id = (v_f ->> 'id')::uuid;
    else
      insert into public.folders (id, user_id, name, parent_id, kind, sort_order)
      values (
        (v_f ->> 'id')::uuid, p_user_id, trim(v_f ->> 'name'), v_parent, 'user',
        coalesce((select max(f.sort_order) + 1 from public.folders f
                   where f.user_id = p_user_id and f.parent_id is not distinct from v_parent
                     and f.deleted_at is null), 0)
      )
      on conflict (id) do nothing;
      get diagnostics v_rows = row_count;
      v_folders := v_folders + v_rows;
      v_map := v_map || jsonb_build_object(v_f ->> 'id', v_f ->> 'id');
    end if;
  end loop;

  -- Metadata for existing items: never over the owner's confirmed metadata.
  for v_m in select * from jsonb_array_elements(coalesce(p_plan -> 'meta_updates', '[]'::jsonb)) loop
    continue when (v_m ->> 'item_id') is null;
    v_folder := coalesce((v_map ->> (v_m ->> 'folder_id'))::uuid, (v_m ->> 'folder_id')::uuid);
    if v_folder is not null and not exists (
      select 1 from public.folders f
       where f.id = v_folder and f.user_id = p_user_id and f.deleted_at is null and f.kind = 'user'
    ) then
      v_folder := null;
    end if;

    -- Anything that is not an array counts as none (never an error).
    v_topics := case when jsonb_typeof(v_m -> 'topic_names') = 'array'
                     then v_m -> 'topic_names' else '[]'::jsonb end;
    v_mentions := case when jsonb_typeof(v_m -> 'mentions') = 'array'
                       then v_m -> 'mentions' else '[]'::jsonb end;
    for v_topic in select jsonb_array_elements_text(v_topics) loop
      continue when trim(v_topic) = '';
      if not exists (
        select 1 from public.topics t
        where t.user_id = p_user_id and t.deleted_at is null and lower(t.name) = lower(trim(v_topic))
      ) then
        insert into public.topics (user_id, name) values (p_user_id, trim(v_topic));
      end if;
    end loop;
    select coalesce(array_agg(t.id), '{}') into v_topic_ids
      from public.topics t
      where t.user_id = p_user_id and t.deleted_at is null
        and lower(t.name) in (
          select lower(trim(x)) from jsonb_array_elements_text(v_topics) as x
        );

    -- Fill only: an update never writes NULL over a value or replaces one (a
    -- later look at a note sees only its newest words), and never strips a
    -- proposal. A proposal is added only to an item with no folder and none yet.
    update public.items i set
        folder_id = coalesce(i.folder_id, v_folder),
        occurred_at = coalesce(i.occurred_at, (nullif(v_m ->> 'occurred_at', ''))::timestamptz),
        about = coalesce(nullif(i.about, ''), nullif(v_m ->> 'about', '')),
        meta_status = case when v_m ->> 'meta_status' in ('proposed', 'confirmed')
                        then v_m ->> 'meta_status' else 'proposed' end,
        topic_ids = (select coalesce(array_agg(distinct x), '{}')
                       from unnest(coalesce(i.topic_ids, '{}') || v_topic_ids) as x),
        data = (case when coalesce(v_m ->> 'proposed_folder', '') <> ''
                          and i.folder_id is null and v_folder is null
                          and coalesce(i.data ->> 'proposed_folder', '') = ''
                     then coalesce(i.data, '{}'::jsonb)
                          || jsonb_build_object('proposed_folder', v_m ->> 'proposed_folder')
                     else coalesce(i.data, '{}'::jsonb) end)
               || case when jsonb_array_length(v_mentions) > 0
                    then jsonb_build_object('mentions', (
                      select coalesce(jsonb_agg(m), '[]'::jsonb) from (
                        select m from jsonb_array_elements(
                          case when jsonb_typeof(i.data -> 'mentions') = 'array'
                               then i.data -> 'mentions' else '[]'::jsonb end) as m
                        union
                        select m from jsonb_array_elements(v_mentions) as m
                      ) s))
                    else '{}'::jsonb end,
        updated_at = now()
      where i.user_id = p_user_id and i.id = (v_m ->> 'item_id')::uuid
        and i.deleted_at is null
        and i.meta_status is distinct from 'confirmed';
    get diagnostics v_rows = row_count;
    v_updated := v_updated + v_rows;
  end loop;

  -- Links: both ends the owner's and live; a removed link stays removed.
  for v_l in select * from jsonb_array_elements(coalesce(p_plan -> 'links', '[]'::jsonb)) loop
    continue when (v_l ->> 'from_item_id') is null or (v_l ->> 'to_item_id') is null
      or (v_l ->> 'from_item_id') = (v_l ->> 'to_item_id');
    continue when not exists (
      select 1 from public.items i
       where i.id = (v_l ->> 'from_item_id')::uuid and i.user_id = p_user_id and i.deleted_at is null
    );
    continue when not exists (
      select 1 from public.items i
       where i.id = (v_l ->> 'to_item_id')::uuid and i.user_id = p_user_id and i.deleted_at is null
    );
    insert into public.item_links (
      id, user_id, from_item_id, to_item_id, kind, reason, confidence, created_by
    ) values (
      coalesce((nullif(v_l ->> 'id', ''))::uuid, gen_random_uuid()), p_user_id,
      (v_l ->> 'from_item_id')::uuid, (v_l ->> 'to_item_id')::uuid,
      coalesce(v_l ->> 'kind', 'related'),
      nullif(v_l ->> 'reason', ''),
      (v_l ->> 'confidence')::real,
      'ai'
    )
    on conflict do nothing;
    get diagnostics v_rows = row_count;
    v_links := v_links + v_rows;
  end loop;

  return jsonb_build_object('folders', v_folders, 'updated', v_updated, 'links', v_links);
end;
$$;

revoke all on function public.apply_item_meta(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_item_meta(uuid, jsonb) to service_role;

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
    update public.captures
      set status = v_cap ->> 'status',
          sorted_at = case when v_cap ->> 'status' in ('sorted', 'needs_review') then now() end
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
