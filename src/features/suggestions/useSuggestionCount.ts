import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { INBOX_WAITING } from '../../lib/db/sorting';
import { buildSuggestions } from '../../lib/suggestions/build';
import { loadSuggestionInput } from './useSuggestions';

/**
 * What the Today badge counts: every suggestion card (Task 20.4) plus the
 * captures still waiting to be filed. 0 while loading.
 */
export function useSuggestionCount(): number {
  const db = useDb();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  return (
    useLiveQuery(async () => {
      const [input, waiting] = await Promise.all([
        loadSuggestionInput(db, userId),
        db.captures.filter((c) => !c.deleted_at && INBOX_WAITING.has(c.status)).count(),
      ]);
      return buildSuggestions(input).length + waiting;
    }, [db, userId]) ?? 0
  );
}
