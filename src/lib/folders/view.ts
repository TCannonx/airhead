import { readRule, type SmartRule } from '../db/folders';
import type { Folder, Item, ItemLink, Page } from '../schemas/records';

/**
 * What Library shows about folders (Task 21.4): counts, subfolder names,
 * Recent and link counts. Pure functions over rows read from Dexie.
 */

/** "When" an item happened: occurred_at, else its capture's time, else created_at. */
export function whenOf(
  item: Pick<Item, 'occurred_at' | 'created_at'>,
  capture?: { captured_at: string } | null,
): string {
  return item.occurred_at ?? capture?.captured_at ?? item.created_at;
}

/** Whether a smart folder's rule takes in this item (person pages take no items). */
export function smartMatches(rule: SmartRule, item: Item): boolean {
  if (item.deleted_at) return false;
  return 'type' in rule && item.type === rule.type;
}

export interface FolderCount {
  count: number;
  /** Open readings (Reading list only; 0 elsewhere). */
  unread: number;
}

const counted = (i: Item) => !i.deleted_at && (i.status === 'open' || i.status === 'done');

/**
 * Per folder: its own live items, open or done (not those in subfolders).
 * A smart folder counts by its rule; People counts active person pages.
 */
export function folderCounts(
  folders: Folder[],
  items: Item[],
  pages: Page[],
): Map<string, FolderCount> {
  const out = new Map<string, FolderCount>();
  const live = items.filter(counted);
  for (const f of folders) {
    if (f.deleted_at) continue;
    const rule = f.kind === 'smart' ? readRule(f.rule) : null;
    if (rule && 'pages' in rule) {
      const n = pages.filter(
        (p) => !p.deleted_at && p.kind === 'person' && p.status === 'active',
      ).length;
      out.set(f.id, { count: n, unread: 0 });
      continue;
    }
    const mine = rule
      ? live.filter((i) => smartMatches(rule, i))
      : live.filter((i) => i.folder_id === f.id);
    const unread =
      rule && rule.type === 'reading' ? mine.filter((i) => i.status === 'open').length : 0;
    out.set(f.id, { count: mine.length, unread });
  }
  return out;
}

/** Names of a folder's live subfolders, in sort order, at most `max`. */
export function childNames(folders: Folder[], id: string, max = 3): string[] {
  return folders
    .filter((f) => !f.deleted_at && f.parent_id === id && f.id !== id)
    .sort((a, b) => a.sort_order - b.sort_order)
    .slice(0, max)
    .map((f) => f.name);
}

const NOT_RECENT = new Set<Item['type']>(['fact', 'list_entry']);

/** The newest live items by When, leaving out quick facts and list entries. */
export function recentItems(items: Item[], limit = 10): Item[] {
  return items
    .filter((i) => !i.deleted_at && !NOT_RECENT.has(i.type))
    .sort((a, b) => whenOf(b).localeCompare(whenOf(a)))
    .slice(0, limit);
}

/** Live links per item, counted at both ends. */
export function linkCounts(links: ItemLink[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of links) {
    if (l.deleted_at) continue;
    out.set(l.from_item_id, (out.get(l.from_item_id) ?? 0) + 1);
    out.set(l.to_item_id, (out.get(l.to_item_id) ?? 0) + 1);
  }
  return out;
}
