import { useState } from 'react';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import {
  acceptFolderProposal,
  dismissFolderProposal,
  pathParts,
  proposedFolder,
} from '../../lib/db/folderProposals';
import type { Item } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { Sheet } from '../../ui/Sheet';
import { TextField } from '../../ui/TextField';

/**
 * Accept, Change and Dismiss for a new-folder card (Task 21.6). Change opens
 * a sheet with the path, and accepts with the edited path.
 */
export function FolderProposalActions({
  title,
  items,
  onDone,
}: {
  title: string;
  items: Item[];
  onDone?: (text: string) => void;
}) {
  const db = useDb();
  const { user } = useAuth();
  const proposed = pathParts(proposedFolder(items[0] as Item) ?? '').join('/');
  const [editing, setEditing] = useState(false);
  const [path, setPath] = useState(proposed);
  const ids = items.map((i) => i.id);

  const accept = async (p: string) => {
    if (!user || pathParts(p).length === 0) return;
    const folder = await acceptFolderProposal(db, user.id, p, ids);
    setEditing(false);
    onDone?.(`Filed ${ids.length} in ${folder.name}.`);
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="primary"
        aria-label={`Accept: ${title}`}
        onClick={() => void accept(proposed)}
      >
        Accept
      </Button>
      <Button size="sm" aria-label={`Change: ${title}`} onClick={() => setEditing(true)}>
        Change
      </Button>
      <Button
        size="sm"
        variant="plain"
        aria-label={`Dismiss: ${title}`}
        onClick={() => void dismissFolderProposal(db, ids)}
      >
        Dismiss
      </Button>
      <Sheet
        open={editing}
        onClose={() => setEditing(false)}
        title="New folder"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button onClick={() => setEditing(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={pathParts(path).length === 0}
              onClick={() => void accept(path)}
            >
              Create and file
            </Button>
          </div>
        }
      >
        <TextField
          label="Folder"
          hint="Use / for a folder inside another, like Work/Clients."
          value={path}
          onChange={(e) => setPath(e.target.value)}
        />
      </Sheet>
    </div>
  );
}
