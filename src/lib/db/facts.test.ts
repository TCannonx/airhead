import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openUserDb, type AirheadDb } from './db';
import { copyFact, createFact, factValue, isSecretFact, topFacts, updateFact } from './facts';
import { newItem } from './repository';

const U = '11111111-1111-4111-8111-111111111111';
let db: AirheadDb;

beforeEach(async () => {
  db = openUserDb(`${U}-facts`);
  await db.open();
});
afterEach(async () => {
  db.close();
  await db.delete();
  vi.unstubAllGlobals();
});

describe('quick facts (Task 21.5)', () => {
  it('createFact saves a confirmed fact with no capture', async () => {
    const f = await createFact(db, U, { label: ' Gate code ', value: '9876*', secret: true });
    expect(f).toMatchObject({
      type: 'fact',
      title: 'Gate code',
      capture_id: null,
      meta_status: 'confirmed',
      data: { value: '9876*', secret: true, uses: 0 },
    });
    expect(await db.items.get(f.id)).toMatchObject({ title: 'Gate code' });
    expect(isSecretFact(f)).toBe(true);
    expect(factValue(f)).toBe('9876*');
  });

  it('updateFact changes the label, value or secret flag and keeps the uses', async () => {
    const f = await createFact(db, U, { label: 'Wifi', value: 'abc', secret: false });
    await updateFact(db, f.id, { value: 'Blue-Fox-77', secret: true });
    const next = await db.items.get(f.id);
    expect(next).toMatchObject({
      title: 'Wifi',
      data: { value: 'Blue-Fox-77', secret: true, uses: 0 },
      meta_status: 'confirmed',
    });
  });

  it('copyFact copies and counts uses', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const f = await createFact(db, U, { label: 'Door code', value: '4821#', secret: true });
    expect(await copyFact(db, f.id)).toBe('4821#');
    await copyFact(db, f.id);
    expect(writeText).toHaveBeenCalledWith('4821#');
    expect((await db.items.get(f.id))?.data.uses).toBe(2);
  });

  it('topFacts orders by uses', () => {
    const fact = (title: string, uses: number, updated_at = '2026-12-01T00:00:00Z') => ({
      ...newItem(U, { type: 'fact', title, data: { value: 'x', secret: false, uses } }),
      updated_at,
    });
    const facts = [
      fact('a', 1),
      fact('b', 5),
      fact('c', 3),
      fact('d', 3, '2026-12-05T00:00:00Z'),
      fact('e', 0),
      { ...fact('gone', 9), deleted_at: '2026-12-01T00:00:00Z' },
      newItem(U, { type: 'note', title: 'not a fact' }),
    ];
    expect(topFacts(facts).map((f) => f.title)).toEqual(['b', 'd', 'c', 'a']);
  });
});
