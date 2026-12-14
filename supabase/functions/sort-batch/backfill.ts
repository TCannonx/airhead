import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';
import type { z } from 'npm:zod@4.6.7';
import { type AIClient, callAI, retryableFailure, type UsageStore } from '../_shared/ai.ts';
import { readFiling } from '../_shared/brain/brainSettings.ts';
import { maskSecrets, redactForAI } from '../_shared/brain/secretFact.ts';
import { supabaseHistoryStore } from '../_shared/history/store.ts';
import { BACKFILL_SYSTEM, buildBackfillMessage } from '../_shared/prompts/backfill.v1.ts';
import { BackfillResult } from '../_shared/schemas/sort.ts';
import { itemParts } from '../embed-items/text.ts';
import { folderPaths, type FilingMode, type PlannedFolder, resolveFolder } from './folders.ts';
import { withLinkIds } from './links.ts';
import {
  cleanAbout,
  cleanMentions,
  cleanOccurredAt,
  cleanRelated,
  MAX_MENTIONS,
  type MetaUpdate,
  type PlannedLink,
} from './plan.ts';
import { type CandidateItem, relatedCandidates } from './related.ts';

/**
 * The backfill (Task 21.8): notes made before the second brain (meta_status
 * NULL) get a folder, an about line, when, tags, people and links in one
 * small-tier call per batch, stamped 'confirmed' (they are the owner's own
 * older notes; nothing is left as a suggestion). It never asks questions.
 * Run by the scheduler's job ledger, one batch an hour per person.
 */

/** Notes per call. */
export const BACKFILL_BATCH = 25;
/** Characters of one note's text in the prompt. */
const TEXT_MAX = 1500;
/** Tags per note. */
const MAX_TOPICS = 3;
const BACKFILL_MAX_TOKENS = 6000;

export interface BackfillItem {
  id: string;
  type: string;
  title: string;
  /** Already redacted: no secret value is ever in it. */
  text: string;
  created_at: string;
}

export type BackfillAnswer = z.infer<typeof BackfillResult>;

type FolderRow = { id: string; name: string; parent_id: string | null };

export interface BackfillContext {
  folders: FolderRow[];
  smartNames: string[];
  filing: { enabled: boolean; new_folders: 'ask' | 'auto' };
  /** Related candidate ids for each note. */
  related: Map<string, Set<string>>;
  now: Date;
}

/** Tag names: trimmed, once each (case ignored), at most 3. */
function cleanTopics(raw: string[]): string[] {
  const out: string[] = [];
  for (const t of raw) {
    const name = t.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name || out.some((x) => x.toLowerCase() === name.toLowerCase())) continue;
    out.push(name);
    if (out.length >= MAX_TOPICS) break;
  }
  return out;
}

/**
 * The plan for one batch. Every note sent gets a 'confirmed' update, even
 * when the answer skipped it, so it is never sent again. Under "Ask me first"
 * a new folder is dropped (an older note never becomes a Suggestion); under
 * "Automatic" it is created once and shared by every note that named it.
 */
export function planBackfill(
  items: BackfillItem[],
  answer: BackfillAnswer,
  ctx: BackfillContext,
): { meta_updates: MetaUpdate[]; links: PlannedLink[]; new_folders: PlannedFolder[] } {
  const mode: FilingMode = !ctx.filing.enabled ? 'off' : ctx.filing.new_folders;
  const byId = new Map(answer.results.map((r) => [r.item_id.trim(), r]));
  const folders = [...ctx.folders];
  const new_folders: PlannedFolder[] = [];
  const meta_updates: MetaUpdate[] = [];
  const links: PlannedLink[] = [];
  for (const item of items) {
    const r = byId.get(item.id);
    let folder_id: string | null = null;
    if (r) {
      const resolved = resolveFolder(r.meta, folders, ctx.smartNames, mode);
      folder_id = resolved.folder_id;
      // A folder made for one note is found by the next one that names it.
      for (const f of resolved.new_folders) {
        folders.push(f);
        new_folders.push(f);
      }
      for (const l of cleanRelated(r.meta.related, ctx.related.get(item.id), new Set([item.id])))
        links.push({
          id: '',
          from_item_id: item.id,
          to_item_id: l.id,
          kind: 'related',
          reason: l.reason,
          confidence: l.confidence,
        });
    }
    meta_updates.push({
      item_id: item.id,
      folder_id,
      proposed_folder: null,
      occurred_at: r ? cleanOccurredAt(r.meta.occurred_at, ctx.now) : null,
      about: r ? cleanAbout(r.meta.about) : null,
      topic_names: r ? cleanTopics(r.topics) : [],
      mentions: r ? cleanMentions(r.mentions, MAX_MENTIONS) : [],
      meta_status: 'confirmed',
    });
  }
  return { meta_updates, links, new_folders };
}

/** A row of backfill_items (migration 0067). */
interface BackfillRow {
  id: string;
  type: string;
  title: string | null;
  body: string | null;
  data: Record<string, unknown> | null;
  capture_id: string | null;
  created_at: string;
  note_doc: { kind: string; doc: Record<string, unknown> } | null;
  draft: Record<string, unknown> | null;
}

const isInk = (r: BackfillRow) =>
  (r.type === 'note' || r.type === 'meeting') &&
  (r.note_doc?.kind === 'ink' || r.data?.doc_kind === 'ink');

/**
 * One backfill batch for one person: the newest 25 never-processed items.
 * An ink note with no text yet is set to 'pending' without a call (its
 * transcription is sorted like any note later). A secret in an older capture
 * (from before Task 21.3) is masked where it is kept. The monthly cap is a
 * deliberate skip, never a failure; an API failure is (the ledger retries).
 */
export async function runBackfill(
  deps: {
    db: SupabaseClient;
    ai: AIClient;
    store: UsageStore;
    embed?: (text: string) => Promise<number[]>;
    now?: Date;
  },
  userId: string,
): Promise<{ sent: number; updated: number; failure: string | null }> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const { data, error } = await db.rpc('backfill_items', {
    p_user: userId,
    p_limit: BACKFILL_BATCH,
  });
  if (error) throw new Error(`load items: ${error.message}`);
  const rows = (data ?? []) as BackfillRow[];
  if (!rows.length) return { sent: 0, updated: 0, failure: null };

  await maskOlderCaptures(db, userId, rows);

  const items: BackfillItem[] = [];
  const unreadable: string[] = [];
  for (const r of rows) {
    const parts = itemParts({
      type: r.type,
      body: r.body,
      data: r.data ?? {},
      noteDoc: r.note_doc,
      draft: r.draft,
    })
      .map((p) => p.trim())
      .filter(Boolean);
    if (!parts.length && isInk(r)) {
      unreadable.push(r.id);
      continue;
    }
    items.push({
      id: r.id,
      type: r.type,
      // A secret fact's title is its label; itemParts never reads its value.
      title: redactForAI(r.title ?? ''),
      text: redactForAI(parts.join('\n')).slice(0, TEXT_MAX),
      created_at: r.created_at,
    });
  }
  if (unreadable.length) {
    const { error: pendingError } = await db.rpc('mark_meta_pending', {
      p_user: userId,
      p_ids: unreadable,
    });
    if (pendingError) throw new Error(`mark pending: ${pendingError.message}`);
  }
  if (!items.length) return { sent: 0, updated: 0, failure: null };

  const [settingsRow, folderRows] = await Promise.all([
    db.from('settings').select('data').eq('id', userId).maybeSingle(),
    db
      .from('folders')
      .select('id, name, parent_id, kind')
      .eq('user_id', userId)
      .is('deleted_at', null),
  ]);
  const settings = ((settingsRow.data as { data?: unknown } | null)?.data ?? {}) as Record<
    string,
    unknown
  >;
  const timeZone = typeof settings.time_zone === 'string' ? settings.time_zone : 'Europe/Dublin';
  // No folders read means no filing this batch, never a guess.
  const filing = folderRows.error
    ? { enabled: false, new_folders: 'ask' as const }
    : readFiling(settings);
  const allFolders = (folderRows.data ?? []) as (FolderRow & { kind: string })[];
  const userFolders = allFolders
    .filter((f) => f.kind === 'user')
    .map(({ id, name, parent_id }) => ({ id, name, parent_id }));
  const smartNames = allFolders.filter((f) => f.kind === 'smart').map((f) => f.name);
  const candidates = await relatedFor(deps, userId, items);

  const result = await callAI(
    { client: deps.ai, store: deps.store },
    {
      userId,
      task: 'backfill_meta',
      tier: 'small',
      system: [BACKFILL_SYSTEM],
      messages: [
        {
          role: 'user',
          content: buildBackfillMessage({
            now: now.toISOString(),
            timeZone,
            folders: filing.enabled ? folderPaths(userFolders) : [],
            items: items.map((i) => ({
              ...i,
              related: (candidates.get(i.id) ?? []).map((c) => ({
                id: c.id,
                type: c.type,
                title: redactForAI(c.title),
              })),
            })),
          }),
        },
      ],
      schema: BackfillResult,
      maxTokens: BACKFILL_MAX_TOKENS,
      effort: 'low',
      background: true,
    },
  );
  // Nothing is stamped: the same notes go in the next batch.
  if (!result.ok) return { sent: 0, updated: 0, failure: retryableFailure(result.error_code) };

  const plan = planBackfill(items, result.data, {
    folders: userFolders,
    smartNames,
    filing,
    related: new Map([...candidates].map(([key, list]) => [key, new Set(list.map((c) => c.id))])),
    now,
  });
  const { data: applied, error: applyError } = await db.rpc('apply_item_meta', {
    p_user_id: userId,
    p_plan: await withLinkIds(plan, userId),
  });
  if (applyError) throw new Error(`apply: ${applyError.message}`);
  const updated = Number((applied as { updated?: unknown } | null)?.updated ?? 0);
  return { sent: items.length, updated, failure: null };
}

/** Related candidates for each note, through the history store's hybrid search. */
async function relatedFor(
  deps: { db: SupabaseClient; embed?: (text: string) => Promise<number[]> },
  userId: string,
  items: BackfillItem[],
): Promise<Map<string, CandidateItem[]>> {
  try {
    const history = supabaseHistoryStore(deps.db);
    return await relatedCandidates(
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
      new Map(items.map((i) => [i.id, `${i.title}\n${i.text}`])),
      // Notes in the same batch may be linked to each other; never to themselves.
      new Set(),
    );
  } catch {
    // Links are a nicety: the backfill goes on without them.
    return new Map();
  }
}

/**
 * A capture from before the secret guard (Task 21.3) may still hold a door
 * code or a PIN as typed: mask it where it is kept. Only the captures of the
 * notes in this batch are read, so each is checked once. Best-effort.
 */
async function maskOlderCaptures(db: SupabaseClient, userId: string, rows: BackfillRow[]) {
  const ids = [...new Set(rows.flatMap((r) => (r.capture_id ? [r.capture_id] : [])))];
  if (!ids.length) return;
  try {
    const { data } = await db
      .from('captures')
      .select('id, text')
      .eq('user_id', userId)
      .in('id', ids);
    for (const c of (data ?? []) as { id: string; text: string | null }[]) {
      if (!c.text) continue;
      const masked = maskSecrets(c.text);
      if (masked === c.text) continue;
      await db.from('captures').update({ text: masked }).eq('user_id', userId).eq('id', c.id);
    }
  } catch (e) {
    console.warn(`backfill: could not check older captures: ${String(e).slice(0, 200)}`);
  }
}
