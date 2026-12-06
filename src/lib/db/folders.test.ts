import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Folder } from '../schemas/records';
import { openUserDb, type AirheadDb } from './db';
import {
  SEED_FOLDERS,
  canNest,
  createFolder,
  deleteFolder,
  ensureSeedFolders,
  fileItem,
  findFolderByPath,
  folderPath,
  moveFolder,
  readRule,
  renameFolder,
  seedFolderId,
} from './folders';
import { baseRecord, newItem, save, softDelete } from './repository';

const U = '11111111-1111-4111-8111-111111111111';
let db: AirheadDb;

beforeEach(async () => {
  db = openUserDb(`${U}-folders`);
  await db.open();
});
afterEach(async () => {
  db.close();
  await db.delete();
});

const folder = (id: string, parent_id: string | null, fields: Partial<Folder> = {}): Folder => ({
  ...baseRecord(U),
  id,
  name: id,
  parent_id,
  icon: null,
  color: null,
  sort_order: 0,
  kind: 'user',
  rule: null,
  ...fields,
});

describe('seeded folders', () => {
  it('seedFolderId matches the SQL formula', () => {
    expect(seedFolderId('11111111-2222-3333-4444-555555555555', 1)).toBe(
      'f01d0001-2222-3333-4444-555555555555',
    );
    expect(seedFolderId('11111111-2222-3333-4444-555555555555', 6)).toBe(
      'f01d0006-2222-3333-4444-555555555555',
    );
  });

  it('are Work and Home, then the smart People, Ideas, Reading list and Meetings', () => {
    expect(SEED_FOLDERS.map((s) => `${s.n} ${s.name} ${s.kind} ${JSON.stringify(s.rule)}`)).toEqual(
      [
        '1 Work user null',
        '2 Home user null',
        '3 People smart {"pages":"person"}',
        '4 Ideas smart {"type":"idea"}',
        '5 Reading list smart {"type":"reading"}',
        '6 Meetings smart {"type":"meeting"}',
      ],
    );
  });

  it('ensureSeedFolders writes six once, and nothing before the first pull', async () => {
    expect(await ensureSeedFolders(db, U, { pulled: false })).toBe(0);
    expect(await db.folders.count()).toBe(0);
    expect(await ensureSeedFolders(db, U, { pulled: true })).toBe(6);
    expect(await ensureSeedFolders(db, U, { pulled: true })).toBe(0);
    const rows = await db.folders.orderBy('id').toArray();
    expect(rows.map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 6].map((n) => seedFolderId(U, n)));
    expect(rows[2]).toMatchObject({ name: 'People', kind: 'smart', rule: { pages: 'person' } });
    expect(await db.outbox.where('table').equals('folders').count()).toBe(6);
  });

  it('a deleted seed is not re-created', async () => {
    await ensureSeedFolders(db, U, { pulled: true });
    await softDelete(db, 'folders', seedFolderId(U, 2));
    expect(await ensureSeedFolders(db, U, { pulled: true })).toBe(0);
    expect((await db.folders.get(seedFolderId(U, 2)))?.deleted_at).not.toBeNull();
  });

  it('readRule reads type and person rules, and nothing else', () => {
    expect(readRule({ type: 'idea' })).toEqual({ type: 'idea' });
    expect(readRule({ pages: 'person' })).toEqual({ pages: 'person' });
    expect(readRule({ type: 'gossip' })).toBeNull();
    expect(readRule(null)).toBeNull();
    expect(readRule('idea')).toBeNull();
  });
});

describe('folder tree', () => {
  const tree = [folder('a', null), folder('b', 'a'), folder('c', 'b'), folder('x', null)];

  it('canNest refuses depth 4 and cycles', () => {
    expect(canNest(tree, null, 'b')).toBe(true);
    expect(canNest(tree, null, 'c')).toBe(false);
    expect(canNest(tree, 'x', 'c')).toBe(false);
    expect(canNest(tree, 'a', 'c')).toBe(false);
    expect(canNest(tree, 'a', 'a')).toBe(false);
    // a has two levels below it, so it can go only at the top.
    expect(canNest(tree, 'a', 'x')).toBe(false);
    expect(canNest(tree, 'b', 'x')).toBe(true);
    expect(canNest(tree, 'a', null)).toBe(true);
    // A deleted folder does not count.
    const cGone = tree.map((f) =>
      f.id === 'c' ? { ...f, deleted_at: '2026-12-06T10:00:00.000Z' } : f,
    );
    expect(canNest(cGone, 'a', 'x')).toBe(true);
  });

  it('folderPath runs from the top, and findFolderByPath ignores case', () => {
    const named = tree.map((f) => ({ ...f, name: f.id.toUpperCase() }));
    expect(folderPath(named, 'c').map((f) => f.id)).toEqual(['a', 'b', 'c']);
    expect(folderPath(named, null)).toEqual([]);
    expect(findFolderByPath(named, 'a/ b /c')?.id).toBe('c');
    expect(findFolderByPath(named, 'b')).toBeNull();
    expect(findFolderByPath(named, '')).toBeNull();
  });

  it('creates, renames and moves folders, never deeper than three', async () => {
    const work = await createFolder(db, U, ' Work ', null);
    const clients = await createFolder(db, U, 'Clients', work.id);
    const acme = await createFolder(db, U, 'Acme', clients.id);
    const tooDeep = await createFolder(db, U, 'Q1', acme.id);
    expect(work).toMatchObject({ name: 'Work', kind: 'user', parent_id: null });
    expect(acme.parent_id).toBe(clients.id);
    expect(tooDeep.parent_id).toBeNull();
    await renameFolder(db, acme.id, 'ACME Ltd');
    expect((await db.folders.get(acme.id))?.name).toBe('ACME Ltd');
    expect(await moveFolder(db, work.id, acme.id)).toBe(false);
    expect(await moveFolder(db, acme.id, work.id)).toBe(true);
    expect((await db.folders.get(acme.id))?.parent_id).toBe(work.id);
  });

  it('deleteFolder unfiles items in it and its subfolders', async () => {
    const work = await createFolder(db, U, 'Work', null);
    const clients = await createFolder(db, U, 'Clients', work.id);
    const home = await createFolder(db, U, 'Home', null);
    const inWork = await save(
      db,
      'items',
      newItem(U, { type: 'note', title: 'w', folder_id: work.id }),
    );
    const inClients = await save(
      db,
      'items',
      newItem(U, { type: 'note', title: 'c', folder_id: clients.id }),
    );
    const inHome = await save(
      db,
      'items',
      newItem(U, { type: 'note', title: 'h', folder_id: home.id }),
    );
    expect(await deleteFolder(db, work.id)).toBe(true);
    expect((await db.folders.get(work.id))?.deleted_at).not.toBeNull();
    expect((await db.folders.get(clients.id))?.deleted_at).not.toBeNull();
    expect((await db.folders.get(home.id))?.deleted_at).toBeNull();
    expect(await db.items.get(inWork.id)).toMatchObject({
      folder_id: null,
      meta_status: 'confirmed',
    });
    expect((await db.items.get(inClients.id))?.folder_id).toBeNull();
    expect((await db.items.get(inHome.id))?.folder_id).toBe(home.id);
  });

  it('deleteFolder leaves a smart folder alone', async () => {
    await ensureSeedFolders(db, U, { pulled: true });
    const ideas = seedFolderId(U, 4);
    expect(await deleteFolder(db, ideas)).toBe(false);
    expect((await db.folders.get(ideas))?.deleted_at).toBeNull();
  });

  it('fileItem confirms metadata', async () => {
    const work = await createFolder(db, U, 'Work', null);
    const item = await save(db, 'items', newItem(U, { type: 'task', title: 'Report' }));
    expect(item.meta_status).toBe('pending');
    await fileItem(db, item.id, work.id);
    expect(await db.items.get(item.id)).toMatchObject({
      folder_id: work.id,
      meta_status: 'confirmed',
    });
  });
});
