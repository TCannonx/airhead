import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Page } from '../../app/Page';
import { useDb } from '../../lib/db/context';
import { filterLibrary, TYPE_LABELS } from '../../lib/db/sorting';
import { readingLine } from '../../lib/reading';
import type { ItemType } from '../../lib/schemas/records';
import { Chip } from '../../ui/Chip';
import { EmptyState } from '../../ui/EmptyState';
import { GroupedList, Section } from '../../ui/GroupedList';
import { Select } from '../../ui/Select';
import { TextField } from '../../ui/TextField';
import { ItemLink } from './ItemLink';

const TABS: { label: string; type: ItemType | null }[] = [
  { label: 'All', type: null },
  { label: 'Tasks', type: 'task' },
  { label: 'Events', type: 'event' },
  { label: 'Reading', type: 'reading' },
  { label: 'Ideas', type: 'idea' },
  { label: 'Meetings', type: 'meeting' },
  { label: 'Notes', type: 'note' },
];

/**
 * Every item, with type, topic and date filters (Task 21.4: the old
 * "Everything" section of Library, unchanged, at /library/all).
 */
export default function AllItemsPage() {
  const db = useDb();
  const [type, setType] = useState<ItemType | null>(null);
  const [topicId, setTopicId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const items = useLiveQuery(() => db.items.toArray(), [db]);
  const topics = useLiveQuery(() => db.topics.filter((t) => !t.deleted_at).sortBy('name'), [db]);
  const shown = items ? filterLibrary(items, { type, topicId, from, to }) : undefined;
  const topicName = new Map(topics?.map((t) => [t.id, t.name]));

  return (
    <Page title="All items" back={{ to: '/library', label: 'Library' }}>
      <Section>
        <div className="mb-3 flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Chip
              key={t.label}
              selected={type === t.type}
              onClick={() => setType(t.type)}
              className="pointer-coarse:min-h-11"
            >
              {t.label}
            </Chip>
          ))}
        </div>
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Select
            className="col-span-2 sm:col-span-1"
            label="Topic"
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
            options={[
              { value: '', label: 'Any topic' },
              ...(topics ?? []).map((t) => ({ value: t.id, label: t.name })),
            ]}
          />
          <TextField
            label="From"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>

        {shown && shown.length === 0 ? (
          <GroupedList>
            <li>
              <EmptyState
                icon="library"
                title="Nothing here yet"
                message="Captures land here once they are sorted."
                className="py-6"
              />
            </li>
          </GroupedList>
        ) : (
          <GroupedList label="Items">
            {shown?.map((i) => (
              <ItemLink
                key={i.id}
                to={`/library/item/${i.id}`}
                title={i.title}
                kind={[
                  readingLine(i),
                  i.topic_ids
                    .map((id) => topicName.get(id))
                    .filter(Boolean)
                    .join(', '),
                  TYPE_LABELS[i.type],
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            ))}
          </GroupedList>
        )}
      </Section>
    </Page>
  );
}
