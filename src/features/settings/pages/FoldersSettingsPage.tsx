import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useDb } from '../../../lib/db/context';
import {
  canNest,
  deleteFolder,
  folderPath,
  moveFolder,
  renameFolder,
} from '../../../lib/db/folders';
import { update } from '../../../lib/db/repository';
import type { Folder } from '../../../lib/schemas/records';
import { Button } from '../../../ui/Button';
import { GroupedList, GroupedListItem } from '../../../ui/GroupedList';
import { ListRow } from '../../../ui/ListRow';
import { Select } from '../../../ui/Select';
import { Sheet } from '../../../ui/Sheet';
import { TextField } from '../../../ui/TextField';
import { PanelSection, SubPage } from '../PanelSection';

const label = (folders: Folder[], id: string) =>
  folderPath(folders, id)
    .map((f) => f.name)
    .join(' / ');

/** Live folders depth first, each sibling group in sort order, with its depth. */
function tree(folders: Folder[]): { folder: Folder; depth: number; siblings: Folder[] }[] {
  const live = folders.filter((f) => !f.deleted_at);
  const out: { folder: Folder; depth: number; siblings: Folder[] }[] = [];
  const walk = (parent: string | null, depth: number) => {
    const siblings = live
      .filter((f) => f.parent_id === parent && f.id !== parent)
      .sort((a, b) => a.sort_order - b.sort_order);
    for (const f of siblings) {
      out.push({ folder: f, depth, siblings });
      if (depth < 3) walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

type Editing = { kind: 'rename' | 'move' | 'delete'; folder: Folder } | null;

function EditSheet({
  editing,
  folders,
  onClose,
}: {
  editing: NonNullable<Editing>;
  folders: Folder[];
  onClose: () => void;
}) {
  const db = useDb();
  const { folder } = editing;
  const [name, setName] = useState(folder.name);
  const [parent, setParent] = useState(folder.parent_id ?? '');
  const parents = folders
    .filter(
      (f) =>
        !f.deleted_at &&
        f.kind === 'user' &&
        f.id !== folder.id &&
        canNest(folders, folder.id, f.id),
    )
    .map((f) => ({ value: f.id, label: label(folders, f.id) }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const run = async (fn: () => Promise<unknown>) => {
    await fn();
    onClose();
  };
  const footer = (main: {
    text: string;
    destructive?: boolean;
    disabled?: boolean;
    do: () => Promise<unknown>;
  }) => (
    <div className="flex w-full justify-end gap-2">
      <Button onClick={onClose}>Cancel</Button>
      <Button
        variant={main.destructive ? 'destructive' : 'primary'}
        disabled={main.disabled}
        onClick={() => void run(main.do)}
      >
        {main.text}
      </Button>
    </div>
  );

  if (editing.kind === 'rename')
    return (
      <Sheet
        open
        onClose={onClose}
        title="Rename folder"
        footer={footer({
          text: 'Save',
          disabled: !name.trim(),
          do: () => renameFolder(db, folder.id, name),
        })}
      >
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} />
      </Sheet>
    );
  if (editing.kind === 'move')
    return (
      <Sheet
        open
        onClose={onClose}
        title={`Move ${folder.name}`}
        footer={footer({ text: 'Move', do: () => moveFolder(db, folder.id, parent || null) })}
      >
        <Select
          label="Inside"
          value={parent}
          onChange={(e) => setParent(e.target.value)}
          options={[{ value: '', label: 'Top level' }, ...parents]}
        />
      </Sheet>
    );
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Delete ${folder.name}?`}
      footer={footer({ text: 'Delete', destructive: true, do: () => deleteFolder(db, folder.id) })}
    >
      <p className="text-body">Its subfolders go too. The notes inside stay in Library, unfiled.</p>
    </Sheet>
  );
}

/**
 * Settings › Folders and quick facts (Task 21.6): the folder tree with
 * Rename, Move (only where canNest allows), reorder and Delete (own folders
 * only), and a link to the quick facts.
 */
export default function FoldersSettingsPage() {
  const db = useDb();
  const folders = useLiveQuery(() => db.folders.toArray(), [db]);
  const [editing, setEditing] = useState<Editing>(null);

  const swap = async (a: Folder, b: Folder) => {
    await update(db, 'folders', a.id, { sort_order: b.sort_order });
    await update(db, 'folders', b.id, { sort_order: a.sort_order });
  };

  return (
    <SubPage title="Folders and quick facts">
      <PanelSection title="Folders">
        {folders && (
          <GroupedList label="Folders">
            {tree(folders).map(({ folder: f, depth, siblings }) => {
              const i = siblings.indexOf(f);
              const prev = siblings[i - 1];
              const next = siblings[i + 1];
              return (
                <GroupedListItem key={f.id}>
                  <div
                    className="flex flex-wrap items-center gap-2"
                    style={{ paddingLeft: `${depth * 1.25}rem` }}
                  >
                    <span className="min-w-0 flex-1 truncate text-body">{f.name}</span>
                    <Button
                      size="sm"
                      variant="plain"
                      aria-label={`Move ${f.name} up`}
                      disabled={!prev}
                      onClick={() => prev && void swap(f, prev)}
                    >
                      ↑
                    </Button>
                    <Button
                      size="sm"
                      variant="plain"
                      aria-label={`Move ${f.name} down`}
                      disabled={!next}
                      onClick={() => next && void swap(f, next)}
                    >
                      ↓
                    </Button>
                    <Button
                      size="sm"
                      aria-label={`Rename ${f.name}`}
                      onClick={() => setEditing({ kind: 'rename', folder: f })}
                    >
                      Rename
                    </Button>
                    {f.kind === 'user' && (
                      <>
                        <Button
                          size="sm"
                          aria-label={`Move ${f.name}`}
                          onClick={() => setEditing({ kind: 'move', folder: f })}
                        >
                          Move
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          aria-label={`Delete ${f.name}`}
                          onClick={() => setEditing({ kind: 'delete', folder: f })}
                        >
                          Delete
                        </Button>
                      </>
                    )}
                  </div>
                </GroupedListItem>
              );
            })}
          </GroupedList>
        )}
      </PanelSection>
      <PanelSection title="Quick facts">
        <GroupedList>
          <ListRow
            title="Quick facts"
            subtitle="Door codes, wifi passwords and other things you look up often"
            to="/library/facts"
          />
        </GroupedList>
      </PanelSection>
      {editing && folders && (
        <EditSheet
          key={`${editing.kind}:${editing.folder.id}`}
          editing={editing}
          folders={folders}
          onClose={() => setEditing(null)}
        />
      )}
    </SubPage>
  );
}
