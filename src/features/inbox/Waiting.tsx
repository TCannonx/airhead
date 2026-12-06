import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '../../lib/auth/context';
import { captureChip } from '../../lib/db/captures';
import { useDb } from '../../lib/db/context';
import { notesWaitingForAi } from '../../lib/db/notes';
import { INBOX_WAITING, SORTABLE_TYPES, sortCaptureAs, TYPE_LABELS } from '../../lib/db/sorting';
import { useSort } from '../../lib/sort/context';
import { sendCaptureToWorkshop } from '../../lib/db/workshop';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { EmptyState } from '../../ui/EmptyState';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';
import { Receipt } from '../capture/Receipt';

/**
 * What used to be the Inbox: captures waiting to be filed, with Sort now and
 * sorting by hand, and the ideas sent to the Workshop. Suggestions shows them
 * under "Waiting to be filed" until Task 20.6 moves them into Library.
 */

/** Captures waiting for sorting (needs_review ones show as suggestion cards instead). */
export function UnsortedSection() {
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

  const canSort =
    sort.available &&
    ((unsorted && unsorted.some((c) => c.status === 'unsorted')) || !!notesWaiting);

  return (
    <Section
      title="Unsorted"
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
      {unsorted && unsorted.length === 0 && (
        <GroupedList>
          <li>
            <EmptyState
              icon="check"
              title="All clear"
              message="Nothing waiting. Everything is sorted."
              className="py-6"
            />
          </li>
        </GroupedList>
      )}
      {unsorted && unsorted.length > 0 && (
        <GroupedList label="Unsorted">
          {unsorted.map((c) => (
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

/** Ideas sent to the Workshop to flesh out. */
export function ToFleshOut() {
  const db = useDb();
  const workshop = useLiveQuery(
    () => db.items.filter((i) => !i.deleted_at && i.data.workshop === true).toArray(),
    [db],
  );
  return (
    <Section title="To flesh out">
      {workshop && workshop.length === 0 ? (
        <GroupedList>
          <GroupedListItem>
            <p className="text-footnote text-fg-muted">
              Ideas you send to the Workshop to flesh out appear here.
            </p>
          </GroupedListItem>
        </GroupedList>
      ) : (
        <GroupedList label="To flesh out">
          {workshop?.map((i) => (
            <ListRow key={i.id} title={i.title} to={`/workshop/${i.id}`} />
          ))}
        </GroupedList>
      )}
    </Section>
  );
}
