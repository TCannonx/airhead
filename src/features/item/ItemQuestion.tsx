import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useDb } from '../../lib/db/context';
import { openFollowUpsFor } from '../../lib/db/itemMeta';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { Answers } from '../suggestions/FollowUps';

/**
 * Airhead asks · optional (Task 21.7): the newest open question about this
 * item or note, at most one, with its answer chips, a free answer and Skip.
 * Hidden when nothing is asked.
 */
export function ItemQuestion({ itemId }: { itemId: string }) {
  const db = useDb();
  const [status, setStatus] = useState('');
  const rows = useLiveQuery(() => openFollowUpsFor(db, itemId), [db, itemId]);
  const f = rows?.[0];
  if (!f && !status) return null;
  const title = 'Airhead asks · optional';
  return (
    <Section title={title}>
      {f && (
        <GroupedList label="Airhead asks">
          <GroupedListItem>
            <p className="text-body font-medium break-words">{f.question}</p>
            <Answers key={f.id} f={f} skipLabel="Skip" onDone={setStatus} />
          </GroupedListItem>
        </GroupedList>
      )}
      <p className="mt-2 px-4 text-footnote text-fg-muted" role="status" aria-live="polite">
        {status}
      </p>
    </Section>
  );
}
