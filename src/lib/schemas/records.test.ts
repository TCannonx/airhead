import { describe, expect, it } from 'vitest';
import {
  briefSchema,
  feedSchema,
  folderSchema,
  itemLinkSchema,
  itemSchema,
  leaveBookingSchema,
  schemas,
  SYNC_TABLES,
  aiActionSchema,
  workDaySchema,
} from './records';

const base = {
  id: '11111111-1111-4111-8111-111111111111',
  user_id: '22222222-2222-4222-8222-222222222222',
  created_at: '2026-07-01T09:00:00+00:00',
  updated_at: '2026-07-01T09:00:00+00:00',
  server_updated_at: null,
  deleted_at: null,
};

describe('calendar record schemas (Task 4.1)', () => {
  it('every synced table has a schema', () => {
    expect(Object.keys(schemas).sort()).toEqual([...SYNC_TABLES].sort());
  });

  it('reads leave days whether PostgREST sends a number or a string', () => {
    const row = {
      ...base,
      start_date: '2026-07-14',
      end_date: '2026-07-18',
      start_half: false,
      end_half: true,
      leave_type: 'annual',
      status: 'planned',
      share_us: true,
      days: '4.5',
      note: null,
      capture_id: null,
    };
    expect(leaveBookingSchema.parse(row).days).toBe(4.5);
    expect(leaveBookingSchema.parse({ ...row, days: 3 }).days).toBe(3);
    expect(leaveBookingSchema.parse({ ...row, days: null }).days).toBeNull();
  });

  it('accepts only hex SHA-256 token hashes on feeds', () => {
    const feed = {
      ...base,
      kind: 'us_out',
      name: 'Us',
      colour: null,
      token_hash: 'ab'.repeat(32),
      url: null,
      enabled: true,
      settings: {},
      last_fetched_at: null,
      last_error: null,
    };
    expect(feedSchema.safeParse(feed).success).toBe(true);
    expect(feedSchema.safeParse({ ...feed, token_hash: 'secret-token' }).success).toBe(false);
  });

  it('checks the work location', () => {
    const day = { ...base, date: '2026-07-14', location: 'office', note: null };
    expect(workDaySchema.safeParse(day).success).toBe(true);
    expect(workDaySchema.safeParse({ ...day, location: 'beach' }).success).toBe(false);
  });
});

describe('brief schema (Task 5.1)', () => {
  it('fills content defaults and reads cost as a number', () => {
    const b = briefSchema.parse({
      ...base,
      local_date: '2027-01-10',
      status: 'fallback',
      content: {},
      model: null,
      cost_eur: '0.012300',
    });
    expect(b.content).toEqual({ reflection: null, top3: [], also_today: [], prep: [], plan: null });
    expect(b.cost_eur).toBeCloseTo(0.0123);
  });
});

describe('AI actions (Task 10.2)', () => {
  const row = {
    ...base,
    capture_id: null,
    kind: 'set_leave_remaining',
    status: 'applied',
    reason: null,
    summary: 'Leave left set to 9.5 days',
    quote: '9.5 days left',
    confidence: 0.9,
    payload: {},
    target_table: 'settings',
    target_id: base.user_id,
    before: { opening_used: null },
    after: { opening_used: { '2025-12-01': 11.5 } },
  };
  it('syncs, and checks kind and status', () => {
    expect(SYNC_TABLES).toContain('ai_actions');
    expect(SYNC_TABLES).toContain('follow_ups');
    expect(SYNC_TABLES).toContain('item_plans');
    expect(SYNC_TABLES).toContain('nudges');
    expect(SYNC_TABLES).toContain('day_digests');
    expect(SYNC_TABLES).toContain('month_digests');
    expect(SYNC_TABLES).toContain('pages');
    expect(SYNC_TABLES).toContain('page_items');
    expect(aiActionSchema.parse(row).summary).toBe('Leave left set to 9.5 days');
    expect(() => aiActionSchema.parse({ ...row, kind: 'nope' })).toThrow();
    expect(() => aiActionSchema.parse({ ...row, status: 'maybe' })).toThrow();
  });
});

describe('second-brain data (Task 21.1)', () => {
  const oldItem = {
    ...base,
    capture_id: null,
    type: 'note',
    title: 'From before folders',
    body: null,
    data: {},
    status: 'open',
    due_at: null,
    start_at: null,
    end_at: null,
    all_day: false,
    rrule: null,
    calendar: null,
    series_id: null,
    list_id: null,
    topic_ids: [],
    confidence: null,
    top3_date: null,
    carry_count: 0,
    completed_at: null,
  };

  it('an item row without the new columns still parses', () => {
    expect(itemSchema.safeParse(oldItem).success).toBe(true);
    expect(itemSchema.safeParse({ ...oldItem, meta_status: null, folder_id: null }).success).toBe(
      true,
    );
    expect(
      itemSchema.parse({
        ...oldItem,
        type: 'fact',
        folder_id: base.user_id,
        occurred_at: '2026-07-01T08:00:00+00:00',
        about: 'Bin day',
        meta_status: 'confirmed',
      }).meta_status,
    ).toBe('confirmed');
    expect(itemSchema.safeParse({ ...oldItem, meta_status: 'maybe' }).success).toBe(false);
  });

  it('folders and item links sync and check their kinds', () => {
    expect(SYNC_TABLES.slice(-2)).toEqual(['folders', 'item_links']);
    const folder = {
      ...base,
      name: 'People',
      parent_id: null,
      icon: null,
      color: null,
      sort_order: 3,
      kind: 'smart',
      rule: { pages: 'person' },
    };
    expect(folderSchema.parse(folder).rule).toEqual({ pages: 'person' });
    expect(folderSchema.safeParse({ ...folder, kind: 'magic' }).success).toBe(false);
    const link = {
      ...base,
      from_item_id: base.id,
      to_item_id: base.user_id,
      kind: 'related',
      reason: null,
      confidence: null,
      created_by: 'ai',
    };
    expect(itemLinkSchema.parse(link).created_by).toBe('ai');
    expect(itemLinkSchema.safeParse({ ...link, kind: 'cousin' }).success).toBe(false);
  });
});
