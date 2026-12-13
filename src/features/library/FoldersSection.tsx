import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { ensureSeedFolders } from '../../lib/db/folders';
import { childNames, folderCounts } from '../../lib/folders/view';
import { GroupedList, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';
import { NewFolderSheet } from './NewFolderSheet';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Folders (Task 21.4): the top-level folders in order, each with its count and
 * up to three subfolder names, and a New folder row. Seeds the six starting
 * folders once `folders` has been pulled (at once in local mode).
 */
export function FoldersSection() {
  const db = useDb();
  const { user, services } = useAuth();
  const [adding, setAdding] = useState(false);
  const pulled = useLiveQuery(
    async () => services.remote === null || (await db.sync_state.get('folders')) !== undefined,
    [db, services.remote],
  );
  const folders = useLiveQuery(() => db.folders.toArray(), [db]);
  const items = useLiveQuery(() => db.items.toArray(), [db]);
  const pages = useLiveQuery(() => db.pages.toArray(), [db]);

  useEffect(() => {
    // A failed seed (the database closing, say) is tried again on the next open.
    if (user && pulled) ensureSeedFolders(db, user.id, { pulled }).catch(() => undefined);
  }, [db, user, pulled]);

  if (!folders || !items || !pages) return null;
  const counts = folderCounts(folders, items, pages);
  const roots = folders
    .filter((f) => !f.deleted_at && f.parent_id === null)
    .sort((a, b) => a.sort_order - b.sort_order);

  return (
    <Section title="Folders">
      <GroupedList label="Folders">
        {roots.map((f) => {
          const c = counts.get(f.id) ?? { count: 0, unread: 0 };
          const isReading =
            f.kind === 'smart' && (f.rule as { type?: string } | null)?.type === 'reading';
          const subtitle = isReading
            ? `${c.unread} unread`
            : [plural(c.count, 'item'), childNames(folders, f.id).join(', ')]
                .filter(Boolean)
                .join(' · ');
          return (
            <ListRow
              key={f.id}
              icon="folder"
              iconTint={f.kind === 'smart' ? 'bg-fg-subtle' : 'bg-accent'}
              title={f.name}
              subtitle={subtitle}
              to={`/library/folder/${f.id}`}
            />
          );
        })}
        <ListRow
          icon="capture"
          iconTint="bg-accent"
          title="New folder"
          onClick={() => setAdding(true)}
        />
      </GroupedList>
      <NewFolderSheet open={adding} onClose={() => setAdding(false)} folders={folders} />
    </Section>
  );
}
