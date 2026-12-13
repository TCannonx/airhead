import {
  type FollowUpT,
  NOTE_PREFIX,
  readAction,
  type SortAnswer,
  type SortAnswerItem,
  type SortedItemT,
  type SortMetaT,
} from '../_shared/schemas/sort.ts';
import { type ActionContext, type NewItemRef, type PlannedAction, planActions } from './actions.ts';
import { type FilingMode, type PlannedFolder, resolveFolder } from './folders.ts';
import { detectSecret } from '../_shared/brain/secretFact.ts';

export type { PlannedFolder } from './folders.ts';

/** An event is created straight away only from this confidence up (otherwise a suggestion). */
export const EVENT_CONFIDENT = 0.8;
/** Below this, the item is a one-tap choice and the capture needs review. */
export const REVIEW_BELOW = 0.6;

export interface PlanContext {
  now: Date;
  /** The person's time zone (default Europe/Dublin). */
  timeZone?: string;
  topics: { id: string; name: string }[];
  lists: { id: string; name: string }[];
  ideas: { id: string; title: string }[];
  /**
   * The event the instant rule made for a longer capture (payload.instant_item_id),
   * by capture id, as the server holds it now (Task 11.1).
   */
  instant?: Map<string, InstantRow>;
  /** Notes sent in this batch (Task 11.0): stamped as seen whatever the answer. */
  notes?: NoteSeen[];
  /**
   * Each capture's text, by id (Task 11.2): what the batch could not place is
   * kept as a Workshop note. Without it, an unplaced capture fails as before.
   */
  texts?: Map<string, string>;
  /**
   * Captures that answer an earlier question (Task 12.2), by capture id. The
   * answer is added to the item's details, and at most one more round is asked.
   */
  answers?: Map<string, AnswerContext>;
  /**
   * Task 21.2 (all optional; the defaults below keep older callers working):
   * the person's live user folders (filing targets); the names of smart
   * folders (never targets); filing settings (default on, 'ask'); related
   * candidate ids by capture id or "note:<id>" (default none, so every related
   * id is dropped); the question budget for this batch (default on, no cap);
   * item and note ids that already had a question; and each capture's existing
   * items (instant events, rule items, reading items) that share its metadata.
   */
  folders?: { id: string; name: string; parent_id: string | null }[];
  smartNames?: string[];
  filing?: { enabled: boolean; new_folders: 'ask' | 'auto' };
  related?: Map<string, Set<string>>;
  questions?: { enabled: boolean; left: number };
  askedAbout?: Set<string>;
  captureItems?: Map<string, { id: string; meta_status: string | null }[]>;
  /**
   * Task 21.3 (optional): secret facts the server guard found in this batch's
   * captures (Shortcut, bookmarklet), by capture id, and device-made facts
   * (payload.fact_item_id), capture id -> fact item id. For either, the
   * model's items, actions, questions and facts are dropped. A guarded capture
   * gets one new fact item whose data.value comes from here, never from the
   * model; a device-made one gets its fact item filed (a MetaUpdate).
   */
  secrets?: Map<string, { label: string; value: string; text?: string; masked?: boolean }>;
  factItems?: Map<string, string>;
}

/** What an answer capture answers (Task 12.2). */
export interface AnswerContext {
  follow_up_id: string;
  question: string;
  /** The round of the question answered (1 = asked about the original note). */
  round: number;
  /** The item the question was about, as the server holds it now; null if gone. */
  item: { id: string; title: string; body: string | null; updated_at: string } | null;
}

/** At most one question per capture or note, with at most 3 quick answers (Task 21.2). */
export const MAX_FOLLOW_UPS = 1;
export const MAX_OPTIONS = 3;
/** Questions stop after the first round: an answer is always final (Task 21.2). */
export const MAX_ROUNDS = 1;
/** Related items per capture or note, and characters of its "about" line (Task 21.2). */
export const MAX_RELATED = 5;
export const ABOUT_MAX = 80;
/** People and projects mentioned, per capture (Task 14.4). */
export const MAX_MENTIONS = 5;

/** Mentions with a real name, once each, at most `left`. */
export function cleanMentions(
  raw: { kind: 'person' | 'project'; name: string }[],
  left: number,
): { kind: 'person' | 'project'; name: string }[] {
  const seen = new Set<string>();
  const out: { kind: 'person' | 'project'; name: string }[] = [];
  for (const m of raw) {
    const name = m.name.replace(/\s+/g, ' ').trim().slice(0, 60);
    const key = `${m.kind}:${name.toLowerCase()}`;
    if (name.length < 2 || seen.has(key) || out.length >= Math.max(0, left)) continue;
    seen.add(key);
    out.push({ kind: m.kind, name });
  }
  return out;
}

/** Checklist steps on a planning task. */
export const MAX_STEPS = 5;

/** A question to the person, written by apply_sort_batch into follow_ups (Task 12.1). */
export interface PlannedFollowUp {
  id: string;
  capture_id: string | null;
  note_id?: string;
  /** The item it is about (new in this batch or existing), or null. */
  item_id: string | null;
  question: string;
  options: string[];
  round: number;
}

/** Generic questions never help (spec 12.1: "never generic"). */
const GENERIC_QUESTION =
  /^(?:is there )?(?:anything|something) else\b|^any (?:other|more|further) (?:details|info|information|thoughts)\b|^(?:can|could) you (?:tell me|give) more\b/i;

/** Cleans the model's questions: specific, short, at most `max`, at most 3 quick answers each. */
export function cleanFollowUps(raw: FollowUpT[] | undefined, max = MAX_FOLLOW_UPS) {
  const out: { question: string; options: string[]; about_item: number }[] = [];
  for (const f of raw ?? []) {
    const question = f.question.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!question || GENERIC_QUESTION.test(question)) continue;
    if (out.some((o) => norm(o.question) === norm(question))) continue;
    const options = [
      ...new Set(f.options.map((o) => o.replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean)),
    ].slice(0, MAX_OPTIONS);
    out.push({ question, options, about_item: Number.isInteger(f.about_item) ? f.about_item : -1 });
    if (out.length >= max) break;
  }
  return out;
}

/** A planning task's checklist, as the item body: one "- [ ] step" line each. */
export function checklistBody(steps: string[]): string {
  return steps.map((s) => `- [ ] ${s}`).join('\n');
}

/** A note looked at by this batch, and what it looked like (Task 11.0). */
export interface NoteSeen {
  id: string;
  /** Length of the note's text at this look; the next look sends what follows. */
  seen_len: number;
  /** Hash of that text, to tell an addition from an edit next time. */
  seen_hash: string;
  /** Set when the note had words to plan that fit no item: it goes to the Workshop (Task 11.2). */
  workshop?: true;
}

/**
 * A capture whose words went to the Workshop (Task 11.2): apply_sort_batch
 * stores the note's id and the reason in the capture's payload, for its chip.
 */
export interface WorkshopRoute {
  capture_id: string;
  item_id: string;
  /** 'unmapped': nothing in it could be placed; 'leftover': only part of it. */
  reason: 'unmapped' | 'leftover';
}

export interface InstantRow {
  id: string;
  title: string;
  status: string;
  start_at: string | null;
  end_at: string | null;
  all_day: boolean;
  rrule: string | null;
  updated_at: string;
  deleted_at: string | null;
  /** Its data, so a reminder set by the same capture keeps the rest (Task 11.0). */
  data?: Record<string, unknown>;
}

/** Columns sorting may tidy on an instant event. */
const TIDY_COLUMNS = ['title', 'status', 'start_at', 'end_at', 'all_day', 'rrule'] as const;

/**
 * Sorting's tidy-up of an instant event (Task 11.1): applied by apply_sort_batch
 * only if the item's updated_at still equals before.updated_at, and logged as an
 * ai_actions row of kind tidy_item (so the Inbox can Undo it).
 */
export interface ItemUpdate {
  /** The ai_actions row id. */
  id: string;
  capture_id: string;
  item_id: string;
  summary: string;
  quote: string;
  confidence: number;
  /** The changed columns as they were, plus updated_at for the freshness check. */
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface PlannedItem {
  /** Made here so actions (a reminder on a new event) can point at it. */
  id: string;
  /** Null for items found in a note (then note_id is set). */
  capture_id: string | null;
  /** The note this item was found in (Task 11.0). */
  note_id?: string;
  type: SortedItemT['type'];
  title: string;
  body: string | null;
  status: 'open' | 'suggested';
  start_at: string | null;
  end_at: string | null;
  all_day: boolean;
  due_at: string | null;
  rrule: string | null;
  calendar: 'personal' | null;
  list_id: string | null;
  topic_names: string[];
  confidence: number;
  data: Record<string, unknown>;
  /** Task 21.2: the capture's folder, when, about line; 'proposed' only when any is set. */
  folder_id: string | null;
  occurred_at: string | null;
  about: string | null;
  meta_status: 'pending' | 'proposed';
}

/** A link between two items, written by apply_item_meta (Task 21.2). */
export interface PlannedLink {
  /** linkId(user, from, to, kind); '' until withLinkIds (links.ts) fills it. */
  id: string;
  from_item_id: string;
  to_item_id: string;
  kind: 'related' | 'derived_from';
  reason: string | null;
  confidence: number | null;
}

/**
 * Metadata for an item that already exists (Task 21.2): a capture's own
 * pending items, or a note. Applied only where meta_status is not 'confirmed'.
 * topic_names and mentions are empty for sorting (filled by the backfill only).
 */
export interface MetaUpdate {
  item_id: string;
  folder_id: string | null;
  proposed_folder: string | null;
  occurred_at: string | null;
  about: string | null;
  topic_names: string[];
  mentions: { kind: 'person' | 'project'; name: string }[];
  meta_status: 'proposed' | 'confirmed';
}

export interface ReadingUpdate {
  capture_id: string;
  summary: string;
  key_points: string[];
  topic_names: string[];
}

export interface ProposedFact {
  text: string;
  category: 'everyday' | 'person' | 'personal';
  source_capture_id: string | null;
  /** 'digest' for the batch's digest (Task 11.0); otherwise absent. */
  source?: 'digest';
}

export interface SortPlan {
  items: PlannedItem[];
  /**
   * Status for each unsorted capture in the batch. A capture the server guard
   * found a secret in (Task 21.3) also carries its new text (the label) and
   * the fact item's id, which apply_sort_batch writes, so the value is never
   * kept in captures.
   */
  captures: {
    id: string;
    status: 'sorted' | 'needs_review' | 'failed';
    text?: string;
    fact_item_id?: string;
  }[];
  /** Topic names to create (not already existing, case-insensitive). */
  new_topics: string[];
  /** Summaries for saved web pages (their reading items get these). */
  reading_updates: ReadingUpdate[];
  /** Saved web pages processed in this batch (their stored text is cleared). */
  link_captures: string[];
  /** Memory facts from typed captures only (never from web pages). */
  facts: ProposedFact[];
  /** AI actions with their checks done (Phase 10). */
  actions: PlannedAction[];
  /** Instant events tidied by this batch instead of new ones (Task 11.1). */
  item_updates: ItemUpdate[];
  /** Notes to stamp with ai_seen_at (Task 11.0), whatever the answer said. */
  notes: NoteSeen[];
  /** Captures whose words went to the Workshop (Task 11.2). */
  workshop: WorkshopRoute[];
  /** Questions about notes that imply more work (Task 12.1). */
  follow_ups: PlannedFollowUp[];
  /** Folders to create (filing 'auto'), root first (Task 21.2). */
  new_folders: PlannedFolder[];
  /** Related and derived_from links (Task 21.2); ids filled by withLinkIds. */
  links: PlannedLink[];
  /** Metadata for existing items: a capture's pending items, notes (Task 21.2). */
  meta_updates: MetaUpdate[];
}

/** The "about" line: one line, at most 80 characters, or null. */
export function cleanAbout(raw: string | null | undefined): string | null {
  const line = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!line) return null;
  // Counted in code points, so a surrogate pair (an emoji) is never split.
  const chars = Array.from(line);
  return chars.length > ABOUT_MAX
    ? `${chars
        .slice(0, ABOUT_MAX - 1)
        .join('')
        .trimEnd()}…`
    : line;
}

/** When it happened: a readable time that is not in the future, as UTC ISO, or null. */
export function cleanOccurredAt(raw: string | null | undefined, now: Date): string | null {
  const t = Date.parse((raw ?? '').trim());
  if (Number.isNaN(t) || t > now.getTime()) return null;
  return new Date(t).toISOString();
}

/**
 * Related items the model picked: only ids from this capture's candidates,
 * never one of its own items, once each, at most 5.
 */
export function cleanRelated(
  raw: SortMetaT['related'] | undefined,
  allowed: Set<string> | undefined,
  own: Set<string>,
): { id: string; reason: string | null; confidence: number }[] {
  const out: { id: string; reason: string | null; confidence: number }[] = [];
  for (const r of raw ?? []) {
    const id = r.id.trim();
    if (!allowed?.has(id) || own.has(id) || out.some((o) => o.id === id)) continue;
    const reason = r.reason.replace(/\s+/g, ' ').trim().slice(0, 200);
    const confidence = Number.isFinite(r.confidence) ? Math.min(1, Math.max(0, r.confidence)) : 0;
    out.push({ id, reason: reason || null, confidence });
    if (out.length >= MAX_RELATED) break;
  }
  return out;
}

/** 00:00 today in the time zone, as UTC ISO: questions are counted per local day. */
export function localMidnight(now: Date, timeZone: string): string {
  const parts = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .format(d)
      .replace(', ', 'T');
  const day = parts(now).slice(0, 10);
  const guess = Date.parse(`${day}T00:00:00Z`);
  // The zone's offset at that time (Date.parse of the local wall time as if UTC).
  const offsetMs = Date.parse(`${parts(new Date(guess))}Z`) - guess;
  return new Date(guess - offsetMs).toISOString();
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * A Workshop note's title from captured words: the first line, capitalised,
 * at most 80 characters. Same as the app's workshopTitle.
 */
export function workshopTitle(text: string): string {
  const line =
    text
      .trim()
      .split('\n')[0]
      ?.trim()
      .replace(/[.\s]+$/, '') ?? '';
  const short = line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
  return short ? short.charAt(0).toUpperCase() + short.slice(1) : 'Untitled';
}
const cleanTopics = (topics: string[]) =>
  [...new Set(topics.map((t) => t.trim()).filter(Boolean))].slice(0, 3);

/** 09:00 tomorrow in the time zone, as UTC ISO: the first reminder of a repeat with no date. */
export function tomorrowMorning(now: Date, timeZone: string, daysAhead = 1): string {
  const local = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .format(d)
      .replace(', ', 'T');
  const day = local(new Date(now.getTime() + daysAhead * 86_400_000)).slice(0, 10);
  // Start from 09:00 UTC that day and correct by the zone's offset at that time.
  const guess = Date.parse(`${day}T09:00:00Z`);
  const offsetMs = Date.parse(`${local(new Date(guess))}:00Z`) - guess;
  return new Date(guess - offsetMs).toISOString();
}

/** 09:00 on a local date (YYYY-MM-DD) in the time zone, as UTC ISO. */
export function nineOn(ymd: string, timeZone: string): string {
  const guess = Date.parse(`${ymd}T09:00:00Z`);
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(new Date(guess))
    .replace(', ', 'T');
  const offsetMs = Date.parse(`${local}:00Z`) - guess;
  return new Date(guess - offsetMs).toISOString();
}

/**
 * When a planning task is due (Task 12.1): before the first occurrence of the
 * event it is for (09:00 the day before, or 09:00 that day, or the start, the
 * first that is still ahead), never later than that; with no event, the model's
 * date if it is ahead, else 09:00 in 3 days.
 */
export function planningDue(
  modelDue: string | null,
  eventStart: string | null,
  now: Date,
  timeZone: string,
): string {
  const ahead = (iso: string | null) => iso !== null && Date.parse(iso) > now.getTime();
  if (eventStart && ahead(eventStart)) {
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(eventStart));
    const before = new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const latest =
      [nineOn(before, timeZone), nineOn(day, timeZone)].find(
        (t) => ahead(t) && Date.parse(t) < Date.parse(eventStart),
      ) ?? eventStart;
    return modelDue && ahead(modelDue) && Date.parse(modelDue) <= Date.parse(latest)
      ? modelDue
      : latest;
  }
  return modelDue && ahead(modelDue) ? modelDue : tomorrowMorning(now, timeZone, 3);
}

/** Birthdays and anniversaries repeat every year even when the model leaves rrule out. */
export function yearlyByNature(type: string, title: string): string | null {
  return type === 'event' && /\b(?:birthday|b-?day|anniversary)\b/i.test(title)
    ? 'FREQ=YEARLY'
    : null;
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/**
 * First due time of a repeating task with no date: 09:00 on the next day the
 * rule allows ("every Friday" starts on a Friday), from tomorrow on.
 */
export function firstDue(rrule: string, now: Date, timeZone: string): string {
  const byday = /BYDAY=([A-Z0-9,+-]+)/i.exec(rrule)?.[1];
  const days = byday ? new Set(byday.split(',').map((d) => d.slice(-2).toUpperCase())) : null;
  if (days) {
    for (let ahead = 1; ahead <= 7; ahead++) {
      const at = tomorrowMorning(now, timeZone, ahead);
      const name = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short' })
        .format(new Date(at))
        .slice(0, 2)
        .toUpperCase();
      if (days.has(name) && WEEKDAYS.includes(name)) return at;
    }
  }
  return tomorrowMorning(now, timeZone);
}

function iso(value: string | null): string | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Same instant or value (timestamps compared as times; the database writes them differently). */
function same(a: unknown, b: unknown): boolean {
  if (typeof a === 'string' && typeof b === 'string') {
    const ta = Date.parse(a);
    const tb = Date.parse(b);
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && /^\d{4}-/.test(a) && /^\d{4}-/.test(b))
      return ta === tb;
  }
  return (a ?? null) === (b ?? null);
}

/**
 * The tidy-up of an instant event from the model's first event item for that
 * capture: only the columns that change. A suggestion becomes a confirmed event
 * when the model is sure; a confirmed one is never demoted.
 */
function tidyOf(row: InstantRow, planned: PlannedItem): Record<string, unknown> {
  const want: Record<(typeof TIDY_COLUMNS)[number], unknown> = {
    title: planned.title,
    status: row.status === 'suggested' && planned.status === 'open' ? 'open' : row.status,
    start_at: planned.start_at ?? row.start_at,
    end_at: planned.end_at,
    all_day: planned.all_day,
    rrule: planned.rrule,
  };
  return Object.fromEntries(
    TIDY_COLUMNS.filter((k) => !same(want[k], row[k])).map((k) => [k, want[k]]),
  );
}

/**
 * Turns the model's answer into rows, applying Airhead's own rules (the model
 * suggests, the rules decide): confident future events are created, anything
 * unsure becomes a suggestion, unknown lists ask first, topics are reused.
 * Anything derived from a saved web page (untrusted content) is only ever a
 * suggestion.
 */
export function planSort(
  captureIds: string[],
  result: SortAnswer,
  ctx: PlanContext,
  linkIds: string[] = [],
  actx?: ActionContext,
): SortPlan {
  const unsorted = new Set(captureIds);
  const links = new Set(linkIds);
  const noteIds = new Set((ctx.notes ?? []).map((n) => n.id));
  const listByName = new Map(ctx.lists.map((l) => [norm(l.name), l.id]));
  const topicNames = new Set(ctx.topics.map((t) => norm(t.name)));
  const ideaByTitle = new Map(ctx.ideas.map((i) => [norm(i.title), i.id]));
  const items: PlannedItem[] = [];
  const newTopics = new Map<string, string>();
  const status = new Map<string, SortPlan['captures'][number]['status']>();
  const readingUpdates: ReadingUpdate[] = [];
  const facts: ProposedFact[] = [];
  const actions: PlannedAction[] = [];
  const seen = new Set<string>();
  const itemUpdates: ItemUpdate[] = [];
  const workshop: WorkshopRoute[] = [];
  const notesToWorkshop = new Set<string>();
  const followUps: PlannedFollowUp[] = [];
  // Task 21.2: filing, links and metadata for existing items.
  const filing = ctx.filing ?? { enabled: true, new_folders: 'ask' as const };
  /** Live user folders plus any planned in this batch, so two captures share a new folder. */
  const knownFolders: { id: string; name: string; parent_id: string | null }[] = [
    ...(ctx.folders ?? []),
  ];
  const newFolders: PlannedFolder[] = [];
  const plannedLinks: PlannedLink[] = [];
  const metaUpdates: MetaUpdate[] = [];
  // Questions (Task 21.2): one per capture or note, within the day's budget,
  // never about an item or note that already had one.
  const questions = ctx.questions ?? { enabled: true, left: Number.POSITIVE_INFINITY };
  let questionsLeft = questions.enabled ? Math.max(0, questions.left) : 0;
  const askedAbout = new Set(ctx.askedAbout ?? []);

  /** The model's meta for one result, with Airhead's rules applied (Task 21.2). */
  const metaOf = (
    meta: SortMetaT | undefined,
    key: string,
    own: Set<string>,
    untrusted: boolean,
  ) => {
    if (!meta) return null;
    // A saved web page may propose a folder, never create one.
    const mode: FilingMode = !filing.enabled
      ? 'off'
      : untrusted
        ? 'ask'
        : filing.new_folders === 'auto'
          ? 'auto'
          : 'ask';
    const where = resolveFolder(meta, knownFolders, ctx.smartNames ?? [], mode);
    for (const f of where.new_folders) {
      knownFolders.push(f);
      newFolders.push(f);
    }
    const about = cleanAbout(meta.about);
    const occurred_at = cleanOccurredAt(meta.occurred_at, ctx.now);
    const related = cleanRelated(meta.related, ctx.related?.get(key), own);
    // Stamped 'proposed' only when there is something to show (I25).
    const any = !!(
      where.folder_id ||
      where.proposed_folder ||
      about ||
      occurred_at ||
      related.length
    );
    return any ? { ...where, about, occurred_at, related } : null;
  };

  const relatedLinks = (
    from: string[],
    related: { id: string; reason: string | null; confidence: number }[],
  ) => {
    for (const f of from)
      for (const r of related)
        plannedLinks.push({
          id: '',
          from_item_id: f,
          to_item_id: r.id,
          kind: 'related',
          reason: r.reason,
          confidence: r.confidence,
        });
  };

  /**
   * A capture's meta goes on all its items: the new ones (in their insert) and
   * the ones it already has that are not confirmed (instant event, rule items,
   * reading item). The first of them is linked to the related items.
   */
  const fileCapture = (r: SortAnswer['results'][number], captureId: string, untrusted: boolean) => {
    const existing = [...(ctx.captureItems?.get(captureId) ?? [])];
    // A device-made fact is filed even before its row has reached the server's list.
    const factId = ctx.factItems?.get(captureId);
    if (factId && !existing.some((x) => x.id === factId))
      existing.push({ id: factId, meta_status: null });
    const mine = items.filter((p) => p.capture_id === captureId);
    const own = new Set([...existing.map((x) => x.id), ...mine.map((p) => p.id)]);
    const m = metaOf(r.meta, captureId, own, untrusted);
    if (!m) return;
    for (const p of mine) {
      p.folder_id = m.folder_id;
      p.about = m.about;
      p.occurred_at = m.occurred_at;
      p.meta_status = 'proposed';
      if (m.proposed_folder) p.data.proposed_folder = m.proposed_folder;
    }
    const open = existing.filter((x) => x.meta_status !== 'confirmed');
    for (const x of open)
      metaUpdates.push({
        item_id: x.id,
        folder_id: m.folder_id,
        proposed_folder: m.proposed_folder,
        occurred_at: m.occurred_at,
        about: m.about,
        topic_names: [],
        mentions: [],
        meta_status: 'proposed',
      });
    // One source per capture: its first new item, else its first existing one.
    const from = mine[0]?.id ?? open[0]?.id;
    if (from) relatedLinks([from], m.related);
  };

  /**
   * A note's meta updates the note itself (Task 21.2); every item found in it
   * gets a derived_from link to it (from = the item, to = the note).
   */
  const fileNote = (r: SortAnswer['results'][number], noteId: string) => {
    const found = items.filter((p) => p.note_id === noteId);
    for (const p of found)
      plannedLinks.push({
        id: '',
        from_item_id: p.id,
        to_item_id: noteId,
        kind: 'derived_from',
        reason: null,
        confidence: null,
      });
    const m = metaOf(r.meta, r.capture_id, new Set([noteId, ...found.map((p) => p.id)]), false);
    if (!m) return;
    metaUpdates.push({
      item_id: noteId,
      folder_id: m.folder_id,
      proposed_folder: m.proposed_folder,
      occurred_at: m.occurred_at,
      about: m.about,
      topic_names: [],
      mentions: [],
      meta_status: 'proposed',
    });
    relatedLinks([noteId], m.related);
  };

  /**
   * A planning task is due before the first occurrence of the event it came
   * with, or in 3 days (Task 12.1).
   */
  const duePlanning = (refs: (NewItemRef | undefined)[], planned: PlannedItem[]) => {
    const event = refs.find((x) => x?.type === 'event' && x.start_at);
    for (const p of planned)
      if (p.data.planning === true)
        p.due_at = planningDue(
          p.due_at,
          event?.start_at ?? null,
          ctx.now,
          ctx.timeZone ?? 'Europe/Dublin',
        );
  };

  /**
   * The question for one result (Tasks 12.1, 21.2): at most one, about one of
   * its own items (or the first non-planning one), within the day's budget and
   * never about an item or note already asked about. An answer never brings
   * another round (MAX_ROUNDS = 1).
   */
  const ask = (
    r: SortAnswer['results'][number],
    refs: (NewItemRef | undefined)[],
    owner: { capture_id: string | null; note_id?: string },
    answer?: AnswerContext,
  ) => {
    const round = answer ? answer.round + 1 : 1;
    if (round > MAX_ROUNDS || questionsLeft <= 0) return;
    if (owner.note_id && askedAbout.has(owner.note_id)) return;
    // A clear instruction that became an action needs no questions (Task 12.4):
    // only a note that implies more work (a planning task) may ask beside one.
    const planning = refs.some((x) => (x as Partial<PlannedItem> | undefined)?.data?.planning);
    if (!answer && (r.actions ?? []).length > 0 && !planning) return;
    const fallback =
      answer?.item?.id ??
      refs.find((x) => x && !(x as Partial<PlannedItem>).data?.planning)?.id ??
      refs.find((x) => x)?.id ??
      null;
    let asked = 0;
    // Every clean question is looked at, so one about an item already asked
    // about gives way to the next; only MAX_FOLLOW_UPS are kept.
    for (const f of cleanFollowUps(r.follow_ups, Number.POSITIVE_INFINITY)) {
      if (asked >= MAX_FOLLOW_UPS || questionsLeft <= 0) break;
      // A further question stays in the thread: about the item first asked about.
      const ref = answer?.item ? answer.item : f.about_item >= 0 ? refs[f.about_item] : undefined;
      const itemId = ref?.id ?? fallback;
      if (itemId && askedAbout.has(itemId)) continue;
      followUps.push({
        id: crypto.randomUUID(),
        ...owner,
        item_id: itemId,
        question: f.question,
        options: f.options,
        round,
      });
      asked += 1;
      questionsLeft -= 1;
      if (itemId) askedAbout.add(itemId);
      if (owner.note_id) askedAbout.add(owner.note_id);
    }
  };

  /**
   * An answer is added to the details of the item it was about (Task 12.2),
   * as a tidy_item change the person can Undo.
   */
  const addAnswer = (captureId: string, answer: AnswerContext) => {
    const text = (ctx.texts?.get(captureId) ?? '').replace(/\s+/g, ' ').trim();
    if (!answer.item || !text) return;
    const line = `${answer.question} ${text}`;
    const body = [answer.item.body?.trim(), line].filter(Boolean).join('\n');
    itemUpdates.push({
      id: crypto.randomUUID(),
      capture_id: captureId,
      item_id: answer.item.id,
      summary: `Added your answer to “${answer.item.title}”`,
      quote: text.slice(0, 300),
      confidence: 1,
      before: { body: answer.item.body, updated_at: answer.item.updated_at },
      after: { body },
    });
  };

  /**
   * Keeps captured words as a Workshop note linked to the capture (Task 11.2):
   * the title from the words, the capture's text word for word in the body.
   */
  const toWorkshop = (captureId: string, words: string, reason: WorkshopRoute['reason']) => {
    const id = crypto.randomUUID();
    items.push({
      id,
      capture_id: captureId,
      type: 'note',
      title: workshopTitle(words),
      body: ctx.texts?.get(captureId) ?? words,
      status: 'open',
      start_at: null,
      end_at: null,
      all_day: false,
      due_at: null,
      rrule: null,
      calendar: null,
      list_id: null,
      topic_names: [],
      confidence: 1,
      data: { workshop: true, workshop_from: reason },
      folder_id: null,
      occurred_at: null,
      about: null,
      meta_status: 'pending',
    });
    workshop.push({ capture_id: captureId, item_id: id, reason });
  };

  const noteTopics = (topics: string[]) => {
    for (const t of topics) if (!topicNames.has(norm(t))) newTopics.set(norm(t), t);
  };

  const mentionsLeft = new Map<string, number>();

  /** One item from the model, with Airhead's rules applied. */
  const toPlanned = (
    it: SortAnswerItem,
    captureId: string | null,
    isLink: boolean,
  ): PlannedItem => {
    const confidence = Math.min(1, Math.max(0, it.confidence));
    const data: Record<string, unknown> = {};
    // The words it came from, for the receipt (Task 12.3).
    const quote = (it.quote ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (quote) data.quote = quote;
    // A planning task's checklist (Task 12.1): kept in data and shown in the body.
    const steps =
      it.type === 'task' && !isLink
        ? [...new Set((it.steps ?? []).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean))]
            .map((s) => s.slice(0, 120))
            .slice(0, MAX_STEPS)
        : [];
    if (steps.length) {
      data.planning = true;
      data.steps = steps;
    }
    // People and projects (Task 14.4): pages link them by name (drain_page_queue).
    const mentions = cleanMentions(
      it.mentions ?? [],
      captureId ? (mentionsLeft.get(captureId) ?? MAX_MENTIONS) : MAX_MENTIONS,
    );
    if (captureId)
      mentionsLeft.set(captureId, (mentionsLeft.get(captureId) ?? MAX_MENTIONS) - mentions.length);
    if (mentions.length) data.mentions = mentions;
    let itemStatus: PlannedItem['status'] = confidence < REVIEW_BELOW ? 'suggested' : 'open';
    let listId: string | null = null;

    const start = iso(it.start_at);
    if (it.type === 'event') {
      const future =
        start !== null && Date.parse(start) >= ctx.now.getTime() - (it.all_day ? 86_400_000 : 0);
      if (!future || confidence < EVENT_CONFIDENT) itemStatus = 'suggested';
    }
    if (it.type === 'list_entry') {
      listId = it.list_name ? (listByName.get(norm(it.list_name)) ?? null) : null;
      if (!listId) {
        itemStatus = 'suggested';
        if (it.list_name) data.proposed_list = it.list_name.trim();
      }
    }
    if (isLink) {
      // Untrusted content: never acted on automatically.
      itemStatus = 'suggested';
      data.from_link = true;
    }
    if (it.suggest_workshop) data.workshop = true;
    const ideaId = it.related_idea_title ? ideaByTitle.get(norm(it.related_idea_title)) : undefined;
    if (ideaId) data.related_idea_id = ideaId;

    const topics = cleanTopics(it.topics);
    noteTopics(topics);

    // A quick fact (Task 21.2): the title is the label, the body the value.
    const fact = it.type === 'fact';
    if (fact) {
      data.value = (it.body ?? '').trim();
      // A fact the model made that reads as a secret is kept as one (Task 21.3):
      // never embedded, linked to a page or sent again.
      data.secret = !!detectSecret(`${it.title.trim()} ${String(data.value)}`);
      data.uses = 0;
      // Facts are never linked to pages (Task 21.3, I1).
      delete data.mentions;
    }

    return {
      id: crypto.randomUUID(),
      capture_id: captureId,
      type: it.type,
      title: it.title.trim().replace(/\.$/, '') || '(untitled)',
      body: fact
        ? null
        : steps.length
          ? [it.body?.trim(), checklistBody(steps)].filter(Boolean).join('\n\n')
          : it.body?.trim() || null,
      status: itemStatus,
      start_at: start,
      end_at: iso(it.end_at),
      all_day: it.all_day,
      // A repeating task needs a first due time, or its reminder never fires.
      due_at:
        iso(it.due_at) ??
        (it.type === 'task' && it.rrule?.trim()
          ? firstDue(it.rrule, ctx.now, ctx.timeZone ?? 'Europe/Dublin')
          : null),
      rrule: it.rrule?.trim() || yearlyByNature(it.type, it.title),
      calendar: it.type === 'event' ? 'personal' : null,
      list_id: listId,
      topic_names: topics,
      confidence,
      data,
      folder_id: null,
      occurred_at: null,
      about: null,
      meta_status: 'pending',
    };
  };

  const keepFacts = (r: SortAnswer['results'][number], captureId: string | null) => {
    for (const f of r.proposed_facts.slice(0, 3)) {
      const text = f.text.trim().slice(0, 200);
      if (text) facts.push({ text, category: f.category, source_capture_id: captureId });
    }
  };

  /** Captures the server guard rewrote: their new text and fact item (Task 21.3). */
  const factCaptures = new Map<string, { text: string; fact_item_id: string }>();
  // A masked secret (a photo's caption, a link's words) is sorted as usual;
  // only a text-only one is the fact itself.
  const isFact = (captureId: string) =>
    (!!ctx.secrets?.has(captureId) && !ctx.secrets.get(captureId)?.masked) ||
    !!ctx.factItems?.has(captureId);

  /**
   * A quick fact's capture (Task 21.3): the model saw only the label, so its
   * items, actions, questions, leftover and facts are dropped. A secret the
   * server guard found becomes one fact item, its value taken from the guard;
   * a device-made fact is already there. Either is filed by the meta.
   */
  const sortFact = (captureId: string, r: SortAnswer['results'][number] | null) => {
    addSecretFact(captureId);
    if (r) fileCapture(r, captureId, false);
    status.set(captureId, 'sorted');
  };

  /** The fact item for a secret the server guard found; its value comes from the guard. */
  const addSecretFact = (captureId: string) => {
    const secret = ctx.secrets?.get(captureId);
    if (secret && !ctx.factItems?.has(captureId) && !factCaptures.has(captureId)) {
      const id = crypto.randomUUID();
      items.push({
        id,
        capture_id: captureId,
        type: 'fact',
        title: secret.label,
        body: null,
        status: 'open',
        start_at: null,
        end_at: null,
        all_day: false,
        due_at: null,
        rrule: null,
        calendar: null,
        list_id: null,
        topic_names: [],
        confidence: 1,
        data: { value: secret.value, secret: true, uses: 0 },
        folder_id: null,
        occurred_at: null,
        about: null,
        meta_status: 'pending',
      });
      factCaptures.set(captureId, {
        text: secret.masked && secret.text ? secret.text : secret.label,
        fact_item_id: id,
      });
    }
  };

  for (const r of result.results) {
    if (seen.has(r.capture_id)) continue;

    // A note the person wrote (Task 11.0): new items and actions only; the note stays as it is.
    if (r.capture_id.startsWith(NOTE_PREFIX)) {
      const noteId = r.capture_id.slice(NOTE_PREFIX.length);
      if (!noteIds.has(noteId)) continue;
      seen.add(r.capture_id);
      // Aligned with r.items, so target_item_index points at the right one.
      const refs: (NewItemRef | undefined)[] = [];
      for (const it of r.items) {
        if (it.type === 'note' || it.type === 'meeting') {
          refs.push(undefined); // the note itself already exists
          continue;
        }
        const planned = toPlanned(it, null, false);
        planned.note_id = noteId;
        planned.data.from_note_id = noteId;
        items.push(planned);
        refs.push(planned);
      }
      if (actx && (r.actions ?? []).length) {
        const planned = planActions(r.capture_id, r.actions.map(readAction), refs, actx);
        actions.push(
          ...planned.map((a) => ({
            ...a,
            capture_id: null,
            note_id: noteId,
            payload: { ...a.payload, note_id: noteId },
          })),
        );
      }
      duePlanning(
        refs,
        items.filter((p) => p.note_id === noteId),
      );
      ask(r, refs, { capture_id: null, note_id: noteId });
      fileNote(r, noteId);
      keepFacts(r, null);
      // Words to plan that fit no item: the note itself goes to the Workshop (Task 11.2).
      if ((r.leftover ?? '').trim()) notesToWorkshop.add(noteId);
      continue;
    }

    const isLink = links.has(r.capture_id);
    if (!unsorted.has(r.capture_id) && !isLink) continue;
    seen.add(r.capture_id);
    // A quick fact (Task 21.3): only its meta is used.
    if (!isLink && isFact(r.capture_id)) {
      sortFact(r.capture_id, r);
      continue;
    }
    const answer = isLink ? undefined : ctx.answers?.get(r.capture_id);
    // An answer is never unplaced: it is added to the item it was about (Task 12.2).
    const unmapped = r.items.length === 0 && (r.actions ?? []).length === 0 && !isLink && !answer;
    let review = unmapped;
    const instantRow = isLink ? undefined : ctx.instant?.get(r.capture_id);
    let tidyDone = false;
    let tidy: ItemUpdate | null = null;
    /** This capture's items in the model's order (a reminder's target_item_index counts these). */
    const refs: (NewItemRef | undefined)[] = [];
    let instantRef: NewItemRef | undefined;

    for (const it of r.items) {
      if (isLink && it.type === 'reading') {
        refs.push(undefined); // the reading item already exists
        continue;
      }
      // Every link in a note already has its reading item from the device (Task 16.1).
      if (it.type === 'reading' && /https?:\/\//i.test(ctx.texts?.get(r.capture_id) ?? '')) {
        refs.push(undefined);
        continue;
      }
      const planned = toPlanned(it, r.capture_id, isLink);

      // The first event of a longer note is the instant event, tidied (Task 11.1).
      if (instantRow && !tidyDone && it.type === 'event') {
        tidyDone = true;
        if (instantRow.deleted_at) {
          refs.push(undefined); // the person removed it: do not bring it back
          continue;
        }
        const after = tidyOf(instantRow, planned);
        if (((after.status as string | undefined) ?? instantRow.status) === 'suggested')
          review = true;
        // A reminder on this event points at the existing item, not a new one.
        instantRef = {
          id: instantRow.id,
          type: 'event',
          start_at: planned.start_at ?? instantRow.start_at,
          all_day: planned.all_day,
          due_at: null,
          data: { ...(instantRow.data ?? {}) },
        };
        refs.push(instantRef);
        if (Object.keys(after).length) {
          tidy = {
            id: crypto.randomUUID(),
            capture_id: r.capture_id,
            item_id: instantRow.id,
            summary: '',
            quote: instantRow.title,
            confidence: planned.confidence,
            before: {
              ...Object.fromEntries(
                Object.keys(after).map((k) => [k, instantRow[k as keyof InstantRow]]),
              ),
              updated_at: instantRow.updated_at,
            },
            after,
          };
        }
        continue;
      }

      if (planned.status === 'suggested' && !isLink) review = true;
      items.push(planned);
      refs.push(planned);
    }

    duePlanning(
      refs,
      items.filter((p) => p.capture_id === r.capture_id),
    );

    if (tidy) {
      const added = items.filter((p) => p.capture_id === r.capture_id).length;
      const title = (tidy.after.title as string | undefined) ?? instantRow?.title ?? '';
      tidy.summary =
        `Tidied “${title}”` + (added ? ` and added ${added} item${added === 1 ? '' : 's'}` : '');
      itemUpdates.push(tidy);
    }

    if (isLink) {
      fileCapture(r, r.capture_id, true);
      if (r.link_summary) {
        const topics = cleanTopics(r.link_summary.topics);
        noteTopics(topics);
        readingUpdates.push({
          capture_id: r.capture_id,
          summary: r.link_summary.summary.trim(),
          key_points: r.link_summary.key_points
            .map((k) => k.trim())
            .filter(Boolean)
            .slice(0, 5),
          topic_names: topics,
        });
      }
    } else {
      // Actions only ever come from what the person typed (never from page text).
      if (actx && (r.actions ?? []).length) {
        const planned = planActions(r.capture_id, r.actions.map(readAction), refs, actx);
        if (instantRow && instantRef) {
          for (const a of planned) {
            if (a.status !== 'applied' || a.target_table !== 'items') continue;
            if (a.target_id !== instantRow.id) continue;
            if (tidy) {
              // Applied with the tidy-up (one freshness check), so Undo restores both.
              tidy.after.data = a.after?.data;
              tidy.before.data = instantRow.data ?? {};
            } else {
              // No tidy-up: an ordinary change to an existing item, checked for freshness.
              a.before = { ...(a.before ?? {}), updated_at: instantRow.updated_at };
            }
          }
        }
        actions.push(...planned);
        if (planned.some((p) => p.status === 'proposed')) review = true;
      }
      // Nothing silently dropped (Task 11.2): an unplaced capture, or the words
      // no item covers, are kept as a Workshop note.
      const text = (ctx.texts?.get(r.capture_id) ?? '').trim();
      const leftover = (r.leftover ?? '').trim();
      if (answer) {
        addAnswer(r.capture_id, answer);
      } else if (unmapped && text) {
        toWorkshop(r.capture_id, text, 'unmapped');
        review = false;
      } else if (
        leftover &&
        !items.some((p) => p.capture_id === r.capture_id && norm(p.title) === norm(leftover))
      ) {
        toWorkshop(r.capture_id, leftover, 'leftover');
      }
      ask(r, refs, { capture_id: r.capture_id }, answer);
      fileCapture(r, r.capture_id, false);
      status.set(r.capture_id, review ? 'needs_review' : 'sorted');
      // Facts are learned only from what the person typed, never from page text.
      keepFacts(r, r.capture_id);
    }
  }

  // The batch's digest becomes an everyday fact, so later batches see it (Task 11.0).
  const digest = (result.digest ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (digest && !facts.some((f) => norm(f.text) === norm(digest)))
    facts.push({ text: digest, category: 'everyday', source_capture_id: null, source: 'digest' });

  // A capture the model skipped altogether is kept in the Workshop too
  // (a quick fact is kept as its fact item instead, Task 21.3).
  for (const id of captureIds) {
    if (!status.has(id) && isFact(id)) {
      sortFact(id, null);
      continue;
    }
    const text = (ctx.texts?.get(id) ?? '').trim();
    if (status.has(id) || !text) continue;
    const answer = ctx.answers?.get(id);
    if (answer) addAnswer(id, answer);
    else toWorkshop(id, text, 'unmapped');
    status.set(id, 'sorted');
  }

  // A masked secret's capture was sorted as usual; its fact is added last.
  for (const id of captureIds) if (ctx.secrets?.get(id)?.masked) addSecretFact(id);

  return {
    items,
    captures: captureIds.map((id) => ({
      id,
      status: status.get(id) ?? 'failed',
      ...(factCaptures.get(id) ?? {}),
    })),
    new_topics: [...newTopics.values()],
    reading_updates: readingUpdates,
    link_captures: linkIds,
    facts,
    actions,
    item_updates: itemUpdates,
    notes: (ctx.notes ?? []).map((n) =>
      notesToWorkshop.has(n.id) ? { ...n, workshop: true as const } : n,
    ),
    workshop,
    follow_ups: followUps,
    new_folders: newFolders,
    links: plannedLinks,
    meta_updates: metaUpdates,
  };
}
