import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openUserDb, type AirheadDb } from './db';
import {
  confirmItemMeta,
  ensureTopic,
  mentionedPeople,
  openFollowUpsFor,
  setItemMeta,
} from './itemMeta';
import { baseRecord, newItem, save } from './repository';

const U = '11111111-1111-4111-8111-111111111111';
let db: AirheadDb;

beforeEach(async () => {
  db = openUserDb(`${U}-itemmeta`);
  await db.open();
});
afterEach(async () => {
  db.close();
  await db.delete();
});

const note = (fields: Parameters<typeof newItem>[1]) => save(db, 'items', newItem(U, fields));

describe('item metadata (Task 21.7)', () => {
  it('editing any property confirms the metadata', async () => {
    const n = await note({ type: 'note', title: 'Chat', meta_status: 'proposed' });
    await setItemMeta(db, U, n.id, { about: '  Budget for Q1  ' });
    expect(await db.items.get(n.id)).toMatchObject({
      about: 'Budget for Q1',
      meta_status: 'confirmed',
    });
    await setItemMeta(db, U, n.id, { occurred_at: '2026-12-01T10:00:00.000Z', folder_id: null });
    expect(await db.items.get(n.id)).toMatchObject({
      occurred_at: '2026-12-01T10:00:00.000Z',
      folder_id: null,
      about: 'Budget for Q1',
      meta_status: 'confirmed',
    });
    const m = await note({ type: 'note', title: 'Other', meta_status: 'proposed' });
    await confirmItemMeta(db, m.id);
    expect((await db.items.get(m.id))?.meta_status).toBe('confirmed');
  });

  it('people edits keep project mentions', async () => {
    const n = await note({
      type: 'note',
      title: 'Chat',
      data: {
        mentions: [
          { kind: 'person', name: 'Sam' },
          { kind: 'project', name: 'Kitchen extension' },
        ],
      },
    });
    await setItemMeta(db, U, n.id, { people: ['Pat', ' ', 'Niamh', 'pat'] });
    const next = await db.items.get(n.id);
    expect(next?.data.mentions).toEqual([
      { kind: 'project', name: 'Kitchen extension' },
      { kind: 'person', name: 'Pat' },
      { kind: 'person', name: 'Niamh' },
    ]);
    expect(next && mentionedPeople(next)).toEqual(['Pat', 'Niamh']);
  });

  it('a new tag creates its topic once', async () => {
    const garden = await save(db, 'topics', { ...baseRecord(U), name: 'Garden' });
    const n = await note({ type: 'note', title: 'Roses' });
    await setItemMeta(db, U, n.id, { topic_names: ['garden', 'Roses', 'roses'] });
    const topics = (await db.topics.toArray()).filter((t) => !t.deleted_at);
    expect(topics.map((t) => t.name).sort()).toEqual(['Garden', 'Roses']);
    const roses = topics.find((t) => t.name === 'Roses');
    expect((await db.items.get(n.id))?.topic_ids).toEqual([garden.id, roses?.id]);
    expect((await ensureTopic(db, U, 'ROSES')).id).toBe(roses?.id);
  });

  it('open questions match the item or the note, newest first', async () => {
    const n = await note({ type: 'note', title: 'Chat' });
    const q = (fields: Record<string, unknown>) =>
      save(db, 'follow_ups', {
        ...baseRecord(U),
        capture_id: null,
        note_id: null,
        item_id: null,
        question: 'Who was it with?',
        options: [],
        status: 'open',
        answer: null,
        round: 1,
        ...fields,
      });
    await q({ item_id: n.id, created_at: '2026-12-01T00:00:00Z' });
    const newer = await q({ note_id: n.id });
    await q({ item_id: n.id, status: 'answered' });
    await q({ item_id: crypto.randomUUID() });
    const rows = await openFollowUpsFor(db, n.id);
    expect(rows.map((r) => r.id)[0]).toBe(newer.id);
    expect(rows).toHaveLength(2);
  });
});
