import type { Item } from '../schemas/records';

/**
 * Which quick facts a question is about (Task 21.5), on the device only: a
 * fact matches when every word of its label is in the question, or two or
 * more are. Ranked by words matched, a whole label first on a tie. Words are lowercased, at least 3 letters, without stop words.
 */

const STOP = new Set([
  'the',
  'and',
  'for',
  'are',
  'was',
  'what',
  'whats',
  'where',
  'when',
  'which',
  'who',
  'how',
  'with',
  'from',
  'that',
  'this',
  'there',
  'their',
  'our',
  'your',
  'you',
  'my',
  'is',
  'of',
  'to',
  'in',
  'on',
  'at',
  'it',
  'its',
  'can',
  'did',
  'does',
  'have',
  'has',
  'about',
  'again',
]);

export function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[’']/g, '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3 && !STOP.has(w)),
  );
}

export function matchFacts(query: string, facts: Item[], max = 3): Item[] {
  const asked = words(query);
  if (asked.size === 0) return [];
  const scored: { fact: Item; hits: number; whole: boolean }[] = [];
  for (const fact of facts) {
    if (fact.type !== 'fact' || fact.deleted_at) continue;
    const label = [...words(fact.title)];
    if (label.length === 0) continue;
    const hits = label.filter((w) => asked.has(w)).length;
    const whole = hits === label.length;
    if (whole || hits >= 2) scored.push({ fact, hits, whole });
  }
  return scored
    .sort((a, b) => b.hits - a.hits || Number(b.whole) - Number(a.whole))
    .slice(0, max)
    .map((s) => s.fact);
}
