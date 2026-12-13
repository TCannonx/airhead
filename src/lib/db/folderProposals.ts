import type { Folder, Item } from '../schemas/records';
import type { AirheadDb } from './db';
import { createFolder, MAX_FOLDER_DEPTH } from './folders';
import { update } from './repository';

/**
 * New-folder proposals (Task 21.6): sorting under "Ask me first" stores
 * `items.data.proposed_folder = "<path>"`; one Suggestion card per path.
 */

/** A path as the card's key: levels trimmed, lowercased, joined by "/". */
export const proposalKey = (path: string) => pathParts(path).join('/').toLowerCase();

export const pathParts = (path: string) =>
  path
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);

export const proposedFolder = (i: Item) =>
  typeof i.data.proposed_folder === 'string' && i.data.proposed_folder.trim()
    ? i.data.proposed_folder
    : null;

const withoutProposal = (data: Item['data']) => {
  const rest = { ...data };
  delete rest.proposed_folder;
  return rest;
};

/**
 * Makes the missing levels of `path` (reusing a live user folder with the same
 * name under the same parent; never deeper than 3), files the items there and
 * clears their proposal. Filing is the owner's choice, so it is confirmed (I12).
 */
export async function acceptFolderProposal(
  db: AirheadDb,
  userId: string,
  path: string,
  itemIds: string[],
): Promise<Folder> {
  const parts = pathParts(path).slice(0, MAX_FOLDER_DEPTH);
  if (parts.length === 0) throw new Error('A folder needs a name.');
  let parent: string | null = null;
  let folder: Folder | null = null;
  for (const name of parts) {
    const folders = await db.folders.toArray();
    folder =
      folders.find(
        (f) =>
          !f.deleted_at &&
          f.kind === 'user' &&
          f.parent_id === parent &&
          f.name.trim().toLowerCase() === name.toLowerCase(),
      ) ?? (await createFolder(db, userId, name, parent));
    parent = folder.id;
  }
  const target = folder as Folder;
  for (const id of itemIds) {
    const item = await db.items.get(id);
    if (!item) continue;
    await update(db, 'items', id, {
      folder_id: target.id,
      meta_status: 'confirmed',
      data: withoutProposal(item.data),
    });
  }
  return target;
}

/** Clears the proposal from each item; nothing else changes. */
export async function dismissFolderProposal(db: AirheadDb, itemIds: string[]): Promise<void> {
  for (const id of itemIds) {
    const item = await db.items.get(id);
    if (item && proposedFolder(item) !== null)
      await update(db, 'items', id, { data: withoutProposal(item.data) });
  }
}
