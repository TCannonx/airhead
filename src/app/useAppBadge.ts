import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { applyBadge, overdueCount } from '../lib/badge';
import { useDb } from '../lib/db/context';

/**
 * Keeps the installed app's badge at overdue tasks plus what waits on Today
 * (Tasks 15.5, 20.2): `waiting` is the Today badge count (suggestions and
 * unfiled captures), passed in so it is worked out once.
 */
export function useAppBadge(waiting: number) {
  const db = useDb();
  const overdue = useLiveQuery(() => overdueCount(db), [db]);
  const count = overdue === undefined ? undefined : overdue + waiting;
  useEffect(() => {
    if (count !== undefined) void applyBadge(count);
  }, [count]);
}
