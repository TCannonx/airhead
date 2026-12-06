import { ITEM_TYPES, type Folder, type FolderKind, type ItemType } from '../schemas/records';
import type { AirheadDb } from './db';
import { baseRecord, save, update } from './repository';

/**
 * Folders (Task 21.1): the owner's tree, at most MAX_FOLDER_DEPTH deep, plus
 * smart folders (`kind: 'smart'`) whose contents come from a rule. The server's
 * `folders_guard` trigger repairs a depth or cycle the same way canNest refuses
 * it (by moving the folder to the top level), so a push is never rejected.
 */

export const MAX_FOLDER_DEPTH = 3;

/** What a smart folder shows: items of one type, or the person pages. */
export type SmartRule = { type: ItemType } | { pages: 'person' };

export function readRule(rule: unknown): SmartRule | null {
  if (rule === null || typeof rule !== 'object' || Array.isArray(rule)) return null;
  const r = rule as Record<string, unknown>;
  if (r.pages === 'person') return { pages: 'person' };
  if (typeof r.type === 'string' && (ITEM_TYPES as readonly string[]).includes(r.type))
    return { type: r.type as ItemType };
  return null;
}

/** The folders every owner starts with, in order (the same rows as SQL seed_folders). */
export const SEED_FOLDERS: { n: number; name: string; kind: FolderKind; rule: SmartRule | null }[] =
  [
    { n: 1, name: 'Work', kind: 'user', rule: null },
    { n: 2, name: 'Home', kind: 'user', rule: null },
    { n: 3, name: 'People', kind: 'smart', rule: { pages: 'person' } },
    { n: 4, name: 'Ideas', kind: 'smart', rule: { type: 'idea' } },
    { n: 5, name: 'Reading list', kind: 'smart', rule: { type: 'reading' } },
    { n: 6, name: 'Meetings', kind: 'smart', rule: { type: 'meeting' } },
  ];

/**
 * A seed's id, derived from the user id so the server and every device write
 * the same row: SQL `'f01d00' || lpad(to_hex(n), 2, '0') || '-' || substr(user, 10)`.
 */
export const seedFolderId = (userId: string, n: number) =>
  `f01d00${n.toString(16).padStart(2, '0')}-${userId.slice(9)}`;

/**
 * Writes the seeds this device does not have yet (a deleted seed counts as
 * present, so it never comes back). Nothing before the first pull of
 * `folders`, so a device never seeds over rows the server already has.
 * Returns how many rows it wrote.
 */
export async function ensureSeedFolders(
  db: AirheadDb,
  userId: string,
  opts: { pulled: boolean },
): Promise<number> {
  if (!opts.pulled) return 0;
  let written = 0;
  for (const seed of SEED_FOLDERS) {
    const id = seedFolderId(userId, seed.n);
    if (await db.folders.get(id)) continue;
    await save(db, 'folders', {
      ...baseRecord(userId),
      id,
      name: seed.name,
      parent_id: null,
      icon: null,
      color: null,
      sort_order: seed.n,
      kind: seed.kind,
      rule: seed.rule,
    });
    written += 1;
  }
  return written;
}

const live = (folders: Folder[]) =>
  new Map(folders.filter((f) => !f.deleted_at).map((f) => [f.id, f]));

/** Levels of live subfolders below `id` (0 when it has none). */
function heightBelow(byId: Map<string, Folder>, id: string): number {
  const children = new Map<string, string[]>();
  for (const f of byId.values()) {
    if (f.parent_id === null || f.parent_id === f.id) continue;
    children.set(f.parent_id, [...(children.get(f.parent_id) ?? []), f.id]);
  }
  const seen = new Set([id]);
  let level = 0;
  let frontier = [id];
  while (level <= MAX_FOLDER_DEPTH + 1) {
    const next = frontier.flatMap((f) => children.get(f) ?? []).filter((c) => !seen.has(c));
    if (next.length === 0) break;
    for (const c of next) seen.add(c);
    frontier = next;
    level += 1;
  }
  return level;
}

/**
 * Whether folder `id` (null: a new folder) may sit under `parentId` (null: the
 * top level) without a cycle or more than MAX_FOLDER_DEPTH levels, counting
 * its own subfolders. Only live folders count (the same as folders_guard).
 */
export function canNest(folders: Folder[], id: string | null, parentId: string | null): boolean {
  if (parentId === null) return true;
  const byId = live(folders);
  let depth = 1;
  let p: string | null = parentId;
  while (p !== null) {
    if (p === id || depth >= MAX_FOLDER_DEPTH) return false;
    depth += 1;
    p = byId.get(p)?.parent_id ?? null;
  }
  return depth + (id === null ? 0 : heightBelow(byId, id)) <= MAX_FOLDER_DEPTH;
}

/** The folder and its ancestors, top level first ([] when not found). */
export function folderPath(folders: Folder[], id: string | null): Folder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: Folder[] = [];
  let cur = id === null ? undefined : byId.get(id);
  while (cur && !path.includes(cur)) {
    path.unshift(cur);
    cur = cur.parent_id === null ? undefined : byId.get(cur.parent_id);
  }
  return path;
}

const norm = (s: string) => s.trim().toLowerCase();

/** A live folder by its `/`-separated path of names, ignoring case ("Work/Clients"). */
export function findFolderByPath(folders: Folder[], path: string): Folder | null {
  const parts = path.split('/').map(norm).filter(Boolean);
  if (parts.length === 0) return null;
  const alive = folders.filter((f) => !f.deleted_at);
  let parent: string | null = null;
  let found: Folder | null = null;
  for (const part of parts) {
    found = alive.find((f) => f.parent_id === parent && norm(f.name) === part) ?? null;
    if (!found) return null;
    parent = found.id;
  }
  return found;
}

/** A new user folder, last among its siblings; a parent too deep puts it at the top level. */
export async function createFolder(
  db: AirheadDb,
  userId: string,
  name: string,
  parentId: string | null,
): Promise<Folder> {
  const folders = await db.folders.toArray();
  const parent = canNest(folders, null, parentId) ? parentId : null;
  const siblings = folders.filter((f) => !f.deleted_at && f.parent_id === parent);
  const last = Math.max(0, ...siblings.map((f) => f.sort_order));
  return save(db, 'folders', {
    ...baseRecord(userId),
    name: name.trim(),
    parent_id: parent,
    icon: null,
    color: null,
    sort_order: last + 1,
    kind: 'user',
    rule: null,
  });
}

export const renameFolder = (db: AirheadDb, id: string, name: string) =>
  update(db, 'folders', id, { name: name.trim() });

/** Moves a folder under another (null: the top level); false when that would break canNest. */
export async function moveFolder(
  db: AirheadDb,
  id: string,
  parentId: string | null,
): Promise<boolean> {
  const folders = await db.folders.toArray();
  if (!folders.some((f) => f.id === id) || !canNest(folders, id, parentId)) return false;
  await update(db, 'folders', id, { parent_id: parentId });
  return true;
}

/**
 * Soft-deletes a user folder and its subfolders and unfiles their items (an
 * owner edit, so the items' metadata is confirmed). Smart folders are never
 * deleted (false, nothing changes); a smart folder inside moves to the top level.
 */
export async function deleteFolder(db: AirheadDb, id: string): Promise<boolean> {
  const folders = await db.folders.toArray();
  const folder = folders.find((f) => f.id === id);
  if (!folder || folder.kind === 'smart') return false;
  const gone = new Set([id]);
  const keep: Folder[] = [];
  let frontier = [id];
  while (frontier.length > 0) {
    const children = folders.filter(
      (f) =>
        !f.deleted_at && f.parent_id !== null && frontier.includes(f.parent_id) && !gone.has(f.id),
    );
    frontier = [];
    for (const c of children) {
      if (c.kind === 'smart') keep.push(c);
      else {
        gone.add(c.id);
        frontier.push(c.id);
      }
    }
  }
  const t = new Date().toISOString();
  for (const fid of gone) await update(db, 'folders', fid, { deleted_at: t });
  for (const s of keep) await update(db, 'folders', s.id, { parent_id: null });
  const items = await db.items
    .where('folder_id')
    .anyOf([...gone])
    .toArray();
  for (const item of items) {
    await update(db, 'items', item.id, { folder_id: null, meta_status: 'confirmed' });
  }
  return true;
}

/** Files an item in a folder (null: unfiled). An owner edit, so its metadata is confirmed. */
export async function fileItem(db: AirheadDb, itemId: string, folderId: string | null) {
  await update(db, 'items', itemId, { folder_id: folderId, meta_status: 'confirmed' });
}
