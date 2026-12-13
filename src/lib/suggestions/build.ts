import { localDate, localMidnight } from '../calendar/sources';
import { pathParts, proposalKey, proposedFolder } from '../db/folderProposals';
import { weekStart } from '../calendar/view';
import { countLeaveDays } from '../leave/engine';
import type { LeaveProposal } from '../leave/parse';
import { leaveRangeText } from '../leave/rangeText';
import type { AiAction, Capture, FollowUp, Item, MemoryFact } from '../schemas/records';
import { isInboxSuggestion, TYPE_LABELS } from '../sorting/labels';
import { leaveTypeOf, type WorkSettings } from '../work/settings';

/**
 * One list of everything that needs the owner (Task 20.4): questions,
 * suggestions and actions waiting for an OK. Pure, so it is tested with plain
 * arrays; useSuggestions loads the records and the cards act on them.
 */

export type SuggestionKind = 'question' | 'suggested' | 'approve';
export type SuggestionSource =
  | { type: 'follow_up'; id: string }
  | { type: 'event'; id: string } // items type=event status=suggested
  | { type: 'item'; id: string } // isInboxSuggestion items
  | { type: 'fact'; id: string } // memory_facts pending_approval
  | { type: 'leave'; id: string } // leave proposals: the capture's id
  | { type: 'ai_action'; id: string } // ai_actions awaiting approval
  | { type: 'folder'; id: string }; // a new-folder proposal: the lowercased path
export interface Suggestion {
  key: string; // `${source.type}:${source.id}`
  kind: SuggestionKind;
  title: string;
  from: string | null; // 'From your capture: "<first 60 chars>"' when a capture is known
  why: string; // one plain sentence
  createdAt: string;
  source: SuggestionSource;
}

/** The raw records useSuggestions loads; anything not waiting is filtered out here. */
export interface SuggestionInput {
  followUps: FollowUp[];
  /** Suggested events (other items may be passed too; only suggested events count). */
  events: Item[];
  /** Unsure items (other items may be passed too; only isInboxSuggestion ones count). */
  items: Item[];
  facts: MemoryFact[];
  /** Captures that may carry a leave proposal. */
  leave: Capture[];
  aiActions: AiAction[];
  /** Items with `data.proposed_folder` (Task 21.6); one card per path. */
  proposals: Item[];
  /** Captures the records came from, for the "From your capture" line. */
  captures: Capture[];
  /** Notes questions came from (follow-ups with a note_id), for "From your note". */
  notes: Pick<Item, 'id' | 'title'>[];
  /** Leave types and working days, for leave cards. */
  work: WorkSettings;
}

const FROM_CHARS = 60;

function fromLine(what: 'capture' | 'note', text: string | null | undefined): string | null {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const cut = t.length > FROM_CHARS ? `${t.slice(0, FROM_CHARS - 1).trimEnd()}…` : t;
  return `From your ${what}: "${cut}"`;
}

/** 'From your capture: "…"', cut to 60 characters with an ellipsis. */
export const fromCapture = (text: string | null | undefined) => fromLine('capture', text);

/** 'From your note: "<title>"', for questions about a note rather than a capture. */
export const fromNote = (title: string | null | undefined) => fromLine('note', title);

/** A sorted capture with a leave proposal nobody booked or dismissed yet. */
export const isLeaveProposal = (c: Capture) =>
  !c.deleted_at &&
  c.status === 'sorted' &&
  !!c.payload.leave_proposal &&
  !c.payload.leave_booking_id &&
  !c.payload.leave_dismissed;

const isSuggestedEvent = (i: Item) =>
  i.type === 'event' && i.status === 'suggested' && !i.deleted_at;

export function buildSuggestions(input: SuggestionInput): Suggestion[] {
  const captures = new Map(input.captures.map((c) => [c.id, c]));
  const notes = new Map(input.notes.map((n) => [n.id, n.title]));
  const from = (captureId: string | null) =>
    captureId ? fromCapture(captures.get(captureId)?.text ?? captures.get(captureId)?.url) : null;
  const out = new Map<string, Suggestion>();
  const add = (s: Omit<Suggestion, 'key'>) => {
    const key = `${s.source.type}:${s.source.id}`;
    if (!out.has(key)) out.set(key, { key, ...s });
  };

  for (const f of input.followUps) {
    if (f.status !== 'open' || f.deleted_at) continue;
    add({
      kind: 'question',
      title: f.question,
      from: from(f.capture_id) ?? (f.note_id ? fromNote(notes.get(f.note_id)) : null),
      why: 'A quick answer helps Airhead plan this for you.',
      createdAt: f.created_at,
      source: { type: 'follow_up', id: f.id },
    });
  }
  for (const e of input.events) {
    if (!isSuggestedEvent(e)) continue;
    add({
      kind: 'suggested',
      title: e.title,
      from: from(e.capture_id),
      why: 'Airhead wasn’t sure about the date or time, so it asks before adding it.',
      createdAt: e.created_at,
      source: { type: 'event', id: e.id },
    });
  }
  for (const i of input.items) {
    if (!isInboxSuggestion(i)) continue;
    const list = typeof i.data.proposed_list === 'string' ? i.data.proposed_list : null;
    add({
      kind: 'suggested',
      title: i.title,
      from: from(i.capture_id),
      why: list
        ? `It belongs on a list called “${list}”, which doesn’t exist yet.`
        : `Airhead filed it as ${TYPE_LABELS[i.type].toLowerCase()} but wasn’t sure.`,
      createdAt: i.created_at,
      source: { type: 'item', id: i.id },
    });
  }
  for (const f of input.facts) {
    if (f.status !== 'pending_approval' || f.deleted_at) continue;
    add({
      kind: 'suggested',
      title: `Remember: ${f.text}`,
      from: from(f.source_capture_id),
      why:
        f.category === 'person'
          ? 'It’s about a person, so Airhead asks before remembering it.'
          : 'It’s personal, so Airhead asks before remembering it.',
      createdAt: f.created_at,
      source: { type: 'fact', id: f.id },
    });
  }
  for (const c of input.leave) {
    if (!isLeaveProposal(c)) continue;
    const p = c.payload.leave_proposal as LeaveProposal;
    const days = countLeaveDays(p, input.work);
    add({
      kind: 'suggested',
      title: `Book ${leaveTypeOf(input.work, p.leave_type).name.toLowerCase()}: ${leaveRangeText(p)}`,
      from: fromCapture(c.text),
      why: `It would use ${days} working day${days === 1 ? '' : 's'} of leave.`,
      createdAt: c.created_at,
      source: { type: 'leave', id: c.id },
    });
  }
  for (const a of input.aiActions) {
    if (a.status !== 'proposed' || a.deleted_at) continue;
    add({
      kind: 'approve',
      title: a.summary,
      from: from(a.capture_id) ?? fromCapture(a.quote),
      why: a.reason?.trim() || 'Airhead wasn’t sure enough to do this by itself.',
      createdAt: a.created_at,
      source: { type: 'ai_action', id: a.id },
    });
  }

  const byPath = new Map<string, Item[]>();
  for (const i of [...input.proposals].sort((x, y) => x.created_at.localeCompare(y.created_at))) {
    const path = proposedFolder(i);
    if (i.deleted_at || path === null) continue;
    const key = proposalKey(path);
    byPath.set(key, [...(byPath.get(key) ?? []), i]);
  }
  for (const [key, items] of byPath) {
    const first = items[0] as Item;
    const n = items.length;
    add({
      kind: 'suggested',
      title: `New folder: ${pathParts(proposedFolder(first) ?? key).join('/')}`,
      from: from(first.capture_id),
      why: `Airhead would file ${n} note${n === 1 ? '' : 's'} here. It asks before making folders.`,
      createdAt: (items[n - 1] as Item).created_at,
      source: { type: 'folder', id: key },
    });
  }

  return [...out.values()].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
}

/** Local midnight on the Monday of this week, as a UTC ISO string. */
export function weekStartIso(now: Date, timeZone: string): string {
  return localMidnight(weekStart(localDate(now, timeZone)), timeZone);
}

/**
 * What Airhead applied this week (Monday start, local time), newest first.
 * Counted by when it was applied (`updated_at`): a proposal accepted today
 * counts this week even if it was made earlier.
 */
export function doneThisWeek(actions: AiAction[], now: Date, timeZone: string): AiAction[] {
  const since = Date.parse(weekStartIso(now, timeZone));
  return actions
    .filter((a) => a.status === 'applied' && !a.deleted_at && Date.parse(a.updated_at) >= since)
    .sort((x, y) => y.updated_at.localeCompare(x.updated_at));
}
