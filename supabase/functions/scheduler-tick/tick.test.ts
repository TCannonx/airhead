import { assert, assertEquals } from 'jsr:@std/assert@1.0.19';
import digestFixture from '../../../tests/fixtures/brief/digest.json' with { type: 'json' };
import type { AIClient, UsageStore } from '../_shared/ai.ts';
import type { Digest } from '../morning-brief/brief.ts';
import { type BriefStore, runMorningBrief } from '../morning-brief/run.ts';
import { inQuietHours, localMidnightIso, readNotif } from './notif.ts';
import {
  addMinutesHHMM,
  tapUrl,
  occurrencesBetween,
  runTick,
  type LeaveRow,
  type NewNudge,
  type Nudge,
  type RecurringRow,
  type TaskRow,
  type TickStore,
  type WorkDayRow,
} from './tick.ts';

const U = 'user-1';

interface Row extends Nudge {
  status: string;
  dedupe_key: string;
  sent_at: string | null;
}

function memory(seed: {
  settings?: Record<string, unknown>;
  nudges?: Partial<Row>[];
  tasks?: TaskRow[];
  recurring?: RecurringRow[];
  leave?: LeaveRow[];
  workDays?: WorkDayRow[];
}) {
  let n = 0;
  const nudges: Row[] = (seed.nudges ?? []).map((x) => ({
    id: `n${++n}`,
    kind: 'task_due',
    send_at: '2026-07-14T10:00:00.000Z',
    title: 'Task',
    body: null,
    url: null,
    status: 'pending',
    dedupe_key: `seed${n}`,
    sent_at: null,
    ...x,
  }));
  const jobs = new Set<string>();
  const claims: string[] = [];
  const finished: unknown[][] = [];
  const store: TickStore = {
    users: () =>
      Promise.resolve([{ user_id: U, settings: { time_zone: 'Europe/Dublin', ...seed.settings } }]),
    due: (_u, now) =>
      Promise.resolve(nudges.filter((x) => x.status === 'pending' && x.send_at <= now)),
    sentSince: (_u, since) =>
      Promise.resolve(
        nudges.filter(
          (x) => x.status === 'sent' && x.kind !== 'summary' && (x.sent_at ?? '') >= since,
        ).length,
      ),
    lastSummaryAt: () =>
      Promise.resolve(
        nudges
          .filter((x) => x.kind === 'summary')
          .map((x) => x.sent_at ?? '')
          .sort()
          .at(-1) ?? null,
      ),
    addNudge: (_u, x: NewNudge) => {
      if (!nudges.some((y) => y.dedupe_key === x.dedupe_key))
        nudges.push({ id: `n${++n}`, status: 'pending', sent_at: null, ...x });
      return Promise.resolve();
    },
    logSent: (_u, x) => {
      nudges.push({ id: `n${++n}`, status: 'sent', sent_at: x.send_at, ...x });
      return Promise.resolve();
    },
    setStatus: (ids, status, at) => {
      for (const x of nudges)
        if (ids.includes(x.id))
          Object.assign(x, { status, sent_at: status === 'sent' ? at : x.sent_at });
      return Promise.resolve();
    },
    claimJob: (_u, job, date) => {
      const k = `${job}|${date}`;
      if (jobs.has(k)) return Promise.resolve(false);
      jobs.add(k);
      claims.push(job);
      return Promise.resolve(true);
    },
    finishJob: (...args) => {
      finished.push(args);
      return Promise.resolve();
    },
    openTasks: () => Promise.resolve(seed.tasks ?? []),
    recurringEvents: () => Promise.resolve(seed.recurring ?? []),
    leave: () => Promise.resolve(seed.leave ?? []),
    workDays: () => Promise.resolve(seed.workDays ?? []),
  };
  const sent: { title: string; body?: string; url?: string; tag?: string }[] = [];
  const send = (_u: string, p: { title: string; body?: string; url?: string; tag?: string }) => {
    sent.push(p);
    return Promise.resolve('sent' as const);
  };
  return { store, nudges, sent, send, claims, finished };
}

const at = (iso: string) => new Date(iso);
// Jobs are switched off unless a test is about them.
const quietJobs = {
  notifications: {
    types: { evening_review: false, checklist: false, slip: false, leave_runout: false },
  },
};

Deno.test('settings: defaults, quiet hours across midnight, local midnight', () => {
  const s = readNotif({});
  assertEquals(
    [s.quiet_start, s.quiet_end, s.daily_cap, s.evening_review_time],
    ['22:00', '07:30', 8, '21:00'],
  );
  assert(
    inQuietHours('23:15', s) &&
      inQuietHours('06:59', s) &&
      !inQuietHours('07:30', s) &&
      !inQuietHours('12:00', s),
  );
  assertEquals(readNotif({ notifications: { daily_cap: 0, quiet_start: '25:00' } }).daily_cap, 8);
  // Summer: Irish midnight is 23:00 UTC the day before.
  assertEquals(localMidnightIso('2026-07-14', 'Europe/Dublin'), '2026-07-13T23:00:00.000Z');
  assertEquals(localMidnightIso('2026-12-14', 'Europe/Dublin'), '2026-12-14T00:00:00.000Z');
});

Deno.test('sends due nudges and leaves future ones', async () => {
  const m = memory({
    settings: quietJobs,
    nudges: [
      { title: 'Due now', send_at: '2026-07-14T09:59:00.000Z' },
      { title: 'Later', send_at: '2026-07-14T11:00:00.000Z' },
    ],
  });
  const r = await runTick(at('2026-07-14T10:00:00Z'), m.store, m.send);
  assertEquals(r.sent, 1);
  assertEquals(
    m.sent.map((s) => s.title),
    ['Due now'],
  );
  assertEquals(
    m.nudges.map((x) => x.status),
    ['sent', 'pending'],
  );
});

Deno.test('quiet hours defer nudges until morning; event reminders can come through', async () => {
  const m = memory({
    settings: quietJobs,
    nudges: [
      { kind: 'task_due', title: 'Task at night', send_at: '2026-07-14T22:00:00.000Z' },
      { kind: 'event_reminder', title: 'Late film', send_at: '2026-07-14T22:00:00.000Z' },
    ],
  });
  // 23:05 Irish summer time
  const night = await runTick(at('2026-07-14T22:05:00Z'), m.store, m.send);
  assertEquals([night.sent, night.deferred], [1, 1]);
  assertEquals(
    m.sent.map((s) => s.title),
    ['Late film'],
  );
  // 07:31 the next morning
  await runTick(at('2026-07-15T06:31:00Z'), m.store, m.send);
  assertEquals(
    m.sent.map((s) => s.title),
    ['Late film', 'Task at night'],
  );

  const strict = memory({
    settings: { notifications: { ...quietJobs.notifications, quiet_allows_events: false } },
    nudges: [{ kind: 'event_reminder', title: 'Late film', send_at: '2026-07-14T22:00:00.000Z' }],
  });
  assertEquals((await runTick(at('2026-07-14T22:05:00Z'), strict.store, strict.send)).deferred, 1);
});

Deno.test('over the daily cap, extras are bundled into one summary, at most hourly', async () => {
  const m = memory({
    settings: { notifications: { ...quietJobs.notifications, daily_cap: 2 } },
    nudges: ['A', 'B', 'C', 'D'].map((t, i) => ({
      title: t,
      send_at: `2026-07-14T10:0${i}:00.000Z`,
    })),
  });
  const r = await runTick(at('2026-07-14T10:05:00Z'), m.store, m.send);
  assertEquals([r.sent, r.bundled], [2, 2]);
  assertEquals(
    m.sent.map((s) => s.title),
    ['A', 'B', '2 more reminders'],
  );
  assertEquals(m.sent[2]?.body, 'C · D');

  // Two more arrive ten minutes later: still over the cap, and a summary went out recently.
  m.nudges.push({
    id: 'x1',
    kind: 'task_due',
    send_at: '2026-07-14T10:14:00.000Z',
    title: 'E',
    body: null,
    url: null,
    status: 'pending',
    dedupe_key: 'x1',
    sent_at: null,
  });
  const r2 = await runTick(at('2026-07-14T10:15:00Z'), m.store, m.send);
  assertEquals([r2.sent, r2.deferred], [0, 1]);
  // An hour later they are bundled.
  const r3 = await runTick(at('2026-07-14T11:10:00Z'), m.store, m.send);
  assertEquals(r3.bundled, 1);
});

Deno.test('stale and switched-off nudges are cancelled, not sent late', async () => {
  const m = memory({
    settings: {
      notifications: {
        ...quietJobs.notifications,
        types: { ...quietJobs.notifications.types, task_due: false },
      },
    },
    nudges: [
      { kind: 'event_reminder', title: 'Old event', send_at: '2026-07-14T06:00:00.000Z' },
      { kind: 'task_due', title: 'Off', send_at: '2026-07-14T09:59:00.000Z' },
    ],
  });
  const r = await runTick(at('2026-07-14T10:00:00Z'), m.store, m.send);
  assertEquals([r.sent, r.cancelled], [0, 2]);
});

Deno.test('the evening review runs once, at 21:00 local time (time zones)', async () => {
  const tasks: TaskRow[] = [
    {
      id: 't1',
      title: 'Report',
      due_at: '2026-07-14T16:00:00.000Z',
      top3_date: null,
      carry_count: 0,
    },
    { id: 't2', title: 'Plan', due_at: null, top3_date: '2026-07-14', carry_count: 0 },
    {
      id: 't3',
      title: 'Next week',
      due_at: '2026-07-21T16:00:00.000Z',
      top3_date: null,
      carry_count: 0,
    },
  ];
  const only = { notifications: { types: { checklist: false, slip: false, leave_runout: false } } };
  const m = memory({ settings: only, tasks });
  // 20:59 Irish time: not yet
  await runTick(at('2026-07-14T19:59:00Z'), m.store, m.send);
  assertEquals(m.sent.length, 0);
  // 21:00 Irish time = 20:00 UTC in summer
  const r = await runTick(at('2026-07-14T20:00:00Z'), m.store, m.send);
  assertEquals(r.jobs, ['evening_review']);
  assertEquals(m.sent[0], {
    title: 'Evening review',
    body: '2 open tasks today: done, carry over or drop?',
    url: '/today',
    tag: m.nudges[0]?.id,
  });
  // Ticks later that evening (or a second scheduler run) don't repeat it.
  const again = await runTick(at('2026-07-14T20:01:00Z'), m.store, m.send);
  assertEquals(again.jobs, []);
  assertEquals(m.sent.length, 1);

  const ny = memory({ settings: { ...only, time_zone: 'America/New_York' }, tasks });
  await runTick(at('2026-07-14T20:00:00Z'), ny.store, ny.send); // 16:00 in New York
  assertEquals(ny.sent.length, 0);
});

Deno.test('the location checklist goes out the evening before', async () => {
  const only = {
    notifications: { types: { evening_review: false, slip: false, leave_runout: false } },
  };
  // Tue 14 July 20:00 Irish time; Wednesday's usual place is WFH, which has no checklist.
  const wed = memory({ settings: only });
  await runTick(at('2026-07-14T19:00:00Z'), wed.store, wed.send);
  assertEquals(wed.sent.length, 0);
  // With an override to the office for Wednesday, the office list is sent.
  const office = memory({ settings: only, workDays: [{ date: '2026-07-15', location: 'office' }] });
  await runTick(at('2026-07-14T19:00:00Z'), office.store, office.send);
  assertEquals(office.sent[0]?.title, 'Tomorrow: Office');
  assertEquals(office.sent[0]?.body, 'Bring: Laptop, Charger, Pass');
  // Not when tomorrow is leave.
  const leave = memory({
    settings: only,
    workDays: [{ date: '2026-07-15', location: 'office' }],
    leave: [
      {
        start_date: '2026-07-15',
        end_date: '2026-07-15',
        start_half: false,
        end_half: false,
        leave_type: 'annual',
        status: 'approved',
      },
    ],
  });
  await runTick(at('2026-07-14T19:00:00Z'), leave.store, leave.send);
  assertEquals(leave.sent.length, 0);
});

Deno.test('slip nudge in the morning for tasks carried over 3 or more times', async () => {
  const only = {
    notifications: { types: { evening_review: false, checklist: false, leave_runout: false } },
  };
  const m = memory({
    settings: only,
    tasks: [
      { id: 't1', title: 'Renew passport', due_at: null, top3_date: null, carry_count: 3 },
      { id: 't2', title: 'Fine', due_at: null, top3_date: null, carry_count: 1 },
    ],
  });
  await runTick(at('2026-07-14T07:00:00Z'), m.store, m.send); // 08:00 Irish time
  assertEquals(m.sent[0], {
    title: 'Slipping: Renew passport',
    body: 'Carried over 3 times. Do it, reschedule or drop it?',
    url: '/library/item/t1',
    tag: m.nudges[0]?.id,
  });
});

Deno.test(
  'leave run-out warnings about 90, 42 and 14 days before the year ends, once each',
  async () => {
    const only = {
      notifications: { types: { evening_review: false, checklist: false, slip: false } },
    };
    const taken: LeaveRow[] = [
      {
        start_date: '2026-07-13',
        end_date: '2026-07-17',
        start_half: false,
        end_half: false,
        leave_type: 'annual',
        status: 'taken',
      },
    ];
    const m = memory({ settings: only, leave: taken });
    // 1 September: 90 days before 30 November. 21 - 5 = 16 left; 5 carry over, 11 lost.
    await runTick(at('2026-09-01T07:30:00Z'), m.store, m.send);
    assertEquals(m.sent[0]?.title, '16 days of leave left');
    assertEquals(m.sent[0]?.body, '5 carry over, 11 lost on 30 November unless booked.');
    // The next morning: same milestone, nothing new.
    await runTick(at('2026-09-02T07:30:00Z'), m.store, m.send);
    assertEquals(m.sent.length, 1);
    // 42 days before: a second warning.
    await runTick(at('2026-10-19T07:30:00Z'), m.store, m.send);
    assertEquals(m.sent.length, 2);
    // Within the carry-over allowance: no warning.
    const fine = memory({ settings: { ...only, work: { entitlement: 8 } }, leave: taken });
    await runTick(at('2026-11-16T08:30:00Z'), fine.store, fine.send);
    assertEquals(fine.sent.length, 0);
  },
);

Deno.test(
  'recurring events get reminders for their next occurrence, at local time across the clock change',
  async () => {
    const training: RecurringRow = {
      id: 'r1',
      title: 'Training',
      start_at: '2026-10-13T18:00:00.000Z', // Tue 19:00 IST
      rrule: 'FREQ=WEEKLY;BYDAY=TU',
      data: {},
    };
    assertEquals(
      occurrencesBetween(
        training,
        at('2026-10-26T00:00:00Z'),
        at('2026-10-28T00:00:00Z'),
        'Europe/Dublin',
      ).map((d) => d.toISOString()),
      ['2026-10-27T19:00:00.000Z'],
    );
    const m = memory({
      settings: quietJobs,
      recurring: [training, { ...training, id: 'r2', data: { reminder_minutes: 'none' } }],
    });
    await runTick(at('2026-10-27T08:00:00Z'), m.store, m.send);
    const planned = m.nudges.filter((x) => x.kind === 'event_reminder');
    assertEquals(
      planned.map((x) => [x.dedupe_key, x.send_at]),
      [['event:r1@2026-10-27T19:00:00.000Z', '2026-10-27T18:30:00.000Z']],
    );
    // Planning again doesn't duplicate.
    await runTick(at('2026-10-27T09:00:00Z'), m.store, m.send);
    assertEquals(m.nudges.filter((x) => x.kind === 'event_reminder').length, 1);
    // An occurrence deleted or changed on its own (Task 11.5) is skipped.
    assertEquals(
      occurrencesBetween(
        { ...training, data: { exdates: ['2026-10-27T19:00:00.000Z'] } },
        at('2026-10-26T00:00:00Z'),
        at('2026-11-04T00:00:00Z'),
        'Europe/Dublin',
      ).map((d) => d.toISOString()),
      ['2026-11-03T19:00:00.000Z'],
    );
  },
);

Deno.test(
  'the morning brief runs once a day at the brief time, in local time (Task 5.6)',
  async () => {
    const runs: string[] = [];
    const only = {
      notifications: {
        types: { evening_review: false, checklist: false, slip: false, leave_runout: false },
      },
    };
    const m = memory({ settings: only });
    const extras = {
      brief: (userId: string, date: string) => {
        runs.push(`${userId} ${date}`);
        return m.store.addNudge(userId, {
          kind: 'morning_brief',
          send_at: '2026-07-15T06:30:00.000Z',
          title: 'Good morning',
          body: 'Top 3: A',
          url: '/today',
          dedupe_key: `brief:${date}`,
        });
      },
    };
    await runTick(at('2026-07-15T06:29:00Z'), m.store, m.send, extras); // 07:29 Irish time
    assertEquals(runs, []);
    const r = await runTick(at('2026-07-15T06:30:00Z'), m.store, m.send, extras);
    assertEquals(r.jobs, ['morning_brief']);
    assertEquals(runs, [`${U} 2026-07-15`]);
    // The round-up it wrote goes out in the same tick.
    assertEquals(
      m.sent.map((s) => s.title),
      ['Good morning'],
    );
    await runTick(at('2026-07-15T06:45:00Z'), m.store, m.send, extras);
    assertEquals(runs.length, 1);

    const off = memory({
      settings: {
        notifications: {
          ...only.notifications,
          types: { ...only.notifications.types, morning_brief: false },
        },
      },
    });
    const offRuns: string[] = [];
    await runTick(at('2026-07-15T06:30:00Z'), off.store, off.send, {
      brief: (u) => {
        offRuns.push(u);
        return Promise.resolve();
      },
    });
    assertEquals(offRuns, []);

    const late = memory({
      settings: { ...only, notifications: { ...only.notifications, brief_time: '09:00' } },
    });
    const lateRuns: string[] = [];
    await runTick(at('2026-07-15T06:30:00Z'), late.store, late.send, {
      brief: (u) => {
        lateRuns.push(u);
        return Promise.resolve();
      },
    });
    assertEquals(lateRuns, []);
  },
);

Deno.test('a failing brief does not stop the rest of the tick', async () => {
  const m = memory({
    settings: quietJobs,
    nudges: [{ title: 'Due now', send_at: '2026-07-15T06:29:00.000Z' }],
  });
  const r = await runTick(at('2026-07-15T06:30:00Z'), m.store, m.send, {
    brief: () => Promise.reject(new Error('boom')),
  });
  assertEquals(
    m.sent.map((s) => s.title),
    ['Due now'],
  );
  assertEquals(r.sent, 1);
});

Deno.test('the weekly review runs on the chosen day and time, once (Task 8.3)', async () => {
  const only = {
    labs: { weekly_review: true },
    notifications: {
      types: { evening_review: false, checklist: false, slip: false, leave_runout: false },
    },
  };
  const runs: string[] = [];
  const review = (u: string, date: string) => {
    runs.push(`${u} ${date}`);
    return Promise.resolve();
  };
  const m = memory({ settings: only });
  // Saturday 18 July 2026, 19:00 Irish time: not the day.
  await runTick(at('2026-07-18T18:00:00Z'), m.store, m.send, { review });
  assertEquals(runs, []);
  // Sunday 19 July, 18:59 then 19:00 Irish time.
  await runTick(at('2026-07-19T17:59:00Z'), m.store, m.send, { review });
  assertEquals(runs, []);
  const r = await runTick(at('2026-07-19T18:00:00Z'), m.store, m.send, { review });
  assertEquals(r.jobs.includes('weekly_review'), true);
  await runTick(at('2026-07-19T18:30:00Z'), m.store, m.send, { review });
  assertEquals(runs, [`${U} 2026-07-19`]);

  const friday = memory({
    settings: {
      labs: { weekly_review: true },
      notifications: { ...only.notifications, review_day: 4, review_time: '17:00' },
    },
  });
  const fridayRuns: string[] = [];
  await runTick(at('2026-07-17T16:00:00Z'), friday.store, friday.send, {
    review: (u) => {
      fridayRuns.push(u);
      return Promise.resolve();
    },
  });
  assertEquals(fridayRuns, [U]);
});

Deno.test(
  'planner nudges: leave and do come through quiet hours, prepare waits (Task 13.3)',
  async () => {
    const m = memory({
      settings: quietJobs,
      nudges: [
        { kind: 'leave', title: 'Time to leave: Training', send_at: '2026-11-18T07:20:00.000Z' },
        { kind: 'do', title: 'Send form', send_at: '2026-11-18T07:20:00.000Z' },
        { kind: 'prepare', title: 'Get ready', send_at: '2026-11-18T07:20:00.000Z' },
      ],
    });
    // 07:21 in Dublin (GMT), inside quiet hours ending 07:30.
    const r = await runTick(at('2026-11-18T07:21:00Z'), m.store, m.send);
    assertEquals(m.sent.map((s) => s.title).sort(), ['Send form', 'Time to leave: Training']);
    assertEquals(r.deferred, 1);
  },
);

Deno.test('a leave nudge more than 30 minutes late is cancelled, not sent', async () => {
  const m = memory({
    settings: quietJobs,
    nudges: [{ kind: 'leave', title: 'Time to leave', send_at: '2026-11-18T10:00:00.000Z' }],
  });
  const r = await runTick(at('2026-11-18T10:40:00Z'), m.store, m.send);
  assertEquals([r.sent, r.cancelled], [0, 1]);
});

Deno.test(
  'the evening planner runs once a day at the evening time, in local time (Task 13.7)',
  async () => {
    const m = memory({ settings: quietJobs });
    const ran: string[] = [];
    const extras = {
      plan: (_u: string, date: string) => (ran.push(`plan ${date}`), Promise.resolve()),
      planFallback: (_u: string, date: string) => (ran.push(`fallback ${date}`), Promise.resolve()),
    };
    // 17:59 Dublin (GMT in November): not yet.
    await runTick(at('2026-11-17T17:59:00Z'), m.store, m.send, extras);
    assertEquals(ran, []);
    await runTick(at('2026-11-17T18:00:00Z'), m.store, m.send, extras);
    await runTick(at('2026-11-17T18:01:00Z'), m.store, m.send, extras);
    assertEquals(ran, ['plan 2026-11-17']);
    // 90 minutes later the fallback check runs once.
    await runTick(at('2026-11-17T19:30:00Z'), m.store, m.send, extras);
    await runTick(at('2026-11-17T19:45:00Z'), m.store, m.send, extras);
    assertEquals(ran, ['plan 2026-11-17', 'fallback 2026-11-17']);
  },
);

Deno.test(
  'the evening time follows the setting and summer time; off means no plan but the fallback',
  async () => {
    const summer = memory({ settings: { ...quietJobs, plan: { evening_time: '19:30' } } });
    const ran: string[] = [];
    const extras = {
      plan: (_u: string, date: string) => (ran.push(`plan ${date}`), Promise.resolve()),
      planFallback: (_u: string, date: string) => (ran.push(`fallback ${date}`), Promise.resolve()),
    };
    // 19:30 Irish summer time is 18:30 UTC.
    await runTick(at('2026-07-14T18:29:00Z'), summer.store, summer.send, extras);
    assertEquals(ran, []);
    await runTick(at('2026-07-14T18:30:00Z'), summer.store, summer.send, extras);
    assertEquals(ran, ['plan 2026-07-14']);

    const off = memory({ settings: { ...quietJobs, plan: { enabled: false } } });
    const ran2: string[] = [];
    await runTick(at('2026-11-17T20:00:00Z'), off.store, off.send, {
      plan: () => (ran2.push('plan'), Promise.resolve()),
      planFallback: () => (ran2.push('fallback'), Promise.resolve()),
    });
    assertEquals(ran2, ['fallback']);
  },
);

Deno.test('a failing planner does not stop the tick', async () => {
  const m = memory({
    settings: quietJobs,
    nudges: [{ kind: 'task_due', title: 'Due', send_at: '2026-11-17T18:00:00.000Z' }],
  });
  const r = await runTick(at('2026-11-17T18:00:00Z'), m.store, m.send, {
    plan: () => Promise.reject(new Error('boom')),
  });
  assertEquals([r.jobs, r.sent], [['plan_evening'], 1]);
});

Deno.test('addMinutesHHMM stays within the day', () => {
  assertEquals([addMinutesHHMM('18:00', 90), addMinutesHHMM('23:00', 90)], ['19:30', '23:59']);
});

Deno.test('a tapped planner nudge opens its item with the snooze sheet (Task 13.8)', async () => {
  assertEquals(
    tapUrl({ id: 'n1', kind: 'prepare', url: '/library/item/i1' }),
    '/library/item/i1?nudge=n1',
  );
  assertEquals(tapUrl({ id: 'n1', kind: 'leave', url: '/x?a=1' }), '/x?a=1&nudge=n1');
  assertEquals(tapUrl({ id: 'n1', kind: 'checklist', url: '/today' }), '/today');
  assertEquals(tapUrl({ id: 'n1', kind: 'do', url: null }), undefined);
  const m = memory({
    settings: quietJobs,
    nudges: [
      {
        kind: 'do',
        title: 'Send form',
        url: '/library/item/i1',
        send_at: '2026-11-18T15:00:00.000Z',
      },
    ],
  });
  let marked = 0;
  m.store.markIgnored = () => (marked++, Promise.resolve(0));
  await runTick(at('2026-11-18T15:00:00Z'), m.store, m.send);
  assertEquals(m.sent[0]?.url, `/library/item/i1?nudge=${m.nudges[0]?.id}`);
  assertEquals(marked, 1);
});

Deno.test('day summaries are built once a night at 03:10 local (Task 14.1)', async () => {
  const m = memory({ settings: quietJobs });
  const ran: string[] = [];
  const extras = { dayDigest: (_u: string, d: string) => (ran.push(d), Promise.resolve()) };
  await runTick(at('2026-11-18T03:09:00Z'), m.store, m.send, extras);
  await runTick(at('2026-11-18T03:10:00Z'), m.store, m.send, extras);
  await runTick(at('2026-11-18T04:00:00Z'), m.store, m.send, extras);
  assertEquals(ran, ['2026-11-18']);
});

Deno.test('month summaries are checked once a night at 03:20 local (Task 14.2)', async () => {
  const m = memory({ settings: quietJobs });
  const ran: string[] = [];
  const extras = { monthDigest: (_u: string, d: string) => (ran.push(d), Promise.resolve()) };
  await runTick(at('2026-12-01T03:19:00Z'), m.store, m.send, extras);
  await runTick(at('2026-12-01T03:20:00Z'), m.store, m.send, extras);
  await runTick(at('2026-12-01T05:00:00Z'), m.store, m.send, extras);
  assertEquals(ran, ['2026-12-01']);
});

Deno.test('page summaries are refreshed once a night at 03:30 local (Task 14.5)', async () => {
  const m = memory({ settings: quietJobs });
  let ran = 0;
  const extras = { pageSummaries: () => (ran++, Promise.resolve()) };
  await runTick(at('2026-11-18T03:29:00Z'), m.store, m.send, extras);
  await runTick(at('2026-11-18T03:30:00Z'), m.store, m.send, extras);
  await runTick(at('2026-11-18T04:30:00Z'), m.store, m.send, extras);
  assertEquals(ran, 1);
});

Deno.test('the morning refresh runs 20 minutes before the brief, once (Task 15.1)', async () => {
  const m = memory({ settings: quietJobs });
  const ran: string[] = [];
  const extras = { planMorning: (_u: string, d: string) => (ran.push(d), Promise.resolve()) };
  // Brief at 07:30 → refresh at 07:10 (Dublin, GMT).
  await runTick(at('2026-11-18T07:09:00Z'), m.store, m.send, extras);
  await runTick(at('2026-11-18T07:10:00Z'), m.store, m.send, extras);
  await runTick(at('2026-11-18T07:30:00Z'), m.store, m.send, extras);
  assertEquals(ran, ['2026-11-18']);
  const off = memory({ settings: { ...quietJobs, plan: { enabled: false } } });
  const ran2: string[] = [];
  await runTick(at('2026-11-18T07:15:00Z'), off.store, off.send, {
    planMorning: (_u: string, d: string) => (ran2.push(d), Promise.resolve()),
  });
  assertEquals(ran2, []);
  assertEquals(addMinutesHHMM('00:10', -20), '00:00');
});

Deno.test(
  'digest delivery (Task 15.4): never pushed alone, listed in the next round-up and marked sent',
  async () => {
    const m = memory({
      settings: {
        notifications: {
          types: { checklist: false, slip: false, leave_runout: false, evening_review: true },
          evening_review_time: '21:00',
        },
      },
      nudges: [
        {
          kind: 'reading',
          title: 'Read: long article',
          send_at: '2026-11-18T12:00:00.000Z',
          delivery: 'digest',
        },
        {
          kind: 'prepare',
          title: 'Get ready: quiz',
          send_at: '2026-11-18T12:00:00.000Z',
          delivery: 'push',
        },
      ],
    });
    m.store.dueDigest = (_u, now) =>
      Promise.resolve(
        m.nudges.filter(
          (x) =>
            x.status === 'pending' &&
            x.send_at <= now &&
            x.kind !== 'summary' &&
            x.kind !== 'evening_review',
        ),
      );
    await runTick(at('2026-11-18T12:01:00Z'), m.store, m.send);
    assertEquals(
      m.sent.map((s) => s.title),
      ['Get ready: quiz'],
    );
    await runTick(at('2026-11-18T21:00:00Z'), m.store, m.send);
    const roundUp = m.nudges.find((x) => x.dedupe_key === 'digest:2026-11-18:pm');
    assertEquals(roundUp?.body, 'Read: long article');
    assertEquals(m.nudges.find((x) => x.title === 'Read: long article')?.status, 'sent');
  },
);

Deno.test('the owner can turn a planner kind to digest or off (Task 15.4)', async () => {
  const m = memory({
    settings: {
      ...quietJobs,
      notifications: {
        ...quietJobs.notifications,
        plan_kinds: { prepare: 'off', leave: 'digest' },
      },
    },
    nudges: [
      { kind: 'prepare', title: 'Get ready', send_at: '2026-11-18T12:00:00.000Z' },
      { kind: 'leave', title: 'Time to leave', send_at: '2026-11-18T12:00:00.000Z' },
      { kind: 'do', title: 'Do it', send_at: '2026-11-18T12:00:00.000Z' },
    ],
  });
  const r = await runTick(at('2026-11-18T12:01:00Z'), m.store, m.send);
  assertEquals(
    m.sent.map((s) => s.title),
    ['Do it'],
  );
  assertEquals(r.cancelled, 1);
  assertEquals(m.nudges.find((x) => x.title === 'Time to leave')?.status, 'pending');
});

Deno.test('outcome statistics are rebuilt once a night at 03:40 local (Task 17.1)', async () => {
  const m = memory({ settings: quietJobs });
  const ran: string[] = [];
  const extras = { nudgeStats: (_u: string, d: string) => (ran.push(d), Promise.resolve()) };
  await runTick(at('2026-11-18T03:39:00Z'), m.store, m.send, extras);
  await runTick(at('2026-11-18T03:40:00Z'), m.store, m.send, extras);
  await runTick(at('2026-11-18T05:00:00Z'), m.store, m.send, extras);
  assertEquals(ran, ['2026-11-18']);
});

// The real brief runner never throws on an AI failure: callAI returns ok:false and the
// brief falls back. Its `failure` must still reach the ledger (Stage 1 review, I1).
function realBrief(aiStep: { throw?: unknown; stop_reason?: string }, cap: number | null = null) {
  const saved: string[] = [];
  const briefStore: BriefStore = {
    digest: () => Promise.resolve(digestFixture as unknown as Digest),
    settings: () => Promise.resolve({}),
    profile: () => Promise.resolve(''),
    saveBrief: (_u, _d, b) => (saved.push(b.status), Promise.resolve()),
    setTop3: () => Promise.resolve(),
    cancelPrep: () => Promise.resolve(),
    addNudge: () => Promise.resolve(),
  };
  const client = {
    messages: {
      parse: () =>
        aiStep.throw
          ? Promise.reject(aiStep.throw)
          : Promise.resolve({
              parsed_output: null,
              stop_reason: aiStep.stop_reason ?? 'end_turn',
              usage: { input_tokens: 1, output_tokens: 1 },
            }),
    },
  } as unknown as AIClient;
  const usage: UsageStore = {
    price: () => Promise.resolve({ input_per_mtok: 0, output_per_mtok: 0 }) as never,
    monthlyCapEur: () => Promise.resolve(cap),
    monthToDateEur: () => Promise.resolve(cap === null ? 0 : cap + 1),
    record: () => Promise.resolve(),
  };
  const brief = (u: string, d: string, now: Date) =>
    runMorningBrief(u, d, now, { store: briefStore, ai: client, usage }, { roundUp: true });
  return { brief, saved };
}

Deno.test('a failed brief is recorded as failed', async () => {
  const m = memory({ settings: quietJobs });
  // The real shape: an outage gives a fallback brief (ok:false inside), not a rejection.
  const b = realBrief({ throw: Object.assign(new Error('Overloaded'), { status: 529 }) });
  const r = await runTick(at('2026-07-15T06:30:00Z'), m.store, m.send, { brief: b.brief });
  assertEquals(r.jobs, ['morning_brief']);
  assertEquals(b.saved, ['fallback']); // the fallback is still shown
  assertEquals(m.finished, [[U, 'morning_brief', '2026-07-15', false, 'api_error']]);
});

Deno.test('transient AI failures fail the job: timeout and invalid output too', async () => {
  for (const [step, code] of [
    [{ throw: Object.assign(new Error('aborted'), { name: 'AbortError' }) }, 'timeout'],
    [{}, 'invalid_output'],
  ] as const) {
    const m = memory({ settings: quietJobs });
    await runTick(at('2026-07-15T06:30:00Z'), m.store, m.send, { brief: realBrief(step).brief });
    assertEquals(m.finished, [[U, 'morning_brief', '2026-07-15', false, code]]);
  }
});

Deno.test('deliberate skips are done: the monthly cap, a refusal, a quiet day', async () => {
  for (const b of [realBrief({}, 5), realBrief({ stop_reason: 'refusal' })]) {
    const m = memory({ settings: quietJobs });
    await runTick(at('2026-07-15T06:30:00Z'), m.store, m.send, { brief: b.brief });
    assertEquals(b.saved, ['fallback']);
    assertEquals(m.finished, [[U, 'morning_brief', '2026-07-15', true]]);
  }
  const m = memory({ settings: quietJobs });
  await runTick(at('2026-07-15T06:30:00Z'), m.store, m.send, {
    brief: () => Promise.resolve({ status: 'skipped', reason: 'quiet_day' }),
  });
  assertEquals(m.finished, [[U, 'morning_brief', '2026-07-15', true]]);
});

Deno.test('a job that throws is still recorded as failed', async () => {
  const m = memory({ settings: quietJobs });
  await runTick(at('2026-07-15T06:30:00Z'), m.store, m.send, {
    brief: () => Promise.reject(new Error('db down')),
  });
  assertEquals(m.finished, [[U, 'morning_brief', '2026-07-15', false, 'db down']]);
});

Deno.test('any job resolving with a failure is recorded as failed', async () => {
  const m = memory({ settings: quietJobs });
  const extras = {
    dayDigest: () => Promise.resolve({ built: [], failed: ['2026-07-14'], failure: 'timeout' }),
  };
  await runTick(at('2026-07-15T02:10:00Z'), m.store, m.send, extras);
  assertEquals(m.finished, [[U, 'day_digest', '2026-07-15', false, 'timeout']]);
});

Deno.test('a successful job is recorded as done', async () => {
  const m = memory({ settings: quietJobs });
  await runTick(at('2026-07-15T06:30:00Z'), m.store, m.send, {
    brief: () => Promise.resolve(),
  });
  assertEquals(m.finished, [[U, 'morning_brief', '2026-07-15', true]]);
});

Deno.test('only one AI job runs per tick', async () => {
  const m = memory({ settings: quietJobs });
  const ran: string[] = [];
  const extras = {
    brief: () => (ran.push('brief'), Promise.resolve()),
    dayDigest: () => (ran.push('dayDigest'), Promise.resolve()),
    pageSummaries: () => (ran.push('pageSummaries'), Promise.resolve()),
  };
  // 12:00 Irish time on 2026-07-15: all three are due.
  const t = at('2026-07-15T11:00:00Z');
  await runTick(t, m.store, m.send, extras);
  assertEquals(ran, ['brief']);
  assertEquals(m.claims, ['morning_brief']);
  await runTick(t, m.store, m.send, extras);
  assertEquals(ran, ['brief', 'dayDigest']);
  assertEquals(m.claims, ['morning_brief', 'day_digest']);
});

Deno.test('non-AI jobs are not limited', async () => {
  const m = memory({
    settings: { notifications: { types: { checklist: false, slip: false, leave_runout: false } } },
  });
  const r = await runTick(at('2026-07-15T21:00:00Z'), m.store, m.send, {
    brief: () => Promise.resolve(),
    planFallback: () => Promise.resolve(),
  });
  assertEquals(r.jobs, ['morning_brief', 'plan_fallback', 'evening_review']);
  assertEquals(r.ai_ran, true);
});

Deno.test('nudge_stats (timing preferences call the AI) waits behind another AI job', async () => {
  const m = memory({ settings: quietJobs });
  const extras = {
    brief: () => Promise.resolve(),
    nudgeStats: () => Promise.resolve(),
  };
  const t = at('2026-07-15T11:00:00Z');
  const r1 = await runTick(t, m.store, m.send, extras);
  assertEquals(r1.jobs, ['morning_brief']);
  const r2 = await runTick(t, m.store, m.send, extras);
  assertEquals(r2.jobs, ['nudge_stats']);
  assertEquals(r2.ai_ran, true);
  const r3 = await runTick(t, m.store, m.send, extras);
  assertEquals([r3.jobs, r3.ai_ran], [[], false]);
});

Deno.test('scout is its own AI job after the weekly review, and can be switched off', async () => {
  const types = { evening_review: false, checklist: false, slip: false, leave_runout: false };
  const extras = { review: () => Promise.resolve(), scout: () => Promise.resolve() };
  // Sunday 19 July 2026, 19:00 Irish time (the default review time).
  const t = at('2026-07-19T18:00:00Z');
  const labs = { scout: true, weekly_review: true };
  const m = memory({ settings: { labs, notifications: { types } } });
  assertEquals((await runTick(t, m.store, m.send, extras)).jobs, ['weekly_review']);
  assertEquals((await runTick(t, m.store, m.send, extras)).jobs, ['scout']);
  const off = memory({ settings: { labs, notifications: { types }, scout: { enabled: false } } });
  await runTick(t, off.store, off.send, extras);
  assertEquals((await runTick(t, off.store, off.send, extras)).jobs, []);
});

Deno.test('scout and weekly review are skipped when their Labs are off (Task 20.1)', async () => {
  const types = { evening_review: false, checklist: false, slip: false, leave_runout: false };
  const extras = { review: () => Promise.resolve(), scout: () => Promise.resolve() };
  const t = at('2026-07-19T18:00:00Z');
  const m = memory({ settings: { notifications: { types } } });
  assertEquals((await runTick(t, m.store, m.send, extras)).jobs, []);
  const one = memory({ settings: { labs: { scout: 'yes' }, notifications: { types } } });
  assertEquals((await runTick(t, one.store, one.send, extras)).jobs, []);
});

Deno.test('they run when labs.scout and labs.weekly_review are true (Task 20.1)', async () => {
  const types = { evening_review: false, checklist: false, slip: false, leave_runout: false };
  const extras = { review: () => Promise.resolve(), scout: () => Promise.resolve() };
  const t = at('2026-07-19T18:00:00Z');
  const m = memory({
    settings: { labs: { scout: true, weekly_review: true }, notifications: { types } },
  });
  const jobs = [
    ...(await runTick(t, m.store, m.send, extras)).jobs,
    ...(await runTick(t, m.store, m.send, extras)).jobs,
  ];
  assertEquals(jobs, ['weekly_review', 'scout']);
  // Each Lab gates only its own job.
  const reviewOnly = memory({
    settings: { labs: { weekly_review: true }, notifications: { types } },
  });
  assertEquals((await runTick(t, reviewOnly.store, reviewOnly.send, extras)).jobs, [
    'weekly_review',
  ]);
  assertEquals((await runTick(t, reviewOnly.store, reviewOnly.send, extras)).jobs, []);
});

Deno.test('scout runs with weekly_review off, and the review does not (Task 20.1)', async () => {
  const types = { evening_review: false, checklist: false, slip: false, leave_runout: false };
  const extras = { review: () => Promise.resolve(), scout: () => Promise.resolve() };
  const t = at('2026-07-19T18:00:00Z');
  const m = memory({ settings: { labs: { scout: true }, notifications: { types } } });
  assertEquals((await runTick(t, m.store, m.send, extras)).jobs, ['scout']);
  assertEquals((await runTick(t, m.store, m.send, extras)).jobs, []);
});

Deno.test('rejected ledger calls never stop the tick or later users', async () => {
  const m = memory({
    settings: {
      time_zone: 'Europe/Dublin',
      notifications: { types: { checklist: false, slip: false, leave_runout: false } },
    },
    nudges: [
      { title: 'user-1 due', send_at: '2026-07-15T20:00:00.000Z' },
      { title: 'user-2 due', send_at: '2026-07-15T20:00:00.000Z' },
    ],
  });
  const store: TickStore = {
    ...m.store,
    users: () =>
      Promise.resolve([
        { user_id: U, settings: { time_zone: 'Europe/Dublin' } },
        { user_id: 'user-2', settings: { time_zone: 'Europe/Dublin' } },
      ]),
    due: (u, now) => m.store.due(u, now).then((rows) => rows.filter((x) => x.title.startsWith(u))),
    claimJob: () => Promise.reject(new Error('rpc down')),
    finishJob: () => Promise.reject(new Error('rpc down')),
  };
  // Evening review (and the brief) are due; every ledger call fails.
  await runTick(at('2026-07-15T20:30:00Z'), store, m.send, {
    brief: () => Promise.resolve(),
  });
  assertEquals(m.sent.map((s) => s.title).sort(), ['user-1 due', 'user-2 due']);
});

Deno.test('rejected finishJob calls never stop the tick or mark a success as failed', async () => {
  const m = memory({
    settings: {
      time_zone: 'Europe/Dublin',
      notifications: { types: { checklist: false, slip: false, leave_runout: false } },
    },
    nudges: [
      { title: 'user-1 due', send_at: '2026-07-15T20:00:00.000Z' },
      { title: 'user-2 due', send_at: '2026-07-15T20:00:00.000Z' },
    ],
  });
  const finishCalls: unknown[][] = [];
  const store: TickStore = {
    ...m.store,
    users: () =>
      Promise.resolve([
        { user_id: U, settings: { time_zone: 'Europe/Dublin' } },
        { user_id: 'user-2', settings: { time_zone: 'Europe/Dublin' } },
      ]),
    due: (u, now) => m.store.due(u, now).then((rows) => rows.filter((x) => x.title.startsWith(u))),
    claimJob: () => Promise.resolve(true),
    finishJob: (...args) => {
      finishCalls.push(args);
      return Promise.reject(new Error('rpc down'));
    },
  };
  // 21:30 Irish time: the brief (AI) and the evening review (inline) are due.
  const r = await runTick(at('2026-07-15T20:30:00Z'), store, m.send, {
    brief: () => Promise.resolve(),
  });
  assert(r.jobs.includes('morning_brief') && r.jobs.includes('evening_review'));
  assertEquals(m.sent.map((x) => x.title).sort(), ['user-1 due', 'user-2 due']);
  // The inline job reached its finish call, and nothing was ever recorded as failed.
  assert(finishCalls.some((c) => c[1] === 'evening_review' && c[3] === true));
  assert(finishCalls.some((c) => c[1] === 'morning_brief' && c[3] === true));
  assert(finishCalls.every((c) => c[3] === true));
});

// Task 21.8: filing older notes, once per local hour, as an AI job.
function withBackfill(m: ReturnType<typeof memory>, users = [U]) {
  m.store.backfillUsers = () =>
    Promise.resolve(
      users.map((user_id) => ({ user_id, settings: { time_zone: 'Europe/Dublin' } })),
    );
  return m;
}

Deno.test('a backfill user claims backfill:HH once per local hour (Task 21.8)', async () => {
  const m = withBackfill(memory({ settings: quietJobs }));
  const ran: string[] = [];
  const extras = { backfill: (u: string) => (ran.push(u), Promise.resolve({ failure: null })) };
  await runTick(at('2026-12-10T14:05:00Z'), m.store, m.send, extras);
  await runTick(at('2026-12-10T14:35:00Z'), m.store, m.send, extras);
  const report = await runTick(at('2026-12-10T15:00:00Z'), m.store, m.send, extras);
  assertEquals(ran, [U, U]);
  assertEquals(
    m.claims.filter((c) => c.startsWith('backfill')),
    ['backfill:14', 'backfill:15'],
  );
  assert(report.ai_ran);
  assert(report.jobs.includes('backfill'));
  // A failure is recorded so the ledger retries it.
  const failing = withBackfill(memory({ settings: quietJobs }));
  await runTick(at('2026-12-10T09:00:00Z'), failing.store, failing.send, {
    backfill: () => Promise.resolve({ failure: 'timeout' }),
  });
  assertEquals(failing.finished.at(-1), [U, 'backfill:09', '2026-12-10', false, 'timeout']);
});

Deno.test('backfill waits when another AI job ran this tick (Task 21.8)', async () => {
  const m = withBackfill(memory({ settings: quietJobs }));
  const ran: string[] = [];
  // 03:30: the page summaries (an AI job) take this tick.
  await runTick(at('2026-12-10T03:30:00Z'), m.store, m.send, {
    pageSummaries: () => Promise.resolve(),
    backfill: (u: string) => (ran.push(u), Promise.resolve({})),
  });
  assertEquals(ran, []);
  assertEquals(
    m.claims.filter((c) => c.startsWith('backfill')),
    [],
  );
});

Deno.test('no claim when backfillUsers is empty (Task 21.8)', async () => {
  const m = withBackfill(memory({ settings: quietJobs }), []);
  await runTick(at('2026-12-10T14:05:00Z'), m.store, m.send, {
    backfill: () => Promise.resolve({}),
  });
  assertEquals(
    m.claims.filter((c) => c.startsWith('backfill')),
    [],
  );
});
