import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openUserDb, type AirheadDb } from './db';
import { acceptFolderProposal, dismissFolderProposal } from './folderProposals';
import { createFolder, ensureSeedFolders, seedFolderId } from './folders';
import { newItem, save } from './repository';

const U = '11111111-1111-4111-8111-111111111111';
let db: AirheadDb;

beforeEach(async () => {
  db = openUserDb(`${U}-proposals`);
  await db.open();
});
afterEach(async () => {
  db.close();
  await db.delete();
});

const proposing = (title: string, path: string) =>
  save(
    db,
    'items',
    newItem(U, { type: 'note', title, data: { proposed_folder: path }, meta_status: 'proposed' }),
  );

describe('new-folder proposals (Task 21.6)', () => {
  it('accept creates Work/Clients once and files every item', async () => {
    const a = await proposing('Call Acme', 'Work/Clients');
    const b = await proposing('Acme invoice', 'work/clients');
    const folder = await acceptFolderProposal(db, U, 'Work/Clients', [a.id, b.id]);
    const folders = (await db.folders.toArray()).filter((f) => !f.deleted_at);
    expect(folders.map((f) => f.name).sort()).toEqual(['Clients', 'Work']);
    const work = folders.find((f) => f.name === 'Work');
    expect(folder).toMatchObject({ name: 'Clients', parent_id: work?.id, kind: 'user' });
    for (const id of [a.id, b.id]) {
      const item = await db.items.get(id);
      expect(item?.folder_id).toBe(folder.id);
      expect(item?.data.proposed_folder).toBeUndefined();
      // An accepted folder is the owner's choice, so a later sort never undoes it (I12).
      expect(item?.meta_status).toBe('confirmed');
    }
  });

  it('accept reuses an existing folder with the same name', async () => {
    await ensureSeedFolders(db, U, { pulled: true });
    const work = seedFolderId(U, 1);
    const clients = await createFolder(db, U, 'Clients', work);
    const a = await proposing('Call Acme', 'work / CLIENTS');
    const folder = await acceptFolderProposal(db, U, 'work / CLIENTS', [a.id]);
    expect(folder.id).toBe(clients.id);
    expect(await db.folders.count()).toBe(7);
    expect((await db.items.get(a.id))?.folder_id).toBe(clients.id);
  });

  it('accept never goes past depth 3', async () => {
    const a = await proposing('Deep', 'A/B/C/D');
    const folder = await acceptFolderProposal(db, U, 'A/B/C/D', [a.id]);
    expect(folder.name).toBe('C');
    expect(await db.folders.count()).toBe(3);
  });

  it('dismiss clears the proposal', async () => {
    const a = await proposing('Call Acme', 'Work/Clients');
    await dismissFolderProposal(db, [a.id]);
    const item = await db.items.get(a.id);
    expect(item?.data.proposed_folder).toBeUndefined();
    expect(item?.folder_id ?? null).toBeNull();
    expect(await db.folders.count()).toBe(0);
  });
});
