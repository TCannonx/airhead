import { useLiveQuery } from 'dexie-react-hooks';
import { useDb } from '../../lib/db/context';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';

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
