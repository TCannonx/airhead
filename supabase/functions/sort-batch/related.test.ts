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
