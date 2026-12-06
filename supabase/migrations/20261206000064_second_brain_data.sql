-- 0064 Second-brain data (Task 21.1).
--
-- folders: the owner's folder tree (at most 3 deep) and smart folders
--   (kind = 'smart', rule jsonb: {"type": "<item type>"} or {"pages": "person"}).
--   Synced; the owner creates, renames, moves and deletes (soft) folders.
-- items: folder_id, occurred_at ("when"), about (one line) and meta_status
--   (NULL = never processed, every row from before this migration; new rows
--   'pending'; sorting writes 'proposed'; any owner edit writes 'confirmed').
--   The type check gains 'fact' (quick facts).
-- item_links: links between items, written by the server (AI) and by the owner
--   (created_by = 'user'). The owner may soft-delete any link.
-- No foreign keys from folders.parent_id, items.folder_id or item_links.*_item_id:
-- devices push tables in any order (as items.list_id, page_items.item_id).
--
-- A device push is never rejected (a refused upsert blocks sync for good):
-- every rule on a device-writable column repairs the row instead of raising.

-- folders ----------------------------------------------------------------------
create table public.folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  parent_id uuid,
  icon text,
  color text,
  sort_order integer not null default 0,
  kind text not null default 'user' check (kind in ('user', 'smart')),
  rule jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create trigger set_server_updated_at before insert or update on public.folders
  for each row execute function public.set_server_updated_at();
create index folders_sync_idx on public.folders (user_id, server_updated_at);
alter table public.folders enable row level security;
create policy "own rows: select" on public.folders for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own rows: insert" on public.folders for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own rows: update" on public.folders for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.folders from anon;
revoke delete on public.folders from authenticated;
grant select, insert, update on public.folders to authenticated;
alter publication supabase_realtime add table public.folders;

-- Depth over 3 or a cycle flattens the folder to the top level (never an error:
-- two devices may each make a legal move that together are not). Only live
-- folders count. A device may not change a folder's kind or rule.
create or replace function public.folders_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent uuid := new.parent_id;
  v_next uuid;
  v_depth integer := 1;
  v_height integer := 0;
  v_flatten boolean := false;
begin
  -- current_user: the session role (this trigger is not security definer).
  if tg_op = 'UPDATE' and (current_user = 'authenticated' or coalesce((select auth.role()), '') = 'authenticated') then
    new.kind := old.kind;
    new.rule := old.rule;
  end if;

  if new.parent_id is not null then
    -- Up: every ancestor adds a level; meeting the folder itself is a cycle.
    while v_parent is not null loop
      if v_parent = new.id or v_depth >= 3 then
        v_flatten := true;
        exit;
      end if;
      v_depth := v_depth + 1;
      select f.parent_id into v_next from public.folders f
       where f.id = v_parent and f.user_id = new.user_id and f.deleted_at is null;
      if not found then
        v_next := null;
      end if;
      v_parent := v_next;
    end loop;

    -- Down: the levels of live subfolders below this one.
    if not v_flatten then
      with recursive sub (id, lvl) as (
        select f.id, 1 from public.folders f
         where f.parent_id = new.id and f.id <> new.id
           and f.user_id = new.user_id and f.deleted_at is null
        union all
        select f.id, s.lvl + 1 from public.folders f join sub s on f.parent_id = s.id
         where f.user_id = new.user_id and f.deleted_at is null and s.lvl < 5
      )
      select coalesce(max(lvl), 0) into v_height from sub;
      v_flatten := v_depth + v_height > 3;
    end if;

    if v_flatten then
      new.parent_id := null;
    end if;
  end if;
  return new;
end;
$$;
create trigger folders_guard before insert or update on public.folders
  for each row execute function public.folders_guard();

-- items --------------------------------------------------------------------------
alter table public.items add column folder_id uuid;
alter table public.items add column occurred_at timestamptz;
alter table public.items add column about text;
-- No default while adding, so every existing row stays NULL ("never processed").
alter table public.items add column meta_status text
  check (meta_status in ('pending', 'proposed', 'confirmed'));
alter table public.items alter column meta_status set default 'pending';
create index items_folder_idx on public.items (user_id, folder_id);

-- Only widens the check (quick facts).
alter table public.items drop constraint items_type_check;
alter table public.items add constraint items_type_check
  check (type in ('task', 'event', 'reading', 'idea', 'meeting', 'note', 'list_entry', 'fact'));

-- A device that has not yet pulled the owner's confirmed metadata (or never
-- had the columns) must not put stale values back. A device write that is not
-- itself 'confirmed' keeps the server's metadata when the row is confirmed, or
-- when it would set meta_status back to NULL. Repairs, never raises.
create or replace function public.items_meta_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (current_user = 'authenticated' or coalesce((select auth.role()), '') = 'authenticated')
     and new.meta_status is distinct from 'confirmed'
     and (old.meta_status = 'confirmed' or (new.meta_status is null and old.meta_status is not null)) then
    new.meta_status := old.meta_status;
    new.folder_id := old.folder_id;
    new.about := old.about;
    new.occurred_at := old.occurred_at;
  end if;
  return new;
end;
$$;
create trigger items_meta_guard before update on public.items
  for each row execute function public.items_meta_guard();

-- item_links --------------------------------------------------------------------
create table public.item_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  from_item_id uuid not null,
  to_item_id uuid not null,
  kind text not null default 'related' check (kind in ('related', 'derived_from', 'source', 'answers')),
  reason text,
  confidence real,
  created_by text not null default 'user' check (created_by in ('ai', 'user')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- A removed AI link stays removed: the server inserts with "do nothing".
  constraint item_links_one unique (user_id, from_item_id, to_item_id, kind)
);
create trigger set_server_updated_at before insert or update on public.item_links
  for each row execute function public.set_server_updated_at();
create index item_links_sync_idx on public.item_links (user_id, server_updated_at);
create index item_links_from_idx on public.item_links (from_item_id);
create index item_links_to_idx on public.item_links (to_item_id);
alter table public.item_links enable row level security;
create policy "own rows: select" on public.item_links for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own rows: insert" on public.item_links for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own rows: update" on public.item_links for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.item_links from anon;
revoke delete on public.item_links from authenticated;
grant select, insert, update on public.item_links to authenticated;
alter publication supabase_realtime add table public.item_links;

-- Device writes are repaired, never refused:
--   insert: always created_by 'user'; a link from an item to itself is stored
--     removed; a row whose (from, to, kind) already exists under another id
--     takes that id, so the upsert updates the existing row instead of
--     breaking the unique key (link ids are deterministic, so this is rare).
--   update: only deleted_at changes (and reason on the owner's own links);
--     a removed AI link stays created_by 'ai'.
create or replace function public.item_links_owner_edits()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- current_user: the session role (this trigger is not security definer).
  if not (current_user = 'authenticated' or coalesce((select auth.role()), '') = 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := 'user';
    if new.from_item_id = new.to_item_id then
      new.deleted_at := coalesce(new.deleted_at, now());
    end if;
    select l.id into v_id from public.item_links l
     where l.user_id = new.user_id and l.from_item_id = new.from_item_id
       and l.to_item_id = new.to_item_id and l.kind = new.kind and l.id <> new.id;
    if found then
      new.id := v_id;
    end if;
  else
    new.from_item_id := old.from_item_id;
    new.to_item_id := old.to_item_id;
    new.kind := old.kind;
    new.confidence := old.confidence;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if old.created_by <> 'user' then
      new.reason := old.reason;
    end if;
  end if;
  return new;
end;
$$;
create trigger item_links_owner_edits before insert or update on public.item_links
  for each row execute function public.item_links_owner_edits();

-- Seeded folders ------------------------------------------------------------------
-- Ids are derived from the user id (seedFolderId in src/lib/db/folders.ts), so the
-- server and every device write the same six rows; a seed the owner deleted
-- stays deleted (do nothing).
create or replace function public.seed_folders(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.folders (id, user_id, name, kind, rule, sort_order)
  select ('f01d00' || lpad(to_hex(s.n), 2, '0') || '-' || substr(p_user::text, 10))::uuid,
         p_user, s.name, s.kind, s.rule, s.n
    from (values
      (1, 'Work', 'user', null::jsonb),
      (2, 'Home', 'user', null::jsonb),
      (3, 'People', 'smart', '{"pages": "person"}'::jsonb),
      (4, 'Ideas', 'smart', '{"type": "idea"}'::jsonb),
      (5, 'Reading list', 'smart', '{"type": "reading"}'::jsonb),
      (6, 'Meetings', 'smart', '{"type": "meeting"}'::jsonb)
    ) as s (n, name, kind, rule)
  on conflict (id) do nothing;
$$;
revoke all on function public.seed_folders(uuid) from public, anon, authenticated;

-- Every existing user (new users are seeded by their first device after its first pull).
do $$
declare
  v_user uuid;
begin
  for v_user in select distinct s.user_id from public.settings s loop
    perform public.seed_folders(v_user);
  end loop;
end;
$$;
