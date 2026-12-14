import { bearer, type Caller } from '../_shared/caller.ts';
import { json } from '../_shared/http.ts';
import type { Pusher } from '../_shared/push.ts';

export interface TickHandlerDeps {
  caller: Caller;
  /** null when the VAPID secrets aren't set. */
  pusher(): Promise<Pusher | null>;
  /** runTick now, sending with this pusher; returns its report (ai_ran: an AI job ran). */
  tick(pusher: Pusher): Promise<object>;
  /** Drains the plan queue (Task 13.3); runs even without push, since defaults are shown in the app. */
  plan?(): Promise<object>;
  /**
   * Re-planning (Task 15.3), after the tick: at most `maxRuns` planner calls,
   * none when the tick already ran an AI job (the one-AI-job-per-tick guard).
   */
  replan?(maxRuns: number): Promise<object>;
  /**
   * Filing older notes (Task 21.8) when there is no push: the same backfill
   * slots the tick runs, so a person without notifications is filed too.
   */
  backfill?(): Promise<{ ai_ran: boolean }>;
}

/**
 * POST /scheduler-tick (service key only; pg_cron calls it every minute).
 * Plans recurring reminders, runs local-time jobs once a day, sends due nudges.
 */
export async function handleTick(req: Request, d: TickHandlerDeps): Promise<Response> {
  if (!(await d.caller.isService(bearer(req)))) {
    return json({ ok: false, error_code: 'unauthorized', message: 'Scheduler only.' }, 401);
  }
  // Defaults first, so a nudge due this minute is already written. A failure must not stop the tick.
  const plan = d.plan ? await d.plan().catch(() => ({ failed: true })) : undefined;
  const replan = (maxRuns: number) =>
    d.replan ? d.replan(maxRuns).catch(() => ({ failed: true })) : Promise.resolve(undefined);
  const pusher = await d.pusher().catch(() => null);
  if (!pusher) {
    const backfill = d.backfill
      ? await d.backfill().catch(() => ({ ai_ran: false, failed: true }))
      : undefined;
    return json(
      {
        ok: false,
        error_code: 'not_configured',
        message: 'Push is not set up.',
        plan,
        backfill,
        // One AI job per tick: re-planning waits when the backfill made a call.
        replan: await replan(backfill?.ai_ran ? 0 : 1),
      },
      200,
    );
  }
  const report = await d.tick(pusher);
  const replanned = await replan((report as { ai_ran?: boolean }).ai_ran ? 0 : 1);
  return json({ ok: true, error_code: null, message: 'ok', ...report, replan: replanned });
}
