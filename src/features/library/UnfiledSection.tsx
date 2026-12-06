import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useAuth } from '../../lib/auth/context';
import { captureChip } from '../../lib/db/captures';
import { useDb } from '../../lib/db/context';
import { notesWaitingForAi } from '../../lib/db/notes';
import {
  INBOX_WAITING,
  retryCapture,
  SORTABLE_TYPES,
  sortCaptureAs,
  TYPE_LABELS,
} from '../../lib/db/sorting';
import { useSort } from '../../lib/sort/context';
import { sendCaptureToWorkshop } from '../../lib/db/workshop';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { Receipt } from '../capture/Receipt';

/**
 * Unfiled (Task 20.6): captures waiting to be filed, with Sort now and sorting
 * by hand, at the top of Library. needs_review captures show as suggestion
 * cards instead. Hidden when nothing waits; after the last one is filed in
 * this visit it says so once, in place of the section, so the owner gets
 * feedback.
 */
export function UnfiledSection() {
  const db = useDb();
  const { user } = useAuth();
  const sort = useSort();
  const unsorted = useLiveQuery(
    () =>
      db.captures
        .orderBy('captured_at')
        .reverse()
        .filter((c) => !c.deleted_at && INBOX_WAITING.has(c.status))
        .toArray(),
    [db],
  );
  // Notes changed since AI sorting last looked (Task 11.0): Sort now looks at them too.
  const notesWaiting = useLiveQuery(() => notesWaitingForAi(db), [db]);
  const actions = useLiveQuery(() => db.ai_actions.toArray(), [db]);
  const [hadContent, setHadContent] = useState(false);

  const rows = unsorted ?? [];
  const hasContent = rows.length > 0 || !!notesWaiting;
  if (hasContent && !hadContent) setHadContent(true);
  if (!unsorted || notesWaiting === undefined) return null;
  if (!hasContent) {
    if (!hadContent) return null;
    return (
      <div className="mb-6 px-4 text-footnote text-fg-muted" aria-live="polite">
        {sort.last && <p>{sort.last.message}</p>}
        <p>Nothing waiting. Everything is sorted.</p>
      </div>
    );
  }

  const canSort = sort.available && (rows.some((c) => c.status === 'unsorted') || !!notesWaiting);

  return (
    <Section
      title="Unfiled"
      action={
        canSort && (
          <Button
            size="sm"
            variant="primary"
            loading={sort.running}
            onClick={() => void sort.sortNow()}
          >
            {sort.running ? 'Sorting…' : 'Sort now'}
          </Button>
        )
      }
    >
      {sort.last && (
        <p className="mb-2 px-4 text-footnote text-fg-muted" aria-live="polite">
          {sort.last.message}
        </p>
      )}
      {!!notesWaiting && (
        <p className="mb-2 px-4 text-footnote text-fg-muted">
          {notesWaiting === 1
            ? '1 note changed and is waiting for Airhead.'
            : `${notesWaiting} notes changed and are waiting for Airhead.`}
        </p>
      )}
      {rows.length > 0 && (
        <GroupedList label="Unfiled">
          {rows.map((c) => (
            <GroupedListItem key={c.id}>
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 flex-1 text-body break-words whitespace-pre-wrap">
                  {c.text ?? c.url}
                </p>
                <Chip className="max-w-[45%] shrink-0">{captureChip(c, actions)}</Chip>
              </div>
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Sort as">
                {SORTABLE_TYPES.map((type) => (
                  <Button
                    key={type}
                    size="sm"
                    aria-label={`Sort as ${TYPE_LABELS[type]}`}
                    onClick={() => void sortCaptureAs(db, user?.id ?? '', c.id, type)}
                  >
                    {TYPE_LABELS[type]}
                  </Button>
                ))}
                {c.status === 'failed' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void retryCapture(db, c.id).then(() =>
                        sort.available ? sort.sortNow() : undefined,
                      )
                    }
                  >
                    Retry
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="plain"
                  onClick={() => void sendCaptureToWorkshop(db, user?.id ?? '', c.id)}
                >
                  Send to Workshop
                </Button>
              </div>
              <Receipt capture={c} />
            </GroupedListItem>
          ))}
        </GroupedList>
      )}
    </Section>
  );
}
