import { assertEquals } from 'jsr:@std/assert@1.0.19';
import { type CandidateItem, relatedCandidates } from './related.ts';

const row = (id: string): CandidateItem => ({
  id,
  type: 'task',
  title: `Item ${id}`,
  created_at: '2026-11-01T10:00:00Z',
});

Deno.test(
  'candidates are deduped by item, capped at 5 and exclude the batch’s own items',
  async () => {
    const queries: string[] = [];
    const asked: string[][] = [];
    const out = await relatedCandidates(
      {
        search: (text) => {
          queries.push(text);
          if (text.startsWith('boom')) return Promise.reject(new Error('search failed'));
          return Promise.resolve(
            ['own', 'a', 'a', 'b', 'c', 'gone', 'd', 'e', 'f', 'g'].map((item_id) => ({ item_id })),
          );
        },
        items: (ids) => {
          asked.push(ids);
          return Promise.resolve(ids.filter((id) => id !== 'gone').map(row));
        },
      },
      new Map([
        ['c1', 'Fix the boiler\nagain'],
        ['note:n1', 'boom'],
        ['c2', '   '],
      ]),
      new Set(['own']),
    );
    assertEquals(queries, ['Fix the boiler again', 'boom']);
    // One look-up for every id once, the batch's own item never among them.
    assertEquals(asked, [['a', 'b', 'c', 'gone', 'd', 'e', 'f', 'g']]);
    assertEquals(
      out.get('c1')?.map((c) => c.id),
      ['a', 'b', 'c', 'd', 'e'],
    );
    assertEquals([out.has('note:n1'), out.has('c2')], [false, false]);
  },
);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

Deno.test('related search runs at most 5 at a time', async () => {
  let running = 0;
  let most = 0;
  const texts = new Map(Array.from({ length: 12 }, (_, i) => [`c${i}`, `text ${i}`]));
  const out = await relatedCandidates(
    {
      search: async () => {
        running += 1;
        most = Math.max(most, running);
        await wait(5);
        running -= 1;
        return [{ item_id: 'x' }];
      },
      items: (ids) => Promise.resolve(ids.map(row)),
    },
    texts,
    new Set(),
  );
  assertEquals(most, 5);
  assertEquals(out.size, 12);
});

Deno.test('keys the search does not reach by the deadline get no candidates', async () => {
  const texts = new Map(Array.from({ length: 4 }, (_, i) => [`c${i}`, `text ${i}`]));
  const warn = console.warn;
  const warned: string[] = [];
  console.warn = (m: string) => warned.push(m);
  try {
    const out = await relatedCandidates(
      {
        // Each search takes 40 ms: one at a time, only the first finishes within 60 ms.
        search: async (text) => {
          await wait(40);
          return [{ item_id: `i-${text.slice(-1)}` }];
        },
        items: (ids) => Promise.resolve(ids.map(row)),
      },
      texts,
      new Set(),
      { concurrency: 1, deadlineMs: 60 },
    );
    assertEquals([...out.keys()], ['c0']);
    assertEquals(warned, ['sort-batch: related search ran out of time for 3 of 4']);
    // The search that ran out of time finishes in the background; let it.
    await wait(50);
  } finally {
    console.warn = warn;
  }
});
