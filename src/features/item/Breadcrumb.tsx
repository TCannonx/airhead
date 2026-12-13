import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router';
import { useDb } from '../../lib/db/context';
import { folderPath } from '../../lib/db/folders';

/** Library › Work › Clients: where an item is filed (Task 21.7); each level opens its folder. */
export function Breadcrumb({ folderId }: { folderId: string | null | undefined }) {
  const db = useDb();
  const folders = useLiveQuery(() => db.folders.toArray(), [db]);
  const path =
    folders && folderId ? folderPath(folders, folderId).filter((f) => !f.deleted_at) : [];
  return (
    <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1 px-1">
      {[{ id: null as string | null, name: 'Library' }, ...path].map((f, i) => (
        <span key={f.id ?? 'library'} className="flex items-center gap-1">
          {i > 0 && (
            <span aria-hidden="true" className="text-fg-subtle">
              ›
            </span>
          )}
          <Link
            to={f.id ? `/library/folder/${f.id}` : '/library'}
            className="inline-flex min-h-11 items-center text-footnote text-accent"
          >
            {f.name}
          </Link>
        </span>
      ))}
    </nav>
  );
}
