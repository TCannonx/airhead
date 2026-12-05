import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { useSuggestionCount } from '../features/suggestions/useSuggestionCount';
import { applyBadge, overdueCount } from '../lib/badge';
import { useDb } from '../lib/db/context';

/**
 * Keeps the installed app's badge at overdue tasks plus what waits on Today:
 * suggestions, open questions and unfiled captures (Tasks 15.5, 20.2).
 */
export function useAppBadge() {
  const db = useDb();
  const overdue = useLiveQuery(() => overdueCount(db), [db]);
  const waiting = useSuggestionCount();
  const count = overdue === undefined ? undefined : overdue + waiting;
  useEffect(() => {
    if (count !== undefined) void applyBadge(count);
  }, [count]);
}
