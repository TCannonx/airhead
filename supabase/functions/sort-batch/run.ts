import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';
import { type AIClient, callAI, type UsageStore } from '../_shared/ai.ts';
import { buildSortMessage, SORT_BATCH_SYSTEM } from '../_shared/prompts/sort-batch.v9.ts';
import { buildProfile, type FactRow } from '../_shared/memory.ts';
import { relevantFacts, withRelevant } from '../_shared/relevant.ts';
import { SortResult } from '../_shared/schemas/sort.ts';
import { leaveYearFor } from '../_shared/leave/engine.ts';
import { readWork } from '../_shared/leave/work.ts';
import { readFiling, readQuestions } from '../_shared/brain/brainSettings.ts';
import { captureSecret, isPlainLine, redactForAI } from '../_shared/brain/secretFact.ts';
import { supabaseHistoryStore } from '../_shared/history/store.ts';
import { type ActionContext, type BookingRow, type ItemRow } from './actions.ts';
import { type CandidateRow, pickCandidates } from './candidates.ts';
import { folderPaths } from './folders.ts';
import { withLinkIds } from './links.ts';
import { type NoteRow, noteForSorting, NOTES_PER_BATCH } from './notes.ts';
import {
  type AnswerContext,
  type InstantRow,
  localMidnight,
  MAX_ROUNDS,
  planSort,
} from './plan.ts';
import { type CandidateItem, relatedCandidates } from './related.ts';

export const BATCH_SIZE = 20;
/** A full batch with steps, quotes and questions can pass 8,000 output tokens (seen 2026-11-09). */
export const SORT_MAX_TOKENS = 16_000;

export interface SortBatchOutcome extends Record<string, unknown> {
  ok: boolean;
  error_code: string | null;
  message: string;
  sorted: number;
  items: number;
}

type SortDeps = Parameters<typeof runSortBatch>[0];

/**
 * Sorts up to 20 of the user's oldest unsorted captures in one small-tier call.
 * The run claims its captures first, so two runs never take the same ones (Task 19.5);
 * whatever is still unsorted when it ends, by failure or by an error, is given back.
 */
export async function runSortBatch(
  deps: {
    db: SupabaseClient;
    ai: AIClient;
    store: UsageStore;
    now?: Date;
    /** gte-small in the Edge Runtime; without it, relevant facts are picked by keywords. */
    embed?: (text: string) => Promise<number[]>;
  },
  userId: string,
  background: boolean,
): Promise<SortBatchOutcome> {
  const { data: claimed, error } = await deps.db.rpc('claim_captures_for_sort', {
    p_user: userId,
    p_limit: BATCH_SIZE,
  });
  if (error) throw new Error(`load captures: ${error.message}`);
  const rows = (claimed ?? []) as {
    id: string;
    text: string | null;
    url: string | null;
    payload: unknown;
  }[];
  try {
    return await sortClaimed(deps, userId, background, rows);
  } finally {
    if (rows.length) {
      try {
        // Sorted captures have left 'unsorted', so the release leaves them alone.
        await deps.db.rpc('release_sort_claim', { p_ids: rows.map((c) => c.id) });
      } catch {
        // Never mask the original outcome; the claim goes stale after 5 minutes anyway.
      }
    }
  }
}

async function sortClaimed(
  deps: SortDeps,
  userId: string,
  background: boolean,
  captures: { id: string; text: string | null; url: string | null; payload: unknown }[],
): Promise<SortBatchOutcome> {
  const { db } = deps;
  const now = deps.now ?? new Date();

  const claimed = captures.filter((c) => (c.text ?? c.url ?? '').trim()) as {
    id: string;
    text: string | null;
    url: string | null;
    payload: unknown;
  }[];

  // Secret facts (Task 21.3), before anything reads the text: a device-made
  // fact's capture already holds only its label (payload.fact_item_id); a
  // Shortcut or bookmarklet capture is checked here. From this point on the
  // batch carries the label alone, so the value never reaches the related
  // search, an embedding, the prompt, a Workshop note or a log.
  const { batch, secrets, factItems } = guardSecrets(claimed);

  // Saved web pages waiting for a summary share the batch (their text was
  // stored by read-link and is cleared once summarised).
  const { data: pending } = await db
    .from('captures')
    .select('id, text, url, payload')
    .eq('user_id', userId)
    .eq('payload->>summary_pending', 'true')
    .is('deleted_at', null)
    .order('captured_at', { ascending: true })
    .limit(Math.max(0, BATCH_SIZE - batch.length));
  // Their words go through the same masking as the batch (Task 21.3): an old
  // link capture may still hold a secret line.
  const links = (pending ?? [])
    .filter((c) => typeof (c.payload as { article_text?: unknown })?.article_text === 'string')
    .map((c) => ({ ...c, text: c.text === null ? null : redactForAI(c.text) }));

  // Notes changed since the AI last looked (Task 11.0). They ride along with a
  // batch that runs anyway; the 5-minute check also runs one for a note that has
  // waited 30 minutes (users_due_now), and Sort now always looks.
  const { data: noteRows, error: noteError } = await db.rpc('notes_for_sorting', {
    p_user: userId,
    p_limit: NOTES_PER_BATCH,
  });
  if (noteError) throw new Error(`load notes: ${noteError.message}`);
  const looked = ((noteRows ?? []) as NoteRow[]).map(noteForSorting);
  const notesSeen = looked.map((n) => n.seen);
  const notes = looked.flatMap((n) => (n.send ? [n.send] : []));

  if (batch.length === 0 && links.length === 0 && notes.length === 0) {
    if (notesSeen.length) {
      // Changed, but nothing new to read (e.g. only the title): stamp them, no AI call.
      const { error: stampError } = await db.rpc('apply_sort_batch', {
        p_user_id: userId,
        p_plan: { captures: [], notes: notesSeen },
      });
      if (stampError) throw new Error(`apply: ${stampError.message}`);
    }
    return { ok: true, error_code: null, message: 'Nothing to sort.', sorted: 0, items: 0 };
  }

  const [settings, topics, lists, ideas, corrections, candidateRows, bookingRows] =
    await Promise.all([
      db.from('settings').select('data').eq('user_id', userId).maybeSingle(),
      db.from('topics').select('id, name').eq('user_id', userId).is('deleted_at', null),
      db.from('lists').select('id, name').eq('user_id', userId).is('deleted_at', null),
      db
        .from('items')
        .select('id, title')
        .eq('user_id', userId)
        .eq('type', 'idea')
        .eq('status', 'open')
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(30),
      db
        .from('corrections')
        .select('capture_id, from_value, to_value')
        .eq('user_id', userId)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(5),
      // Existing items a capture may move (Phase 10); picked and capped below.
      db
        .from('items')
        .select(
          'id, type, title, start_at, end_at, all_day, due_at, rrule, series_id, status, data, updated_at',
        )
        .eq('user_id', userId)
        .in('type', ['event', 'task'])
        .eq('status', 'open')
        .is('deleted_at', null)
        .limit(400),
      db
        .from('leave_bookings')
        .select('id, start_date, end_date, start_half, end_half, leave_type, status, deleted_at')
        .eq('user_id', userId)
        .is('deleted_at', null),
    ]);
  // Longer notes whose instant event already exists: sorting tidies that event (Task 11.1).
  const instantIds = batch
    .map((c) => (c.payload as { instant_item_id?: unknown } | null)?.instant_item_id)
    .filter((v): v is string => typeof v === 'string');
  const instantRows = instantIds.length
    ? ((
        await db
          .from('items')
          .select(
            'id, capture_id, title, status, start_at, end_at, all_day, rrule, data, updated_at, deleted_at',
          )
          .eq('user_id', userId)
          .in('id', instantIds)
      ).data ?? [])
    : [];
  const instant = new Map<string, InstantRow>(
    (instantRows as (InstantRow & { capture_id: string | null })[])
      .filter((r) => r.capture_id)
      .map((r) => [r.capture_id as string, r]),
  );

  // Answers to Airhead's questions (Task 12.2): the question and the item it was
  // about come from the server's own rows, never from the capture's payload.
  const answers = await loadAnswers(db, userId, batch);

  const candidates = pickCandidates((candidateRows.data ?? []) as CandidateRow[], now);
  const timeZone =
    ((settings.data?.data as { time_zone?: string } | undefined)?.time_zone as string) ||
    'Europe/Dublin';
  const settingsData = (settings.data?.data ?? {}) as Record<string, unknown>;

  // Second-brain metadata (Task 21.2): folders, questions, related candidates.
  const brain = await loadBrain(deps, userId, now, timeZone, settingsData, {
    captures: [...batch, ...links].map((c) => ({ id: c.id, text: c.text ?? c.url ?? '' })),
    notes,
  });
  const workRaw =
    settingsData.work && typeof settingsData.work === 'object' && !Array.isArray(settingsData.work)
      ? (settingsData.work as Record<string, unknown>)
      : {};
  const actx: ActionContext = {
    userId,
    now,
    today: new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now),
    timeZone,
    workRaw,
    bookings: (bookingRows.data ?? []) as BookingRow[],
    candidates,
    items: new Map(((candidateRows.data ?? []) as ItemRow[]).map((r) => [r.id, r])),
  };

  // Show each correction with the capture it was about, so the model can learn the habit.
  const corrRows = corrections.data ?? [];
  const corrCaptureIds = corrRows.map((c) => c.capture_id).filter(Boolean);
  const corrTexts = corrCaptureIds.length
    ? ((await db.from('captures').select('id, text').in('id', corrCaptureIds)).data ?? [])
    : [];
  const textById = new Map(corrTexts.map((c) => [c.id, c.text ?? '']));

  const ctx = {
    now: now.toISOString(),
    timeZone,
    topics: (topics.data ?? []).map((t) => t.name),
    lists: (lists.data ?? []).map((l) => l.name),
    ideas: (ideas.data ?? []).map((i) => i.title),
    // An earlier capture may hold a secret (one sorted before Task 21.3, or a
    // Shortcut one): only its label is shown.
    corrections: corrRows.map((c) => ({
      capture: redactForAI(textById.get(c.capture_id) ?? ''),
      from: redactDeep(c.from_value),
      to: redactDeep(c.to_value),
    })),
    candidates,
    folders: brain.filing.enabled ? folderPaths(brain.userFolders) : undefined,
    related: brain.candidates,
    leave: (() => {
      const work = readWork({ work: workRaw });
      const year = leaveYearFor(actx.today, work);
      return {
        types: work.leave_types.map((t) => ({ key: t.key, name: t.name })),
        year_start: year.start,
        year_end: year.end,
        entitlement_set: 'entitlement' in workRaw,
      };
    })(),
  };

  // Core memory profile: active facts, most recently used first, ~400 words.
  const { data: factRows } = await db
    .from('memory_facts')
    .select('id, text, last_used_at, created_at')
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('deleted_at', null);
  const profile = buildProfile((factRows ?? []) as FactRow[]);
  // Beyond the core profile: the facts most like these captures (Task 7.11).
  const extra = await relevantFacts(
    {
      embed: deps.embed,
      nearest: async (embedding, limit, min) => {
        const { data, error: err } = await db.rpc('relevant_facts', {
          p_user: userId,
          p_embedding: JSON.stringify(embedding),
          p_limit: limit,
          p_min: min,
        });
        if (err) throw new Error(err.message);
        return (data ?? []) as FactRow[];
      },
    },
    [
      ...batch.map((c) => c.text ?? c.url ?? ''),
      ...links.map((c) => c.text ?? c.url ?? ''),
      ...notes.map((n) => `${n.title}\n${n.text}`),
    ].join('\n'),
    (factRows ?? []) as FactRow[],
    profile.ids,
  );

  const result = await callAI(
    { client: deps.ai, store: deps.store },
    {
      userId,
      task: 'sort_batch',
      tier: 'small',
      system: [SORT_BATCH_SYSTEM, withRelevant(profile.text, extra)],
      messages: [
        {
          role: 'user',
          content: buildSortMessage(
            ctx,
            [
              ...batch.map((c) => {
                const row = instant.get(c.id);
                const answer = answers.get(c.id);
                return {
                  id: c.id,
                  text: c.text ?? '',
                  url: c.url,
                  // A quick fact whose value is hidden: meta only (Task 21.3).
                  fact: (secrets.has(c.id) && !secrets.get(c.id)!.masked) || factItems.has(c.id),
                  answer: answer
                    ? {
                        question: answer.question,
                        about: answer.about,
                        // Always final now (MAX_ROUNDS = 1, Task 21.2).
                        final: answer.round >= MAX_ROUNDS,
                      }
                    : null,
                  instant:
                    row && !row.deleted_at && row.start_at
                      ? { title: row.title, start: row.start_at, all_day: row.all_day }
                      : null,
                };
              }),
              ...links.map((c) => {
                const p = c.payload as { article_text: string; link?: { title?: string | null } };
                return {
                  id: c.id,
                  text: c.text ?? '',
                  url: c.url,
                  article: { title: p.link?.title ?? null, text: p.article_text },
                };
              }),
            ],
            notes,
          ),
        },
      ],
      schema: SortResult,
      // Room for steps, quotes and questions on a full batch (Phase 12); only used tokens cost.
      maxTokens: SORT_MAX_TOKENS,
      effort: 'low',
      background,
    },
  );
  if (!result.ok) {
    // Captures stay unsorted and are retried by the next batch.
    return {
      ok: false,
      error_code: result.error_code,
      message: result.message,
      sorted: 0,
      items: 0,
    };
  }

  const plan = planSort(
    batch.map((c) => c.id),
    result.data,
    {
      now,
      timeZone,
      topics: topics.data ?? [],
      lists: lists.data ?? [],
      ideas: (ideas.data ?? []).map((i) => ({ id: i.id, title: i.title })),
      instant,
      notes: notesSeen,
      // What the batch cannot place is kept as a Workshop note (Task 11.2).
      texts: new Map(batch.map((c) => [c.id, c.text ?? c.url ?? ''])),
      answers,
      folders: brain.userFolders,
      smartNames: brain.smartNames,
      filing: brain.filing,
      related: new Map(
        [...brain.candidates].map(([key, list]) => [key, new Set(list.map((c) => c.id))]),
      ),
      questions: brain.questions,
      askedAbout: brain.askedAbout,
      captureItems: brain.captureItems,
      secrets,
      factItems,
    },
    links.map((c) => c.id),
    actx,
  );
  // Link ids are deterministic (linkId), so a link proposed again hits the same row.
  const { data: applied, error: applyError } = await db.rpc('apply_sort_batch', {
    p_user_id: userId,
    p_plan: await withLinkIds(plan, userId),
  });
  if (applyError) throw new Error(`apply: ${applyError.message}`);

  // Memory: record when facts were last sent, add proposed facts, learn rules.
  // Best-effort: a failure here never undoes the sorting above.
  const usedIds = [...profile.ids, ...extra.map((f) => f.id)];
  if (usedIds.length) {
    await db.from('memory_facts').update({ last_used_at: now.toISOString() }).in('id', usedIds);
  }
  if (plan.facts.length) {
    await db.rpc('add_memory_facts', { p_user_id: userId, p_facts: plan.facts });
  }
  await db.rpc('learn_rules', { p_user_id: userId });
  const counts = applied as {
    items: number;
    captures: number;
    links: number;
    actions?: number;
    notes?: number;
    follow_ups?: number;
  };
  const parts: string[] = [];
  if (counts.captures || !counts.notes)
    parts.push(`Sorted ${counts.captures} capture${counts.captures === 1 ? '' : 's'}`);
  if (counts.notes) {
    const looked = `looked at ${counts.notes} note${counts.notes === 1 ? '' : 's'}`;
    parts.push(parts.length ? looked : looked.charAt(0).toUpperCase() + looked.slice(1));
  }
  if (counts.actions) parts.push(`${counts.actions} action${counts.actions === 1 ? '' : 's'}`);
  if (counts.follow_ups)
    parts.push(`${counts.follow_ups} question${counts.follow_ups === 1 ? '' : 's'}`);
  if (counts.links) parts.push(`summarised ${counts.links} link${counts.links === 1 ? '' : 's'}`);
  return {
    ok: true,
    error_code: null,
    message: `${parts.join(', ')}.`,
    sorted: counts.captures,
    items: counts.items,
  };
}

type BatchCapture = { id: string; text: string | null; url: string | null; payload: unknown };

/**
 * The batch with every secret value taken out (Task 21.3). A capture with
 * payload.fact_item_id is a device-made fact (its text is already the label);
 * any other text-only capture is checked with detectSecret, and a hit's text
 * becomes the label. The value is kept only in `secrets`, from which the plan
 * makes the fact item (data.value comes from code, never from the model).
 */
export function guardSecrets(captures: BatchCapture[]): {
  batch: BatchCapture[];
  secrets: Map<string, { label: string; value: string; text: string; masked: boolean }>;
  factItems: Map<string, string>;
} {
  const secrets = new Map<
    string,
    { label: string; value: string; text: string; masked: boolean }
  >();
  const factItems = new Map<string, string>();
  const batch = captures.map((c) => {
    const files = (c.payload as { files?: unknown } | null)?.files;
    const photo = Array.isArray(files) && files.length > 0;
    const plain = isPlainLine({ text: c.text, url: c.url, photo });
    const factId = (c.payload as { fact_item_id?: unknown } | null)?.fact_item_id;
    if (typeof factId === 'string' && factId) {
      // A device-made fact: a text-only capture is the fact itself (its text is
      // the label); a photo or a link was saved with its value masked and is
      // sorted as usual.
      if (plain) factItems.set(c.id, factId);
      return { ...c, text: c.text === null ? null : redactForAI(c.text) };
    }
    // The device's rule (captureSecret): text alone becomes the label; a
    // photo's caption or a link's words keep their words, the value masked.
    const hit = captureSecret({ text: c.text, url: c.url, photo });
    if (!hit) return c.text === null ? c : { ...c, text: redactForAI(c.text) };
    secrets.set(c.id, hit);
    return { ...c, text: redactForAI(hit.text) };
  });
  return { batch, secrets, factItems };
}

/** Every string inside a correction's value, with any secret replaced by its label. */
function redactDeep(v: unknown): unknown {
  if (typeof v === 'string') return redactForAI(v);
  if (Array.isArray(v)) return v.map(redactDeep);
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x)]));
  return v;
}

/** What sorting needs for second-brain metadata (Task 21.2). */
interface BrainContext {
  userFolders: { id: string; name: string; parent_id: string | null }[];
  smartNames: string[];
  filing: { enabled: boolean; new_folders: 'ask' | 'auto' };
  questions: { enabled: boolean; left: number };
  askedAbout: Set<string>;
  captureItems: Map<string, { id: string; meta_status: string | null }[]>;
  candidates: Map<string, CandidateItem[]>;
}

/**
 * Loads the batch's second-brain context (Task 21.2): live folders (user ones
 * are targets, smart names never), the filing and question settings, the
 * questions already asked since local midnight (first round only), the items
 * and notes that already had a question, each capture's existing items, and
 * related candidates from the hybrid search (keyword-only without embed).
 */
async function loadBrain(
  deps: SortDeps,
  userId: string,
  now: Date,
  timeZone: string,
  settingsData: Record<string, unknown>,
  batch: {
    captures: { id: string; text: string }[];
    notes: { id: string; title: string; text: string }[];
  },
): Promise<BrainContext> {
  const { db } = deps;
  const filing = readFiling(settingsData);
  const questionSettings = readQuestions(settingsData);
  const captureIds = batch.captures.map((c) => c.id);
  const noteIds = batch.notes.map((n) => n.id);
  const [folderRows, todayRows, itemRows] = await Promise.all([
    db
      .from('folders')
      .select('id, name, parent_id, kind')
      .eq('user_id', userId)
      .is('deleted_at', null),
    db
      .from('follow_ups')
      .select('id')
      .eq('user_id', userId)
      .eq('round', 1)
      .gte('created_at', localMidnight(now, timeZone))
      .limit(100),
    captureIds.length
      ? db
          .from('items')
          .select('id, capture_id, meta_status')
          .eq('user_id', userId)
          .in('capture_id', captureIds)
          .is('deleted_at', null)
      : Promise.resolve({ data: [], error: null }),
  ]);
  // A failed read never fails sorting, but it never guesses either: no folders
  // means filing is off this batch; an unknown count or unknown items mean no
  // questions this batch (the cap or "never ask twice" cannot be checked).
  const failed = (what: string, error: { message: string } | null | undefined) => {
    if (error) console.warn(`sort-batch: could not load ${what}: ${error.message}`);
    return !!error;
  };
  const foldersFailed = failed('folders', folderRows.error);
  const countFailed = failed('questions asked today', todayRows.error);
  const itemsFailed = failed('the captures’ items', itemRows.error);
  const folders = (foldersFailed ? [] : (folderRows.data ?? [])) as {
    id: string;
    name: string;
    parent_id: string | null;
    kind: string;
  }[];
  const captureItems = new Map<string, { id: string; meta_status: string | null }[]>();
  for (const r of (itemRows.data ?? []) as {
    id: string;
    capture_id: string;
    meta_status: string | null;
  }[]) {
    const list = captureItems.get(r.capture_id) ?? [];
    list.push({ id: r.id, meta_status: r.meta_status });
    captureItems.set(r.capture_id, list);
  }
  const ownIds = [...captureItems.values()].flat().map((x) => x.id);

  // Never ask twice about the same item or note.
  const askedAbout = new Set<string>();
  const [byItem, byNote] = await Promise.all([
    ownIds.length
      ? db.from('follow_ups').select('item_id').eq('user_id', userId).in('item_id', ownIds)
      : Promise.resolve({ data: [], error: null }),
    noteIds.length
      ? db.from('follow_ups').select('note_id').eq('user_id', userId).in('note_id', noteIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const askedFailed =
    failed('earlier questions about items', byItem.error) ||
    failed('earlier questions about notes', byNote.error);
  for (const r of (byItem.data ?? []) as { item_id: string | null }[])
    if (r.item_id) askedAbout.add(r.item_id);
  for (const r of (byNote.data ?? []) as { note_id: string | null }[])
    if (r.note_id) askedAbout.add(r.note_id);

  // Related candidates through the history store's hybrid search (I20).
  let candidates = new Map<string, CandidateItem[]>();
  try {
    const history = supabaseHistoryStore(db);
    candidates = await relatedCandidates(
      {
        search: async (text) => {
          const embedding = deps.embed ? await deps.embed(text).catch(() => null) : null;
          return (await history.search(userId, text, embedding, 10)).map((item_id) => ({
            item_id,
          }));
        },
        items: async (ids) =>
          (await history.items(userId, ids)).map((r) => ({
            id: r.id,
            type: r.type,
            title: r.title,
            created_at: r.created_at,
          })),
      },
      new Map([
        ...batch.captures.map((c) => [c.id, c.text] as [string, string]),
        ...batch.notes.map((n) => [`note:${n.id}`, `${n.title}\n${n.text}`] as [string, string]),
      ]),
      new Set([...ownIds, ...noteIds]),
    );
  } catch {
    // Related items are a nicety: sorting goes on without them.
  }

  return {
    userFolders: folders
      .filter((f) => f.kind === 'user')
      .map((f) => ({ id: f.id, name: f.name, parent_id: f.parent_id })),
    smartNames: folders.filter((f) => f.kind === 'smart').map((f) => f.name),
    filing: foldersFailed ? { ...filing, enabled: false } : filing,
    questions: {
      enabled: questionSettings.enabled,
      left:
        countFailed || itemsFailed || askedFailed
          ? 0
          : Math.max(0, questionSettings.daily_cap - (todayRows.data ?? []).length),
    },
    askedAbout,
    captureItems,
    candidates,
  };
}

/** An answer as the batch sees it: the plan's context plus the item in words for the prompt. */
type LoadedAnswer = AnswerContext & { about: string };

/**
 * The captures in this batch that answer a question (payload.follow_up_id),
 * with the question, its round and the item it was about, read from the
 * person's own follow_ups and items rows.
 */
async function loadAnswers(
  db: SupabaseClient,
  userId: string,
  batch: { id: string; payload: unknown }[],
): Promise<Map<string, LoadedAnswer>> {
  const byCapture = new Map<string, string>();
  for (const c of batch) {
    const id = (c.payload as { follow_up_id?: unknown } | null)?.follow_up_id;
    if (typeof id === 'string') byCapture.set(c.id, id);
  }
  const out = new Map<string, LoadedAnswer>();
  if (!byCapture.size) return out;
  const { data: rows } = await db
    .from('follow_ups')
    .select('id, question, round, item_id')
    .eq('user_id', userId)
    .in('id', [...new Set(byCapture.values())]);
  const fus = new Map(
    ((rows ?? []) as { id: string; question: string; round: number; item_id: string | null }[]).map(
      (r) => [r.id, r],
    ),
  );
  const itemIds = [...fus.values()].flatMap((f) => (f.item_id ? [f.item_id] : []));
  const { data: itemRows } = itemIds.length
    ? await db
        .from('items')
        .select('id, title, type, body, start_at, due_at, updated_at, deleted_at')
        .eq('user_id', userId)
        .in('id', itemIds)
    : { data: [] };
  const items = new Map(
    (
      (itemRows ?? []) as {
        id: string;
        title: string;
        type: string;
        body: string | null;
        start_at: string | null;
        due_at: string | null;
        updated_at: string;
        deleted_at: string | null;
      }[]
    ).map((r) => [r.id, r]),
  );
  for (const [captureId, fuId] of byCapture) {
    const f = fus.get(fuId);
    if (!f) continue;
    const it = f.item_id ? items.get(f.item_id) : undefined;
    const live = it && !it.deleted_at ? it : undefined;
    out.set(captureId, {
      follow_up_id: f.id,
      question: f.question,
      round: f.round,
      item: live
        ? { id: live.id, title: live.title, body: live.body, updated_at: live.updated_at }
        : null,
      about: live ? `${live.title} | ${live.type} | ${live.start_at ?? live.due_at ?? ''}` : '',
    });
  }
  return out;
}
