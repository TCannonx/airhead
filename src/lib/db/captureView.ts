import type { AirheadDb } from './db';

/**
 * Where "View" on a capture goes (Stage 2 final review, I5): the first live item sorted from it,
 * else the first live item an applied AI action of it changed ("move the dentist to Friday"), else
 * Library's capture panel, which shows the capture with its receipt. So every capture has a
 * screen that says what Airhead did with it.
 */
export async function captureViewPath(db: AirheadDb, captureId: string): Promise<string> {
  const live = async (id: string) => {
    const item = await db.items.get(id);
    return item && !item.deleted_at ? item : undefined;
  };
  const made = await db.items
    .where('capture_id')
    .equals(captureId)
    .filter((i) => !i.deleted_at)
    .first();
  if (made) return `/library/item/${made.id}`;
  const actions = (await db.ai_actions.where('capture_id').equals(captureId).toArray())
    .filter(
      (a) => !a.deleted_at && a.status === 'applied' && a.target_table === 'items' && a.target_id,
    )
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const a of actions) {
    if (a.target_id && (await live(a.target_id))) return `/library/item/${a.target_id}`;
  }
  return `/library?capture=${captureId}`;
}
