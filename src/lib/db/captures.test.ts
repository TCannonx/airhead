import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCapture, isSimpleCapture } from './captures';
import { undoInstantEvent } from './events';
import { answerFollowUp } from './followUps';
import { baseRecord, save } from './repository';
import { openUserDb, type AirheadDb } from './db';

const USER = '11111111-1111-4111-8111-111111111111';
let db: AirheadDb;

beforeEach(async () => {
  db = openUserDb(`${USER}-captures`);
  await db.open();
});
afterEach(async () => {
  db.close();
  await db.delete();
});

describe('createCapture + free rules', () => {
  it('a link anywhere in the text makes a link capture and a reading item', async () => {
    const { capture: c } = await createCapture(db, USER, {
      text: 'read this https://example.com/x later',
    });
    expect(c).toMatchObject({ kind: 'link', url: 'https://example.com/x' });
    // The free rules handled it: it doesn't wait in the Inbox.
    expect(c.status).toBe('sorted');
    // The original words are kept exactly as typed.
    expect(c.text).toBe('read this https://example.com/x later');

    const items = await db.items.toArray();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: 'reading',
      title: 'Read this later',
      capture_id: c.id,
      status: 'open',
      data: { url: 'https://example.com/x' },
    });
  });

  it('a bare link becomes a reading item titled with the link', async () => {
    const { capture: c } = await createCapture(db, USER, { url: 'https://example.com/article' });
    const [item] = await db.items.toArray();
    expect(item).toMatchObject({
      type: 'reading',
      title: 'https://example.com/article',
      capture_id: c.id,
    });
  });

  it.each([
    'dentist moved to Thursday 4pm',
    'remind me every 2 weeks to text the barber',
    'meeting rescheduled to Friday 10am',
    'off 22-24 Dec',
    'took Friday off',
    'I have 9.5 days annual leave left',
  ])('"%s" waits for AI sorting instead of becoming a new event', async (text) => {
    const { capture: c } = await createCapture(db, USER, { text });
    expect(c.status).toBe('unsorted');
    expect(await db.items.count()).toBe(0);
  });

  it('a plain dated note still becomes an event straight away', async () => {
    const { capture: c, event } = await createCapture(
      db,
      USER,
      {
        text: 'dentist Tue 3pm',
        // A fixed Friday, so "Tue 3pm" is in the future.
      },
      { now: new Date('2026-11-06T10:00:00Z') },
    );
    expect(event?.title).toBe('Dentist');
    expect(c.status).toBe('sorted');
  });

  it.each(['dentist Tue 3pm', 'Quiz every Thursday 8pm-12pm'])(
    '"%s" is simple: its instant event is all there is',
    (text) => expect(isSimpleCapture(text)).toBe(true),
  );

  it.each([
    'Training on Tuesday. Need a reminder to send report to Trevor',
    'Planning Christmas sandwiches every week on a Friday. Still need to plan but keep as a placeholder',
    'dinner with Anna and Tom at the new place in town on Friday 8pm',
    'Gym Tuesday 7pm and then call mum',
  ])('"%s" is not simple', (text) => expect(isSimpleCapture(text)).toBe(false));

  it('a simple dated note keeps its time range and is done', async () => {
    const { capture: c, event } = await createCapture(
      db,
      USER,
      { text: 'Quiz every Thursday 8pm-12pm' },
      { now: new Date('2026-11-06T10:00:00Z') },
    );
    expect(c.status).toBe('sorted');
    expect(c.payload.instant_item_id).toBeUndefined();
    expect(event).toMatchObject({
      title: 'Quiz',
      start_at: '2026-11-12T20:00:00.000Z',
      end_at: '2026-11-13T00:00:00.000Z',
      rrule: 'FREQ=WEEKLY;BYDAY=TH',
    });
  });

  it('a longer dated note shows its event at once but still goes to sorting', async () => {
    const { capture: c, event } = await createCapture(
      db,
      USER,
      { text: 'Training on Tuesday. Need a reminder to send report to Trevor' },
      { now: new Date('2026-11-06T10:00:00Z') },
    );
    expect(event?.type).toBe('event');
    expect(event?.capture_id).toBe(c.id);
    expect(c.status).toBe('unsorted');
    expect(c.sorted_at).toBeNull();
    expect(c.payload.instant_item_id).toBe(event?.id);
    expect(await db.items.count()).toBe(1);
    expect((await db.captures.get(c.id))?.payload.instant_item_id).toBe(event?.id);
  });

  it('undoing the instant event of a longer note forgets it', async () => {
    const { capture: c, event } = await createCapture(
      db,
      USER,
      { text: 'Training on Tuesday. Need a reminder to send report to Trevor' },
      { now: new Date('2026-11-06T10:00:00Z') },
    );
    await undoInstantEvent(db, event?.id ?? '');
    const after = await db.captures.get(c.id);
    expect(after?.status).toBe('unsorted');
    expect(after?.payload.instant_item_id).toBeUndefined();
  });

  it('plain text creates no item yet (it waits for sorting)', async () => {
    await createCapture(db, USER, { text: 'buy milk' });
    expect(await db.items.count()).toBe(0);
  });
});

describe('every link, wherever it is (Task 16.1)', () => {
  it('a note with two links makes two reading items and keeps the rest for sorting', async () => {
    const { capture } = await createCapture(db, USER, {
      text: 'For the trip see https://a.example/hotels and https://b.example/trains?utm_source=x, need to book by Friday',
    });
    const reading = await db.items.where('type').equals('reading').toArray();
    expect(reading.map((r) => r.data.url).sort()).toEqual([
      'https://a.example/hotels',
      'https://b.example/trains?utm_source=x',
    ]);
    expect(reading.every((r) => r.capture_id === capture.id)).toBe(true);
    expect(capture.status).toBe('unsorted');
  });

  it('a link on its own is sorted at once', async () => {
    const { capture } = await createCapture(db, USER, { text: 'https://a.example/post' });
    expect(capture.status).toBe('sorted');
  });

  it('the same link saved twice joins the first item and records the second capture', async () => {
    const first = await createCapture(db, USER, { text: 'https://www.a.example/post/' });
    const second = await createCapture(db, USER, {
      text: 'again https://a.example/post?utm_campaign=z',
    });
    const reading = await db.items.where('type').equals('reading').toArray();
    expect(reading).toHaveLength(1);
    expect(reading[0]?.data.captures).toEqual([first.capture.id, second.capture.id]);
  });
});

describe('secret facts (Task 21.3)', () => {
  it('a door code capture saves a secret fact and keeps only the label', async () => {
    const { capture, fact, event, ruleItem } = await createCapture(db, USER, {
      text: 'door code 4821#',
    });
    expect(capture.text).toBe('Door code');
    expect(capture.status).toBe('unsorted');
    expect(capture.payload.fact_item_id).toBe(fact?.id);
    expect(JSON.stringify(capture)).not.toContain('4821');
    // The stored capture row (what syncs and what sorting reads) has no value either.
    expect(JSON.stringify(await db.captures.get(capture.id))).not.toContain('4821');
    expect(event).toBeNull();
    expect(ruleItem).toBeNull();
    expect(fact).toMatchObject({
      type: 'fact',
      title: 'Door code',
      capture_id: capture.id,
      body: null,
      data: { value: '4821#', secret: true, uses: 0 },
      meta_status: 'pending',
    });
  });

  it('the fact is there offline at once', async () => {
    // Offline: the network is gone and any request would throw.
    const fetchSpy = vi.fn(() => Promise.reject(new Error('offline')));
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const { fact } = await createCapture(db, USER, { text: 'wifi pw: Blue-Fox-77' });
      // Read straight back from the device database, with no network call made.
      const stored = await db.items.get(fact?.id ?? '');
      expect(stored).toMatchObject({
        type: 'fact',
        title: 'Wifi pw',
        data: { value: 'Blue-Fox-77', secret: true, uses: 0 },
      });
      expect(await db.items.where('type').equals('fact').count()).toBe(1);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a photo caption or a shared link with a secret keeps its words, the value masked', async () => {
    const photo = await createCapture(db, USER, {
      text: 'door code 4821#',
      photo: new Blob(['jpegbytes'], { type: 'image/jpeg' }),
    });
    expect(photo.capture.kind).toBe('image');
    expect(photo.capture.text).toBe('door code •••');
    expect(photo.capture.payload.fact_item_id).toBe(photo.fact?.id);
    expect(photo.fact).toMatchObject({
      type: 'fact',
      title: 'Door code',
      data: { value: '4821#', secret: true, uses: 0 },
    });

    const shared = await createCapture(db, USER, {
      text: 'wifi pw: Blue-Fox-77',
      url: 'https://router.example/setup',
    });
    expect(shared.capture.text).toBe('wifi pw: •••');
    expect(shared.capture.url).toBe('https://router.example/setup');
    expect(shared.fact?.data).toEqual({ value: 'Blue-Fox-77', secret: true, uses: 0 });

    // No stored capture, and no other item (the reading item), holds a value.
    const rest = [
      ...(await db.captures.toArray()),
      ...(await db.items.where('type').notEqual('fact').toArray()),
    ];
    expect(JSON.stringify(rest)).not.toContain('4821');
    expect(JSON.stringify(rest)).not.toContain('Blue-Fox-77');
  });

  it('an ordinary note is never a secret fact', async () => {
    const plain = await createCapture(db, USER, { text: 'call John about the door code tomorrow' });
    expect(plain.fact).toBeNull();
    expect(plain.capture.text).toBe('call John about the door code tomorrow');
    // A link where the value would be is not a secret.
    const linked = await createCapture(db, USER, {
      text: 'door code https://a.example/x1',
    });
    expect(linked.fact).toBeNull();
    expect(await db.items.where('type').equals('fact').count()).toBe(0);
  });

  it('a secret answer to a question is kept as a fact, the answer holds the label', async () => {
    const q = await save(db, 'follow_ups', {
      ...baseRecord(USER),
      capture_id: null,
      note_id: null,
      item_id: null,
      question: 'What is the code?',
      options: [],
      status: 'open',
      answer: null,
      round: 1,
    });
    const capture = await answerFollowUp(db, USER, q.id, 'gate code 7788#');
    expect(capture?.text).toBe('Gate code');
    expect((await db.follow_ups.get(q.id))?.answer).toBe('Gate code');
    const fact = await db.items.get(String(capture?.payload.fact_item_id));
    expect(fact?.data).toEqual({ value: '7788#', secret: true, uses: 0 });
    expect(JSON.stringify([capture, await db.follow_ups.get(q.id)])).not.toContain('7788');
  });
});

describe('secret facts in several lines (Task 21.3, fix round 3)', () => {
  it('a typed capture of several lines keeps its words, the value masked', async () => {
    const out = await createCapture(db, USER, { text: 'buy milk\ndoor code 4821#' });
    expect(out.capture.text).toBe('buy milk\ndoor code •••');
    expect(out.capture.payload.fact_item_id).toBe(out.fact?.id);
    expect(out.fact).toMatchObject({
      type: 'fact',
      title: 'Door code',
      data: { value: '4821#', secret: true, uses: 0 },
    });
    const rest = [
      ...(await db.captures.toArray()),
      ...(await db.items.where('type').notEqual('fact').toArray()),
    ];
    expect(JSON.stringify(rest)).not.toContain('4821');
  });

  it('an answer of several lines keeps its words, the value masked', async () => {
    const q = await save(db, 'follow_ups', {
      ...baseRecord(USER),
      capture_id: null,
      item_id: null,
      note_id: null,
      question: 'Anything else for the visit?',
      options: [],
      status: 'open',
      answer: null,
      round: 1,
    });
    const capture = await answerFollowUp(db, USER, q.id, 'bring the keys\ngate code 7788#');
    expect(capture?.text).toBe('bring the keys\ngate code •••');
    const fact = await db.items.get(String(capture?.payload.fact_item_id));
    expect(fact?.data.value).toBe('7788#');
    expect(JSON.stringify([capture, await db.follow_ups.get(q.id)])).not.toContain('7788');
  });
});
