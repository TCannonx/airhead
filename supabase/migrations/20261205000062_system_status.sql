-- Migration 0062: system status for Settings (Task 19.6).
-- One call tells the owner whether background jobs, sorting and AI are working.
-- security invoker: the caller's RLS applies (job_runs, captures and ai_usage each already
-- have an own-rows select policy), so it only ever sees the caller's own rows.

create function public.system_status()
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
