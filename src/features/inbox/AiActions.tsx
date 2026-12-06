import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../lib/auth/context';
import { applyProposal, choicesOf, fixLink, undoAction } from '../../lib/db/aiActions';
import { useDb } from '../../lib/db/context';
import type { AiAction } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { GroupedList, GroupedListItem } from '../../ui/GroupedList';

/**
 * The pieces of AI actions (Phase 10) the Suggestions cards and the Done by
 * Airhead page share (Task 20.4): the approve buttons for a proposal, and the
 * log of what was applied, each with Undo.
 */

export function Quote({ a }: { a: AiAction }) {
  if (!a.quote) return null;
  return <p className="text-footnote break-words text-fg-muted italic">“{a.quote}”</p>;
}

/** What happened when an action ran ("Changed since…"), with a link to look at it. */
export function ActionNote({ a, text }: { a: AiAction; text?: string }) {
  if (!text) return null;
  return (
    <p role="status" className="mt-1 text-footnote text-fg-muted">
      {text}{' '}
      <Link to={fixLink(a)} className="font-medium text-accent underline">
        Open
      </Link>
    </p>
  );
}

const when = (at: string) =>
  new Date(at).toLocaleString('en-IE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * Approves a proposal: one button per match for "Which one?", otherwise
 * Accept. Says so when the target changed since or needs a fix by hand.
 */
export function ApproveButtons({ a, title }: { a: AiAction; title: string }) {
  const db = useDb();
  const { user } = useAuth();
  const [note, setNote] = useState<string>();
  const choices = choicesOf(a);
  const key = choices.join(',');
  const items = useLiveQuery(() => (key ? db.items.bulkGet(key.split(',')) : []), [db, key]);

  async function apply(choice?: string) {
    const r = await applyProposal(db, user?.id ?? '', a, choice);
    if (r === 'changed') setNote('Changed since; check it by hand.');
    if (r === 'needs_fix') setNote('Needs a fix by hand.');
  }

  return (
    <>
      {choices.length > 0 ? (
        choices.map((id, n) => {
          const item = items?.find((i) => i?.id === id);
          return (
            <Button key={id} size="sm" onClick={() => void apply(id)}>
              {item?.title ?? `Option ${n + 1}`}
              {item?.start_at ? ` · ${when(item.start_at)}` : ''}
            </Button>
          );
        })
      ) : (
        <Button
          size="sm"
          variant="primary"
          aria-label={`Accept: ${title}`}
          onClick={() => void apply()}
        >
          Accept
        </Button>
      )}
      {note && (
        <div className="basis-full">
          <ActionNote a={a} text={note} />
        </div>
      )}
    </>
  );
}

/** What Airhead did by itself, each with Undo (Phase 10); nothing when empty. */
export function DoneLog({ actions, label }: { actions: AiAction[]; label: string }) {
  const db = useDb();
  const { user } = useAuth();
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (!actions.length) return null;

  async function undo(a: AiAction) {
    const r = await undoAction(db, user?.id ?? '', a);
    const note = (text: string) => setNotes((n) => ({ ...n, [a.id]: text }));
    if (r === 'changed') note('Changed since, so it was left as it is.');
    if (r === 'missing') note('It’s no longer there.');
  }

  return (
    <GroupedList label={label}>
      {actions.map((a) => (
        <GroupedListItem key={a.id}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-body break-words">{a.summary}</p>
              <Quote a={a} />
            </div>
            <Button size="sm" aria-label={`Undo: ${a.summary}`} onClick={() => void undo(a)}>
              Undo
            </Button>
          </div>
          <ActionNote a={a} text={notes[a.id]} />
        </GroupedListItem>
      ))}
    </GroupedList>
  );
}
