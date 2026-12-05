-- Migration 0060: job ledger with retries and backoff (Task 19.2).
-- job_runs becomes a ledger: a job is running, done or failed, with attempts and a retry time.
-- Existing rows and the old insert-if-absent claim keep working (all new columns have defaults).

alter table public.job_runs
  add column if not exists status text not null default 'done',
  add column if not exists attempts int not null default 1,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists last_error text,
  add column if not exists started_at timestamptz,
  add column if not exists finished_at timestamptz;

alter table public.job_runs drop constraint if exists job_runs_status_check;
alter table public.job_runs
  add constraint job_runs_status_check check (status in ('running', 'done', 'failed'));

-- Replaces the 0009 claim (first caller wins, never again): same signature, new parameter names.
drop function if exists public.claim_job(uuid, text, date);

-- Claims a job for a user's local date. True when it inserted the row or re-claimed it:
-- a failed job whose backoff has passed, or a running job that has gone quiet for 10 minutes,
-- and only while fewer than 4 attempts have been made.
create function public.claim_job(p_user uuid, p_job text, p_date date)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed boolean;
begin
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

-- Records the outcome. A failure schedules the next attempt (2, 10, then 30 minutes);
-- after the 4th attempt there is no next one.
create function public.finish_job(p_user uuid, p_job text, p_date date, p_ok boolean,
                                  p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_ok then
    update public.job_runs
       set status = 'done', finished_at = now(), last_error = null, next_attempt_at = null
     where user_id = p_user and job = p_job and local_date = p_date;
  else
    update public.job_runs
       set status = 'failed',
           finished_at = now(),
           last_error = left(p_error, 500),
           next_attempt_at = case when attempts < 4
             then now() + (array['2 minutes', '10 minutes', '30 minutes'])[attempts]::interval
             else null end
     where user_id = p_user and job = p_job and local_date = p_date;
  end if;
end;
$$;

revoke all on function public.claim_job(uuid, text, date) from public, anon, authenticated;
revoke all on function public.finish_job(uuid, text, date, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_job(uuid, text, date) to service_role;
grant execute on function public.finish_job(uuid, text, date, boolean, text) to service_role;
