import { describe, expect, it } from 'vitest';
import { newItem } from '../db/repository';
import { matchFacts } from './match';

const U = '11111111-1111-4111-8111-111111111111';
const fact = (title: string) =>
  newItem(U, { type: 'fact', title, data: { value: 'x', secret: false, uses: 0 } });

describe('matchFacts (Task 21.5)', () => {
  const office = fact('Office door code');
  const wifi = fact('Wifi password');
  const door = fact('Door code');

  it('matches when every label word is in the question, or two or more are', () => {
    expect(matchFacts("What's the office door code?", [office, wifi])).toEqual([office]);
    expect(matchFacts('door code', [door])).toEqual([door]);
    // Two of three label words are enough; ranked by words matched.
    expect(matchFacts('the door code for the gym', [office, door, wifi])).toEqual([door, office]);
  });

  it('ignores short and stop words, and non-facts', () => {
    const gym = fact('The gym');
    // "the" is a stop word, so only "gym" counts; a label of only stop words never matches.
    expect(matchFacts('the code', [gym, fact('The')])).toEqual([]);
    expect(matchFacts('gym hours', [gym])).toEqual([gym]);
    expect(matchFacts('password', [newItem(U, { type: 'note', title: 'Wifi password' })])).toEqual(
      [],
    );
    expect(matchFacts('', [door])).toEqual([]);
  });

  it('returns at most max results', () => {
    const many = ['Door code A', 'Door code B', 'Door code C', 'Door code D'].map(fact);
    expect(matchFacts('door code', many)).toHaveLength(3);
    expect(matchFacts('door code', many, 2)).toHaveLength(2);
  });
});
