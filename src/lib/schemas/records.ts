import { z } from 'zod';

/**
 * Zod schemas for every synced table. Shared by the local database, the sync
 * payloads and (later) the Edge Functions. Timestamps are ISO strings exactly
 * as Postgres/PostgREST return them; date-only values are YYYY-MM-DD.
 */
const ts = z.iso.datetime({ offset: true });
const date = z.iso.date();
const id = z.guid();

export const syncColumns = {
  id,
  user_id: id,
  created_at: ts,
  updated_at: ts,
  /** Set by the server; null until the row has been pushed once. */
  server_updated_at: ts.nullable(),
  deleted_at: ts.nullable(),
};

export const settingsSchema = z.object({
  ...syncColumns,
  data: z.record(z.string(), z.unknown()),
});

export const deviceSchema = z.object({
  ...syncColumns,
  name: z.string(),
  platform: z.string(),
  push_subscription: z.unknown().nullable(),
  receives_notifications: z.boolean(),
  last_sync_at: ts.nullable(),
});

export const CAPTURE_KINDS = ['text', 'link', 'ink', 'image', 'import'] as const;
export const CAPTURE_SOURCES = ['app', 'shortcut', 'bookmarklet'] as const;
export const CAPTURE_STATUSES = ['unsorted', 'sorted', 'needs_review', 'failed'] as const;

export const captureSchema = z.object({
  ...syncColumns,
  kind: z.enum(CAPTURE_KINDS),
  text: z.string().nullable(),
  url: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
  source: z.enum(CAPTURE_SOURCES),
  status: z.enum(CAPTURE_STATUSES),
  captured_at: ts,
  sorted_at: ts.nullable(),
});

export const ITEM_TYPES = [
  'task',
  'event',
  'reading',
  'idea',
  'meeting',
  'note',
  'list_entry',
  // A quick fact (Task 21.1): title = label, data.value, data.secret, data.uses.
  'fact',
] as const;
export const ITEM_STATUSES = ['open', 'suggested', 'done', 'dropped'] as const;
/** NULL: never processed (rows from before Task 21.1); new rows are pending. */
export const META_STATUSES = ['pending', 'proposed', 'confirmed'] as const;

export const itemSchema = z.object({
  ...syncColumns,
  capture_id: id.nullable(),
  type: z.enum(ITEM_TYPES),
  title: z.string(),
  body: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
  status: z.enum(ITEM_STATUSES),
  due_at: ts.nullable(),
  start_at: ts.nullable(),
  end_at: ts.nullable(),
  all_day: z.boolean(),
  rrule: z.string().nullable(),
  calendar: z.enum(['personal', 'us']).nullable(),
  series_id: id.nullable(),
  list_id: id.nullable(),
  topic_ids: z.array(id),
  confidence: z.number().min(0).max(1).nullable(),
  top3_date: date.nullable(),
  carry_count: z.number().int().min(0),
  completed_at: ts.nullable(),
  /** Second-brain metadata (Task 21.1). Optional so rows from older devices still parse. */
  folder_id: id.nullish(),
  /** When it happened ("When" shows occurred_at ?? the capture time). */
  occurred_at: ts.nullish(),
  /** One line about the item, at most 80 characters. */
  about: z.string().nullish(),
  meta_status: z.enum(META_STATUSES).nullish(),
});

export const listSchema = z.object({
  ...syncColumns,
  name: z.string().min(1),
  sort_order: z.number().int(),
});

export const topicSchema = z.object({
  ...syncColumns,
  name: z.string().min(1),
});

export const correctionSchema = z.object({
  ...syncColumns,
  capture_id: id.nullable(),
  from_value: z.record(z.string(), z.unknown()),
  to_value: z.record(z.string(), z.unknown()),
});

export const memoryFactSchema = z.object({
  ...syncColumns,
  text: z.string().min(1),
  category: z.enum(['everyday', 'person', 'personal']),
  status: z.enum(['active', 'pending_approval', 'archived']),
  source_capture_id: id.nullable(),
  last_used_at: ts.nullable(),
});

export const learnedRuleSchema = z.object({
  ...syncColumns,
  pattern: z.string().min(1),
  match_kind: z.enum(['prefix', 'keyword']),
  result: z.object({
    type: z.enum(ITEM_TYPES),
    list_id: id.nullish(),
    calendar: z.enum(['personal', 'us']).nullish(),
  }),
  hits: z.number().int().min(0),
  enabled: z.boolean(),
});

export const CALENDARS = ['personal', 'us'] as const;

export const seriesSchema = z.object({
  ...syncColumns,
  name: z.string().min(1),
  calendar: z.enum(CALENDARS),
  colour: z.string().nullable(),
  source_kind: z.enum(['manual', 'import']),
  source_path: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
});

export const FEED_KINDS = ['us_out', 'me_out', 'linked_in'] as const;

export const feedSchema = z.object({
  ...syncColumns,
  kind: z.enum(FEED_KINDS),
  name: z.string(),
  colour: z.string().nullable(),
  /** Hex SHA-256 of an outgoing feed's token; the token itself is never stored. */
  token_hash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
  url: z.string().nullable(),
  enabled: z.boolean(),
  settings: z.record(z.string(), z.unknown()),
  last_fetched_at: ts.nullable(),
  last_error: z.string().nullable(),
});

/** One occurrence of a linked calendar's event. Written by the server only. */
export const externalEventSchema = z.object({
  ...syncColumns,
  feed_id: id,
  occurrence_key: z.string(),
  title: z.string(),
  location: z.string().nullable(),
  description: z.string().nullable(),
  start_at: ts,
  end_at: ts.nullable(),
  all_day: z.boolean(),
});

export const WORK_LOCATIONS = ['wfh', 'office', 'client', 'travel', 'off'] as const;

export const workDaySchema = z.object({
  ...syncColumns,
  date,
  location: z.enum(WORK_LOCATIONS),
  note: z.string().nullable(),
});

export const LEAVE_STATUSES = ['planned', 'requested', 'approved', 'taken'] as const;

export const leaveBookingSchema = z.object({
  ...syncColumns,
  start_date: date,
  end_date: date,
  start_half: z.boolean(),
  end_half: z.boolean(),
  leave_type: z.string().min(1),
  status: z.enum(LEAVE_STATUSES),
  share_us: z.boolean(),
  /** PostgREST returns numeric as a number (or a string for very large values). */
  days: z.coerce.number().nullable(),
  note: z.string().nullable(),
  capture_id: id.nullable(),
});

/** A morning brief (Task 5.1): written by the server, read-only on devices. */
export const briefTop3Schema = z.object({
  item_id: id,
  title: z.string(),
  why: z.string().nullable(),
  minutes: z.number().int().min(5).max(480),
  /** Suggested free slot today, local HH:MM, or null when nothing fits. */
  slot: z.object({ start: z.string(), end: z.string() }).nullable(),
});

export const briefContentSchema = z.object({
  reflection: z.string().nullable().default(null),
  top3: z.array(briefTop3Schema).default([]),
  also_today: z.array(id).default([]),
  prep: z.array(z.object({ text: z.string(), send_at: ts, item_id: id.nullable() })).default([]),
  /** What the planner decided for today (Task 15.2); null without a plan. */
  plan: z
    .object({
      prepare_now: z.array(z.string()).default([]),
      clashes: z.array(z.string()).default([]),
      surfacing: z.array(z.object({ item_id: id, title: z.string() })).default([]),
      reading: z.object({ item_id: id, title: z.string() }).nullable().default(null),
      left_out: z.string().nullable().default(null),
    })
    .nullable()
    .default(null),
});

export const briefSchema = z.object({
  ...syncColumns,
  local_date: date,
  status: z.enum(['ok', 'fallback']),
  content: briefContentSchema,
  model: z.string().nullable(),
  cost_eur: z.coerce.number(),
});

/** A note's content (Task 6.1): typed HTML or handwritten pages, one per note item. */
export const noteDocSchema = z.object({
  ...syncColumns,
  kind: z.enum(['typed', 'ink']),
  doc: z.record(z.string(), z.unknown()),
  /** Numbered by the server on every write. */
  version: z.number().int().min(0),
  /** The server version this device's edit was based on. */
  base_version: z.number().int().min(0),
  /** The device that wrote this version. */
  writer_device: id.nullable(),
  summary: z.record(z.string(), z.unknown()).nullable(),
});

/** A Workshop draft's structure (Task 7.5); every part may be empty. */
export const draftContentSchema = z.object({
  summary: z.string().default(''),
  sections: z.array(z.object({ heading: z.string(), body: z.string() })).default([]),
  open_questions: z.array(z.string()).default([]),
  next_steps: z.array(z.string()).default([]),
});

/** One version of an item's Workshop draft; the server numbers versions per item. */
export const draftSchema = z.object({
  ...syncColumns,
  item_id: id,
  version: z.number().int().min(0),
  content: draftContentSchema,
  source: z.enum(['auto', 'session', 'edit']),
});

/** The Workshop conversation for one item (id = the item's id). */
export const workshopSessionSchema = z.object({
  ...syncColumns,
  turns: z.array(z.object({ role: z.enum(['airhead', 'me']), text: z.string(), at: ts })),
  /** An answer typed offline, sent when back online. */
  pending: z.object({ text: z.string(), at: ts }).nullable(),
});

/** A weekly review (Task 8.3), written by the server, read-only on devices. */
export const reviewSchema = z.object({
  ...syncColumns,
  week_start: date,
  status: z.enum(['ok', 'fallback']),
  content: z.record(z.string(), z.unknown()),
  digest: z.string().nullable(),
  cost_eur: z.coerce.number(),
});

/** One Scout run (Task 8.9): server-written log, read-only on devices. */
export const scoutRunSchema = z.object({
  ...syncColumns,
  trigger: z.enum(['weekly', 'manual']),
  queries: z.array(z.string()),
  searches: z.number().int(),
  cards: z.number().int(),
  cost_eur: z.coerce.number(),
  status: z.enum(['ok', 'failed']),
});

export const SUGGESTION_KINDS = [
  'follow_up',
  'prep',
  'routine',
  'stalled_idea',
  'free_time',
  'web',
] as const;

/** A Scout suggestion card (Task 8.9); accepting creates `proposed`, only on a tap. */
export const suggestionSchema = z.object({
  ...syncColumns,
  run_id: id.nullable(),
  kind: z.enum(SUGGESTION_KINDS),
  title: z.string(),
  body: z.string().nullable(),
  source_url: z.string().nullable(),
  proposed: z.record(z.string(), z.unknown()).nullable(),
  status: z.enum(['open', 'accepted', 'dismissed']),
});

export type SettingsRow = z.infer<typeof settingsSchema>;
export type DeviceRecord = z.infer<typeof deviceSchema>;
export type Capture = z.infer<typeof captureSchema>;
export type Item = z.infer<typeof itemSchema>;
export type ItemType = Item['type'];
export type List = z.infer<typeof listSchema>;
export type Topic = z.infer<typeof topicSchema>;
export type Correction = z.infer<typeof correctionSchema>;
export type MemoryFact = z.infer<typeof memoryFactSchema>;
export type LearnedRule = z.infer<typeof learnedRuleSchema>;
export type Series = z.infer<typeof seriesSchema>;
export type Feed = z.infer<typeof feedSchema>;
export type ExternalEvent = z.infer<typeof externalEventSchema>;
export type WorkDay = z.infer<typeof workDaySchema>;
export type WorkLocation = WorkDay['location'];
export type LeaveBooking = z.infer<typeof leaveBookingSchema>;
export type Brief = z.infer<typeof briefSchema>;
export type NoteDoc = z.infer<typeof noteDocSchema>;
export type DraftContent = z.infer<typeof draftContentSchema>;
export type Draft = z.infer<typeof draftSchema>;
export type WorkshopSession = z.infer<typeof workshopSessionSchema>;
export type Review = z.infer<typeof reviewSchema>;
export type ScoutRun = z.infer<typeof scoutRunSchema>;
export type Suggestion = z.infer<typeof suggestionSchema>;

/** What AI sorting did, or proposes, beyond filing items (Phase 10). */
export const AI_ACTION_KINDS = [
  'set_leave_remaining',
  'set_leave_used',
  'book_leave',
  'update_work_setting',
  'set_reminder',
  'reschedule_item',
  'add_prep_rule',
  // Sorting tidied the event a longer note made instantly (Task 11.1; never asked of the model).
  'tidy_item',
  // Proposed by the weekly review (Task 17.3), always waiting for the owner's OK.
  'split_task',
  'drop_item',
] as const;
export const aiActionSchema = z.object({
  ...syncColumns,
  capture_id: id.nullable(),
  kind: z.enum(AI_ACTION_KINDS),
  status: z.enum(['applied', 'proposed', 'dismissed', 'undone', 'skipped']),
  reason: z.string().nullable(),
  summary: z.string(),
  quote: z.string(),
  confidence: z.number().nullable(),
  payload: z.record(z.string(), z.unknown()),
  target_table: z.enum(['settings', 'leave_bookings', 'items']).nullable(),
  target_id: id.nullable(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
});
export type AiAction = z.infer<typeof aiActionSchema>;

/**
 * A question Airhead asks about a note that implies more work (Task 12.1).
 * Written by sorting; devices change only status and answer.
 */
export const followUpSchema = z.object({
  ...syncColumns,
  capture_id: id.nullable(),
  /** The note it came from (Task 11.0 notes), when not from a capture. */
  note_id: id.nullable(),
  /** The item it is about, or null. */
  item_id: id.nullable(),
  question: z.string(),
  /** Up to 4 quick answers. */
  options: z.array(z.string()),
  status: z.enum(['open', 'answered', 'dismissed']),
  answer: z.string().nullable(),
  /** 1 for a question about the note; 2 for one asked after an answer. */
  round: z.number().int(),
});
export type FollowUp = z.infer<typeof followUpSchema>;

/**
 * The planner's plan for an item (Task 13.2): when it surfaces, effort, what it
 * needs, prep and the reason. Written only by the server; devices read it.
 */
export const itemPlanSchema = z.object({
  ...syncColumns,
  item_id: id,
  surface_at: ts.nullable(),
  effort_minutes: z.number().int().nullable(),
  needs: z.array(z.unknown()),
  prep: z.array(z.string()),
  reading_slot: z.enum(['commute', 'lunch', 'evening', 'weekend']).nullable(),
  reason: z.string(),
  confidence: z.number().nullable(),
  source: z.enum(['default', 'ai']),
  plan_run_id: id.nullable(),
  planned_at: ts,
});
export type ItemPlan = z.infer<typeof itemPlanSchema>;

/**
 * A notification Airhead will send or has sent (Task 13.2, mirrored for "Why
 * now?"). Written only by the server; outcomes are set through an RPC (13.8).
 * Kind and status stay open strings so a new server kind never breaks a pull.
 */
export const nudgeSchema = z.object({
  ...syncColumns,
  kind: z.string(),
  item_id: id.nullable(),
  send_at: ts,
  status: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  url: z.string().nullable(),
  dedupe_key: z.string().nullable(),
  sent_at: ts.nullable(),
  reason: z.string().nullable(),
  source: z.enum(['rule', 'default', 'ai', 'user']),
  delivery: z.enum(['push', 'digest']),
  plan_run_id: id.nullable(),
  outcome: z.enum(['acted', 'snoozed', 'dismissed', 'ignored']).nullable(),
  outcome_at: ts.nullable(),
  snoozed_to: ts.nullable(),
});
export type Nudge = z.infer<typeof nudgeSchema>;

/** One day's short summary and the items it came from (Task 14.1). Server-written. */
export const dayDigestSchema = z.object({
  ...syncColumns,
  local_date: date,
  digest: z.string(),
  item_ids: z.array(id),
  stale: z.boolean(),
  built_at: ts,
});
export type DayDigest = z.infer<typeof dayDigestSchema>;

/** One month's short summary and the weeks it came from (Task 14.2). Server-written. */
export const monthDigestSchema = z.object({
  ...syncColumns,
  month: date,
  digest: z.string(),
  week_starts: z.array(date),
  stale: z.boolean(),
  built_at: ts,
});
export type MonthDigest = z.infer<typeof monthDigestSchema>;

export const PAGE_KINDS = ['person', 'place', 'project', 'series', 'topic'] as const;

/**
 * A running page about a person, place, project, repeating event or topic
 * (Task 14.3). Built by the server; the owner may rename or archive it.
 */
export const pageSchema = z.object({
  ...syncColumns,
  kind: z.enum(PAGE_KINDS),
  key: z.string(),
  name: z.string(),
  summary: z.string(),
  facts: z.array(z.unknown()),
  status: z.enum(['active', 'pending_approval', 'archived']),
  item_count: z.number().int(),
  last_item_at: ts.nullable(),
  /** Task 14.5: the summary needs refreshing; when it was last written; a Rebuild asked for. */
  summary_stale: z.boolean(),
  summarised_at: ts.nullable(),
  rebuild_requested_at: ts.nullable(),
  /** A topic page's overlaps, open questions and next step (Task 16.5). */
  collated: z
    .object({
      overlaps: z.array(z.string()).optional(),
      open_questions: z.array(z.string()).optional(),
      next_step: z.string().optional(),
    })
    .default({}),
});
export type Page = z.infer<typeof pageSchema>;

/** An item on a page, with a one-line note on what it adds (Task 14.3). Server-written. */
export const pageItemSchema = z.object({
  ...syncColumns,
  page_id: id,
  item_id: id,
  note: z.string().nullable(),
});
export type PageItem = z.infer<typeof pageItemSchema>;
export type BriefContent = z.infer<typeof briefContentSchema>;

export const FOLDER_KINDS = ['user', 'smart'] as const;

/**
 * A folder (Task 21.1): the owner's tree, at most 3 deep, or a smart folder
 * (`kind: 'smart'`, `rule`, see readRule in src/lib/db/folders.ts).
 */
export const folderSchema = z.object({
  ...syncColumns,
  name: z.string(),
  parent_id: id.nullable(),
  icon: z.string().nullable(),
  color: z.string().nullable(),
  sort_order: z.number().int(),
  kind: z.enum(FOLDER_KINDS),
  rule: z.record(z.string(), z.unknown()).nullable(),
});
export type Folder = z.infer<typeof folderSchema>;
export type FolderKind = (typeof FOLDER_KINDS)[number];

export const LINK_KINDS = ['related', 'derived_from', 'source', 'answers'] as const;

/**
 * A link between two items (Task 21.1). Mostly server-written; a device adds
 * only `created_by: 'user'` links and may remove (soft-delete) any link.
 */
export const itemLinkSchema = z.object({
  ...syncColumns,
  from_item_id: id,
  to_item_id: id,
  kind: z.enum(LINK_KINDS),
  reason: z.string().nullable(),
  confidence: z.number().nullable(),
  created_by: z.enum(['ai', 'user']),
});
export type ItemLink = z.infer<typeof itemLinkSchema>;
export type LinkKind = (typeof LINK_KINDS)[number];
export type MetaStatus = (typeof META_STATUSES)[number];

/** Tables that sync with Supabase, in a stable order. */
export const SYNC_TABLES = [
  'settings',
  'devices',
  'captures',
  'items',
  'lists',
  'topics',
  'corrections',
  'memory_facts',
  'learned_rules',
  'series',
  'feeds',
  'external_events',
  'work_days',
  'leave_bookings',
  'briefs',
  'note_docs',
  'drafts',
  'workshop_sessions',
  'reviews',
  'scout_runs',
  'suggestions',
  'ai_actions',
  'follow_ups',
  'item_plans',
  'nudges',
  'day_digests',
  'month_digests',
  'pages',
  'page_items',
  'folders',
  'item_links',
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

export const schemas = {
  settings: settingsSchema,
  devices: deviceSchema,
  captures: captureSchema,
  items: itemSchema,
  lists: listSchema,
  topics: topicSchema,
  corrections: correctionSchema,
  memory_facts: memoryFactSchema,
  learned_rules: learnedRuleSchema,
  series: seriesSchema,
  feeds: feedSchema,
  external_events: externalEventSchema,
  work_days: workDaySchema,
  leave_bookings: leaveBookingSchema,
  briefs: briefSchema,
  note_docs: noteDocSchema,
  drafts: draftSchema,
  workshop_sessions: workshopSessionSchema,
  reviews: reviewSchema,
  scout_runs: scoutRunSchema,
  suggestions: suggestionSchema,
  ai_actions: aiActionSchema,
  follow_ups: followUpSchema,
  item_plans: itemPlanSchema,
  nudges: nudgeSchema,
  day_digests: dayDigestSchema,
  month_digests: monthDigestSchema,
  pages: pageSchema,
  page_items: pageItemSchema,
  folders: folderSchema,
  item_links: itemLinkSchema,
} as const satisfies Record<SyncTable, z.ZodType>;

export interface RowTypes {
  settings: SettingsRow;
  devices: DeviceRecord;
  captures: Capture;
  items: Item;
  lists: List;
  topics: Topic;
  corrections: Correction;
  memory_facts: MemoryFact;
  learned_rules: LearnedRule;
  series: Series;
  feeds: Feed;
  external_events: ExternalEvent;
  work_days: WorkDay;
  leave_bookings: LeaveBooking;
  briefs: Brief;
  note_docs: NoteDoc;
  drafts: Draft;
  workshop_sessions: WorkshopSession;
  reviews: Review;
  scout_runs: ScoutRun;
  suggestions: Suggestion;
  ai_actions: AiAction;
  follow_ups: FollowUp;
  item_plans: ItemPlan;
  nudges: Nudge;
  day_digests: DayDigest;
  month_digests: MonthDigest;
  pages: Page;
  page_items: PageItem;
  folders: Folder;
  item_links: ItemLink;
}
