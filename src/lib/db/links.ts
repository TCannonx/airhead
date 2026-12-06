import { linkId } from '../brain/linkId';
import type { ItemLink } from '../schemas/records';
import type { AirheadDb } from './db';
import { baseRecord, save, softDelete, update } from './repository';

/**
 * Links between items (Task 21.1). Most are written by the server; the owner
 * adds `related` links and may remove any link (soft delete). Ids come from
 * linkId, so re-adding a removed link restores the same row, here and on the
 * server.
 */
export async function addLink(
  db: AirheadDb,
  userId: string,
  fromId: string,
  toId: string,
): Promise<ItemLink> {
  if (fromId === toId) throw new Error('An item cannot link to itself.');
  const id = await linkId(userId, fromId, toId, 'related');
  const existing = await db.item_links.get(id);
  if (existing) {
    if (!existing.deleted_at) return existing;
    return (await update(db, 'item_links', id, { deleted_at: null })) ?? existing;
  }
  return save(db, 'item_links', {
    ...baseRecord(userId),
    id,
    from_item_id: fromId,
    to_item_id: toId,
    kind: 'related',
    reason: null,
    confidence: null,
    created_by: 'user',
  });
}

/** Removes a link (any link, AI-made ones included): a soft delete that syncs. */
export async function removeLink(db: AirheadDb, id: string): Promise<void> {
  await softDelete(db, 'item_links', id);
}
