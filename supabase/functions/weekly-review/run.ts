import { type AIClient, retryableFailure, type UsageStore } from '../_shared/ai.ts';
import {
  buildReview,
  type BuiltReview,
  type Candidate,
  type FactIn,
  type PlannerWeek,
  type Proposal,
  redactCandidate,
} from './review.ts';

/** Database access for one weekly review (a fake in tests, Supabase in production). */
export interface ReviewStore {
  digest(userId: string, weekStart: string): Promise<Record<string, unknown>>;
  /** Digests of earlier weeks, newest first. */
  pastDigests(
    userId: string,
    before: string,
    n: number,
  ): Promise<{ week_start: string; digest: string }[]>;
  candidates(userId: string): Promise<Candidate[]>;
  facts(userId: string): Promise<FactIn[]>;
  /** Moves items or captures to the Trash (soft delete, recoverable for 30 days). */
  softDelete(userId: string, kind: 'item' | 'capture', ids: string[]): Promise<void>;
  saveReview(userId: string, weekStart: string, review: BuiltReview): Promise<void>;
  /** The week's planner runs, nudge outcomes, slipped tasks and next week's load (Task 17.3). */
  planner?(userId: string, weekStart: string): Promise<PlannerWeek | null>;
  /** Proposals as ai_actions waiting under "Needs your OK"; nothing is applied (Task 17.3). */
  propose?(userId: string, weekStart: string, proposals: Proposal[]): Promise<void>;
  addNudge(
    userId: string,
    n: { title: string; body: string; url: string; dedupe_key: string },
  ): Promise<void>;
}

/** The Monday of the week before `localDate`'s week (the review looks back). */
export function lastWeekStart(localDate: string): string {
  const d = new Date(`${localDate}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday 0
  d.setUTCDate(d.getUTCDate() - dow);
  // A Sunday review covers the week ending today; any other day, the week before.
  if (dow !== 6) d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
}

/**
 * The weekly review (Task 8.3): one large-tier call over the week's digest,
 * earlier digests and the Tidy-up candidates. Low-risk candidates go to the
 * Trash without asking; everything else waits on the Tidy-up card.
 */
export async function runWeeklyReview(
  userId: string,
  weekStart: string,
  deps: { store: ReviewStore; ai: AIClient; usage: UsageStore },
  opts: { notify: boolean },
): Promise<BuiltReview & { failure: string | null }> {
  const { store } = deps;
  const [week, past, candidates, facts, planner] = await Promise.all([
    store.digest(userId, weekStart),
    store.pastDigests(userId, weekStart, 4),
    // A stale capture's title never carries a secret into the review (Task 21.3).
    store.candidates(userId).then((list) => list.map(redactCandidate)),
    store.facts(userId),
    store.planner ? store.planner(userId, weekStart).catch(() => null) : Promise.resolve(null),
  ]);
  const built = await buildReview(
    userId,
    week,
    past,
    candidates,
    facts,
    { ai: deps.ai, store: deps.usage },
    planner,
  );
  const auto = candidates.filter((c) => c.mode === 'auto');
  for (const kind of ['item', 'capture'] as const) {
    const ids = auto.filter((c) => c.kind === kind).map((c) => c.id);
    if (ids.length) await store.softDelete(userId, kind, ids);
  }
  const review: BuiltReview = {
    ...built,
    content: {
      ...built.content,
      auto_done: auto.map((c) => ({ kind: c.kind, id: c.id, title: c.title, reason: c.reason })),
    },
  };
  await store.saveReview(userId, weekStart, review);
  if (review.content.proposals.length && store.propose)
    await store.propose(userId, weekStart, review.content.proposals);
  if (opts.notify) {
    const n = review.content.tidy.filter((t) => t.proposal !== 'keep').length;
    await store.addNudge(userId, {
      title: 'Your weekly review is ready',
      body: review.content.themes[0]
        ? `${review.content.themes[0]}${n ? ` · ${n} to tidy` : ''}`
        : 'See how the week went.',
      url: '/insights',
      dedupe_key: `weekly_review:${weekStart}`,
    });
  }
  // A fallback review for a retryable AI failure: the scheduler retries it (Stage 1 review, I1).
  return {
    ...review,
    failure: review.status === 'fallback' ? retryableFailure(review.reason) : null,
  };
}
