import { assert, assertEquals } from 'jsr:@std/assert@1.0.19';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';
import type { AIClient, UsageStore } from '../_shared/ai.ts';
import { fakeAI, noAI, USER_A, usage } from '../_shared/testing.ts';
import {
  BACKFILL_BATCH,
  type BackfillAnswer,
  type BackfillItem,
  planBackfill,
  runBackfill,
} from './backfill.ts';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const HOME = '11111111-1111-4111-8111-111111111111';
const WORK = '22222222-2222-4222-8222-222222222222';
const I1 = 'a1a1a1a1-0000-4000-8000-000000000001';
const I2 = 'a1a1a1a1-0000-4000-8000-000000000002';
const OLD = 'a1a1a1a1-0000-4000-8000-0000000000aa';

const folders = [
  { id: HOME, name: 'Home', parent_id: null },
  { id: WORK, name: 'Work', parent_id: null },
];

const item = (id: string, title: string, text = ''): BackfillItem => ({
  id,
  type: 'note',
  title,
  text,
  created_at: '2026-01-02T09:00:00.000Z',
});

const meta = (fields: Partial<BackfillAnswer['results'][number]['meta']> = {}) => ({
  folder: '',
  new_folder: '',
  about: '',
  occurred_at: '',
  related: [],
  ...fields,
});

const ctx = (filing: 'ask' | 'auto' = 'ask', related = new Map<string, Set<string>>()) => ({
  folders,
  smartNames: ['Ideas', 'People'],
  filing: { enabled: true, new_folders: filing },
  related,
  now: NOW,
});

Deno.test(
  'backfill: items are stamped confirmed with folder, about, when, tags, people and links',
  () => {
    const plan = planBackfill(
      [item(I1, 'Boiler warranty papers', 'In the drawer')],
      {
        results: [
          {
            item_id: I1,
            meta: meta({
              folder: 'Home',
              about: 'Where the boiler warranty is kept',
              occurred_at: '2025-03-01T10:00:00+00:00',
              related: [{ id: OLD, reason: 'Same boiler', confidence: 0.8 }],
            }),
            topics: ['Boiler', ' boiler ', 'House'],
            mentions: [{ kind: 'person', name: 'Pat' }],
          },
        ],
      },
      ctx('ask', new Map([[I1, new Set([OLD])]])),
    );
    assertEquals(plan.meta_updates, [
      {
        item_id: I1,
        folder_id: HOME,
        proposed_folder: null,
        occurred_at: '2025-03-01T10:00:00.000Z',
        about: 'Where the boiler warranty is kept',
        topic_names: ['Boiler', 'House'],
        mentions: [{ kind: 'person', name: 'Pat' }],
        meta_status: 'confirmed',
      },
    ]);
    assertEquals(plan.links, [
      {
        id: '',
        from_item_id: I1,
        to_item_id: OLD,
        kind: 'related',
        reason: 'Same boiler',
        confidence: 0.8,
      },
    ]);
  },
);

Deno.test('backfill: every item sent is stamped, even when the answer skips it', () => {
  const plan = planBackfill([item(I1, 'One'), item(I2, 'Two')], { results: [] }, ctx());
  assertEquals(
    plan.meta_updates.map((m) => [m.item_id, m.meta_status, m.folder_id, m.about]),
    [
      [I1, 'confirmed', null, null],
      [I2, 'confirmed', null, null],
    ],
  );
});

Deno.test(
  'backfill: unknown related ids and folders are dropped; under ask no proposal is made',
  () => {
    const plan = planBackfill(
      [item(I1, 'Car insurance')],
      {
        results: [
          {
            item_id: I1,
            meta: meta({
              folder: 'Garage',
              new_folder: 'Home/Car',
              related: [{ id: 'not-a-candidate', reason: 'x', confidence: 1 }],
            }),
            topics: [],
            mentions: [],
          },
          // An answer for an item that was never sent changes nothing.
          { item_id: 'stranger', meta: meta({ folder: 'Home' }), topics: [], mentions: [] },
        ],
      },
      ctx('ask', new Map([[I1, new Set([OLD])]])),
    );
    assertEquals(plan.meta_updates.length, 1);
    assertEquals(plan.meta_updates[0]!.folder_id, null);
    assertEquals(plan.meta_updates[0]!.proposed_folder, null);
    assertEquals(plan.new_folders, []);
    assertEquals(plan.links, []);
  },
);

Deno.test('backfill: under auto a new folder is created', () => {
  const plan = planBackfill(
    [item(I1, 'Car insurance'), item(I2, 'Car tax')],
    {
      results: [
        { item_id: I1, meta: meta({ new_folder: 'Home/Car' }), topics: [], mentions: [] },
        { item_id: I2, meta: meta({ new_folder: 'Home/Car' }), topics: [], mentions: [] },
      ],
    },
    ctx('auto'),
  );
  // Both notes land in one new "Car" under the existing Home.
  assertEquals(plan.new_folders.length, 1);
  assertEquals(plan.new_folders[0]!.name, 'Car');
  assertEquals(plan.new_folders[0]!.parent_id, HOME);
  assertEquals(
    plan.meta_updates.map((m) => m.folder_id),
    [plan.new_folders[0]!.id, plan.new_folders[0]!.id],
  );
});

// --- runBackfill against a scripted db ---------------------------------------

interface Row {
  id: string;
  type: string;
  title: string;
  body: string | null;
  data: Record<string, unknown>;
  capture_id: string | null;
  created_at: string;
  note_doc: { kind: string; doc: Record<string, unknown> } | null;
  draft: Record<string, unknown> | null;
}

const row = (fields: Partial<Row>): Row => ({
  id: I1,
  type: 'note',
  title: 'Note',
  body: null,
  data: {},
  capture_id: null,
  created_at: '2026-01-02T09:00:00.000Z',
  note_doc: null,
  draft: null,
  ...fields,
});

function fakeDb(opts: {
  items: Row[];
  captures?: { id: string; text: string | null }[];
  settings?: Record<string, unknown>;
}) {
  const rpcs: [string, Record<string, unknown>][] = [];
  const updates: [string, Record<string, unknown>, unknown[][]][] = [];
  const data = (table: string) =>
    table === 'folders'
      ? folders.map((f) => ({ ...f, kind: 'user' }))
      : table === 'captures'
        ? (opts.captures ?? [])
        : [];
  const db = {
    from: (table: string) => {
      const calls: unknown[][] = [];
      let update: Record<string, unknown> | null = null;
      const chain: unknown = new Proxy(() => chain, {
        get: (_t, prop) => {
          if (prop === 'then')
            return (ok: (v: unknown) => unknown) => {
              if (update) updates.push([table, update, calls]);
              return Promise.resolve({ data: update ? null : data(table), error: null }).then(ok);
            };
          if (prop === 'maybeSingle')
            return () =>
              Promise.resolve({
                data: table === 'settings' ? { data: opts.settings ?? {} } : null,
                error: null,
              });
          return (...args: unknown[]) => {
            if (prop === 'update') update = args[0] as Record<string, unknown>;
            calls.push([String(prop), ...args]);
            return chain;
          };
        },
      });
      return chain;
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcs.push([name, args]);
      if (name === 'backfill_items') return Promise.resolve({ data: opts.items, error: null });
      if (name === 'apply_item_meta')
        return Promise.resolve({
          data: {
            updated: ((args.p_plan as { meta_updates: unknown[] }).meta_updates ?? []).length,
          },
          error: null,
        });
      if (name === 'mark_meta_pending')
        return Promise.resolve({ data: (args.p_ids as unknown[]).length, error: null });
      return Promise.resolve({ data: [], error: null });
    },
  } as unknown as SupabaseClient;
  return { db, rpcs, updates };
}

const answer = (results: BackfillAnswer['results']): BackfillAnswer => ({ results });

Deno.test('backfill: no follow-ups', async () => {
  const x = fakeDb({ items: [row({ title: 'Boiler warranty papers', body: 'In the drawer' })] });
  const ai = fakeAI(
    answer([{ item_id: I1, meta: meta({ folder: 'Home' }), topics: [], mentions: [] }]),
  );
  const recs: Record<string, unknown>[] = [];
  const store: UsageStore = {
    ...usage,
    record: (r) => (recs.push(r as unknown as Record<string, unknown>), usage.record(r)),
  };
  const out = await runBackfill({ db: x.db, ai: ai.ai, store, now: NOW }, USER_A);
  assertEquals(out, { sent: 1, updated: 1, failure: null });
  const [, args] = x.rpcs.find(([n]) => n === 'apply_item_meta')!;
  const plan = args.p_plan as Record<string, unknown>;
  assertEquals(Object.keys(plan).sort(), ['links', 'meta_updates', 'new_folders']);
  assertEquals((plan.meta_updates as { folder_id: string }[])[0]!.folder_id, HOME);
  assertEquals(x.rpcs[0], ['backfill_items', { p_user: USER_A, p_limit: BACKFILL_BATCH }]);
  // The call: its own task, low effort, the backfill prompt.
  assertEquals(recs[0]!.task, 'backfill_meta');
  const call = ai.calls[0]!;
  assert(JSON.stringify(call.system).includes('You file a person'));
  assertEquals((call.output_config as { effort?: string }).effort, 'low');
});

Deno.test('backfill: a secret fact is sent as its label only', async () => {
  const x = fakeDb({
    items: [
      row({ type: 'fact', title: 'Door code', data: { value: '4821#', secret: true } }),
      row({ id: I2, type: 'note', title: 'Alarm', body: 'the alarm code is 9911' }),
    ],
  });
  const ai = fakeAI(answer([]));
  await runBackfill({ db: x.db, ai: ai.ai, store: usage, now: NOW }, USER_A);
  const body = JSON.stringify(ai.calls[0]!.messages);
  assert(body.includes('Door code'));
  assert(!body.includes('4821'), 'a secret value reached the AI');
  assert(!body.includes('9911'), 'a secret in older text reached the AI');
});

Deno.test('backfill: a secret in an older capture is masked where it is kept', async () => {
  const CAP = 'cccccccc-0000-4000-8000-000000000001';
  const x = fakeDb({
    items: [row({ title: 'Alarm', capture_id: CAP })],
    captures: [{ id: CAP, text: 'alarm code is 9911' }],
  });
  await runBackfill({ db: x.db, ai: fakeAI(answer([])).ai, store: usage, now: NOW }, USER_A);
  const masked = x.updates.find(([t]) => t === 'captures');
  assert(masked, 'the capture text was not masked');
  assert(!String(masked[1].text).includes('9911'));
});

Deno.test('backfill: ink notes without text are marked pending without an AI call', async () => {
  const x = fakeDb({
    items: [
      row({
        title: 'Sketch',
        data: { doc_kind: 'ink' },
        note_doc: { kind: 'ink', doc: { pages: [{ strokes: [] }] } },
      }),
    ],
  });
  const ai = noAI();
  const out = await runBackfill({ db: x.db, ai: ai.ai, store: usage, now: NOW }, USER_A);
  assertEquals(ai.calls.length, 0);
  assertEquals(
    x.rpcs.filter(([n]) => n === 'mark_meta_pending'),
    [['mark_meta_pending', { p_user: USER_A, p_ids: [I1] }]],
  );
  assertEquals(out, { sent: 0, updated: 0, failure: null });
});

Deno.test('backfill: cap reached is not a failure', async () => {
  const capped: UsageStore = {
    ...usage,
    monthlyCapEur: () => Promise.resolve(1),
    monthToDateEur: () => Promise.resolve(5),
  };
  const x = fakeDb({ items: [row({ title: 'Boiler', body: 'serviced' })] });
  const out = await runBackfill({ db: x.db, ai: noAI().ai, store: capped, now: NOW }, USER_A);
  assertEquals(out.failure, null);
  assertEquals(out.updated, 0);
  assertEquals(
    x.rpcs.filter(([n]) => n === 'apply_item_meta'),
    [],
  );
});

Deno.test('backfill: an API timeout is a failure the ledger retries', async () => {
  const x = fakeDb({ items: [row({ title: 'Boiler', body: 'serviced' })] });
  const ai = {
    messages: {
      parse: () => Promise.reject(Object.assign(new Error('slow'), { name: 'TimeoutError' })),
    },
  } as unknown as AIClient;
  const out = await runBackfill({ db: x.db, ai, store: usage, now: NOW }, USER_A);
  assertEquals(out.failure, 'timeout');
  assertEquals(
    x.rpcs.filter(([n]) => n === 'apply_item_meta'),
    [],
  );
});

Deno.test('backfill: nothing eligible makes no call', async () => {
  const x = fakeDb({ items: [] });
  const ai = noAI();
  const out = await runBackfill({ db: x.db, ai: ai.ai, store: usage, now: NOW }, USER_A);
  assertEquals(out, { sent: 0, updated: 0, failure: null });
  assertEquals(ai.calls.length, 0);
});
