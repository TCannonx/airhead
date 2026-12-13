import { captureSecret } from '../brain/secretFact';
import type { Capture, FollowUp } from '../schemas/records';
import type { AirheadDb } from './db';
import { newSecretFact } from './captures';
import { baseRecord, newCapture, save, update } from './repository';

/**
 * Questions Airhead asks about a note (Task 12.2). Answering never blocks: an
 * answer is the person's own words, saved as a capture linked to the question,
 * and the next sorting batch acts on it. Dismissing counts as a correction.
 * Every write is an ordinary local edit, so it works offline and syncs.
 */

/** Open questions, newest first (optionally only those about one item). */
export async function openFollowUps(db: AirheadDb, itemId?: string): Promise<FollowUp[]> {
  const rows = itemId
    ? await db.follow_ups.where('item_id').equals(itemId).toArray()
    : await db.follow_ups.where('status').equals('open').toArray();
  return rows
    .filter((f) => f.status === 'open' && !f.deleted_at)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Answers a question: it is marked answered and the answer becomes a capture
 * (payload.follow_up_id, the question and the item id) for the next batch.
 * Returns the capture, or null for an empty answer or a question no longer open.
 */
export async function answerFollowUp(
  db: AirheadDb,
  userId: string,
  id: string,
  answer: string,
): Promise<Capture | null> {
  const typed = answer.trim();
  const f = await db.follow_ups.get(id);
  if (!typed || !f || f.status !== 'open' || f.deleted_at) return null;
  // A secret answer ("door code 4821#") is kept as a secret fact, as a capture
  // is (Task 21.3): the answer and the capture hold only the label, or, for an
  // answer of several lines, its words with the value masked.
  const secret = captureSecret({ text: typed });
  const text = secret ? secret.text : typed;
  await update(db, 'follow_ups', id, { status: 'answered', answer: text });
  const capture = newCapture(userId, {
    text,
    payload: {
      follow_up_id: f.id,
      question: f.question,
      item_id: f.item_id,
      round: f.round,
    },
  });
  if (!secret) return save(db, 'captures', capture);
  const fact = newSecretFact(userId, secret, capture.id);
  capture.payload = { ...capture.payload, fact_item_id: fact.id };
  // One local transaction: never a capture pointing at a fact that was not saved.
  return db.transaction('rw', db.captures, db.items, db.outbox, async () => {
    await save(db, 'items', fact);
    return save(db, 'captures', capture);
  });
}

/** Dismisses a question; it counts as a correction ("not useful"). */
export async function dismissFollowUp(db: AirheadDb, userId: string, id: string): Promise<void> {
  const f = await db.follow_ups.get(id);
  if (!f || f.status !== 'open') return;
  await update(db, 'follow_ups', id, { status: 'dismissed' });
  await save(db, 'corrections', {
    ...baseRecord(userId),
    capture_id: f.capture_id,
    from_value: { follow_up: f.question },
    to_value: { follow_up: 'dismissed', reason: 'not useful' },
  });
}
