import { describe, expect, it } from 'vitest';
import { readFiling, readQuestions } from './brainSettings';
import { linkId } from './linkId';

const U = '11111111-1111-4111-8111-111111111111';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';

describe('linkId', () => {
  it('linkId is stable and a valid uuid', async () => {
    const id = await linkId(U, A, B, 'related');
    expect(await linkId(U, A, B, 'related')).toBe(id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await linkId(U, B, A, 'related')).not.toBe(id);
    expect(await linkId(U, A, B, 'source')).not.toBe(id);
  });
});

describe('brain settings', () => {
  it('readFiling defaults to enabled and ask', () => {
    expect(readFiling(undefined)).toEqual({ enabled: true, new_folders: 'ask' });
    expect(readFiling({ filing: 'yes' })).toEqual({ enabled: true, new_folders: 'ask' });
    expect(readFiling({ filing: { enabled: 1, new_folders: 'always' } })).toEqual({
      enabled: true,
      new_folders: 'ask',
    });
    expect(readFiling({ filing: { enabled: false, new_folders: 'auto' } })).toEqual({
      enabled: false,
      new_folders: 'auto',
    });
  });

  it('readQuestions clamps daily_cap to 0–10, default 3', () => {
    expect(readQuestions(undefined)).toEqual({ enabled: true, daily_cap: 3 });
    expect(readQuestions({ questions: { daily_cap: '5' } }).daily_cap).toBe(3);
    expect(readQuestions({ questions: { daily_cap: Number.NaN } }).daily_cap).toBe(3);
    expect(readQuestions({ questions: { daily_cap: 25 } }).daily_cap).toBe(10);
    expect(readQuestions({ questions: { daily_cap: -2 } }).daily_cap).toBe(0);
    expect(readQuestions({ questions: { daily_cap: 0, enabled: false } })).toEqual({
      enabled: false,
      daily_cap: 0,
    });
  });
});
