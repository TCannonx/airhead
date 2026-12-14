// A stand-in for the Anthropic Messages API, used by CI's end-to-end job (the
// functions get ANTHROPIC_BASE_URL pointing here) and by the Deno contract tests
// (supabase/functions/_shared/ai.contract.test.ts). It answers sorting requests
// with outputs worked out from the capture text, and every other AI task (found
// by its system prompt, or by the web search tool for Scout) from the saved
// answers in tests/fixtures/ai, so the whole flow runs without the paid API.
// A saved answer must match the output schema the request sent, as the real API
// guarantees; when it does not, the request fails (a fixture or schema drifted).
//
// It also rejects requests the real API would reject, so a schema that breaks
// the API's structured-output limits fails CI instead of failing the owner
// (2026-11-08: the sorting schema had 26 union-typed parameters; the limit is 16).
//
// Usage: node tests/mock-ai/server.mjs [port]   (default 4010)
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const PORT = Number(process.argv[2] ?? 4010);
export const MAX_UNION_PARAMS = 16;

export function countUnionParams(schema) {
  let n = 0;
  const seen = new Set();
  const visit = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node.properties)
      for (const p of Object.values(node.properties))
        if (Array.isArray(p.anyOf) || Array.isArray(p.oneOf) || Array.isArray(p.type)) n += 1;
    for (const v of Object.values(node)) {
      if (Array.isArray(v)) v.forEach(visit);
      else visit(v);
    }
  };
  visit(schema);
  return n;
}

const today = (tz = 'Europe/Dublin') =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const blankItem = {
  type: 'note',
  title: '',
  body: null,
  start_at: null,
  end_at: null,
  all_day: false,
  due_at: null,
  rrule: null,
  list_name: null,
  topics: [],
  confidence: 0.9,
  suggest_workshop: false,
  related_idea_title: null,
  quote: '',
  steps: [],
  mentions: [],
};
/**
 * A capture's or note's meta (Task 21.2): empty, except
 * - text starting "Work:" -> folder "Work", about "Q3 numbers for Anna";
 * - text mentioning a boiler -> folder "Home" and, from this capture's own
 *   <related for="…"> list, the first candidate whose title mentions a boiler
 *   (else the first candidate) as related.
 */
export function metaFor(text, related = []) {
  const meta = { folder: '', new_folder: '', about: '', occurred_at: '', related: [] };
  if (/^work:/i.test(text.trim())) {
    meta.folder = 'Work';
    meta.about = 'Q3 numbers for Anna';
  }
  if (/\bboiler\b/i.test(text)) {
    meta.folder = 'Home';
    const pick = related.find((c) => /\bboiler\b/i.test(c.title)) ?? related[0];
    if (pick) meta.related = [{ id: pick.id, reason: 'Same boiler', confidence: 0.8 }];
  }
  return meta;
}

/**
 * The <related for="…"> blocks of a sorting request (prompt v9 grammar):
 * "- <id> | <type> | <title>" lines, by capture id or "note:<id>".
 */
export function relatedBlocks(userText) {
  const out = new Map();
  for (const m of userText.matchAll(/<related for="([^"]+)">\n([\s\S]*?)<\/related>/g)) {
    const list = [];
    for (const line of m[2].split('\n')) {
      const hit = line.match(/^- (\S+) \| ([^|]*?) \| (.*)$/);
      if (hit) list.push({ id: hit[1], type: hit[2].trim(), title: hit[3].trim() });
    }
    out.set(m[1], list);
  }
  return out;
}

const action = (kind, quote, details, confidence = 0.92) => ({
  kind,
  quote,
  confidence,
  details: JSON.stringify(details),
});
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** The next date (after today) that falls on `weekday`, at hour:00 UTC. */
function nextWeekday(weekday, hour) {
  const d = new Date();
  d.setUTCHours(hour, 0, 0, 0);
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() !== weekday);
  return d.toISOString();
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** The next `weekday` after today at local hh:mm in Dublin (GMT in winter, so UTC is close enough). */
function nextWeekdayAt(weekday, hour, minute = 0) {
  const d = new Date(nextWeekday(weekday, hour));
  d.setUTCMinutes(minute);
  return d.toISOString();
}

/** What the model would plausibly return for one capture. */
export function sortOne(id, text, ctx, instant = null, answer = null, related = []) {
  const t = text.trim();
  const lower = t.toLowerCase();
  const result = {
    capture_id: id,
    items: [],
    actions: [],
    leftover: null,
    follow_ups: [],
    proposed_facts: [],
    link_summary: null,
    meta: metaFor(t, related),
  };

  // Words that cannot be placed at all (Task 11.2): no items, no actions.
  if (/^hmm\b/i.test(t)) return result;

  // An answer to an earlier question (Task 12.2): Airhead adds it to the item
  // itself; the model adds the next step it implies, as a task.
  if (answer) {
    result.items.push({
      ...blankItem,
      type: 'task',
      title: `Sandwiches for ${t.replace(/[.\s]+$/, '')}`,
      quote: t,
    });
    return result;
  }

  // "Thinking about a team night out in December, need to figure out where"
  // (Task 12.4): a planning task and specific questions with quick answers.
  const thinking = t.match(
    /^thinking about (?:a |an |the )?(.+?)(?: in (\w+))?, need to (?:figure out|decide|sort out) (.+?)\.?$/i,
  );
  if (thinking) {
    result.items.push({
      ...blankItem,
      type: 'task',
      title: `Plan the ${thinking[1]}`,
      quote: t,
      steps: ['Pick a date', 'Choose where', 'Book it', 'Tell everyone'],
    });
    // One question per capture, at most 3 quick answers (Task 21.2).
    result.follow_ups.push({
      question: 'Where would you like to go?',
      options: ['Pub', 'Restaurant', 'Activity'],
      about_item: 0,
    });
    return result;
  }

  // "Need to sort out car insurance before it renews end of month" (Task 12.1):
  // implied work becomes a planning task with steps, and one specific question.
  const sortOut = t.match(/^need to (sort out|figure out|decide) (.+?)(?: before (.+?))?\.?$/i);
  if (sortOut) {
    result.items.push({
      ...blankItem,
      type: 'task',
      title: cap(`${sortOut[1]} ${sortOut[2]}`),
      quote: t,
      steps: ['Find the current policy', 'Get two quotes', 'Pick one and pay'],
    });
    result.follow_ups.push({
      question: 'When exactly does it renew?',
      options: [],
      about_item: 0,
    });
    return result;
  }

  // "Planning Christmas sandwiches every week on a Friday. Still need to plan but
  // keep as a placeholder" (Task 11.2): a weekly event, plus the words no item covers.
  const plan = t.match(
    /^(?:planning\s+)?(.+?) every week on (?:a )?(\w+day)\.\s*(still need to plan)\b/i,
  );
  if (plan && WEEKDAYS.includes(plan[2].toLowerCase())) {
    const day = WEEKDAYS.indexOf(plan[2].toLowerCase());
    result.items.push({
      ...blankItem,
      type: 'event',
      title: cap(plan[1]),
      start_at: instant?.start ?? nextWeekday(day, 0),
      all_day: instant ? instant.allDay : true,
      rrule: `FREQ=WEEKLY;BYDAY=${plan[2].slice(0, 2).toUpperCase()}`,
      quote: plan[0].split('.')[0],
    });
    // Phase 12: "still need to plan" is implied work, so it becomes a planning
    // task with steps and specific questions (no longer leftover words).
    result.items.push({
      ...blankItem,
      type: 'task',
      title: `Plan ${plan[1]}`,
      quote: cap(plan[3]),
      steps: ['Decide who they are for', 'Count how many people', 'Choose fillings'],
    });
    // One question per capture (Task 21.2).
    result.follow_ups.push({
      question: 'Who are the sandwiches for?',
      options: ['Family', 'Work', 'Friends'],
      about_item: 0,
    });
    return result;
  }

  // "Training on Tuesday. Need a reminder to send report to Trevor" (Task 11.1):
  // the instant event comes back first with a clean title, then the task it lost.
  const reminder = t.match(/^(.+?)\s+(?:on\s+)?(\w+day)\.\s*need a reminder to (.+?)\.?$/i);
  if (reminder) {
    const day = WEEKDAYS.indexOf(reminder[2].toLowerCase());
    result.items.push(
      {
        ...blankItem,
        type: 'event',
        title: cap(reminder[1].replace(/\s+on$/i, '')),
        start_at: instant?.start ?? nextWeekday(day < 0 ? 2 : day, 0),
        all_day: instant ? instant.allDay : true,
      },
      { ...blankItem, type: 'task', title: cap(reminder[3]) },
    );
    return result;
  }

  // "Quiz every Thursday 8pm-12pm": a weekly event with its end time.
  const range = lower.match(
    /^(.+?) every (\w+day) (\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*-\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)\b(.*)$/,
  );
  if (range && WEEKDAYS.includes(range[2])) {
    const h = (n, ap) => (Number(n) % 12) + (ap === 'pm' ? 12 : 0);
    const day = WEEKDAYS.indexOf(range[2]);
    const from = h(range[3], range[5] ?? range[8]) * 60 + Number(range[4] ?? 0);
    let to = h(range[6], range[8]) * 60 + Number(range[7] ?? 0);
    if (to <= from && to >= 720) to -= 720; // "8pm-12pm": until midnight
    if (to <= from) to += 1440;
    const start = instant?.start ?? nextWeekdayAt(day, Math.floor(from / 60), from % 60);
    result.items.push({
      ...blankItem,
      type: 'event',
      title: cap(range[1]),
      start_at: start,
      end_at: new Date(Date.parse(start) + (to - from) * 60_000).toISOString(),
      rrule: `FREQ=WEEKLY;BYDAY=${range[2].slice(0, 2).toUpperCase()}`,
    });
    const rest = range[9].replace(/^[.\s]+/, '').trim();
    if (rest) result.items.push({ ...blankItem, type: 'task', title: cap(rest) });
    return result;
  }

  const left = lower.match(/(\d+(?:\.\d+)?) days?(?: of)?(?: annual)?(?: leave)? left/);
  if (left) {
    result.actions.push(
      action('set_leave_remaining', t, {
        days: Number(left[1]),
        as_of: today(ctx.time_zone),
        leave_type: 'annual',
      }),
    );
    return result;
  }

  const off = lower.match(/^off (\d{1,2})\s*-\s*(\d{1,2}) dec/);
  if (off) {
    const now = new Date();
    const year =
      now.getUTCMonth() === 11 && now.getUTCDate() > Number(off[2])
        ? now.getUTCFullYear() + 1
        : now.getUTCFullYear();
    const pad = (n) => String(n).padStart(2, '0');
    result.actions.push(
      action('book_leave', t, {
        start_date: `${year}-12-${pad(off[1])}`,
        end_date: `${year}-12-${pad(off[2])}`,
        leave_type: 'annual',
        leave_status: 'planned',
      }),
    );
    return result;
  }

  // "I get a haircut every 2-3 weeks ... remind me ... once booked, ensure I have cash"
  if (/once (?:it'?s |it is )?booked/.test(lower) && /(haircut|barber)/.test(lower)) {
    const weeks = lower.match(/every (\d+)/)?.[1] ?? '2';
    const euros = t.match(/€\s?(\d+)/)?.[1];
    result.items.push({
      ...blankItem,
      type: 'task',
      title: 'Text barber for haircut',
      rrule: `FREQ=WEEKLY;INTERVAL=${weeks}`,
    });
    result.actions.push(
      action('add_prep_rule', 'once booked, ensure I have cash', {
        match: ['barber', 'haircut'],
        reminder: euros ? `Bring €${euros} cash` : 'Bring cash',
        minutes_before: 720,
      }),
    );
    return result;
  }

  const every = lower.match(/remind me every (\d+)(?:\s*-\s*\d+)? weeks? to (.+?)\.?$/);
  if (every) {
    const title = every[2].charAt(0).toUpperCase() + every[2].slice(1);
    result.items.push({
      ...blankItem,
      type: 'task',
      title,
      rrule: `FREQ=WEEKLY;INTERVAL=${every[1]}`,
    });
    return result;
  }

  const moved = lower.match(/^(.+?) moved to (\w+) (\d{1,2})\s*(am|pm)$/);
  if (moved) {
    const name = moved[1].trim();
    const matches = (ctx.existing_items ?? []).filter((c) => c.title.toLowerCase().includes(name));
    const day = WEEKDAYS.indexOf(moved[2]);
    if (matches.length && day >= 0) {
      const hour = (Number(moved[3]) % 12) + (moved[4] === 'pm' ? 12 : 0);
      result.actions.push(
        action('reschedule_item', t, {
          target_id: matches[0].id,
          other_matches: matches.slice(1).map((c) => c.id),
          start_at: nextWeekday(day, hour),
          all_day: false,
        }),
      );
      return result;
    }
  }

  // "Call the plumber. Maybe something about the shed" (Task 11.2): a task, and
  // a vague part no item covers, as leftover words.
  const vaguePart = t.match(/^(.+?)\.\s+(maybe .+?)\.?$/i);
  if (vaguePart) {
    result.items.push({
      ...blankItem,
      type: 'task',
      title: cap(vaguePart[1]),
      quote: vaguePart[1],
    });
    result.leftover = cap(vaguePart[2]);
    return result;
  }

  // "Need to ask Niamh and Trevor about the kitchen extension by Friday" (Task 14.4):
  // a task due that day that mentions its people and project.
  const need = t.match(/^need to (.+?) by (\w+day)\b/i);
  if (need) {
    const day = WEEKDAYS.indexOf(need[2].toLowerCase());
    result.items.push({
      ...blankItem,
      type: 'task',
      title: cap(need[1].trim()),
      due_at: day >= 0 ? nextWeekday(day, 17) : null,
      quote: t,
      mentions: [
        ...[...need[1].matchAll(/\b([A-Z][a-z]+)\b/g)].map((m) => ({ kind: 'person', name: m[1] })),
        ...[...need[1].matchAll(/about the ([a-z ]+)$/gi)].map((m) => ({
          kind: 'project',
          name: m[1].trim(),
        })),
      ].slice(0, 5),
    });
    return result;
  }

  result.items.push({ ...blankItem, title: t.charAt(0).toUpperCase() + t.slice(1) });
  return result;
}

/**
 * What the model would plausibly return for one of the person's notes (Task 11.0):
 * only what the new text asks for; the note itself is never returned.
 */
export function sortNote(id, text, related = []) {
  const result = {
    capture_id: `note:${id}`,
    items: [],
    actions: [],
    leftover: null,
    follow_ups: [],
    proposed_facts: [],
    link_summary: null,
    meta: metaFor(text, related),
  };
  // "need to send the report to Trevor by Friday": a task due that day.
  const need = text.match(/need to (.+?) by (\w+day)\b/i);
  if (need) {
    const day = WEEKDAYS.indexOf(need[2].toLowerCase());
    result.items.push({
      ...blankItem,
      type: 'task',
      title: cap(need[1].trim()),
      due_at: day >= 0 ? nextWeekday(day, 17) : null,
      // People and projects (Task 14.4): the capitalised names, and "the <project>".
      mentions: [
        ...[...need[1].matchAll(/\b([A-Z][a-z]+)\b/g)].map((m) => ({ kind: 'person', name: m[1] })),
        ...[...need[1].matchAll(/about the ([a-z ]+)$/gi)].map((m) => ({
          kind: 'project',
          name: m[1].trim(),
        })),
      ].slice(0, 5),
    });
  }
  return result;
}

/** Answers a sorting request from the captures and notes in its user message. */
export function sortAnswer(userText) {
  const ctxMatch = userText.match(/Context:\n(\{.*\})\n/);
  const ctx = ctxMatch ? JSON.parse(ctxMatch[1]) : {};
  const results = [];
  const related = relatedBlocks(userText);
  const re =
    /<capture id="([^"]+)"(?: instant_event="([^"]*)")?(?: answer_to="([^"]*)" about="([^"]*)"(?: final="true")?)?(?: fact="true")?>\n(?:url: [^\n]*\n)?([\s\S]*?)\n<\/capture>/g;
  for (const m of userText.matchAll(re)) {
    const text = m[5].replace(/\n<article[\s\S]*<\/article>$/, '');
    // instant_event="title | start (all day)": the event Airhead already made.
    const inst = m[2]?.match(/^(.*) \| (\S+)( \(all day\))?$/);
    const instant = inst ? { title: inst[1], start: inst[2], allDay: !!inst[3] } : null;
    const answer = m[3] !== undefined ? { question: m[3], about: m[4] } : null;
    const one = sortOne(m[1], text, ctx, instant, answer, related.get(m[1]) ?? []);
    // fact="true" (Task 21.3): a quick fact whose value is hidden; meta only.
    if (/^<capture [^>]*\bfact="true"/.test(m[0]))
      results.push({
        ...one,
        items: [],
        actions: [],
        follow_ups: [],
        proposed_facts: [],
        leftover: null,
      });
    else results.push(one);
  }
  const notes = /<note id="([^"]+)" title="[^"]*">\n([\s\S]*?)\n<\/note>/g;
  for (const m of userText.matchAll(notes))
    results.push(sortNote(m[1], m[2], related.get(`note:${m[1]}`) ?? []));
  // A digest when a note asked for something (stored as a memory fact).
  const found = results.find((r) => r.capture_id.startsWith('note:') && r.items.length);
  const digest = found ? `Noted from their notes: ${found.items[0].title}.` : null;
  return { results, digest };
}

/** A saved answer from tests/fixtures/ai (read when needed). */
export function fixture(name) {
  return JSON.parse(readFileSync(new URL(`../fixtures/ai/${name}.json`, import.meta.url), 'utf8'));
}

/**
 * The evening planner (Task 13.6/13.9), worked out from the digest the way the
 * defaults are: prepare the evening before for a start before 12:00, else 3
 * hours before (not before 08:00); leave at start minus travel minus 10; do at
 * a timed task's due time. Nothing for all-day items or linked events.
 */
export function planAnswer(user) {
  const m = /<digest>\n([\s\S]*)\n<\/digest>/.exec(user ?? '');
  const empty = { items: [], tonight: [], clashes: [], digest_draft: '' };
  if (!m) return empty;
  const d = JSON.parse(m[1]);
  const hm = (min) =>
    `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const items = [];
  for (const i of d.items ?? []) {
    if (i.kind === 'linked' || !i.time) continue;
    const start = toMin(i.time);
    const nudges = [];
    if (i.kind === 'event') {
      if (start < 12 * 60) {
        nudges.push({ kind: 'prepare', at: `${d.date} ${d.prepare_evening_time}` });
      } else {
        nudges.push({
          kind: 'prepare',
          at: `${i.occurrence_date} ${hm(Math.max(start - 180, 8 * 60))}`,
        });
      }
      const leave = start - (i.travel_minutes ?? d.default_travel_minutes) - 10;
      if (leave >= 0) nudges.push({ kind: 'leave', at: `${i.occurrence_date} ${hm(leave)}` });
    } else if (i.kind === 'task') {
      nudges.push({ kind: 'do', at: `${i.occurrence_date} ${i.time}` });
    }
    items.push({
      item_id: i.item_id,
      occurrence_date: i.occurrence_date,
      surface_at: '',
      effort_minutes: 0,
      needs: [],
      prep: i.prep ?? [],
      nudges: nudges.map((n) => ({
        ...n,
        title: `${n.kind === 'prepare' ? 'Get ready' : n.kind === 'leave' ? 'Time to leave' : 'Do'}: ${i.title}`,
        body: '',
        reason: 'Worked out by the stand-in',
        delivery: 'push',
      })),
      reason: 'Stand-in plan',
      confidence: 0.8,
      reading_slot: '',
    });
  }
  return { ...empty, items };
}

/**
 * The backfill (Task 21.8): each note in <items> gets the folder its title's
 * word names in the fixture (e.g. "Boiler" → Home) and its title as the about
 * line, plus one answer for a note that was never sent.
 */
function backfillAnswer(user) {
  const { folder_by_word, stray } = fixture('backfill');
  const m = /<items>\n([\s\S]*?)\n<\/items>/.exec(user);
  const items = m ? JSON.parse(m[1]) : [];
  const results = items.map((i) => {
    const word = Object.keys(folder_by_word).find((w) => i.title.includes(w));
    return {
      item_id: i.id,
      meta: {
        folder: word ? folder_by_word[word] : '',
        new_folder: '',
        about: i.title.slice(0, 80),
        occurred_at: '',
        related: [],
      },
      topics: [],
      mentions: [],
    };
  });
  return { results: [...results, stray] };
}

/**
 * Every structured-output task the functions send, found by the start of its
 * fixed system prompt. `answer` gets the user text and whether images were sent.
 */
export const TASKS = [
  { task: 'sort_batch', prompt: 'You sort the captures', answer: ({ user }) => sortAnswer(user) },
  { task: 'ask', prompt: 'You answer one person', answer: () => fixture('ask').answer },
  {
    task: 'morning_brief',
    prompt: "You write one person's morning brief",
    answer: () => fixture('brief').output,
  },
  {
    task: 'check_contradictions',
    prompt: 'You check a short list of facts',
    answer: () => fixture('contradictions').output,
  },
  {
    task: 'workshop_flesh_out',
    prompt: 'You help one person think an idea through',
    answer: () => fixture('workshop').flesh_out,
  },
  {
    task: 'workshop_turn',
    prompt: 'You and one person are thinking an idea through together',
    answer: () => fixture('workshop').turn,
  },
  {
    task: 'import_extract',
    prompt: 'You turn a schedule',
    answer: () => fixture('import-screenshot').output,
  },
  {
    task: 'suggest_leave',
    prompt: 'You help one person plan time off',
    answer: () => fixture('leave').output,
  },
  {
    task: 'weekly_review',
    prompt: "You write one person's weekly review",
    answer: () => fixture('review').review,
  },
  {
    task: 'plan_day',
    prompt: "You plan one person's coming days",
    answer: ({ user }) => planAnswer(user),
  },
  {
    task: 'day_digest',
    prompt: "You write a short record of one person's day",
    answer: () => fixture('day-digest').output,
  },
  {
    task: 'month_digest',
    prompt: "You write a short record of one person's month",
    answer: () => fixture('month-digest').output,
  },
  {
    task: 'page_summary',
    prompt: "You keep a running page about one thing in a person's life",
    answer: () => fixture('page-summary').output,
  },
  {
    task: 'link_enrich',
    prompt: 'You describe one web page a person saved',
    answer: () => fixture('link-enrich').output,
  },
  {
    task: 'topic_collate',
    prompt: 'You keep a running page on one topic a person is reading about',
    answer: () => fixture('topic-collate').output,
  },
  {
    task: 'timing_pref',
    prompt: 'You word one habit Airhead noticed',
    answer: () => fixture('timing-pref').output,
  },
  {
    task: 'backfill_meta',
    prompt: "You file a person's older notes",
    answer: ({ user }) => backfillAnswer(user),
  },
  {
    task: 'summarise_note',
    prompt: "You summarise one person's note",
    answer: ({ images }) => fixture('summarise')[images ? 'ink_output' : 'typed_output'],
  },
];

/** Prompts may spell the apostrophe either way; match on the plain one. */
const plain = (s) => s.replaceAll('’', "'");

/** The task a system prompt belongs to, or undefined. */
export const taskFor = (system) => TASKS.find((t) => plain(system).startsWith(t.prompt));

/**
 * Where `value` breaks the JSON schema (the subset structured outputs use), or
 * null when it matches. The real API only ever returns matching output.
 */
export function schemaMismatch(schema, value, root = schema, path = '$') {
  if (!schema || typeof schema !== 'object') return null;
  if (schema.$ref) {
    const target = schema.$ref
      .replace(/^#\//, '')
      .split('/')
      .reduce((node, key) => node?.[key], root);
    return schemaMismatch(target, value, root, path);
  }
  const options = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(options))
    return options.some((o) => schemaMismatch(o, value, root, path) === null)
      ? null
      : `${path}: matches none of the options`;
  if (schema.const !== undefined && value !== schema.const) return `${path}: not ${schema.const}`;
  if (Array.isArray(schema.enum) && !schema.enum.includes(value))
    return `${path}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`;
  const kind =
    value === null
      ? 'null'
      : Array.isArray(value)
        ? 'array'
        : Number.isInteger(value)
          ? 'integer'
          : typeof value;
  const types = schema.type === undefined ? [] : [schema.type].flat();
  if (types.length && !types.some((t) => t === kind || (t === 'number' && kind === 'integer')))
    return `${path}: expected ${types.join(' or ')}, got ${kind}`;
  if (kind === 'array' && schema.items)
    for (const [i, v] of value.entries()) {
      const bad = schemaMismatch(schema.items, v, root, `${path}[${i}]`);
      if (bad) return bad;
    }
  if (kind === 'object') {
    const props = schema.properties ?? {};
    for (const key of schema.required ?? []) if (!(key in value)) return `${path}.${key}: missing`;
    for (const [key, v] of Object.entries(value)) {
      if (key in props) {
        const bad = schemaMismatch(props[key], v, root, `${path}.${key}`);
        if (bad) return bad;
      } else if (schema.additionalProperties === false) return `${path}.${key}: not in the schema`;
    }
  }
  return null;
}

/** The queries in Scout's user message ("Queries:\n- one\n- two"). */
export const scoutQueries = (user) =>
  [...user.matchAll(/^- (.+)$/gm)].map((m) => m[1].trim()).filter(Boolean);

/** A web search answer for Scout: one search per query, then the saved final text. */
export function scoutAnswer(user, maxUses) {
  const queries = scoutQueries(user).slice(0, maxUses);
  const saved = fixture('scout');
  return {
    content: [
      ...queries.flatMap((query, i) => [
        { type: 'server_tool_use', id: `srvtoolu_mock_${i}`, name: 'web_search', input: { query } },
        {
          type: 'web_search_tool_result',
          tool_use_id: `srvtoolu_mock_${i}`,
          content: saved.results ?? [],
        },
      ]),
      { type: 'text', text: saved.text },
    ],
    searches: queries.length,
  };
}

function reply(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
const apiError = (res, status, message) =>
  reply(res, status, { type: 'error', error: { type: 'invalid_request_error', message } });

/** The stand-in server (not yet listening). */
export function createMockServer() {
  return createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') return reply(res, 200, { ok: true });
    if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages'))
      return apiError(res, 404, 'not found');
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return apiError(res, 400, 'mock: body is not JSON');
      }
      const schema = body.output_config?.format?.schema;
      if (schema) {
        const n = countUnionParams(schema);
        if (n > MAX_UNION_PARAMS) {
          console.log(`mock-ai: rejected schema with ${n} union params`);
          return apiError(
            res,
            400,
            `Schemas contain too many parameters with union types (${n} parameters with type arrays or anyOf). The limit is ${MAX_UNION_PARAMS}.`,
          );
        }
      }
      const system = (
        typeof body.system === 'string' ? [{ text: body.system }] : (body.system ?? [])
      )
        .map((b) => b.text ?? '')
        .join('\n');
      const blocks = (body.messages ?? []).flatMap((m) =>
        typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content,
      );
      const user = blocks.map((c) => c.text ?? '').join('\n');
      const images = blocks.some((c) => c.type === 'image');
      const message = (content, extraUsage = {}, stopReason = 'end_turn') =>
        reply(res, 200, {
          id: `msg_mock_${Date.now()}`,
          type: 'message',
          role: 'assistant',
          model: body.model,
          content,
          stop_reason: stopReason,
          stop_sequence: null,
          usage: {
            input_tokens: 100,
            output_tokens: 50,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            ...extraUsage,
          },
        });

      // Scout: the web search server tool, no output schema.
      const search = (body.tools ?? []).find((t) => t.name === 'web_search');
      if (search) {
        if (!/^web_search_\d{8}$/.test(search.type ?? '') || !(search.max_uses >= 1))
          return apiError(res, 400, `mock: unknown web search tool ${JSON.stringify(search)}`);
        const { content, searches } = scoutAnswer(user, search.max_uses);
        console.log(`mock-ai: web search for ${searches} quer${searches === 1 ? 'y' : 'ies'}`);
        return message(content, { server_tool_use: { web_search_requests: searches } });
      }

      // Look-ups the caller runs itself (Task 14.7): a scripted round that calls
      // the first one once, then the saved answer. Bad tool definitions are refused.
      const clientTools = (body.tools ?? []).filter((t) => !t.type || t.type === 'custom');
      for (const t of clientTools) {
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(t.name ?? '') || t.input_schema?.type !== 'object')
          return apiError(res, 400, `mock: bad tool definition ${JSON.stringify(t)}`);
      }
      const looked = blocks.some((c) => c.type === 'tool_result');
      if (clientTools.length && !looked) {
        const tool = clientTools[0];
        const input = tool.name === 'search_history' ? { query: 'last time' } : {};
        console.log(`mock-ai: calls look-up ${tool.name}`);
        return message(
          [{ type: 'tool_use', id: `toolu_mock_${Date.now()}`, name: tool.name, input }],
          {},
          'tool_use',
        );
      }

      const task = taskFor(system);
      if (!task) {
        console.log('mock-ai: no saved answer for this task');
        return apiError(res, 400, 'mock: no saved answer for this task');
      }
      const answer = task.answer({ user, images });
      if (schema) {
        const bad = schemaMismatch(schema, answer);
        if (bad) {
          console.log(`mock-ai: saved ${task.task} answer breaks the schema: ${bad}`);
          return apiError(res, 400, `mock: saved ${task.task} answer breaks the schema: ${bad}`);
        }
      }
      console.log(
        task.task === 'sort_batch'
          ? `mock-ai: sorted ${answer.results.length} capture(s) and note(s)`
          : `mock-ai: answered ${task.task}`,
      );
      message([{ type: 'text', text: JSON.stringify(answer) }]);
    });
  });
}

if (process.argv[1]?.endsWith('server.mjs')) {
  createMockServer().listen(PORT, '0.0.0.0', () => console.log(`mock-ai listening on ${PORT}`));
}
