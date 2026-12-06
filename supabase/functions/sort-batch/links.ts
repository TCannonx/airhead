import { linkId } from '../_shared/brain/linkId.ts';
import type { PlannedLink } from './plan.ts';

/**
 * Gives every planned link its deterministic id (Task 21.2): linkId(user, from,
 * to, kind), the same id a device makes, so a link proposed again lands on the
 * same row (and one the owner removed stays removed). planSort stays sync and
 * leaves ids ''; run.ts (and the backfill) call this before apply.
 */
export async function withLinkIds<T extends { links: PlannedLink[] }>(
  plan: T,
  userId: string,
): Promise<T> {
  const links = await Promise.all(
    plan.links.map(async (l) => ({
      ...l,
      id: await linkId(userId, l.from_item_id, l.to_item_id, l.kind),
    })),
  );
  return { ...plan, links };
}
