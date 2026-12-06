import { captureSecret } from '../brain/secretFact';
import type { Capture, Item, ItemType } from '../schemas/records';
import { newSecretFact } from './captures';
import { dismissSuggestion } from './events';
import { baseRecord, newItem, save, softDelete, update } from './repository';
import type { AirheadDb } from './db';
import { disableRuleForCapture } from './memory';

export const TRASH_DAYS = 30;

export { INBOX_WAITING, isInboxSuggestion, SORTABLE_TYPES, TYPE_LABELS } from '../sorting/labels';

const capitalise = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

async function recordCorrection(
  db: AirheadDb,
  userId: string,
  captureId: string | null,
  from: Record<string, unknown>,
  to: Record<string, unknown>,
) {
  return save(db, 'corrections', {
    ...baseRecord(userId),
    capture_id: captureId,
    from_value: from,
    to_value: to,
  });
}

/** Puts a capture the AI could not sort back in the queue for the next batch (Task 20.6). */
export async function retryCapture(db: AirheadDb, captureId: string): Promise<void> {
  const capture = await db.captures.get(captureId);
  if (capture?.status === 'failed') await update(db, 'captures', captureId, { status: 'unsorted' });
}

/**
 * Sorts a capture by hand: creates the item, marks the capture sorted, records
 * a correction. A capture that holds a secret ("wifi pw: Blue-Fox-77", from a
 * Shortcut or an older app) becomes a secret quick fact instead, and the
 * capture keeps only the label (Task 21.3): no item is ever titled with a value.
 */
export async function sortCaptureAs(
  db: AirheadDb,
  userId: string,
  captureId: string,
  type: ItemType,
): Promise<Item | undefined> {
  const capture = await db.captures.get(captureId);
  if (!capture) return undefined;
  const files = capture.payload.files;
  const secret =
    typeof capture.payload.fact_item_id === 'string'
      ? null
      : captureSecret({
          text: capture.text,
          url: capture.url,
          photo: capture.kind === 'image' || (Array.isArray(files) && files.length > 0),
        });
  if (secret && !secret.masked) {
    const fact = newSecretFact(userId, secret, capture.id);
    return db.transaction('rw', db.items, db.captures, db.corrections, db.outbox, async () => {
      const saved = await save(db, 'items', fact);
      await update(db, 'captures', capture.id, {
        text: secret.label,
        payload: { ...capture.payload, fact_item_id: fact.id },
        status: 'sorted',
        sorted_at: new Date().toISOString(),
      });
      await recordCorrection(db, userId, capture.id, { status: capture.status }, { type: 'fact' });
      return saved;
    });
  }
  if (secret) {
    // A link's words or a photo's caption: the fact is saved, the capture keeps
    // its words with the value masked, and is sorted as asked.
    const fact = newSecretFact(userId, secret, capture.id);
    capture.payload = { ...capture.payload, fact_item_id: fact.id };
    capture.text = secret.text;
    await db.transaction('rw', db.items, db.captures, db.outbox, async () => {
      await save(db, 'items', fact);
      await update(db, 'captures', capture.id, { text: secret.text, payload: capture.payload });
    });
  }
  const item = await save(
    db,
    'items',
    newItem(userId, {
      type,
      title: capitalise((capture.text ?? capture.url ?? '').split('\n')[0]?.trim() ?? ''),
      body: capture.text && capture.text.includes('\n') ? capture.text : null,
      capture_id: capture.id,
      calendar: type === 'event' ? 'personal' : null,
      data: capture.url ? { url: capture.url } : {},
    }),
  );
  await update(db, 'captures', capture.id, {
    status: 'sorted',
    sorted_at: new Date().toISOString(),
  });
  await recordCorrection(db, userId, capture.id, { status: capture.status }, { type });
  return item;
}

/** Re-sorts an item to another type, recording the correction for future sorting. */
export async function changeItemType(
  db: AirheadDb,
  userId: string,
  itemId: string,
  type: ItemType,
  /** Other changes made in the same write (e.g. status). */
  extra: Partial<Item> = {},
): Promise<Item | undefined> {
  const item = await db.items.get(itemId);
  if (!item) return item;
  if (item.type === type)
    return Object.keys(extra).length ? update(db, 'items', itemId, extra) : item;
  const changed = await update(db, 'items', itemId, {
    ...extra,
    type,
    calendar: type === 'event' ? (item.calendar ?? 'personal') : item.calendar,
  });
  await recordCorrection(db, userId, item.capture_id, { type: item.type }, { type });
  // A correction against a learned rule switches that rule off.
  await disableRuleForCapture(db, item.capture_id);
  return changed;
}

export interface LibraryFilter {
  type?: ItemType | null;
  topicId?: string | null;
  /** YYYY-MM-DD, inclusive, compared with created_at (UTC date). */
  from?: string | null;
  to?: string | null;
}

/** Live library items (not deleted, not dropped, not suggestions) matching the filter, newest first. */
export function filterLibrary(items: Item[], f: LibraryFilter): Item[] {
  return (
    items
      .filter((i) => !i.deleted_at && i.status !== 'dropped' && i.status !== 'suggested')
      // Archived by a Tidy-up (Task 8.4): still searchable, not listed.
      .filter((i) => i.data.archived !== true)
      // List entries live on the Lists screen unless asked for explicitly.
      .filter((i) => (f.type ? i.type === f.type : i.type !== 'list_entry'))
      .filter((i) => !f.topicId || i.topic_ids.includes(f.topicId))
      .filter((i) => !f.from || i.created_at.slice(0, 10) >= f.from)
      .filter((i) => !f.to || i.created_at.slice(0, 10) <= f.to)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
  );
}

/** Items in the Trash (deleted within TRASH_DAYS), most recently deleted first. */
export function trashItems(items: Item[], now = new Date()): Item[] {
  const cutoff = now.getTime() - TRASH_DAYS * 86_400_000;
  return items
    .filter((i) => i.deleted_at && Date.parse(i.deleted_at) > cutoff)
    .sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''));
}

/**
 * Settles an unsure (suggested) item from AI sorting with one tap: keep its
 * type, or pick another (recorded as a correction). When the capture has no
 * unsure items left, it counts as sorted.
 */
export async function resolveSuggestion(
  db: AirheadDb,
  userId: string,
  itemId: string,
  type: ItemType,
): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) return;
  // One write: never a re-typed item that still reads as unsure.
  await changeItemType(db, userId, itemId, type, { status: 'open' });
  await settleCapture(db, item.capture_id);
}

/** A capture in review counts as sorted once none of its items is unsure any more. */
async function settleCapture(db: AirheadDb, captureId: string | null): Promise<void> {
  if (!captureId) return;
  const stillUnsure = await db.items
    .where('capture_id')
    .equals(captureId)
    .filter((i) => i.status === 'suggested' && !i.deleted_at)
    .count();
  const capture = await db.captures.get(captureId);
  if (stillUnsure === 0 && capture?.status === 'needs_review') {
    await update(db, 'captures', capture.id, {
      status: 'sorted',
      sorted_at: new Date().toISOString(),
    });
  }
}

/** What Undo needs after a dismissed suggestion. */
export interface DroppedSuggestion {
  itemId: string;
  correctionId: string;
  captureId: string | null;
  /** The capture as it was, when dismissing changed it. */
  capture: { status: Capture['status']; sorted_at: string | null } | null;
}

/**
 * Dismisses a suggestion card's item (Task 20.4): an unsure item or a
 * suggested event is dropped and recorded as a correction (so sorting learns
 * and learn_rules never treats it as a confirmed pick), and its capture is
 * settled. Returns what Undo needs, or null when it was no longer suggested.
 */
export async function dropSuggestion(
  db: AirheadDb,
  userId: string,
  itemId: string,
): Promise<DroppedSuggestion | null> {
  const item = await db.items.get(itemId);
  if (!item || item.status !== 'suggested' || item.deleted_at) return null;
  const before = item.capture_id ? await db.captures.get(item.capture_id) : undefined;
  if (item.type === 'event') await dismissSuggestion(db, itemId);
  else {
    await update(db, 'items', itemId, { status: 'dropped' });
    await settleCapture(db, item.capture_id);
  }
  const correction = await recordCorrection(
    db,
    userId,
    item.capture_id,
    { type: item.type, title: item.title },
    { dismissed: true, reason: 'not wanted' },
  );
  const after = item.capture_id ? await db.captures.get(item.capture_id) : undefined;
  return {
    itemId,
    correctionId: correction.id,
    captureId: item.capture_id,
    capture:
      before && after && before.status !== after.status
        ? { status: before.status, sorted_at: before.sorted_at }
        : null,
  };
}

/** Undoes a dismissal: the item is suggested again, the correction goes, the capture is back in review. */
export async function undoDropSuggestion(db: AirheadDb, d: DroppedSuggestion): Promise<void> {
  await update(db, 'items', d.itemId, { status: 'suggested' });
  await softDelete(db, 'corrections', d.correctionId);
  if (d.captureId && d.capture) await update(db, 'captures', d.captureId, d.capture);
}
