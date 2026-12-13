import { useState } from 'react';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { canNest, createFolder, folderPath } from '../../lib/db/folders';
import type { Folder } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { Select } from '../../ui/Select';
import { Sheet } from '../../ui/Sheet';
import { TextField } from '../../ui/TextField';

/**
 * New folder (Task 21.4): a name, and where it goes. Only the owner's own
 * folders with room for one more level (canNest) are offered as parents.
 */
export function NewFolderSheet({
  open,
  onClose,
  folders,
  parentId = null,
}: {
  open: boolean;
  onClose: () => void;
  folders: Folder[];
  parentId?: string | null;
}) {
  const db = useDb();
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [parent, setParent] = useState(parentId ?? '');
  const parents = folders
    .filter((f) => !f.deleted_at && f.kind === 'user' && canNest(folders, null, f.id))
    .map((f) => ({
      value: f.id,
      label: folderPath(folders, f.id)
        .map((p) => p.name)
        .join(' / '),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const close = () => {
    setName('');
    setParent(parentId ?? '');
    onClose();
  };
  const create = async () => {
    if (!user || !name.trim()) return;
    await createFolder(db, user.id, name, parent || null);
    close();
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      title="New folder"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={() => void create()}>
            Create
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        <TextField
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void create();
          }}
        />
        <Select
          label="Inside"
          value={parent}
          onChange={(e) => setParent(e.target.value)}
          options={[{ value: '', label: 'Top level' }, ...parents]}
        />
      </div>
    </Sheet>
  );
}
