-- Migration 0063: Stage 1 final-review fixes (ledger, keep-alive, system status).
-- 1. claim_job closes a run that died and will never be reclaimed: a stale running row at its
--    4th attempt (or on an earlier local date, which the scheduler no longer claims) becomes
--    failed with 'timed out', so Settings shows it instead of a row stuck at running.
-- 2. keepalive(): a tiny RPC anon may call. anon cannot read any table, so the Cloudflare
--    keep-alive pings this instead.
-- 3. system_status() also returns last_run_at, so Settings can tell when jobs stopped running.

create or replace function public.claim_job(p_user uuid, p_job text, p_date date)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed boolean;
begin
  -- A run killed with no attempts left (or left over from an earlier day) never finishes:
  -- close it as failed. Same 10-minute stale rule as the reclaim below.
  update public.job_runs
     set status = 'failed',
         finished_at = now(),
         last_error = 'timed out',
         next_attempt_at = null
   where user_id = p_user
     and status = 'running'
     and started_at < now() - interval '10 minutes'
     and ((job = p_job and local_date = p_date and attempts >= 4) or local_date < p_date);

  insert into public.job_runs as j (user_id, job, local_date, status, attempts, started_at)
  values (p_user, p_job, p_date, 'running', 1, now())
  on conflict (user_id, job, local_date) do update
    set status = 'running',
        attempts = j.attempts + 1,
        started_at = now(),
        next_attempt_at = null
    where j.attempts < 4
      and ((j.status = 'failed' and j.next_attempt_at <= now())
        or (j.status = 'running' and j.started_at < now() - interval '10 minutes'))
  returning true into v_claimed;
  return coalesce(v_claimed, false);
end;
$$;

revoke all on function public.claim_job(uuid, text, date) from public, anon, authenticated;
grant execute on function public.claim_job(uuid, text, date) to service_role;

-- The keep-alive target: one cheap query through PostgREST, no table access.
create or replace function public.keepalive()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select 1;
$$;

revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;

create or replace function public.system_status()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'job', j.job,
               'local_date', j.local_date,
               'status', j.status,
               'attempts', j.attempts,
               'last_error', j.last_error,
               'finished_at', j.finished_at)
             order by j.local_date desc, j.job)
      from public.job_runs j
      where j.user_id = (select auth.uid())
        and j.local_date > (select max(m.local_date) from public.job_runs m
                            where m.user_id = (select auth.uid())) - 3
    ), '[]'::jsonb),
    -- When a job last started or finished (ran_at covers rows from before 0060).
    'last_run_at', (
      select max(greatest(r.ran_at, r.started_at, r.finished_at)) from public.job_runs r
      where r.user_id = (select auth.uid())
    ),
    'last_sorted_at', (
      select max(c.sorted_at) from public.captures c where c.user_id = (select auth.uid())
    ),
    'ai_spend_month_eur', coalesce((
      select sum(u.cost_eur) from public.ai_usage u
      where u.user_id = (select auth.uid())
        and u.created_at >= (date_trunc('month', now() at time zone 'Europe/Dublin')
                             at time zone 'Europe/Dublin')
    ), 0)
  );
$$;

revoke all on function public.system_status() from public, anon;
grant execute on function public.system_status() to authenticated;
