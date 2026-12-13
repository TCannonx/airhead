import type { Item } from '../schemas/records';
import type { AirheadDb } from './db';
import { newItem, save, update } from './repository';

/**
 * Quick facts (Task 21.5): `type 'fact'`, title = label, `data.value`,
 * `data.secret` and `data.uses` (taps). Made by the owner, so their metadata
 * is confirmed and they have no capture: sorting never sees them.
 */

export const isSecretFact = (f: Item) => f.data.secret === true;
export const factValue = (f: Item) => (typeof f.data.value === 'string' ? f.data.value : '');
const usesOf = (f: Item) => (typeof f.data.uses === 'number' ? f.data.uses : 0);

export function createFact(
  db: AirheadDb,
  userId: string,
  input: { label: string; value: string; secret: boolean },
): Promise<Item> {
  return save(
    db,
    'items',
    newItem(userId, {
      type: 'fact',
      title: input.label.trim(),
      data: { value: input.value, secret: input.secret, uses: 0 },
      meta_status: 'confirmed',
    }),
  );
}

export async function updateFact(
  db: AirheadDb,
  id: string,
  patch: Partial<{ label: string; value: string; secret: boolean }>,
): Promise<Item | undefined> {
  const f = await db.items.get(id);
  if (!f || f.type !== 'fact') return undefined;
  return update(db, 'items', id, {
    ...(patch.label !== undefined ? { title: patch.label.trim() } : {}),
    data: {
      ...f.data,
      ...(patch.value !== undefined ? { value: patch.value } : {}),
      ...(patch.secret !== undefined ? { secret: patch.secret } : {}),
    },
    meta_status: 'confirmed',
  });
}

/** Copies the value to the clipboard and counts the tap; returns the value. */
export async function copyFact(db: AirheadDb, id: string): Promise<string> {
  const f = await db.items.get(id);
  if (!f || f.type !== 'fact') return '';
  const value = factValue(f);
  await navigator.clipboard?.writeText(value);
  await update(db, 'items', id, { data: { ...f.data, uses: usesOf(f) + 1 } });
  return value;
}

/** The live facts used most, then most recently changed. */
export function topFacts(items: Item[], n = 4): Item[] {
  return items
    .filter((i) => i.type === 'fact' && !i.deleted_at)
    .sort((a, b) => usesOf(b) - usesOf(a) || b.updated_at.localeCompare(a.updated_at))
    .slice(0, n);
}
