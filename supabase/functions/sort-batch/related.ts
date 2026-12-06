/**
 * Related candidates (Task 21.2): for each capture or note in a sorting batch,
 * the person's existing items that may relate, found by the hybrid search
 * (hybrid_search_for, through the history store). The model may pick related
 * items only from these lists; the planner drops any other id.
 */

/** An existing item offered to the model as possibly related. */
export interface CandidateItem {
  id: string;
  type: string;
  title: string;
  created_at: string;
}

/** At most this many candidates per capture or note. */
export const MAX_CANDIDATES = 5;
/** Searches running at once, and the whole search's time budget. */
export const SEARCH_CONCURRENCY = 5;
export const SEARCH_DEADLINE_MS = 4_000;
/** Characters of a capture's text used as the search query. */
const QUERY_MAX = 500;

const TIMED_OUT = Symbol('timed out');

/**
 * Candidates for each text (keyed by capture id or "note:<id>"): at most 5 per
 * key, once each, never one of `exclude` (the batch's own items), in search
 * order. Searches run at most `concurrency` at a time; a key whose search has
 * not finished by the deadline gets no candidates (the count is logged). A
 * failed search gives that key no candidates; it never fails the batch.
 */
export async function relatedCandidates(
  deps: {
    search(text: string): Promise<{ item_id: string }[]>;
    items(ids: string[]): Promise<CandidateItem[]>;
  },
  texts: Map<string, string>,
  exclude: Set<string>,
  opts: { concurrency?: number; deadlineMs?: number } = {},
): Promise<Map<string, CandidateItem[]>> {
  const concurrency = Math.max(1, opts.concurrency ?? SEARCH_CONCURRENCY);
  const deadline = Date.now() + (opts.deadlineMs ?? SEARCH_DEADLINE_MS);
  const queue = [...texts]
    .map(([key, text]) => [key, text.replace(/\s+/g, ' ').trim().slice(0, QUERY_MAX)] as const)
    .filter(([, query]) => query);
  const idsByKey = new Map<string, string[]>();
  let missed = 0;
  let next = 0;

  const worker = async () => {
    while (next < queue.length) {
      const [key, query] = queue[next++]!;
      const left = deadline - Date.now();
      if (left <= 0) {
        missed += 1;
        continue;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      let hits: { item_id: string }[] | typeof TIMED_OUT;
      try {
        hits = await Promise.race([
          deps.search(query),
          new Promise<typeof TIMED_OUT>((resolve) => {
            timer = setTimeout(() => resolve(TIMED_OUT), left);
          }),
        ]);
      } catch {
        hits = [];
      } finally {
        clearTimeout(timer);
      }
      if (hits === TIMED_OUT) {
        missed += 1;
        continue;
      }
      const ids: string[] = [];
      for (const h of hits) {
        if (!h.item_id || exclude.has(h.item_id) || ids.includes(h.item_id)) continue;
        ids.push(h.item_id);
      }
      if (ids.length) idsByKey.set(key, ids);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  if (missed)
    console.warn(`sort-batch: related search ran out of time for ${missed} of ${queue.length}`);

  const all = [...new Set([...idsByKey.values()].flat())];
  const out = new Map<string, CandidateItem[]>();
  if (!all.length) return out;
  let rows: CandidateItem[] = [];
  try {
    rows = await deps.items(all);
  } catch {
    return out;
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const [key, ids] of idsByKey) {
    const list = ids.flatMap((id) => {
      const r = byId.get(id);
      return r ? [{ id: r.id, type: r.type, title: r.title, created_at: r.created_at }] : [];
    });
    if (list.length) out.set(key, list.slice(0, MAX_CANDIDATES));
  }
  return out;
}
