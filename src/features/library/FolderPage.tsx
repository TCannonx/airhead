import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Page } from '../../app/Page';
import { useDb } from '../../lib/db/context';
import {
  deleteFolder,
  folderPath,
  MAX_FOLDER_DEPTH,
  readRule,
  renameFolder,
} from '../../lib/db/folders';
import { TYPE_LABELS } from '../../lib/db/sorting';
import { folderCounts, smartMatches, whenOf } from '../../lib/folders/view';
import type { Folder } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { GroupedList, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';
import { Sheet } from '../../ui/Sheet';
import { TextField } from '../../ui/TextField';
import { NewFolderSheet } from './NewFolderSheet';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IE', { day: 'numeric', month: 'short' });

function Breadcrumb({ path }: { path: Folder[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1 px-1">
      {[{ id: null as string | null, name: 'Library' }, ...path.slice(0, -1)].map((f, i) => (
        <span key={f.id ?? 'library'} className="flex items-center gap-1">
          {i > 0 && <span className="text-fg-subtle">›</span>}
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

/** Rename and Delete sheets for a folder page. */
function RenameSheet({ folder, onClose }: { folder: Folder; onClose: () => void }) {
  const db = useDb();
  const [name, setName] = useState(folder.name);
  const save = async () => {
    if (!name.trim()) return;
    await renameFolder(db, folder.id, name);
    onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="Rename folder"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} />
    </Sheet>
  );
}

/**
 * A folder (Task 21.6): its breadcrumb, subfolders, then its items newest
 * first; Rename, New subfolder (not at depth 3) and Delete (own folders only).
 * Smart folders list their rule's items; People lists active person pages.
 */
export default function FolderPage() {
  const { id = '' } = useParams();
  const db = useDb();
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<'rename' | 'sub' | 'delete' | null>(null);
  const folders = useLiveQuery(() => db.folders.toArray(), [db]);
  const items = useLiveQuery(() => db.items.toArray(), [db]);
  const pages = useLiveQuery(() => db.pages.toArray(), [db]);
  if (!folders || !items || !pages) return null;

  const folder = folders.find((f) => f.id === id && !f.deleted_at);
  if (!folder)
    return (
      <Page title="Not found" back={{ to: '/library', label: 'Library' }}>
        <EmptyState
          icon="library"
          title="This folder is gone"
          message="It may have been deleted."
        />
      </Page>
    );

  const path = folderPath(folders, folder.id);
  const rule = folder.kind === 'smart' ? readRule(folder.rule) : null;
  const counts = folderCounts(folders, items, pages);
  const subs = folders
    .filter((f) => !f.deleted_at && f.parent_id === folder.id && f.id !== folder.id)
    .sort((a, b) => a.sort_order - b.sort_order);
  const people =
    rule && 'pages' in rule
      ? pages
          .filter((p) => !p.deleted_at && p.kind === 'person' && p.status === 'active')
          .sort((a, b) => a.name.localeCompare(b.name))
      : null;
  const shown = people
    ? []
    : items
        .filter((i) =>
          rule
            ? smartMatches(rule, i)
            : !i.deleted_at && i.status !== 'dropped' && i.folder_id === folder.id,
        )
        .sort((a, b) => whenOf(b).localeCompare(whenOf(a)));
  const own = folder.kind === 'user';
  const canAddSub = own && path.length < MAX_FOLDER_DEPTH;
  const parent = folder.parent_id;

  const remove = async () => {
    await deleteFolder(db, folder.id);
    setSheet(null);
    void navigate(parent ? `/library/folder/${parent}` : '/library', { replace: true });
  };

  return (
    <Page
      title={folder.name}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setSheet('rename')}>
            Rename
          </Button>
          {canAddSub && (
            <Button size="sm" onClick={() => setSheet('sub')}>
              New subfolder
            </Button>
          )}
          {own && (
            <Button
              size="sm"
              variant="destructive"
              aria-label="Delete folder"
              onClick={() => setSheet('delete')}
            >
              Delete
            </Button>
          )}
        </div>
      }
    >
      <Breadcrumb path={path} />

      {subs.length > 0 && (
        <Section title="Subfolders">
          <GroupedList label="Subfolders">
            {subs.map((f) => {
              const n = counts.get(f.id)?.count ?? 0;
              return (
                <ListRow
                  key={f.id}
                  icon="folder"
                  title={f.name}
                  subtitle={`${n} item${n === 1 ? '' : 's'}`}
                  to={`/library/folder/${f.id}`}
                />
              );
            })}
          </GroupedList>
        </Section>
      )}

      {people ? (
        <Section title="People">
          <GroupedList label="People">
            {people.map((p) => (
              <ListRow
                key={p.id}
                title={p.name}
                subtitle={p.summary || undefined}
                to={`/library/pages/${p.id}`}
              />
            ))}
          </GroupedList>
          {people.length === 0 && (
            <EmptyState
              icon="library"
              title="No people yet"
              message="People you write about get a page here."
            />
          )}
        </Section>
      ) : (
        <Section title="Items">
          {shown.length === 0 ? (
            <EmptyState
              icon="library"
              title="Nothing here yet"
              message={own ? 'File a note here from its page.' : 'Matching items show up here.'}
            />
          ) : (
            <GroupedList label="Items">
              {shown.map((i) => (
                <ListRow
                  key={i.id}
                  title={i.title || '(untitled)'}
                  subtitle={`${day(whenOf(i))} · ${TYPE_LABELS[i.type]}`}
                  to={`/library/item/${i.id}`}
                />
              ))}
            </GroupedList>
          )}
        </Section>
      )}

      {sheet === 'rename' && <RenameSheet folder={folder} onClose={() => setSheet(null)} />}
      <NewFolderSheet
        key={folder.id}
        open={sheet === 'sub'}
        onClose={() => setSheet(null)}
        folders={folders}
        parentId={folder.id}
      />
      <Sheet
        open={sheet === 'delete'}
        onClose={() => setSheet(null)}
        title={`Delete ${folder.name}?`}
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button onClick={() => setSheet(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void remove()}>
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-body">
          Its subfolders go too. The notes inside stay in Library, unfiled.
        </p>
      </Sheet>
    </Page>
  );
}
