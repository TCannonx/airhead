/**
 * Task 21.3 (I1): every store that reads items for an AI call never hands
 * over a quick fact's value. Each store runs against an in-memory database
 * that applies the store's own eq / neq / in / is filters (range, order and
 * limit filters are ignored, so more rows pass, never fewer). A secret fact
 * sits next to a row each store does read, which proves the store ran.
 */
import { assert, assertEquals } from 'jsr:@std/assert@1.0.19';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';
import { supabaseBriefStore } from '../morning-brief/store.ts';
import { supabasePageSummaryStore } from '../page-summary/store.ts';
import { supabasePlanStore } from '../plan-day/store.ts';
import { supabaseScoutStore } from '../scout/store.ts';
import { supabaseReviewStore } from '../weekly-review/store.ts';

const USER = '11111111-1111-4111-8111-111111111111';
const SECRET = 'S3CR3T-4821';
const FACT = 'f0000000-0000-4000-8000-000000000001';
const PAGE = 'p0000000-0000-4000-8000-000000000001';
const TODAY = '2026-12-06';

type Row = Record<string, unknown>;

/** A read-only database of `tables` that applies eq, neq, in and is filters. */
function memoryDb(tables: Record<string, Row[]>): SupabaseClient {
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
    const add = (f: (r: Row) => boolean) => {
      filters.push(f);
      return chain;
    };
    const methods: Record<string, unknown> = {
      eq: (c: string, v: unknown) => add((r) => r[c] === v),
      neq: (c: string, v: unknown) => add((r) => r[c] !== v),
      in: (c: string, vs: unknown[]) => add((r) => vs.includes(r[c])),
      is: (c: string, v: unknown) => add((r) => (r[c] ?? null) === v),
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      single: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
        Promise.resolve({ data: rows(), error: null }).then(ok, bad),
    };
    // select, order, limit, gte, lt, not, or…: ignored (more rows pass, never fewer).
    const chain: unknown = new Proxy(methods, {
      get: (t, prop: string) => (prop in t ? t[prop] : () => chain),
    });
    return chain;
  };
  return {
    from,
    rpc: () => Promise.resolve({ data: [], error: null }),
  } as unknown as SupabaseClient;
}

const base = { user_id: USER, deleted_at: null, status: 'open', created_at: `${TODAY}T08:00:00Z` };
const secretFact: Row = {
  ...base,
  id: FACT,
  type: 'fact',
  title: 'Door code',
  body: SECRET,
  data: { value: SECRET, secret: true, uses: 0, link: { summary: SECRET } },
  topic_ids: ['t1'],
};

Deno.test('page-summary never reads a quick fact into a page', async () => {
  const db = memoryDb({
    page_items: [
      { page_id: PAGE, item_id: FACT, deleted_at: null },
      { page_id: PAGE, item_id: 'n1', deleted_at: null },
    ],
    items: [
      secretFact,
      { ...base, id: 'n1', type: 'note', title: 'Boiler', body: 'Visible line', data: {} },
    ],
  });
  const lines = await supabasePageSummaryStore(db, USER).items(PAGE, null);
  assertEquals(
    lines.map((l) => l.title),
    ['Boiler'],
  );
  assert(!JSON.stringify(lines).includes(SECRET));
});

Deno.test('scout reads no quick fact', async () => {
  const db = memoryDb({
    items: [secretFact, { ...base, id: 't1', type: 'task', title: 'Fix gate', data: {} }],
  });
  const rows = await supabaseScoutStore(db).items(USER);
  assertEquals(
    rows.map((r) => r.id),
    ['t1'],
  );
  assert(!JSON.stringify(rows).includes(SECRET));
});

Deno.test('plan-day reads no quick fact as reading', async () => {
  const db = memoryDb({
    items: [secretFact, { ...base, id: 'r1', type: 'reading', title: 'Long read', data: {} }],
    topics: [{ id: 't1', name: 'House', user_id: USER, deleted_at: null }],
  });
  const out = await supabasePlanStore(db).reading!(USER);
  assertEquals(
    out!.unread.map((u) => u.item_id),
    ['r1'],
  );
  assert(!JSON.stringify(out).includes(SECRET));
});

Deno.test('weekly-review planner reads no quick fact', async () => {
  const db = memoryDb({
    items: [
      secretFact,
      { ...base, id: 't1', type: 'task', title: 'Fix gate', due_at: `${TODAY}T09:00:00Z` },
    ],
  });
  const out = await supabaseReviewStore(db).planner!(USER, '2026-11-30');
  assert(JSON.stringify(out).includes('Fix gate'));
  assert(!JSON.stringify(out).includes(SECRET));
});

Deno.test('morning-brief shows a planned quick fact by its label only', async () => {
  const db = memoryDb({
    plan_runs: [{ user_id: USER, status: 'ok', kind: 'morning', local_date: TODAY, summary: {} }],
    // Even a fact somehow planned to surface today comes back as its label.
    item_plans: [{ user_id: USER, item_id: FACT, deleted_at: null }],
    items: [secretFact],
  });
  const out = await supabaseBriefStore(db).plan!(USER, TODAY);
  assertEquals(out?.surfacing, [{ item_id: FACT, title: 'Door code' }]);
  assert(!JSON.stringify(out).includes(SECRET));
});
