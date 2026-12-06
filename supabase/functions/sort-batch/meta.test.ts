// Sorting fills metadata (Task 21.2): folder, about, when and related links.
import { assert, assertEquals } from 'jsr:@std/assert@1.0.19';
import { linkId } from '../_shared/brain/linkId.ts';
import type { SortAnswer, SortedItemT, SortMetaT } from '../_shared/schemas/sort.ts';
import { withLinkIds } from './links.ts';
import { ABOUT_MAX, cleanAbout, cleanOccurredAt, MAX_RELATED, planSort } from './plan.ts';

const NOW = new Date('2026-11-09T10:00:00Z');
const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const C1 = 'c0000000-0000-4000-8000-000000002101';
const C2 = 'c0000000-0000-4000-8000-000000002102';
const NOTE = 'a0000000-0000-4000-8000-000000002101';
const WORK = 'f0000000-0000-4000-8000-000000002101';
const INSTANT = 'e0000000-0000-4000-8000-000000002101';
const RULE = 'e0000000-0000-4000-8000-000000002102';
const OWNED = 'e0000000-0000-4000-8000-000000002103';
const rel = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const ctx = {
  now: NOW,
  timeZone: 'Europe/Dublin',
  topics: [],
  lists: [],
  ideas: [],
  folders: [{ id: WORK, name: 'Work', parent_id: null }],
  smartNames: ['Ideas'],
};

const item = (o: Partial<SortedItemT> = {}): SortedItemT => ({
  type: 'task',
  title: 'Send the Q3 numbers to Anna',
  body: null,
  start_at: null,
  end_at: null,
  all_day: false,
  due_at: null,
  rrule: null,
  list_name: null,
  topics: [],
  confidence: 0.9,
  suggest_workshop: false,
  related_idea_title: null,
  quote: '',
  steps: [],
  mentions: [],
  ...o,
});
const meta = (o: Partial<SortMetaT> = {}): SortMetaT => ({
  folder: '',
  new_folder: '',
  about: '',
  occurred_at: '',
  related: [],
  ...o,
});
const result = (capture_id: string, o: Partial<SortAnswer['results'][number]> = {}) => ({
  capture_id,
  items: [item()],
  actions: [],
  leftover: null,
  follow_ups: [],
  proposed_facts: [],
  link_summary: null,
  ...o,
});

Deno.test(
  'items of a capture get its folder, about and occurred_at with meta_status proposed',
  () => {
    const plan = planSort(
      [C1, C2],
      {
        results: [
          result(C1, {
            items: [item(), item({ title: 'Book a room' })],
            meta: meta({
              folder: 'work',
              about: 'Q3 numbers for Anna',
              occurred_at: '2026-11-08T15:00:00+00:00',
            }),
          }),
          // Nothing to show: the items stay pending (I25).
          result(C2, { meta: meta() }),
        ],
      },
      {
        ...ctx,
        captureItems: new Map([
          [
            C1,
            [
              { id: INSTANT, meta_status: 'pending' },
              { id: RULE, meta_status: null },
              { id: OWNED, meta_status: 'confirmed' },
            ],
          ],
        ]),
      },
    );
    const mine = plan.items.filter((i) => i.capture_id === C1);
    assertEquals(
      mine.map((i) => [i.folder_id, i.about, i.occurred_at, i.meta_status]),
      [
        [WORK, 'Q3 numbers for Anna', '2026-11-08T15:00:00.000Z', 'proposed'],
        [WORK, 'Q3 numbers for Anna', '2026-11-08T15:00:00.000Z', 'proposed'],
      ],
    );
    const other = plan.items.find((i) => i.capture_id === C2)!;
    assertEquals([other.folder_id, other.about, other.meta_status], [null, null, 'pending']);
    // The capture's own existing items share it; a confirmed one is left alone (I14).
    assertEquals(plan.meta_updates, [
      {
        item_id: INSTANT,
        folder_id: WORK,
        proposed_folder: null,
        occurred_at: '2026-11-08T15:00:00.000Z',
        about: 'Q3 numbers for Anna',
        topic_names: [],
        mentions: [],
        meta_status: 'proposed',
      },
      {
        item_id: RULE,
        folder_id: WORK,
        proposed_folder: null,
        occurred_at: '2026-11-08T15:00:00.000Z',
        about: 'Q3 numbers for Anna',
        topic_names: [],
        mentions: [],
        meta_status: 'proposed',
      },
    ]);
    assertEquals(plan.new_folders, []);
  },
);

Deno.test('a new folder: proposed in data under ask, planned folders under auto', () => {
  const answer = { results: [result(C1, { meta: meta({ new_folder: 'Work/Clients' }) })] };
  const ask = planSort([C1], answer, ctx);
  assertEquals(
    [ask.items[0]!.folder_id, ask.items[0]!.data.proposed_folder, ask.items[0]!.meta_status],
    [null, 'Work/Clients', 'proposed'],
  );
  const auto = planSort([C1], answer, { ...ctx, filing: { enabled: true, new_folders: 'auto' } });
  assertEquals(
    auto.new_folders.map((f) => [f.name, f.parent_id]),
    [['Clients', WORK]],
  );
  assertEquals(auto.items[0]!.folder_id, auto.new_folders[0]!.id);
  const off = planSort([C1], answer, { ...ctx, filing: { enabled: false, new_folders: 'auto' } });
  assertEquals([off.items[0]!.folder_id, off.items[0]!.meta_status], [null, 'pending']);
});

Deno.test('unknown related ids are dropped', () => {
  const plan = planSort(
    [C1],
    {
      results: [
        result(C1, {
          meta: meta({
            related: [
              { id: rel(1), reason: 'Same report', confidence: 0.9 },
              { id: rel(99), reason: 'Made up', confidence: 0.9 },
            ],
          }),
        }),
      ],
    },
    { ...ctx, related: new Map([[C1, new Set([rel(1), rel(2)])]]) },
  );
  assertEquals(
    plan.links.map((l) => [l.from_item_id, l.to_item_id, l.kind, l.reason, l.confidence, l.id]),
    [[plan.items[0]!.id, rel(1), 'related', 'Same report', 0.9, '']],
  );
  // No candidates at all: every id is dropped.
  const none = planSort(
    [C1],
    {
      results: [
        result(C1, { meta: meta({ related: [{ id: rel(1), reason: '', confidence: 1 }] }) }),
      ],
    },
    ctx,
  );
  assertEquals([none.links, none.items[0]!.meta_status], [[], 'pending']);
});

Deno.test('at most 5 related, never the item itself or another item from the same capture', () => {
  const ids = [INSTANT, ...[1, 1, 2, 3, 4, 5, 6, 7].map(rel)];
  const plan = planSort(
    [C1],
    {
      results: [
        result(C1, {
          meta: meta({ related: ids.map((id) => ({ id, reason: 'x', confidence: 3 })) }),
        }),
      ],
    },
    {
      ...ctx,
      related: new Map([[C1, new Set(ids)]]),
      captureItems: new Map([[C1, [{ id: INSTANT, meta_status: 'pending' }]]]),
    },
  );
  // Only the capture's first item is linked, never to the capture's own items;
  // confidence is kept within 0 to 1.
  assertEquals(
    plan.links.map((l) => [l.from_item_id, l.to_item_id]),
    [1, 2, 3, 4, 5].map((n) => [plan.items[0]!.id, rel(n)]),
  );
  assertEquals(plan.links.length, MAX_RELATED);
  assert(plan.links.every((l) => l.confidence === 1));
});

Deno.test('related links go only from the capture’s first item, new or existing', () => {
  const answer = (items: SortedItemT[]) => ({
    results: [
      result(C1, {
        items,
        meta: meta({ related: [{ id: rel(1), reason: 'x', confidence: 0.5 }] }),
      }),
    ],
  });
  const opts = {
    ...ctx,
    related: new Map([[C1, new Set([rel(1)])]]),
    captureItems: new Map([[C1, [{ id: INSTANT, meta_status: 'pending' }]]]),
  };
  const two = planSort([C1], answer([item(), item({ title: 'Second' })]), opts);
  assertEquals(
    two.links.map((l) => l.from_item_id),
    [two.items[0]!.id],
  );
  // No new items: the capture's existing item is the source.
  const none = planSort([C1], answer([]), {
    ...opts,
    texts: new Map(),
  });
  assertEquals(
    none.links.map((l) => l.from_item_id),
    [INSTANT],
  );
});

Deno.test('about is one line cut to 80 characters', () => {
  const long = `First line\n${'word '.repeat(40)}`;
  const about = cleanAbout(long)!;
  assert(!about.includes('\n'));
  assertEquals(about.length, ABOUT_MAX);
  assert(about.startsWith('First line word'));
  assertEquals(cleanAbout('  '), null);
  // A surrogate pair at the cut is never split.
  const emoji = cleanAbout(`${'a'.repeat(78)}😀😀😀`)!;
  assertEquals(Array.from(emoji).length, ABOUT_MAX);
  assert(emoji.endsWith('😀…'), emoji);
  const plan = planSort([C1], { results: [result(C1, { meta: meta({ about: long }) })] }, ctx);
  assertEquals(plan.items[0]!.about, about);
});

Deno.test('an occurred_at in the future or unreadable is null', () => {
  assertEquals(cleanOccurredAt('2026-11-10T09:00:00+00:00', NOW), null);
  assertEquals(cleanOccurredAt('yesterday', NOW), null);
  assertEquals(cleanOccurredAt('', NOW), null);
  assertEquals(cleanOccurredAt('2026-11-09T09:00:00+01:00', NOW), '2026-11-09T08:00:00.000Z');
  const plan = planSort(
    [C1],
    { results: [result(C1, { meta: meta({ occurred_at: '2030-01-01T00:00:00Z' }) })] },
    ctx,
  );
  assertEquals([plan.items[0]!.occurred_at, plan.items[0]!.meta_status], [null, 'pending']);
});

Deno.test(
  'note results update the note’s own metadata, and items found in it get a derived_from link to it',
  () => {
    const plan = planSort(
      [],
      {
        results: [
          result(`note:${NOTE}`, {
            items: [item({ title: 'Send the report to Trevor' })],
            meta: meta({
              folder: 'Work',
              about: 'Weekly sync notes',
              related: [
                { id: rel(1), reason: 'Last week', confidence: 0.7 },
                { id: NOTE, reason: 'Itself', confidence: 1 },
              ],
            }),
          }),
        ],
      },
      {
        ...ctx,
        notes: [{ id: NOTE, seen_len: 10, seen_hash: 'h' }],
        related: new Map([[`note:${NOTE}`, new Set([rel(1), NOTE])]]),
      },
    );
    const found = plan.items[0]!;
    // Items found in a note keep their own (pending) metadata.
    assertEquals([found.note_id, found.meta_status, found.folder_id], [NOTE, 'pending', null]);
    assertEquals(
      plan.meta_updates.map((m) => [m.item_id, m.folder_id, m.about, m.meta_status]),
      [[NOTE, WORK, 'Weekly sync notes', 'proposed']],
    );
    assertEquals(
      plan.links.map((l) => [l.from_item_id, l.to_item_id, l.kind]),
      [
        [found.id, NOTE, 'derived_from'],
        [NOTE, rel(1), 'related'],
      ],
    );
  },
);

Deno.test('a fact item’s body becomes data.value and its title is the label', () => {
  const plan = planSort(
    [C1],
    {
      results: [
        result(C1, { items: [item({ type: 'fact', title: 'Gym locker', body: ' 4417 ' })] }),
      ],
    },
    ctx,
  );
  const fact = plan.items[0]!;
  assertEquals([fact.type, fact.title, fact.body], ['fact', 'Gym locker', null]);
  assertEquals([fact.data.value, fact.data.secret, fact.data.uses], ['4417', false, 0]);
});

Deno.test('withLinkIds gives every link its linkId', async () => {
  const plan = {
    other: 1,
    links: [
      {
        id: '',
        from_item_id: rel(1),
        to_item_id: rel(2),
        kind: 'related' as const,
        reason: null,
        confidence: 0.5,
      },
      {
        id: '',
        from_item_id: rel(3),
        to_item_id: NOTE,
        kind: 'derived_from' as const,
        reason: null,
        confidence: null,
      },
    ],
  };
  const out = await withLinkIds(plan, USER);
  assertEquals(out.other, 1);
  assertEquals(
    out.links.map((l) => l.id),
    [
      await linkId(USER, rel(1), rel(2), 'related'),
      await linkId(USER, rel(3), NOTE, 'derived_from'),
    ],
  );
  assertEquals(plan.links[0]!.id, '');
});
