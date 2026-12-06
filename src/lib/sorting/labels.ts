import type { Item, ItemType } from '../schemas/records';

/**
 * Plain sorting vocabulary with no database behind it, so pure code (the
 * suggestion list, Task 20.4) can use it. src/lib/db/sorting.ts re-exports it.
 */

export const TYPE_LABELS: Record<ItemType, string> = {
  task: 'Task',
  event: 'Event',
  reading: 'Reading',
  idea: 'Idea',
  meeting: 'Meeting',
  note: 'Note',
  list_entry: 'List entry',
  fact: 'Quick fact',
};

/** Types offered when sorting by hand (list entries come with lists in Phase 3). */
export const SORTABLE_TYPES: ItemType[] = ['task', 'event', 'reading', 'idea', 'meeting', 'note'];

/** Unsure items from AI sorting waiting for a tap (unsure dates are suggested events instead). */
export const isInboxSuggestion = (i: Item) =>
  i.status === 'suggested' && !i.deleted_at && i.type !== 'event';

/** Captures still waiting for sorting (needs_review ones show as suggestions instead). */
export const INBOX_WAITING = new Set(['unsorted', 'failed']);
