-- Migration 0061: sorting claims its captures (Task 19.5).
-- Two sort runs (the 5-minute check and Sort now) used to read the same unsorted captures
-- and both send them to the AI. A run now claims the captures it takes; a claim goes stale
-- after 5 minutes so a run that died never strands them.

alter table public.captures add column if not exists sort_claimed_at timestamptz;

-- Claims up to p_limit of the user's oldest unsorted captures and returns them.
-- skip locked: a concurrent claim passes over rows this one is taking.
create function public.claim_captures_for_sort(p_user uuid, p_limit int)
returns setof public.captures
language sql
security definer
set search_path = ''
as $$
  with picked as (
    select c.id
      from public.captures c
     where c.user_id = p_user
       and c.status = 'unsorted'
       and c.deleted_at is null
       and (c.sort_claimed_at is null or c.sort_claimed_at < now() - interval '5 minutes')
     order by c.captured_at
     limit p_limit
       for update skip locked
  )
  update public.captures c
     set sort_claimed_at = now()
    from picked
   where c.id = picked.id
  returning c.*;
$$;

-- Gives claimed captures back (a failed run). Only captures still unsorted matter:
-- a sorted capture never comes back to sorting.
create function public.release_sort_claim(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.captures
     set sort_claimed_at = null
   where id = any (p_ids)
     and status = 'unsorted'
     and sort_claimed_at is not null;
$$;

revoke all on function public.claim_captures_for_sort(uuid, int) from public, anon, authenticated;
revoke all on function public.release_sort_claim(uuid[]) from public, anon, authenticated;
grant execute on function public.claim_captures_for_sort(uuid, int) to service_role;
grant execute on function public.release_sort_claim(uuid[]) to service_role;
