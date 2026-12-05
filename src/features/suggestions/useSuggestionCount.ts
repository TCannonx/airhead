import { useLiveQuery } from 'dexie-react-hooks';
import { useDb } from '../../lib/db/context';
import { INBOX_WAITING } from '../../lib/db/sorting';

/**
 * What the Today tab badge counts: captures waiting to be sorted, unsure items
 * and suggested events waiting for a tap, open follow-up questions and memory
 * facts waiting for approval. 0 while loading. Task 20.4 swaps the body for
 * `buildSuggestions(...).length`.
 */
export function useSuggestionCount(): number {
  const db = useDb();
  return (
    useLiveQuery(async () => {
      const [captures, suggested, followUps, facts] = await Promise.all([
        db.captures.filter((c) => !c.deleted_at && INBOX_WAITING.has(c.status)).count(),
        db.items.filter((i) => i.status === 'suggested' && !i.deleted_at).count(),
        db.follow_ups
          .where('status')
          .equals('open')
          .filter((f) => !f.deleted_at)
          .count(),
        db.memory_facts.filter((f) => f.status === 'pending_approval' && !f.deleted_at).count(),
      ]);
      return captures + suggested + followUps + facts;
    }, [db]) ?? 0
  );
}
