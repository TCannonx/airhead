import { describe, expect, it } from 'vitest';
import { baseRecord, newCapture, newItem } from '../db/repository';
import type { AiAction, Capture, FollowUp, MemoryFact } from '../schemas/records';
import { readWorkSettings } from '../work/settings';
import {
  buildSuggestions,
  doneThisWeek,
  fromCapture,
  fromNote,
  weekStartIso,
  type SuggestionInput,
} from './build';

const U = '11111111-1111-4111-8111-111111111120';
const at = (iso: string) => ({ created_at: iso, updated_at: iso });

function followUp(o: Partial<FollowUp> = {}): FollowUp {
  return {
    ...baseRecord(U),
    capture_id: null,
    note_id: null,
    item_id: null,
    question: 'Who is it for?',
    options: ['Family', 'Work'],
    status: 'open',
    answer: null,
    round: 1,
    ...o,
  };
}

function fact(o: Partial<MemoryFact> = {}): MemoryFact {
  return {
    ...baseRecord(U),
    text: 'Anna is my sister',
    category: 'person',
    status: 'pending_approval',
    source_capture_id: null,
    last_used_at: null,
    ...o,
  };
}

function action(o: Partial<AiAction> = {}): AiAction {
  return {
    ...baseRecord(U),
    capture_id: null,
    kind: 'update_work_setting',
    status: 'proposed',
    reason: 'Not sure enough to do this by itself',
    summary: 'Entitlement set to 23 days',
    quote: '',
    confidence: 0.5,
    payload: {},
    target_table: 'settings',
    target_id: U,
    before: null,
    after: null,
    ...o,
  };
}

function leaveCapture(o: Partial<Capture> = {}): Capture {
  return newCapture(U, {
    text: 'AL 14-18 July',
    status: 'sorted',
    payload: {
      leave_proposal: {
        start_date: '2026-07-14',
        end_date: '2026-07-14',
        start_half: false,
        end_half: false,
        leave_type: 'annual',
      },
    },
    ...o,
  });
}

function input(o: Partial<SuggestionInput> = {}): SuggestionInput {
  return {
    followUps: [],
    events: [],
    items: [],
    facts: [],
    leave: [],
    aiActions: [],
    proposals: [],
    captures: [],
    notes: [],
    work: readWorkSettings(undefined),
    ...o,
  };
}

describe('buildSuggestions (Task 20.4)', () => {
  it('each record appears once', () => {
    const item = newItem(U, { type: 'idea', title: 'Garden thing', status: 'suggested' });
    const f = followUp({ item_id: item.id });
    const list = buildSuggestions(
      input({ items: [item, item], events: [item], followUps: [f, f] }),
    );
    expect(list.map((s) => s.key).sort()).toEqual([`follow_up:${f.id}`, `item:${item.id}`].sort());
    expect(new Set(list.map((s) => s.key)).size).toBe(list.length);
  });

  it('kinds map: follow_up→question, event/item/fact/leave→suggested, ai_action→approve', () => {
    const ev = newItem(U, { type: 'event', title: 'Dentist?', status: 'suggested' });
    const item = newItem(U, { type: 'task', title: 'Maybe a task', status: 'suggested' });
    const f = followUp();
    const fa = fact();
    const lc = leaveCapture();
    const a = action();
    const kinds = Object.fromEntries(
      buildSuggestions(
        input({
          followUps: [f],
          events: [ev],
          items: [item],
          facts: [fa],
          leave: [lc],
          aiActions: [a],
        }),
      ).map((s) => [s.source.type, s.kind]),
    );
    expect(kinds).toEqual({
      follow_up: 'question',
      event: 'suggested',
      item: 'suggested',
      fact: 'suggested',
      leave: 'suggested',
      ai_action: 'approve',
    });
  });

  it('from names the capture', () => {
    const cap = newCapture(U, { text: 'Dentist with Anna Tuesday' });
    const ev = newItem(U, {
      type: 'event',
      title: 'Dentist',
      status: 'suggested',
      capture_id: cap.id,
    });
    const [s] = buildSuggestions(input({ events: [ev], captures: [cap] }));
    expect(s?.from).toBe('From your capture: "Dentist with Anna Tuesday"');

    const long = 'x'.repeat(59) + ' and then a lot more words';
    const cut = fromCapture(long);
    expect(cut).toBe(`From your capture: "${'x'.repeat(59)}…"`);
    expect(fromCapture('a'.repeat(60))).toBe(`From your capture: "${'a'.repeat(60)}"`);

    const noCapture = buildSuggestions(input({ followUps: [followUp()] }));
    expect(noCapture[0]?.from).toBeNull();
    // Every card says why.
    expect(noCapture[0]?.why).toMatch(/\.$/);
  });

  it('a question about a note names the note', () => {
    const note = newItem(U, { type: 'note', title: 'Christmas plans' });
    const [s] = buildSuggestions(
      input({ followUps: [followUp({ note_id: note.id })], notes: [note] }),
    );
    expect(s?.from).toBe('From your note: "Christmas plans"');
    expect(fromNote('')).toBeNull();
  });

  it('an empty reason falls back to a plain why', () => {
    const [s] = buildSuggestions(input({ aiActions: [action({ reason: '  ' })] }));
    expect(s?.why).toBe('Airhead wasn’t sure enough to do this by itself.');
  });

  it('newest first', () => {
    const old = followUp({ ...at('2026-12-01T10:00:00.000Z'), question: 'Old' });
    const mid = fact({ ...at('2026-12-02T10:00:00.000Z') });
    const fresh = action({ ...at('2026-12-03T10:00:00.000Z') });
    const list = buildSuggestions(input({ followUps: [old], facts: [mid], aiActions: [fresh] }));
    expect(list.map((s) => s.source.type)).toEqual(['ai_action', 'fact', 'follow_up']);
  });

  it('answered, dismissed, deleted and non-pending records are excluded', () => {
    const gone = '2026-12-01T10:00:00.000Z';
    const list = buildSuggestions(
      input({
        followUps: [
          followUp({ status: 'answered', answer: 'Work' }),
          followUp({ status: 'dismissed' }),
          followUp({ deleted_at: gone }),
        ],
        events: [
          newItem(U, { type: 'event', title: 'Kept', status: 'open' }),
          newItem(U, { type: 'event', title: 'Dropped', status: 'dropped' }),
          newItem(U, { type: 'event', title: 'Deleted', status: 'suggested', deleted_at: gone }),
        ],
        items: [
          newItem(U, { type: 'idea', title: 'Settled', status: 'open' }),
          newItem(U, { type: 'idea', title: 'Gone', status: 'suggested', deleted_at: gone }),
        ],
        facts: [
          fact({ status: 'active' }),
          fact({ status: 'archived' }),
          fact({ deleted_at: gone }),
        ],
        leave: [
          leaveCapture({ payload: { ...leaveCapture().payload, leave_booking_id: 'b' } }),
          leaveCapture({ payload: { ...leaveCapture().payload, leave_dismissed: true } }),
          leaveCapture({ deleted_at: gone }),
          newCapture(U, { text: 'no proposal', status: 'sorted' }),
        ],
        aiActions: [
          action({ status: 'applied' }),
          action({ status: 'dismissed' }),
          action({ status: 'undone' }),
          action({ deleted_at: gone }),
        ],
      }),
    );
    expect(list).toEqual([]);
  });

  it('a leave card names the type, the dates and the working days', () => {
    const [s] = buildSuggestions(input({ leave: [leaveCapture()] }));
    expect(s?.title).toBe('Book annual leave: 14 Jul 2026');
    expect(s?.why).toBe('It would use 1 working day of leave.');
    expect(s?.from).toBe('From your capture: "AL 14-18 July"');
  });
});

describe('this week (Monday start, local time)', () => {
  it('starts on Monday at local midnight', () => {
    // Saturday 5 Dec 2026 in Dublin: the week began Monday 30 Nov.
    expect(weekStartIso(new Date('2026-12-05T12:00:00Z'), 'Europe/Dublin')).toBe(
      '2026-11-30T00:00:00.000Z',
    );
  });

  it('counts only applied actions since Monday', () => {
    const now = new Date('2026-12-05T12:00:00Z');
    const list = doneThisWeek(
      [
        action({ status: 'applied', ...at('2026-12-04T09:00:00.000Z') }),
        action({ status: 'applied', ...at('2026-11-30T00:00:00.000Z') }),
        action({ status: 'applied', ...at('2026-11-29T23:59:00.000Z') }),
        action({ status: 'proposed', ...at('2026-12-04T09:00:00.000Z') }),
        action({ status: 'undone', ...at('2026-12-04T09:00:00.000Z') }),
        // Proposed last week, accepted on Wednesday: counts by when it was applied.
        action({
          status: 'applied',
          created_at: '2026-11-20T09:00:00.000Z',
          updated_at: '2026-12-02T09:00:00.000Z',
        }),
      ],
      now,
      'Europe/Dublin',
    );
    expect(list.map((a) => a.updated_at)).toEqual([
      '2026-12-04T09:00:00.000Z',
      '2026-12-02T09:00:00.000Z',
      '2026-11-30T00:00:00.000Z',
    ]);
  });
});

describe('new-folder cards (Task 21.6)', () => {
  const proposing = (
    title: string,
    path: string,
    created: string,
    capture_id: string | null = null,
  ) => ({
    ...newItem(U, { type: 'note', title, data: { proposed_folder: path }, capture_id }),
    ...at(created),
  });

  it('items proposing the same folder make one card', () => {
    const c = newCapture(U, { text: 'Acme wants the quote by Friday' });
    const list = buildSuggestions(
      input({
        proposals: [
          proposing('Acme quote', 'Work/Clients', '2026-12-05T09:00:00Z', c.id),
          proposing('Acme call', 'work / clients', '2026-12-06T09:00:00Z'),
          proposing('Roses', 'Home/Garden', '2026-12-04T09:00:00Z'),
          {
            ...proposing('Gone', 'Work/Clients', '2026-12-06T09:00:00Z'),
            deleted_at: '2026-12-07T00:00:00Z',
          },
        ],
        captures: [c],
      }),
    );
    expect(list.map((s) => s.key)).toEqual(['folder:work/clients', 'folder:home/garden']);
    expect(list[0]).toMatchObject({
      kind: 'suggested',
      title: 'New folder: Work/Clients',
      from: 'From your capture: "Acme wants the quote by Friday"',
      source: { type: 'folder', id: 'work/clients' },
    });
  });

  it('a folder card counts its notes', () => {
    const one = buildSuggestions(
      input({ proposals: [proposing('Roses', 'Home/Garden', '2026-12-04T09:00:00Z')] }),
    );
    expect(one[0]?.why).toBe('Airhead would file 1 note here. It asks before making folders.');
    const two = buildSuggestions(
      input({
        proposals: [
          proposing('Roses', 'Home/Garden', '2026-12-04T09:00:00Z'),
          proposing('Tulips', 'Home/Garden', '2026-12-04T10:00:00Z'),
        ],
      }),
    );
    expect(two[0]?.why).toBe('Airhead would file 2 notes here. It asks before making folders.');
  });
});
