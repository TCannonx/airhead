import { beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_USER_ID } from '../auth/localAuth';
import { aiActionSchema, type AiAction } from '../schemas/records';
import { captureViewPath } from './captureView';
import { openUserDb } from './db';
import { baseRecord, newCapture, newItem, save } from './repository';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);

function action(o: Partial<AiAction>): AiAction {
  return aiActionSchema.parse({
    ...baseRecord(U),
    capture_id: null,
    kind: 'reschedule_item',
    status: 'applied',
    reason: null,
    summary: 'Dentist moved to Friday',
    quote: 'move the dentist to Friday',
    confidence: 0.9,
    payload: {},
    target_table: 'items',
    target_id: null,
    before: null,
    after: null,
    ...o,
  });
}

beforeEach(async () => {
  await db().delete();
});

describe('captureViewPath (final review I5)', () => {
  it('goes to the item sorted from the capture', async () => {
    const d = db();
    const cap = await save(d, 'captures', newCapture(U, { text: 'call the bank' }));
    const item = await save(
      d,
      'items',
      newItem(U, { type: 'task', title: 'Call the bank', capture_id: cap.id }),
    );
    expect(await captureViewPath(d, cap.id)).toBe(`/library/item/${item.id}`);
  });

  it('goes to the first item an AI action of the capture changed', async () => {
    const d = db();
    const cap = await save(d, 'captures', newCapture(U, { text: 'move the dentist to Friday' }));
    const dentist = await save(d, 'items', newItem(U, { type: 'event', title: 'Dentist' }));
    const later = await save(d, 'items', newItem(U, { type: 'event', title: 'Gym' }));
    await save(
      d,
      'ai_actions',
      action({ capture_id: cap.id, target_table: 'settings', target_id: U }),
    );
    await save(
      d,
      'ai_actions',
      action({ capture_id: cap.id, target_id: dentist.id, created_at: '2026-12-01T09:00:00.000Z' }),
    );
    await save(
      d,
      'ai_actions',
      action({ capture_id: cap.id, target_id: later.id, created_at: '2026-12-01T10:00:00.000Z' }),
    );
    expect(await captureViewPath(d, cap.id)).toBe(`/library/item/${dentist.id}`);
  });

  it('ignores actions that were not applied and falls back to the capture panel', async () => {
    const d = db();
    const cap = await save(d, 'captures', newCapture(U, { text: 'move the dentist to Friday' }));
    const dentist = await save(d, 'items', newItem(U, { type: 'event', title: 'Dentist' }));
    for (const status of ['proposed', 'dismissed', 'undone'] as const)
      await save(d, 'ai_actions', action({ capture_id: cap.id, target_id: dentist.id, status }));
    expect(await captureViewPath(d, cap.id)).toBe(`/library?capture=${cap.id}`);
  });

  it('skips deleted items and falls back to the capture panel', async () => {
    const d = db();
    const cap = await save(d, 'captures', newCapture(U, { text: 'I have 9.5 days left' }));
    const gone = await save(
      d,
      'items',
      newItem(U, { type: 'event', title: 'Gone', deleted_at: '2026-12-01T00:00:00.000Z' }),
    );
    await save(d, 'ai_actions', action({ capture_id: cap.id, target_id: gone.id }));
    await save(
      d,
      'ai_actions',
      action({
        capture_id: cap.id,
        kind: 'set_leave_remaining',
        target_table: 'settings',
        target_id: U,
      }),
    );
    expect(await captureViewPath(d, cap.id)).toBe(`/library?capture=${cap.id}`);
  });

  it('a capture that made nothing goes to the capture panel', async () => {
    const d = db();
    const cap = await save(d, 'captures', newCapture(U, { text: 'kept as written' }));
    expect(await captureViewPath(d, cap.id)).toBe(`/library?capture=${cap.id}`);
  });
});
