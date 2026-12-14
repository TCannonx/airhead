export type JobStatus = 'running' | 'done' | 'failed';

export interface JobRow {
  job: string;
  local_date: string;
  status: JobStatus;
  attempts: number;
  last_error: string | null;
  finished_at: string | null;
}

export interface SystemStatus {
  jobs: JobRow[];
  /** When any job last started or finished (null: no job has ever run). */
  last_run_at: string | null;
  last_sorted_at: string | null;
  ai_spend_month_eur: number;
}

export type StatusLevel = 'ok' | 'warning' | 'error';

export interface StatusReport {
  level: StatusLevel;
  failing: { job: string; error: string | null }[];
  /** Plain words when background jobs are not running at all; null otherwise. */
  note: string | null;
}

/** Server reads of the status; absent in local mode. */
export interface StatusService {
  fetch(): Promise<SystemStatus>;
}

/** Plain words for every job name the scheduler writes (supabase/functions/scheduler-tick/tick.ts). */
export const JOB_LABELS: Record<string, string> = {
  morning_brief: 'Morning brief',
  weekly_review: 'Weekly review',
  scout: 'Scout',
  day_digest: 'Day summary',
  month_digest: 'Month summary',
  page_summaries: 'Page summaries',
  nudge_stats: 'Nudge learning',
  plan_evening: 'Evening plan',
  plan_morning: 'Morning plan',
  plan_fallback: 'Backup plan',
  evening_review: 'Evening review',
  checklist: 'Checklist reminder',
  slip: 'Slipped tasks reminder',
  leave_runout: 'Leave run-out reminder',
  backfill: 'Filing older notes',
};

/** A job's name without its slot: "backfill:14" is one of 24 hourly backfill slots (Task 21.8). */
const baseJob = (job: string) => job.split(':')[0] ?? job;

export function jobLabel(job: string): string {
  const known = JOB_LABELS[baseJob(job)];
  if (known) return known;
  const words = job.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const MAX_ATTEMPTS = 4;
/** Jobs run every day (the slip and leave checks each morning): a gap longer than this means they stopped. */
export const QUIET_AFTER_MS = 26 * 3_600_000;

/** "3 Dec, 07:30" in the device's time zone. */
export function sinceLabel(iso: string): string {
  return new Date(iso).toLocaleString('en-IE', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Reads the last few days of job rows. A failure counts only while no later day of the
 * same job succeeded. Error: out of attempts, or failing on two different days.
 * Warning: failed within the last day but can still retry, or no job has run for
 * 26 hours (the scheduler stopped, the project paused), or none has ever run.
 */
export function classifyStatus(
  status: Pick<SystemStatus, 'jobs' | 'last_run_at'>,
  today: string,
  now: Date,
): StatusReport {
  const { jobs, last_run_at } = status;
  const yesterday = dayBefore(today);
  // No row has a run time only when no job has ever run for this person.
  const note =
    last_run_at === null
      ? 'Waiting for the first background run'
      : now.getTime() - new Date(last_run_at).getTime() > QUIET_AFTER_MS
        ? `Background jobs haven't run since ${sinceLabel(last_run_at)}`
        : null;
  const byJob = new Map<string, JobRow[]>();
  // Slots of one job ("backfill:14", "backfill:15") count as that job.
  for (const j of jobs) byJob.set(baseJob(j.job), [...(byJob.get(baseJob(j.job)) ?? []), j]);

  const errors: StatusReport['failing'] = [];
  const warnings: StatusReport['failing'] = [];
  for (const [job, rows] of byJob) {
    const lastDone = rows
      .filter((r) => r.status === 'done')
      .reduce<string | null>((m, r) => (m === null || r.local_date > m ? r.local_date : m), null);
    const open = rows
      .filter((r) => r.status === 'failed' && (lastDone === null || r.local_date > lastDone))
      .sort((a, b) => b.local_date.localeCompare(a.local_date));
    if (open.length === 0) continue;
    const [latest] = open;
    if (!latest) continue;
    const entry = { job, error: latest.last_error };
    const dates = new Set(open.map((r) => r.local_date));
    if (open.some((r) => r.attempts >= MAX_ATTEMPTS) || dates.size >= 2) errors.push(entry);
    else if (latest.local_date >= yesterday) warnings.push(entry);
  }
  if (errors.length) return { level: 'error', failing: errors, note };
  if (warnings.length || note) return { level: 'warning', failing: warnings, note };
  return { level: 'ok', failing: [], note: null };
}

/** The status, or null when offline, signed out or the server is unreachable. */
export async function fetchSystemStatus(
  service: StatusService | undefined,
): Promise<SystemStatus | null> {
  if (!service) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  try {
    return await service.fetch();
  } catch {
    return null;
  }
}
