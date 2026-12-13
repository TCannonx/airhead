import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import type { AirheadDb } from '../../lib/db/db';
import { proposedFolder } from '../../lib/db/folderProposals';
import { openFollowUps } from '../../lib/db/followUps';
import { isInboxSuggestion } from '../../lib/db/sorting';
import type { Capture, Item } from '../../lib/schemas/records';
import {
  buildSuggestions,
  doneThisWeek,
  isLeaveProposal,
  type Suggestion,
  type SuggestionInput,
} from '../../lib/suggestions/build';
import { readWorkSettings } from '../../lib/work/settings';
import { deviceTimeZone } from '../calendar/useCalendarData';

/**
 * Loads the records behind the suggestion list (Task 20.4): the same queries
 * the old Inbox and Today cards ran, plus the captures they came from.
 */
export async function loadSuggestionInput(db: AirheadDb, userId: string): Promise<SuggestionInput> {
  const [followUps, events, items, facts, leave, aiActions, settings, proposals] =
    await Promise.all([
      openFollowUps(db),
      db.items
        .where('[type+status]')
        .equals(['event', 'suggested'])
        .filter((i) => !i.deleted_at)
        .toArray(),
      db.items.filter(isInboxSuggestion).toArray(),
      db.memory_facts.filter((f) => f.status === 'pending_approval' && !f.deleted_at).toArray(),
      db.captures.where('status').equals('sorted').filter(isLeaveProposal).toArray(),
      db.ai_actions.filter((a) => a.status === 'proposed' && !a.deleted_at).toArray(),
      db.settings.get(userId),
      db.items.filter((i) => !i.deleted_at && proposedFolder(i) !== null).toArray(),
    ]);
  const ids = new Set<string>();
  for (const r of [...followUps, ...events, ...items, ...aiActions, ...proposals])
    if (r.capture_id) ids.add(r.capture_id);
  for (const f of facts) if (f.source_capture_id) ids.add(f.source_capture_id);
  const noteIds = [...new Set(followUps.flatMap((f) => (f.note_id ? [f.note_id] : [])))];
  const [captures, notes] = await Promise.all([
    db.captures.bulkGet([...ids]).then((rows) => rows.filter((c): c is Capture => !!c)),
    db.items.bulkGet(noteIds).then((rows) => rows.filter((n): n is Item => !!n)),
  ]);
  return {
    followUps,
    events,
    items,
    facts,
    leave,
    aiActions,
    proposals,
    captures,
    notes,
    work: readWorkSettings(settings),
  };
}

/** Everything that needs the owner, newest first; undefined while loading. */
export function useSuggestions(): Suggestion[] | undefined {
  const db = useDb();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  return useLiveQuery(
    async () => buildSuggestions(await loadSuggestionInput(db, userId)),
    [db, userId],
  );
}

/** Applied AI actions since Monday (local time); undefined while loading. */
export function useDoneThisWeek() {
  const db = useDb();
  return useLiveQuery(async () => {
    const applied = await db.ai_actions.filter((a) => a.status === 'applied').toArray();
    return doneThisWeek(applied, new Date(), deviceTimeZone());
  }, [db]);
}
