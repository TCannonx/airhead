-- The backfill (Task 21.8): older notes (meta_status NULL, made before the
-- second brain) are filed by the scheduler, one batch an hour per person,
-- through apply_item_meta (fill-only, never over confirmed metadata).

-- Finds the people and the notes still to file without reading every item.
create index if not exists items_meta_backfill_idx on public.items (user_id)
  where meta_status is null and deleted_at is null;

-- People with at least one item to file, with their settings.data (service only).
create or replace function public.backfill_users()
returns table (user_id uuid, settings jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select u.user_id, coalesce(s.data, '{}'::jsonb)
    from (
      select distinct i.user_id
        from public.items i
       where i.meta_status is null and i.deleted_at is null
         and i.type <> 'list_entry' and i.status in ('open', 'done')
    ) u
    left join public.settings s on s.id = u.user_id;
$$;

-- One person's items to file, newest first, each with its note doc and its
-- newest draft, so the text is read as embedding reads it (service only).
create or replace function public.backfill_items(p_user uuid, p_limit integer)
returns table (
  id uuid, type text, title text, body text, data jsonb, capture_id uuid,
  created_at timestamptz, note_doc jsonb, draft jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.type, i.title, i.body, coalesce(i.data, '{}'::jsonb), i.capture_id, i.created_at,
         (select jsonb_build_object('kind', n.kind, 'doc', n.doc)
            from public.note_docs n
           where n.id = i.id and n.user_id = p_user and n.deleted_at is null),
         (select d.content
            from public.drafts d
           where d.item_id = i.id and d.user_id = p_user and d.deleted_at is null
           order by d.version desc
           limit 1)
    from public.items i
   where i.user_id = p_user
     and i.meta_status is null and i.deleted_at is null
     and i.type <> 'list_entry' and i.status in ('open', 'done')
   order by i.created_at desc, i.id
   limit greatest(0, least(coalesce(p_limit, 25), 100));
$$;

-- An ink note with no text yet: 'pending', so the backfill never sends it
-- again (sorting reads its transcription later). Only that person's NULL rows.
create or replace function public.mark_meta_pending(p_user uuid, p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  update public.items set meta_status = 'pending', updated_at = now()
   where user_id = p_user and id = any(coalesce(p_ids, '{}'))
     and meta_status is null and deleted_at is null;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- The dispatcher (pg_cron) also wakes the scheduler while older notes wait,
-- so a person with no push device is filed too.
create or replace function public.dispatch_scheduler_tick()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_url is null or v_key is null then
    return false;
  end if;
  if not exists (select 1 from public.devices
                  where receives_notifications and push_subscription is not null and deleted_at is null)
     and not exists (select 1 from public.plan_queue)
     and not exists (select 1 from public.page_queue)
     -- Older notes to file (Task 21.8), whether or not anyone gets notifications.
     and not exists (select 1 from public.items
                      where meta_status is null and deleted_at is null
                        and type <> 'list_entry' and status in ('open', 'done')) then
    return false;
  end if;
  perform net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/scheduler-tick',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  return true;
end;
$$;

revoke all on function public.backfill_users() from public, anon, authenticated;
revoke all on function public.backfill_items(uuid, integer) from public, anon, authenticated;
revoke all on function public.mark_meta_pending(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.backfill_users() to service_role;
grant execute on function public.backfill_items(uuid, integer) to service_role;
grant execute on function public.mark_meta_pending(uuid, uuid[]) to service_role;
