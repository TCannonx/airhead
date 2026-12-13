import { describe, expect, it } from 'vitest';
import { newItem, baseRecord } from '../db/repository';
import type { Folder, ItemLink, Page } from '../schemas/records';
import { childNames, folderCounts, linkCounts, recentItems, smartMatches, whenOf } from './view';

const U = '11111111-1111-4111-8111-111111111111';

const folder = (fields: Partial<Folder> & Pick<Folder, 'name'>): Folder => ({
  ...baseRecord(U),
  parent_id: null,
  icon: null,
  color: null,
  sort_order: 1,
  kind: 'user',
  rule: null,
  ...fields,
});

const link = (from: string, to: string, fields: Partial<ItemLink> = {}): ItemLink => ({
  ...baseRecord(U),
  from_item_id: from,
  to_item_id: to,
  kind: 'related',
  reason: null,
  confidence: null,
  created_by: 'ai',
  ...fields,
});

const page = (fields: Partial<Page> = {}): Page => ({
  ...baseRecord(U),
  kind: 'person',
  key: 'k',
  name: 'Sam',
  summary: '',
  facts: [],
  status: 'active',
  item_count: 0,
  last_item_at: null,
  summary_stale: false,
  summarised_at: null,
  rebuild_requested_at: null,
  collated: {},
  ...fields,
});

describe('folder view helpers', () => {
  it('smartMatches by type', () => {
    const idea = newItem(U, { type: 'idea', title: 'Kite' });
    const task = newItem(U, { type: 'task', title: 'Call' });
    expect(smartMatches({ type: 'idea' }, idea)).toBe(true);
    expect(smartMatches({ type: 'idea' }, task)).toBe(false);
    expect(smartMatches({ type: 'idea' }, { ...idea, deleted_at: '2026-12-01T00:00:00Z' })).toBe(
      false,
    );
    expect(smartMatches({ pages: 'person' }, idea)).toBe(false);
  });

  it('a folder counts its own items; subfolder names show separately', () => {
    const work = folder({ name: 'Work' });
    const subs = ['Clients', 'Admin', 'Hiring', 'Travel'].map((name, i) =>
      folder({ name, parent_id: work.id, sort_order: 4 - i }),
    );
    const gone = folder({ name: 'Old', parent_id: work.id, deleted_at: '2026-12-01T00:00:00Z' });
    const folders = [work, ...subs, gone];
    const items = [
      newItem(U, { type: 'task', title: 'a', folder_id: work.id }),
      newItem(U, { type: 'note', title: 'b', folder_id: work.id, status: 'done' }),
      newItem(U, { type: 'note', title: 'c', folder_id: work.id, status: 'dropped' }),
      newItem(U, {
        type: 'note',
        title: 'd',
        folder_id: work.id,
        deleted_at: '2026-12-01T00:00:00Z',
      }),
      newItem(U, { type: 'note', title: 'e', folder_id: subs[0]?.id ?? null }),
    ];
    expect(folderCounts(folders, items, []).get(work.id)).toEqual({ count: 2, unread: 0 });
    // Sorted by sort_order, at most three, deleted ones left out.
    expect(childNames(folders, work.id)).toEqual(['Travel', 'Hiring', 'Admin']);
  });

  it('Reading list counts unread', () => {
    const reading = folder({ name: 'Reading list', kind: 'smart', rule: { type: 'reading' } });
    const people = folder({ name: 'People', kind: 'smart', rule: { pages: 'person' } });
    const items = [
      newItem(U, { type: 'reading', title: 'a' }),
      newItem(U, { type: 'reading', title: 'b' }),
      newItem(U, { type: 'reading', title: 'c', status: 'done' }),
    ];
    const pages = [page(), page({ status: 'archived' }), page({ kind: 'topic' })];
    const counts = folderCounts([reading, people], items, pages);
    expect(counts.get(reading.id)).toEqual({ count: 3, unread: 2 });
    expect(counts.get(people.id)).toEqual({ count: 1, unread: 0 });
  });

  it('recent excludes facts and list entries and sorts by When', () => {
    const old = newItem(U, { type: 'note', title: 'old', occurred_at: '2026-11-01T09:00:00Z' });
    const mid = {
      ...newItem(U, { type: 'task', title: 'mid' }),
      created_at: '2026-12-01T09:00:00Z',
    };
    const late = newItem(U, { type: 'note', title: 'late', occurred_at: '2026-12-10T09:00:00Z' });
    const fact = newItem(U, { type: 'fact', title: 'Door code' });
    const entry = newItem(U, { type: 'list_entry', title: 'milk' });
    const gone = newItem(U, { type: 'note', title: 'gone', deleted_at: '2026-12-01T00:00:00Z' });
    expect(recentItems([old, mid, late, fact, entry, gone]).map((i) => i.title)).toEqual([
      'late',
      'mid',
      'old',
    ]);
    expect(recentItems([old, mid, late], 2).map((i) => i.title)).toEqual(['late', 'mid']);
  });

  it('When is occurred_at, else the capture time, else created_at', () => {
    const item = {
      ...newItem(U, { type: 'note', title: 'x' }),
      created_at: '2026-12-01T00:00:00Z',
    };
    expect(whenOf(item)).toBe('2026-12-01T00:00:00Z');
    expect(whenOf(item, { captured_at: '2026-11-30T08:00:00Z' })).toBe('2026-11-30T08:00:00Z');
    expect(
      whenOf(
        { ...item, occurred_at: '2026-11-02T08:00:00Z' },
        { captured_at: '2026-11-30T08:00:00Z' },
      ),
    ).toBe('2026-11-02T08:00:00Z');
  });

  it('link counts ignore removed links', () => {
    const counts = linkCounts([
      link('a', 'b'),
      link('a', 'c'),
      link('b', 'c', { deleted_at: '2026-12-01T00:00:00Z' }),
    ]);
    expect(counts.get('a')).toBe(2);
    expect(counts.get('b')).toBe(1);
    expect(counts.get('c')).toBe(1);
  });
});
