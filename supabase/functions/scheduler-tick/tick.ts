import rrule from 'npm:rrule@2.8.1';
import { addDays, weekday } from '../_shared/holidays/easter.ts';
import { holidaysBetween } from '../_shared/holidays/ie.ts';
import { balanceFor, leaveYearFor } from '../_shared/leave/engine.ts';
import {
  patternLocation,
  readWork,
  type LeaveBooking,
  type WorkLocation,
} from '../_shared/leave/work.ts';
import type { PushPayload } from '../_shared/push.ts';
import { readPlanSettings } from '../_shared/plan/defaults.ts';
import {
  deliveryFor,
  inQuietHours,
  localMidnightIso,
  localNow,
  readNotif,
  type NotifSettings,
  type NudgeType,
} from './notif.ts';

/**
 * One scheduler tick (Task 4.13), run every minute: plan reminders for
 * recurring events, run each person's local-time jobs once a day (guarded by
 * job_runs), then send due nudges with quiet hours and the daily cap.
 */
export interface Nudge {
  id: string;
  kind: string;
  /** 'push' or 'digest' (Task 15.4); older rows and fakes: push. */
  delivery?: string | null;
  send_at: string;
  title: string;
  body: string | null;
  url: string | null;
}
export interface NewNudge {
  kind: string;
  item_id?: string | null;
  send_at: string;
  title: string;
  body: string;
  url: string;
  dedupe_key: string;
}
export interface TaskRow {
  id: string;
  title: string;
  due_at: string | null;
  top3_date: string | null;
  carry_count: number;
}
export interface RecurringRow {
  id: string;
  title: string;
  start_at: string;
  rrule: string;
  data: Record<string, unknown>;
}
export interface LeaveRow extends LeaveBooking {
  deleted_at?: string | null;
}
export interface WorkDayRow {
  date: string;
  location: WorkLocation;
}

export interface TickStore {
  /** People with a device that receives notifications, with their settings.data. */
  users(): Promise<{ user_id: string; settings: Record<string, unknown> }[]>;
  due(userId: string, now: string): Promise<Nudge[]>;
  /** Single notifications (not bundled) sent since an instant. */
  sentSince(userId: string, since: string): Promise<number>;
  lastSummaryAt(userId: string): Promise<string | null>;
  /** Inserts a pending nudge unless one with the same key exists. */
  addNudge(userId: string, n: NewNudge): Promise<void>;
  /** Records a summary notification that was sent. */
  logSent(userId: string, n: NewNudge): Promise<void>;
  setStatus(
    ids: string[],
    status: 'sent' | 'cancelled' | 'bundled' | 'failed',
    at: string,
  ): Promise<void>;
  /** Claims a job for a local day: true for a new run or a failed one whose backoff has passed. */
  claimJob(userId: string, job: string, localDate: string): Promise<boolean>;
  /** Records a claimed job's outcome so a failure is retried (Task 19.3). */
  finishJob(
    userId: string,
    job: string,
    localDate: string,
    ok: boolean,
    error?: string,
  ): Promise<void>;
  openTasks(userId: string): Promise<TaskRow[]>;
  recurringEvents(userId: string): Promise<RecurringRow[]>;
  leave(userId: string): Promise<LeaveRow[]>;
  workDays(userId: string): Promise<WorkDayRow[]>;
  /** People with older notes still to file, with their settings.data (Task 21.8). */
  backfillUsers?(): Promise<{ user_id: string; settings: Record<string, unknown> }[]>;
  /** Pending nudges due by `now` that go in a digest, not alone (Task 15.4). */
  dueDigest?(userId: string, now: string): Promise<Nudge[]>;
  /** Sent plan nudges untouched for 12 hours become 'ignored' (Task 13.8). */
  markIgnored?(): Promise<number>;
}

/** Planner nudges open their item with the snooze sheet (Task 13.8). */
export const SNOOZABLE = new Set(['prepare', 'leave', 'do', 'follow_up', 'reading']);

/** The URL a tapped notification opens: a planner nudge carries its id for the snooze sheet. */
export function tapUrl(n: Pick<Nudge, 'id' | 'kind' | 'url'>): string | undefined {
  if (!n.url) return undefined;
  if (!SNOOZABLE.has(n.kind)) return n.url;
  return `${n.url}${n.url.includes('?') ? '&' : '?'}nudge=${n.id}`;
}

/** Sends to the person's notification device(s): 'sent', or 'none' when nothing received it. */
export type Sender = (userId: string, p: PushPayload) => Promise<'sent' | 'none'>;

export interface TickReport {
  sent: number;
  deferred: number;
  bundled: number;
  cancelled: number;
  jobs: string[];
  /** An AI job ran this tick, so re-planning waits for the next one (Stage 1 review, I5). */
  ai_ran: boolean;
}

// rrule ships CommonJS; Deno exposes it as the default export.
const { RRule } = rrule;

const STALE_MS: Record<string, number> = {
  event_reminder: 2 * 3_600_000,
  // A "time to leave" or "do it now" is useless once well past (Task 13.3).
  leave: 30 * 60_000,
  do: 2 * 3_600_000,
};
/** Kinds for something the owner put in the diary: allowed in quiet hours like event reminders. */
const QUIET_OK = new Set(['event_reminder', 'leave', 'do']);
const DEFAULT_STALE = 12 * 3_600_000;
const SUMMARY_GAP_MS = 60 * 60_000;
const LOOKAHEAD_MS = 26 * 3_600_000;

export function locationFor(
  date: string,
  work: ReturnType<typeof readWork>,
  leave: LeaveRow[],
  days: WorkDayRow[],
): WorkLocation {
  if (
    leave.some(
      (b) =>
        !b.deleted_at && b.start_date <= date && b.end_date >= date && !b.start_half && !b.end_half,
    )
  )
    return 'off';
  const d = days.find((x) => x.date === date);
  if (d) return d.location;
  if (
    holidaysBetween(date, date, work.manual_holidays).some((h) => h.kind !== 'common') ||
    work.closure_days.includes(date)
  )
    return 'off';
  return patternLocation(work, weekday(date));
}

const LABELS: Record<WorkLocation, string> = {
  wfh: 'WFH',
  office: 'Office',
  client: 'Client site',
  travel: 'Travel',
  off: 'Off',
};

/** Next occurrences of a recurring event in (from, to], in the person's time zone. */
export function occurrencesBetween(e: RecurringRow, from: Date, to: Date, tz: string): Date[] {
  const s = localNow(new Date(e.start_at), tz);
  const [h, m] = s.hhmm.split(':').map(Number) as [number, number];
  const [y, mo, d] = s.date.split('-').map(Number) as [number, number, number];
  let options;
  try {
    options = RRule.parseString(e.rrule.replace(/^RRULE:/, ''));
  } catch {
    return [];
  }
  const rule = new RRule({ ...options, dtstart: new Date(Date.UTC(y, mo - 1, d, h, m)) });
  // Occurrences deleted or changed one at a time (Task 11.5): no reminder from the series.
  const raw = e.data.exdates;
  const skip = new Set(
    (Array.isArray(raw) ? raw : []).map((x) => (typeof x === 'string' ? Date.parse(x) : NaN)),
  );
  // Floating local times: find candidates around the window, then convert each to an instant.
  const pad = 36 * 3_600_000;
  return rule
    .between(new Date(from.getTime() - pad), new Date(to.getTime() + pad), true)
    .map((o) => {
      const date = o.toISOString().slice(0, 10);
      const wall = o.toISOString().slice(11, 16);
      const midnight = Date.parse(localMidnightIso(date, tz));
      const guess = new Date(
        midnight + (Number(wall.slice(0, 2)) * 60 + Number(wall.slice(3, 5))) * 60_000,
      );
      const got = localNow(guess, tz).hhmm;
      const diff =
        Number(wall.slice(0, 2)) * 60 +
        Number(wall.slice(3, 5)) -
        (Number(got.slice(0, 2)) * 60 + Number(got.slice(3, 5)));
      return new Date(guess.getTime() + diff * 60_000);
    })
    .filter((t) => t > from && t <= to && !skip.has(t.getTime()));
}

/**
 * What a job may resolve with. `failure` is set when the job degraded for a
 * reason worth retrying (an AI timeout, overload, rate limit, network or 5xx
 * error, or an unreadable answer after the re-ask): the job is then recorded as
 * failed and the ledger retries it. Deliberate skips (the monthly cap, a
 * refusal, nothing to do) leave it unset and the job is done (Stage 1 review, I1).
 */
export interface JobOutcome {
  failure?: string | null;
}
/** A job may resolve with anything; only a JobOutcome's `failure` is read. */
type JobResult = Promise<unknown>;

/** Extra once-a-day jobs that live in other functions (the morning brief, Task 5.6). */
export interface TickExtras {
  brief?: (userId: string, localDate: string, now: Date) => JobResult;
  /** The weekly review (Task 8.3), on the chosen day and time. */
  review?: (userId: string, localDate: string, now: Date) => JobResult;
  /** Scout (Task 8.11), after the weekly review, unless switched off: its own AI job. */
  scout?: (userId: string, localDate: string) => JobResult;
  /** The evening planner (Task 13.7), at settings.data.plan.evening_time. */
  plan?: (userId: string, localDate: string, now: Date) => JobResult;
  /** 90 minutes later: a 'defaults' plan_runs row when no planner run succeeded that day. */
  planFallback?: (userId: string, localDate: string) => JobResult;
  /** The morning refresh (Task 15.1), 20 minutes before the brief time. */
  planMorning?: (userId: string, localDate: string, now: Date) => JobResult;
  /** Day summaries (Task 14.1): yesterday's and stale ones, at 03:10 local. */
  dayDigest?: (userId: string, localDate: string) => JobResult;
  /** Month summaries (Task 14.2): last month once ended, and stale ones, at 03:20 local. */
  monthDigest?: (userId: string, localDate: string) => JobResult;
  /** Outcome statistics and timing preferences (Tasks 17.1, 17.2), at 03:40 local. */
  nudgeStats?: (userId: string, localDate: string) => JobResult;
  /** Page summaries (Task 14.5), at 03:30 local. */
  pageSummaries?: (userId: string) => JobResult;
  /** Filing older notes (Task 21.8): one batch per local hour, as backfill:HH. */
  backfill?: (userId: string) => JobResult;
}

/** When the nightly page summaries are refreshed (local time). */
export const PAGE_SUMMARY_TIME = '03:30';
/** When the nightly outcome statistics and timing preferences run (local time). */
export const LEARNING_TIME = '03:40';

/** When the nightly month summaries are checked (local time). */
export const MONTH_DIGEST_TIME = '03:20';

/** When the nightly day summaries are built (local time). */
export const DAY_DIGEST_TIME = '03:10';

/** HH:MM plus minutes, kept within the day (23:59 at most). */
export function addMinutesHHMM(hhmm: string, minutes: number): string {
  const total = Math.max(
    0,
    Math.min(Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + minutes, 1439),
  );
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** How long after the evening time Insights is told the defaults carried the day. */
export const PLAN_FALLBACK_MINUTES = 90;
/** The morning refresh runs this many minutes before the brief. */
export const MORNING_REFRESH_LEAD = 20;

/** 0 = Monday … 6 = Sunday, for a local YYYY-MM-DD. */
export const weekdayOf = (localDate: string) =>
  (new Date(`${localDate}T12:00:00Z`).getUTCDay() + 6) % 7;

/**
 * Jobs that call the AI; at most one runs per tick (and re-planning waits when
 * one did), so a tick makes one AI job's calls at most. A job may make several
 * calls (day summaries, page summaries, timing preferences): see DECISIONS.
 */
export const AI_JOBS = [
  'morning_brief',
  'weekly_review',
  'scout',
  'day_digest',
  'month_digest',
  'page_summaries',
  'nudge_stats',
  'plan_evening',
  'plan_morning',
  'backfill',
] as const;

/** Whether a job calls the AI: a slot such as "backfill:14" counts as its job. */
const isAiJob = (name: string) => (AI_JOBS as readonly string[]).includes(name.split(':')[0]!);

/** A Lab (Task 20.1) is on only when settings.data.labs[key] is exactly true. */
const labOn = (settings: Record<string, unknown>, key: string): boolean =>
  (settings.labs as Record<string, unknown> | undefined)?.[key] === true;

export async function runTick(
  now: Date,
  store: TickStore,
  send: Sender,
  extras: TickExtras = {},
): Promise<TickReport> {
  const report: TickReport = {
    sent: 0,
    deferred: 0,
    bundled: 0,
    cancelled: 0,
    jobs: [],
    ai_ran: false,
  };
  const nowIso = now.toISOString();
  await store.markIgnored?.().catch(() => 0);

  for (const u of await store.users()) {
    const tz = typeof u.settings.time_zone === 'string' ? u.settings.time_zone : 'Europe/Dublin';
    const notif = readNotif(u.settings);
    const local = localNow(now, tz);
    const isAi = isAiJob;
    const job = async (name: string, at: string) => {
      // One AI job per tick, across all users.
      if (local.hhmm < at || (isAi(name) && report.ai_ran)) return false;
      // A failed ledger call means not claimed; it must never stop the tick.
      const claimed = await store.claimJob(u.user_id, name, local.date).catch(() => false);
      if (claimed && isAi(name)) report.ai_ran = true;
      return claimed;
    };
    // Ledger writes never throw: a lost write only means the job may be retried later.
    const done = (name: string) =>
      store.finishJob(u.user_id, name, local.date, true).catch(() => undefined);
    const fail = (name: string, error: string) =>
      store.finishJob(u.user_id, name, local.date, false, error).catch(() => undefined);
    // Runs a claimed job and records the outcome; a failure (thrown, or a degraded
    // result carrying a retryable `failure`) is retried by a later tick.
    const runJob = async (name: string, fn: () => Promise<unknown> | undefined) => {
      let out: unknown;
      try {
        out = await fn();
      } catch (e) {
        await fail(name, e instanceof Error ? e.message : String(e));
        return;
      }
      const failure = (out as JobOutcome | null | undefined)?.failure;
      if (typeof failure === 'string' && failure) await fail(name, failure);
      else await done(name);
    };

    // 1. Recurring events: reminders for occurrences in the next day or so.
    for (const e of await store.recurringEvents(u.user_id)) {
      const raw = e.data.reminder_minutes;
      if (raw === 'none') continue;
      const minutes =
        typeof raw === 'string' && /^\d{1,4}$/.test(raw)
          ? Number(raw)
          : notif.event_reminder_minutes;
      for (const occ of occurrencesBetween(e, now, new Date(now.getTime() + LOOKAHEAD_MS), tz)) {
        const at = new Date(occ.getTime() - minutes * 60_000);
        if (at <= now) continue;
        await store.addNudge(u.user_id, {
          kind: 'event_reminder',
          item_id: e.id,
          send_at: at.toISOString(),
          title: e.title,
          body: `${minutes === 0 ? 'Now' : `In ${minutes} min`} · ${localNow(occ, tz).hhmm}`,
          url: '/calendar',
          dedupe_key: `event:${e.id}@${occ.toISOString()}`,
        });
      }
    }

    // 2. Local-time jobs, once per local day each.
    if (
      extras.brief &&
      notif.types.morning_brief &&
      (await job('morning_brief', notif.brief_time))
    ) {
      report.jobs.push('morning_brief');
      // A failed brief must not stop the rest of the tick (it falls back inside anyway).
      await runJob('morning_brief', () => extras.brief?.(u.user_id, local.date, now));
      await digestRoundUp(store, u.user_id, notif, nowIso, `digest:${local.date}:am`, '/today');
    }
    if (
      extras.review &&
      labOn(u.settings, 'weekly_review') &&
      notif.types.weekly_review &&
      weekdayOf(local.date) === notif.review_day &&
      (await job('weekly_review', notif.review_time))
    ) {
      report.jobs.push('weekly_review');
      await runJob('weekly_review', () => extras.review?.(u.user_id, local.date, now));
    }
    if (
      extras.scout &&
      labOn(u.settings, 'scout') &&
      notif.types.weekly_review &&
      weekdayOf(local.date) === notif.review_day &&
      (u.settings.scout as { enabled?: unknown } | undefined)?.enabled !== false &&
      (await job('scout', notif.review_time))
    ) {
      report.jobs.push('scout');
      await runJob('scout', () => extras.scout?.(u.user_id, local.date));
    }
    if (extras.dayDigest && (await job('day_digest', DAY_DIGEST_TIME))) {
      report.jobs.push('day_digest');
      await runJob('day_digest', () => extras.dayDigest?.(u.user_id, local.date));
    }
    if (extras.monthDigest && (await job('month_digest', MONTH_DIGEST_TIME))) {
      report.jobs.push('month_digest');
      await runJob('month_digest', () => extras.monthDigest?.(u.user_id, local.date));
    }
    if (extras.pageSummaries && (await job('page_summaries', PAGE_SUMMARY_TIME))) {
      report.jobs.push('page_summaries');
      await runJob('page_summaries', () => extras.pageSummaries?.(u.user_id));
    }
    if (extras.nudgeStats && (await job('nudge_stats', LEARNING_TIME))) {
      report.jobs.push('nudge_stats');
      await runJob('nudge_stats', () => extras.nudgeStats?.(u.user_id, local.date));
    }
    const plan = readPlanSettings(u.settings);
    if (extras.plan && plan.enabled && (await job('plan_evening', plan.evening_time))) {
      report.jobs.push('plan_evening');
      // A failed plan leaves the defaults standing; it must not stop the tick.
      await runJob('plan_evening', () => extras.plan?.(u.user_id, local.date, now));
    }
    if (
      extras.planMorning &&
      plan.enabled &&
      (await job('plan_morning', addMinutesHHMM(notif.brief_time, -MORNING_REFRESH_LEAD)))
    ) {
      report.jobs.push('plan_morning');
      await runJob('plan_morning', () => extras.planMorning?.(u.user_id, local.date, now));
    }
    if (
      extras.planFallback &&
      (await job('plan_fallback', addMinutesHHMM(plan.evening_time, PLAN_FALLBACK_MINUTES)))
    ) {
      report.jobs.push('plan_fallback');
      await runJob('plan_fallback', () => extras.planFallback?.(u.user_id, local.date));
    }
    if (notif.types.evening_review && (await job('evening_review', notif.evening_review_time))) {
      report.jobs.push('evening_review');
      const tasks = (await store.openTasks(u.user_id)).filter(
        (t) =>
          t.top3_date === local.date ||
          (t.due_at !== null && localNow(new Date(t.due_at), tz).date <= local.date),
      );
      if (tasks.length) {
        await store.addNudge(u.user_id, {
          kind: 'evening_review',
          send_at: nowIso,
          title: 'Evening review',
          body: `${tasks.length} open task${tasks.length === 1 ? '' : 's'} today: done, carry over or drop?`,
          // Today's Tasks carry the open and overdue tasks. /review is behind the weekly_review
          // Lab (off by default), and this nudge is core (Stage 2 final review, I1).
          url: '/today',
          dedupe_key: `evening_review:${local.date}`,
        });
      }
      await digestRoundUp(store, u.user_id, notif, nowIso, `digest:${local.date}:pm`, '/today');
      await done('evening_review');
    }

    if (notif.types.checklist && (await job('checklist', notif.checklist_time))) {
      report.jobs.push('checklist');
      const work = readWork(u.settings);
      const tomorrow = addDays(local.date, 1);
      const loc = locationFor(
        tomorrow,
        work,
        await store.leave(u.user_id),
        await store.workDays(u.user_id),
      );
      const items = (work.checklists[loc] ?? []).map((x) => x.trim()).filter(Boolean);
      if (loc !== 'off' && items.length) {
        await store.addNudge(u.user_id, {
          kind: 'checklist',
          send_at: nowIso,
          title: `Tomorrow: ${LABELS[loc]}`,
          body: `Bring: ${items.join(', ')}`,
          url: '/today',
          dedupe_key: `checklist:${tomorrow}`,
        });
      }
      await done('checklist');
    }

    if (notif.types.slip && (await job('slip', notif.morning_time))) {
      report.jobs.push('slip');
      const slipping = (await store.openTasks(u.user_id)).filter((t) => t.carry_count >= 3);
      const [first] = slipping;
      if (first) {
        await store.addNudge(u.user_id, {
          kind: 'slip',
          item_id: slipping.length === 1 ? first.id : null,
          send_at: nowIso,
          title:
            slipping.length === 1
              ? `Slipping: ${first.title}`
              : `${slipping.length} tasks keep slipping`,
          body:
            slipping.length === 1
              ? `Carried over ${first.carry_count} times. Do it, reschedule or drop it?`
              : slipping
                  .slice(0, 4)
                  .map((t) => t.title)
                  .join(', '),
          url: slipping.length === 1 ? `/library/item/${first.id}` : '/today',
          dedupe_key: `slip:${local.date}`,
        });
      }
      await done('slip');
    }

    if (notif.types.leave_runout && (await job('leave_runout', notif.morning_time))) {
      report.jobs.push('leave_runout');
      const work = readWork(u.settings);
      const year = leaveYearFor(local.date, work);
      const daysLeft = Math.round((Date.parse(year.end) - Date.parse(local.date)) / 86_400_000);
      const milestone = daysLeft <= 14 ? 14 : daysLeft <= 42 ? 42 : daysLeft <= 90 ? 90 : null;
      if (milestone !== null && daysLeft >= 0) {
        const b = balanceFor(year, await store.leave(u.user_id), work, local.date);
        if (b.remaining > work.carry_over_max) {
          const end = new Date(`${year.end}T12:00:00Z`).toLocaleDateString('en-IE', {
            day: 'numeric',
            month: 'long',
            timeZone: 'UTC',
          });
          await store.addNudge(u.user_id, {
            kind: 'leave_runout',
            send_at: nowIso,
            title: `${b.remaining} days of leave left`,
            body: `${Math.min(b.remaining, work.carry_over_max)} carry over, ${b.lose_at_year_end} lost on ${end} unless booked.`,
            url: '/work',
            dedupe_key: `leave_runout:${year.end}:${milestone}`,
          });
        }
      }
      await done('leave_runout');
    }

    // 3. Send what's due.
    const due = (await store.due(u.user_id, nowIso)).sort((a, b) =>
      a.send_at.localeCompare(b.send_at),
    );
    const cancel: string[] = [];
    const ready: Nudge[] = [];
    for (const n of due) {
      // Digest nudges wait for the next round-up; "off" ones never go (Task 15.4).
      const how = deliveryFor(n.kind, n.delivery, notif);
      if (how === 'digest') continue;
      if (how === 'off') {
        cancel.push(n.id);
        continue;
      }
      const age = now.getTime() - Date.parse(n.send_at);
      const known = n.kind in notif.types;
      if (
        (known && !notif.types[n.kind as NudgeType]) ||
        age > (STALE_MS[n.kind] ?? DEFAULT_STALE)
      ) {
        cancel.push(n.id);
      } else if (
        inQuietHours(local.hhmm, notif) &&
        !(QUIET_OK.has(n.kind) && notif.quiet_allows_events)
      ) {
        report.deferred++;
      } else ready.push(n);
    }
    if (cancel.length) {
      await store.setStatus(cancel, 'cancelled', nowIso);
      report.cancelled += cancel.length;
    }

    const left = Math.max(
      0,
      notif.daily_cap - (await store.sentSince(u.user_id, localMidnightIso(local.date, tz))),
    );
    const now1 = ready.slice(0, left);
    const over = ready.slice(left);
    for (const n of now1) {
      const r = await send(u.user_id, {
        title: n.title,
        body: n.body ?? undefined,
        url: tapUrl(n),
        tag: n.id,
      });
      await store.setStatus([n.id], r === 'sent' ? 'sent' : 'failed', nowIso);
      if (r === 'sent') report.sent++;
    }
    if (over.length) {
      const last = await store.lastSummaryAt(u.user_id);
      if (last && now.getTime() - Date.parse(last) < SUMMARY_GAP_MS) {
        report.deferred += over.length; // wait for the next summary slot
      } else {
        const payload: PushPayload = {
          title: `${over.length} more reminder${over.length === 1 ? '' : 's'}`,
          body: over
            .map((n) => n.title)
            .slice(0, 6)
            .join(' · '),
          url: '/today',
          tag: 'summary',
        };
        const r = await send(u.user_id, payload);
        if (r === 'sent') {
          await store.setStatus(
            over.map((n) => n.id),
            'bundled',
            nowIso,
          );
          await store.logSent(u.user_id, {
            kind: 'summary',
            send_at: nowIso,
            title: payload.title,
            body: payload.body ?? '',
            url: '/today',
            dedupe_key: `summary:${nowIso}`,
          });
          report.bundled += over.length;
        }
      }
    }
  }

  // Filing older notes (Task 21.8): after everyone's own jobs, and only while
  // no other AI job ran this tick.
  if (extras.backfill) await runBackfillSlots(now, store, extras.backfill, report);
  return report;
}

/**
 * Filing older notes (Task 21.8): one batch per person per local hour
 * (job backfill:HH), and none once an AI job ran this tick. Runs from the
 * tick and, without push, from the handler, so everyone is filed.
 */
export async function runBackfillSlots(
  now: Date,
  store: Pick<TickStore, 'backfillUsers' | 'claimJob' | 'finishJob'>,
  backfill: (userId: string) => JobResult,
  report: { ai_ran: boolean; jobs: string[] } = { ai_ran: false, jobs: [] },
): Promise<{ ai_ran: boolean; jobs: string[] }> {
  if (!store.backfillUsers) return report;
  const users = await store.backfillUsers().catch(() => []);
  for (const u of users) {
    if (report.ai_ran) break;
    const tz = typeof u.settings.time_zone === 'string' ? u.settings.time_zone : 'Europe/Dublin';
    const local = localNow(now, tz);
    const name = `backfill:${local.hhmm.slice(0, 2)}`;
    const claimed = await store.claimJob(u.user_id, name, local.date).catch(() => false);
    if (!claimed) continue;
    report.ai_ran = true;
    report.jobs.push('backfill');
    let failure: string | null = null;
    try {
      const out = (await backfill(u.user_id)) as JobOutcome | null | undefined;
      failure = typeof out?.failure === 'string' && out.failure ? out.failure : null;
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
    await store
      .finishJob(u.user_id, name, local.date, failure === null, failure ?? undefined)
      .catch(() => undefined);
  }
  return report;
}

/**
 * The digest round-up (Task 15.4): planner nudges due by now that go in a
 * digest (by the plan or the owner's setting) are listed in one notification
 * with the morning brief or the evening review, whichever comes first, and
 * marked sent.
 */
export async function digestRoundUp(
  store: TickStore,
  userId: string,
  notif: NotifSettings,
  nowIso: string,
  key: string,
  url: string,
): Promise<number> {
  if (!store.dueDigest) return 0;
  const waiting = (await store.dueDigest(userId, nowIso)).filter(
    (n) => deliveryFor(n.kind, n.delivery, notif) === 'digest',
  );
  if (!waiting.length) return 0;
  await store.addNudge(userId, {
    kind: 'summary',
    send_at: nowIso,
    title: 'From your plan',
    body: waiting
      .map((n) => n.title)
      .slice(0, 6)
      .join(' · '),
    url,
    dedupe_key: key,
  });
  await store.setStatus(
    waiting.map((n) => n.id),
    'sent',
    nowIso,
  );
  return waiting.length;
}
