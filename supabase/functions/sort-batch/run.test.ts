import { assertEquals, assertRejects } from 'jsr:@std/assert@1.0.19';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';
import { noAI, USER_A, usage } from '../_shared/testing.ts';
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
