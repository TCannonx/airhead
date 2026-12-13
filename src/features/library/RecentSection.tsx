import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router';
import { useDb } from '../../lib/db/context';
import { linkCounts, recentItems, whenOf } from '../../lib/folders/view';
import { GroupedList, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IE', { day: 'numeric', month: 'short' });

/**
 * Recent (Task 21.4): the newest items by When, each with its date, folder and
 * link count, and All › to the full list.
 */
export function RecentSection() {
  const db = useDb();
  const items = useLiveQuery(() => db.items.toArray(), [db]);
  const folders = useLiveQuery(() => db.folders.toArray(), [db]);
  const links = useLiveQuery(() => db.item_links.toArray(), [db]);
  if (!items || !folders || !links) return null;
  const recent = recentItems(items);
  const folderName = new Map(folders.filter((f) => !f.deleted_at).map((f) => [f.id, f.name]));
  const linksOf = linkCounts(links);

  return (
    <Section
      title="Recent"
      action={
        <Link
          to="/library/all"
          className="inline-flex min-h-11 items-center px-1 text-footnote font-semibold text-accent"
        >
          All
        </Link>
      }
    >
      {/* The header (with All) stays while nothing is here yet, so All is always reachable. */}
      {recent.length > 0 && (
        <GroupedList label="Recent">
          {recent.map((i) => {
            const n = linksOf.get(i.id) ?? 0;
            const subtitle = [
              day(whenOf(i)),
              i.folder_id ? folderName.get(i.folder_id) : null,
              n > 0 ? `${n} link${n === 1 ? '' : 's'}` : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <ListRow
                key={i.id}
                title={i.title || '(untitled)'}
                subtitle={subtitle}
                to={`/library/item/${i.id}`}
              />
            );
          })}
        </GroupedList>
      )}
    </Section>
  );
}
