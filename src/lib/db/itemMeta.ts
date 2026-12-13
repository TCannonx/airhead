import type { FollowUp, Item, Topic } from '../schemas/records';
import type { AirheadDb } from './db';
import { baseRecord, save, update } from './repository';

/**
 * An item's second-brain metadata on its page (Task 21.7): When, People,
 * About, Tags and Folder. Every edit is the owner's, so it is confirmed and
 * no later sort or backfill overwrites it.
 */

type Mention = { kind: string; name: string };

const mentionsOf = (item: Item): Mention[] =>
  Array.isArray(item.data.mentions)
    ? (item.data.mentions as unknown[]).filter(
        (m): m is Mention =>
          !!m &&
          typeof m === 'object' &&
          typeof (m as Mention).kind === 'string' &&
          typeof (m as Mention).name === 'string',
      )
    : [];

/** The people an item is about (`data.mentions` of kind person), in order. */
export const mentionedPeople = (item: Item): string[] =>
  mentionsOf(item)
    .filter((m) => m.kind === 'person')
    .map((m) => m.name);

const uniqueNames = (names: string[]) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
};

/** A live topic with this name (any case), or a new one. */
export async function ensureTopic(db: AirheadDb, userId: string, name: string): Promise<Topic> {
  const want = name.trim();
  const found = (await db.topics.toArray()).find(
    (t) => !t.deleted_at && t.name.trim().toLowerCase() === want.toLowerCase(),
  );
  return found ?? save(db, 'topics', { ...baseRecord(userId), name: want });
}

export async function setItemMeta(
  db: AirheadDb,
  userId: string,
  itemId: string,
  patch: {
    occurred_at?: string | null;
    about?: string | null;
    folder_id?: string | null;
    topic_names?: string[];
    people?: string[];
  },
): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) return;
  const changes: Partial<Item> = { meta_status: 'confirmed' };
  if (patch.occurred_at !== undefined) changes.occurred_at = patch.occurred_at;
  if (patch.about !== undefined) changes.about = patch.about?.trim().slice(0, 80) || null;
  if (patch.folder_id !== undefined) changes.folder_id = patch.folder_id;
  if (patch.topic_names !== undefined) {
    const ids: string[] = [];
    for (const name of uniqueNames(patch.topic_names)) {
      const t = await ensureTopic(db, userId, name);
      if (!ids.includes(t.id)) ids.push(t.id);
    }
    changes.topic_ids = ids;
  }
  if (patch.people !== undefined) {
    const others = mentionsOf(item).filter((m) => m.kind !== 'person');
    const people = uniqueNames(patch.people).map((name) => ({ kind: 'person', name }));
    changes.data = { ...item.data, mentions: [...others, ...people] };
  }
  // A folder the owner picked wins over a proposal still waiting (carry from 21.2).
  if (patch.folder_id !== undefined && typeof item.data.proposed_folder === 'string') {
    const data = { ...(changes.data ?? item.data) };
    delete data.proposed_folder;
    changes.data = data;
  }
  await update(db, 'items', itemId, changes);
}

/** "Looks right": the proposed metadata stays as it is, now confirmed. */
export async function confirmItemMeta(db: AirheadDb, itemId: string): Promise<void> {
  await update(db, 'items', itemId, { meta_status: 'confirmed' });
}

/** Open questions about this item (as its item or its note), newest first. */
export async function openFollowUpsFor(db: AirheadDb, id: string): Promise<FollowUp[]> {
  const rows = await db.follow_ups.where('status').equals('open').toArray();
  return rows
    .filter((f) => !f.deleted_at && (f.item_id === id || f.note_id === id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
