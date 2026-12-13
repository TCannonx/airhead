import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1.0.19';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';
import { fakeAI, noAI, USER_A, usage } from '../_shared/testing.ts';
import type { UsageStore } from '../_shared/ai.ts';
import { BATCH_SIZE, runSortBatch } from './run.ts';

const CAPTURES = [
  { id: 'c1', text: 'buy milk', url: null, payload: {} },
  { id: 'c2', text: 'call mum', url: null, payload: {} },
  { id: 'c3', text: '   ', url: null, payload: {} },
];

/** A db whose every table read is empty; rpc calls are recorded and may be scripted. */
function fakeDb(rpcs: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  const calls: [string, Record<string, unknown>][] = [];
  const chain: unknown = new Proxy(() => chain, {
    get: (_t, prop) =>
      prop === 'then'
        ? (ok: (v: unknown) => unknown) => ok({ data: [], error: null })
        : prop === 'maybeSingle'
          ? () => Promise.resolve({ data: null, error: null })
          : () => chain,
    apply: () => chain,
  });
  const db = {
    from: () => chain,
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push([name, args]);
      const handler = rpcs[name];
      return Promise.resolve(handler ? handler(args) : { data: [], error: null });
    },
  } as unknown as SupabaseClient;
  return { db, calls };
}

const capped: UsageStore = {
  ...usage,
  monthlyCapEur: () => Promise.resolve(1),
  monthToDateEur: () => Promise.resolve(5),
};

Deno.test('sort-batch: loads its captures through the claim', async () => {
  const x = fakeDb({ claim_captures_for_sort: () => ({ data: [], error: null }) });
  await runSortBatch({ db: x.db, ai: noAI().ai, store: usage }, USER_A, false);
  assertEquals(x.calls[0], ['claim_captures_for_sort', { p_user: USER_A, p_limit: BATCH_SIZE }]);
});

Deno.test('sort-batch: a failed batch releases its claim', async () => {
  const x = fakeDb({ claim_captures_for_sort: () => ({ data: CAPTURES, error: null }) });
  const out = await runSortBatch({ db: x.db, ai: noAI().ai, store: capped }, USER_A, false);
  assertEquals(out.ok, false);
  assertEquals(out.error_code, 'cap_reached');
  // Every claimed id goes back, including the capture with no text.
  assertEquals(
    x.calls.filter(([n]) => n === 'release_sort_claim'),
    [['release_sort_claim', { p_ids: ['c1', 'c2', 'c3'] }]],
  );
});

Deno.test('sort-batch: an error after the claim releases it and is rethrown', async () => {
  const x = fakeDb({
    claim_captures_for_sort: () => ({ data: CAPTURES, error: null }),
    notes_for_sorting: () => ({ data: null, error: { message: 'boom' } }),
  });
  await assertRejects(
    () => runSortBatch({ db: x.db, ai: noAI().ai, store: usage }, USER_A, false),
    Error,
    'load notes: boom',
  );
  assertEquals(
    x.calls.filter(([n]) => n === 'release_sort_claim').map(([, a]) => a),
    [{ p_ids: ['c1', 'c2', 'c3'] }],
  );
});

Deno.test('sort-batch: a failing release never masks the original error', async () => {
  const x = fakeDb({
    claim_captures_for_sort: () => ({ data: CAPTURES, error: null }),
    notes_for_sorting: () => ({ data: null, error: { message: 'boom' } }),
    release_sort_claim: () => {
      throw new Error('release failed');
    },
  });
  await assertRejects(
    () => runSortBatch({ db: x.db, ai: noAI().ai, store: usage }, USER_A, false),
    Error,
    'load notes: boom',
  );
});

Deno.test('sort-batch: nothing claimed means nothing to release', async () => {
  const x = fakeDb();
  const out = await runSortBatch({ db: x.db, ai: noAI().ai, store: usage }, USER_A, false);
  assertEquals(out.message, 'Nothing to sort.');
  assertEquals(
    x.calls.filter(([n]) => n === 'release_sort_claim'),
    [],
  );
});

// Task 21.2: folders, related candidates and the question budget reach the
// prompt and the plan. Every table read is answered by `table`, from the
// methods the query called; rpc calls by `rpcs`.
type Call = [string, unknown[]];
function scriptedDb(opts: {
  rpcs: Record<string, (args: Record<string, unknown>) => unknown>;
  table: (table: string, calls: Call[]) => unknown;
  single?: (table: string) => unknown;
  /** A read that fails: the error message, or null. */
  errors?: (table: string, calls: Call[]) => string | null;
}) {
  const chains: { table: string; calls: Call[] }[] = [];
  const rpcCalls: [string, Record<string, unknown>][] = [];
  const db = {
    from: (table: string) => {
      const rec = { table, calls: [] as Call[] };
      chains.push(rec);
      const chain: unknown = new Proxy(() => chain, {
        get: (_t, prop) =>
          prop === 'then'
            ? (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
                Promise.resolve(
                  opts.errors?.(table, rec.calls)
                    ? { data: null, error: { message: opts.errors(table, rec.calls) } }
                    : { data: opts.table(table, rec.calls), error: null },
                ).then(ok, bad)
            : prop === 'maybeSingle'
              ? () => Promise.resolve({ data: opts.single?.(table) ?? null, error: null })
              : (...args: unknown[]) => {
                  rec.calls.push([String(prop), args]);
                  return chain;
                },
      });
      return chain;
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push([name, args]);
      const handler = opts.rpcs[name];
      return Promise.resolve(handler ? handler(args) : { data: [], error: null });
    },
  } as unknown as SupabaseClient;
  return { db, chains, rpcCalls };
}

const has = (calls: Call[], method: string, ...args: unknown[]) =>
  calls.some(([m, a]) => m === method && args.every((x, i) => a[i] === x));

const sortResult = (capture_id: string, o: Record<string, unknown> = {}) => ({
  capture_id,
  items: [
    {
      type: 'task',
      title: 'Plan it',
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
      steps: ['One', 'Two'],
      mentions: [],
    },
  ],
  actions: [],
  leftover: null,
  follow_ups: [{ question: 'Who is it for?', options: ['Me'], about_item: 0 }],
  proposed_facts: [],
  link_summary: null,
  meta: { folder: '', new_folder: '', about: '', occurred_at: '', related: [] },
  ...o,
});

const WORK_F = 'f0000000-0000-4000-8000-000000000a01';
const BOILER_ITEM = 'e0000000-0000-4000-8000-000000000a01';

Deno.test(
  'the prompt lists user folders as paths and each capture’s candidates (Task 21.2)',
  async () => {
    const x = scriptedDb({
      rpcs: {
        claim_captures_for_sort: () => ({
          data: [{ id: 'c1', text: 'the boiler is noisy again', url: null, payload: {} }],
          error: null,
        }),
        hybrid_search_for: () => ({ data: [{ item_id: BOILER_ITEM }], error: null }),
        apply_sort_batch: () => ({
          data: { items: 1, captures: 1, links: 0, actions: 0 },
          error: null,
        }),
      },
      table: (table, calls) => {
        if (table === 'folders')
          return [
            { id: WORK_F, name: 'Work', parent_id: null, kind: 'user' },
            { id: 'f2', name: 'Clients', parent_id: WORK_F, kind: 'user' },
            { id: 'f3', name: 'Ideas', parent_id: null, kind: 'smart' },
          ];
        if (table === 'items' && has(calls, 'in', 'id'))
          return [
            {
              id: BOILER_ITEM,
              type: 'task',
              title: 'Boiler service',
              created_at: '2026-10-01T09:00:00Z',
            },
          ];
        return [];
      },
    });
    const ai = fakeAI({
      results: [
        sortResult('c1', {
          follow_ups: [],
          meta: {
            folder: 'Work/Clients',
            new_folder: '',
            about: '',
            occurred_at: '',
            related: [{ id: BOILER_ITEM, reason: 'Same boiler', confidence: 0.8 }],
          },
        }),
      ],
      digest: null,
    });
    const out = await runSortBatch({ db: x.db, ai: ai.ai, store: usage }, USER_A, false);
    assertEquals(out.ok, true);
    const content = (ai.calls[0]!.messages as { content: string }[])[0]!.content;
    assert(content.includes('<folders>\nWork\nWork/Clients\n</folders>'), content);
    assert(!content.includes('Ideas\n'), 'smart folders are not filing targets');
    assert(
      content.includes(`<related for="c1">\n- ${BOILER_ITEM} | task | Boiler service\n</related>`),
      content,
    );
    // The plan files the capture and links its item with a deterministic id.
    const plan = x.rpcCalls.find(([n]) => n === 'apply_sort_batch')![1].p_plan as {
      items: { folder_id: string; meta_status: string }[];
      links: { id: string; to_item_id: string }[];
    };
    assertEquals([plan.items[0]!.folder_id, plan.items[0]!.meta_status], ['f2', 'proposed']);
    assertEquals(plan.links.length, 1);
    assertEquals(plan.links[0]!.to_item_id, BOILER_ITEM);
    assert(/^[0-9a-f-]{36}$/.test(plan.links[0]!.id));
  },
);

Deno.test('questions asked today are counted from local midnight (Task 21.2)', async () => {
  const x = scriptedDb({
    rpcs: {
      claim_captures_for_sort: () => ({
        data: [
          { id: 'c1', text: 'need to sort out the party', url: null, payload: {} },
          { id: 'c2', text: 'need to sort out the trip', url: null, payload: {} },
        ],
        error: null,
      }),
      apply_sort_batch: () => ({
        data: { items: 2, captures: 2, links: 0, actions: 0 },
        error: null,
      }),
    },
    // Two first-round questions were already asked today.
    table: (table, calls) =>
      table === 'follow_ups' && has(calls, 'eq', 'round', 1) ? [{ id: 'q1' }, { id: 'q2' }] : [],
    single: (table) =>
      table === 'settings'
        ? { data: { time_zone: 'America/New_York', questions: { enabled: true, daily_cap: 3 } } }
        : null,
  });
  const ai = fakeAI({ results: [sortResult('c1'), sortResult('c2')], digest: null });
  // 22:00 on 5 December in New York: the local day began at 05:00 UTC that day.
  await runSortBatch(
    { db: x.db, ai: ai.ai, store: usage, now: new Date('2026-12-06T03:00:00Z') },
    USER_A,
    false,
  );
  const today = x.chains.find((c) => c.table === 'follow_ups' && has(c.calls, 'eq', 'round', 1))!;
  assert(has(today.calls, 'gte', 'created_at', '2026-12-05T05:00:00.000Z'), JSON.stringify(today));
  const plan = x.rpcCalls.find(([n]) => n === 'apply_sort_batch')![1].p_plan as {
    follow_ups: { capture_id: string }[];
  };
  assertEquals(
    plan.follow_ups.map((f) => f.capture_id),
    ['c1'],
  );
});

Deno.test(
  'a failed read: no folders means filing off, no count or items means no questions',
  async () => {
    const run = async (failing: (table: string, calls: Call[]) => boolean) => {
      const x = scriptedDb({
        rpcs: {
          claim_captures_for_sort: () => ({
            data: [{ id: 'c1', text: 'need to sort out the party', url: null, payload: {} }],
            error: null,
          }),
          apply_sort_batch: () => ({
            data: { items: 1, captures: 1, links: 0, actions: 0 },
            error: null,
          }),
        },
        table: (table) =>
          table === 'folders' ? [{ id: WORK_F, name: 'Work', parent_id: null, kind: 'user' }] : [],
        errors: (table, calls) => (failing(table, calls) ? 'boom' : null),
      });
      const ai = fakeAI({
        results: [
          sortResult('c1', {
            meta: { folder: 'Work', new_folder: '', about: '', occurred_at: '', related: [] },
          }),
        ],
        digest: null,
      });
      const warn = console.warn;
      const warned: string[] = [];
      console.warn = (m: string) => warned.push(m);
      try {
        await runSortBatch({ db: x.db, ai: ai.ai, store: usage }, USER_A, false);
      } finally {
        console.warn = warn;
      }
      const content = (ai.calls[0]!.messages as { content: string }[])[0]!.content;
      const plan = x.rpcCalls.find(([n]) => n === 'apply_sort_batch')![1].p_plan as {
        items: { folder_id: string | null }[];
        follow_ups: unknown[];
      };
      return { content, plan, warned };
    };

    const ok = await run(() => false);
    assertEquals([ok.plan.items[0]!.folder_id, ok.plan.follow_ups.length], [WORK_F, 1]);

    const noFolders = await run((t) => t === 'folders');
    assert(!noFolders.content.includes('<folders>'));
    assertEquals(noFolders.plan.items[0]!.folder_id, null);
    assertEquals(noFolders.warned, ['sort-batch: could not load folders: boom']);

    const noCount = await run((t, c) => t === 'follow_ups' && has(c, 'eq', 'round', 1));
    assertEquals(noCount.plan.follow_ups, []);

    const noItems = await run((t, c) => t === 'items' && has(c, 'in', 'capture_id'));
    assertEquals(noItems.plan.follow_ups, []);
    assertEquals(noItems.plan.items[0]!.folder_id, WORK_F);
  },
);

Deno.test('no request body contains a secret value (Task 21.3)', async () => {
  const x = scriptedDb({
    rpcs: {
      claim_captures_for_sort: () => ({
        // A Shortcut capture: the device never saw it, so no fact_item_id.
        data: [{ id: 'c1', text: 'wifi pw: Blue-Fox-77', url: null, payload: {} }],
        error: null,
      }),
      hybrid_search_for: () => ({ data: [], error: null }),
      relevant_facts: () => ({ data: [], error: null }),
      apply_sort_batch: () => ({
        data: { items: 1, captures: 1, links: 0, actions: 0 },
        error: null,
      }),
    },
    table: (table, calls) => {
      // An earlier correction about a capture that held a door code.
      if (table === 'corrections')
        return [
          {
            capture_id: 'old1',
            from_value: { type: 'note', title: 'door code 4821#' },
            to_value: { type: 'fact' },
          },
        ];
      if (table === 'captures' && has(calls, 'in', 'id'))
        return [{ id: 'old1', text: 'door code 4821#' }];
      return [];
    },
  });
  const ai = fakeAI({ results: [sortResult('c1')], digest: null });
  const embedded: string[] = [];
  const rows: unknown[] = [];
  const store: UsageStore = {
    ...usage,
    record: (row) => {
      rows.push(row);
      return Promise.resolve();
    },
  };
  const logged: unknown[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = (...a: unknown[]) => logged.push(a);
  try {
    const out = await runSortBatch(
      {
        db: x.db,
        ai: ai.ai,
        store,
        embed: (text) => {
          embedded.push(text);
          return Promise.resolve(Array.from({ length: 384 }, () => 0));
        },
      },
      USER_A,
      false,
    );
    assertEquals(out.ok, true);
  } finally {
    Object.assign(console, saved);
  }
  // Every AI request, embedding, search, usage row and log line: label only.
  const requests = JSON.stringify(ai.calls);
  for (const [what, seen] of [
    ['requests', requests],
    ['embeddings', JSON.stringify(embedded)],
    ['searches', JSON.stringify(x.rpcCalls.filter(([n]) => n !== 'apply_sort_batch'))],
    ['ai_usage', JSON.stringify(rows)],
    ['logs', JSON.stringify(logged)],
  ] as const) {
    assert(!seen.includes('Blue-Fox-77'), `${what} hold the Shortcut secret`);
    assert(!seen.includes('4821'), `${what} hold the corrections secret`);
  }
  assert(requests.includes('fact=\\"true\\"'), 'the capture is sent as a hidden fact');
  assert(requests.includes('Wifi pw') && requests.includes('Door code'), 'labels are sent');
  assert(embedded.length > 0 && rows.length > 0, 'the embed and the usage row did run');

  // The plan: the model's items dropped, one fact item with the value from code.
  const plan = x.rpcCalls.find(([n]) => n === 'apply_sort_batch')![1].p_plan as {
    items: { type: string; title: string; data: Record<string, unknown> }[];
    captures: { id: string; text?: string; fact_item_id?: string }[];
    follow_ups: unknown[];
  };
  assertEquals(
    plan.items.map((i) => [i.type, i.title, i.data.value]),
    [['fact', 'Wifi pw', 'Blue-Fox-77']],
  );
  assertEquals(plan.items.filter((i) => i.type === 'fact').length, 1);
  assertEquals(plan.captures[0]!.text, 'Wifi pw');
  assert(plan.captures[0]!.fact_item_id);
  assertEquals(plan.follow_ups, []);
});

Deno.test('a device-made fact is sent by its label and filed (Task 21.3)', async () => {
  const x = scriptedDb({
    rpcs: {
      claim_captures_for_sort: () => ({
        data: [{ id: 'c1', text: 'Door code', url: null, payload: { fact_item_id: 'fact-1' } }],
        error: null,
      }),
      apply_sort_batch: () => ({
        data: { items: 0, captures: 1, links: 0, actions: 0 },
        error: null,
      }),
    },
    table: (table) =>
      table === 'folders' ? [{ id: WORK_F, name: 'Work', parent_id: null, kind: 'user' }] : [],
  });
  const ai = fakeAI({
    results: [
      sortResult('c1', {
        meta: { folder: 'Work', new_folder: '', about: '', occurred_at: '', related: [] },
      }),
    ],
    digest: null,
  });
  await runSortBatch({ db: x.db, ai: ai.ai, store: usage }, USER_A, false);
  const content = (ai.calls[0]!.messages as { content: string }[])[0]!.content;
  assert(content.includes('<capture id="c1" fact="true">\nDoor code\n</capture>'), content);
  const plan = x.rpcCalls.find(([n]) => n === 'apply_sort_batch')![1].p_plan as {
    items: unknown[];
    meta_updates: { item_id: string; folder_id: string | null }[];
    captures: Record<string, unknown>[];
  };
  assertEquals(plan.items, []);
  assertEquals(
    plan.meta_updates.map((m) => [m.item_id, m.folder_id]),
    [['fact-1', WORK_F]],
  );
  assertEquals(plan.captures, [{ id: 'c1', status: 'sorted' }]);
});

Deno.test(
  'a photo caption or a link with a secret is sorted with the value masked (Task 21.3)',
  async () => {
    const x = scriptedDb({
      rpcs: {
        claim_captures_for_sort: () => ({
          data: [
            {
              id: 'c1',
              text: 'door code 4821#',
              url: null,
              payload: { files: [{ path: 'u/c1.jpg', type: 'image/jpeg' }] },
            },
            { id: 'c2', text: 'wifi pw: Blue-Fox-77', url: 'https://router.example', payload: {} },
          ],
          error: null,
        }),
        hybrid_search_for: () => ({ data: [], error: null }),
        relevant_facts: () => ({ data: [], error: null }),
        apply_sort_batch: () => ({
          data: { items: 4, captures: 2, links: 0, actions: 0 },
          error: null,
        }),
      },
      table: () => [],
    });
    const ai = fakeAI({ results: [sortResult('c1'), sortResult('c2')], digest: null });
    const embedded: string[] = [];
    await runSortBatch(
      {
        db: x.db,
        ai: ai.ai,
        store: usage,
        embed: (text) => {
          embedded.push(text);
          return Promise.resolve(Array.from({ length: 384 }, () => 0));
        },
      },
      USER_A,
      false,
    );
    const requests = JSON.stringify(ai.calls);
    for (const seen of [requests, JSON.stringify(embedded), JSON.stringify(x.rpcCalls.slice(1))]) {
      // The plan holds the values only inside the fact items.
      const outside = seen.replace(/"value":"[^"]*"/g, '');
      assert(!outside.includes('4821') && !outside.includes('Blue-Fox-77'), outside);
    }
    assert(requests.includes('door code •••') && requests.includes('wifi pw: •••'), requests);
    assert(!requests.includes(' fact=\\"true\\">'), 'a masked capture is sorted as usual');
    const plan = x.rpcCalls.find(([n]) => n === 'apply_sort_batch')![1].p_plan as {
      items: { id: string; type: string; title: string; data: Record<string, unknown> }[];
      captures: { id: string; text?: string; fact_item_id?: string }[];
    };
    const facts = plan.items.filter((i) => i.type === 'fact');
    assertEquals(
      facts.map((f) => [f.title, f.data.value]),
      [
        ['Door code', '4821#'],
        ['Wifi pw', 'Blue-Fox-77'],
      ],
    );
    assertEquals(
      plan.captures.map((c) => [c.id, c.text, c.fact_item_id]),
      [
        ['c1', 'door code •••', facts[0]!.id],
        ['c2', 'wifi pw: •••', facts[1]!.id],
      ],
    );
    assertEquals(plan.items.length > facts.length, true, 'the model items are kept');
  },
);

Deno.test('every secret line of a capture is masked, not only the first (Task 21.3)', async () => {
  const x = scriptedDb({
    rpcs: {
      claim_captures_for_sort: () => ({
        data: [
          {
            id: 'c1',
            text: 'buy milk\ndoor code 1111#\nwifi pw: Red-Cat-99',
            url: null,
            payload: {},
          },
        ],
        error: null,
      }),
      hybrid_search_for: () => ({ data: [], error: null }),
      relevant_facts: () => ({ data: [], error: null }),
      apply_sort_batch: () => ({
        data: { items: 2, captures: 1, links: 0, actions: 0 },
        error: null,
      }),
    },
    table: () => [],
  });
  const ai = fakeAI({ results: [sortResult('c1')], digest: null });
  const embedded: string[] = [];
  await runSortBatch(
    {
      db: x.db,
      ai: ai.ai,
      store: usage,
      embed: (text) => {
        embedded.push(text);
        return Promise.resolve(Array.from({ length: 384 }, () => 0));
      },
    },
    USER_A,
    false,
  );
  const requests = JSON.stringify(ai.calls);
  for (const seen of [requests, JSON.stringify(embedded), JSON.stringify(x.rpcCalls.slice(1))]) {
    const outside = seen.replace(/"value":"[^"]*"/g, '');
    assert(!outside.includes('1111#') && !outside.includes('Red-Cat-99'), outside);
  }
  const plan = x.rpcCalls.find(([n]) => n === 'apply_sort_batch')![1].p_plan as {
    captures: { id: string; text?: string }[];
  };
  assertEquals(plan.captures[0]?.text, 'buy milk\ndoor code •••\nwifi pw: •••');
});

Deno.test('a saved page waiting for its summary has its secret masked (Task 21.3)', async () => {
  const x = scriptedDb({
    rpcs: {
      claim_captures_for_sort: () => ({
        data: [{ id: 'c1', text: 'buy milk', url: null, payload: {} }],
        error: null,
      }),
      hybrid_search_for: () => ({ data: [], error: null }),
      relevant_facts: () => ({ data: [], error: null }),
      apply_sort_batch: () => ({
        data: { items: 0, captures: 1, links: 0, actions: 0 },
        error: null,
      }),
    },
    table: (table, calls) =>
      table === 'captures' && has(calls, 'eq', 'payload->>summary_pending')
        ? [
            {
              id: 'l1',
              text: 'router notes https://r.example\nwifi pw: Blue-Fox-77',
              url: 'https://r.example',
              payload: { summary_pending: true, article_text: 'How to set up a router.' },
            },
          ]
        : [],
  });
  const ai = fakeAI({ results: [sortResult('c1'), sortResult('l1')], digest: null });
  const embedded: string[] = [];
  await runSortBatch(
    {
      db: x.db,
      ai: ai.ai,
      store: usage,
      embed: (text) => {
        embedded.push(text);
        return Promise.resolve(Array.from({ length: 384 }, () => 0));
      },
    },
    USER_A,
    false,
  );
  const requests = JSON.stringify(ai.calls);
  assert(ai.calls.length > 0, 'the page was sent');
  assert(requests.includes('wifi pw: •••'), requests);
  for (const seen of [requests, JSON.stringify(embedded), JSON.stringify(x.rpcCalls)])
    assert(!seen.includes('Blue-Fox-77'), seen);
});
