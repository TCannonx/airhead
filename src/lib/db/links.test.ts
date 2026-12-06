import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { linkId } from '../brain/linkId';
import { openUserDb, type AirheadDb } from './db';
import { addLink, removeLink } from './links';

const U = '11111111-1111-4111-8111-111111111111';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
let db: AirheadDb;

beforeEach(async () => {
  db = openUserDb(`${U}-links`);
  await db.open();
});
afterEach(async () => {
  db.close();
  await db.delete();
});

describe('item links', () => {
  it('adds a related link made by the owner, with the deterministic id', async () => {
    const link = await addLink(db, U, A, B);
    expect(link).toMatchObject({
      id: await linkId(U, A, B, 'related'),
      from_item_id: A,
      to_item_id: B,
      kind: 'related',
      created_by: 'user',
      deleted_at: null,
    });
    expect(await db.outbox.where('table').equals('item_links').count()).toBe(1);
    await addLink(db, U, A, B);
    expect(await db.item_links.count()).toBe(1);
  });

  it('re-adding a removed link restores the same row', async () => {
    const first = await addLink(db, U, A, B);
    await removeLink(db, first.id);
    expect((await db.item_links.get(first.id))?.deleted_at).not.toBeNull();
    const again = await addLink(db, U, A, B);
    expect(again.id).toBe(first.id);
    expect(again.deleted_at).toBeNull();
    expect(await db.item_links.count()).toBe(1);
  });

  it('refuses a link from an item to itself', async () => {
    await expect(addLink(db, U, A, A)).rejects.toThrow();
  });
});
