import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { folderPath } from '../../lib/db/folders';
import { confirmItemMeta, mentionedPeople, setItemMeta } from '../../lib/db/itemMeta';
import { whenOf } from '../../lib/folders/view';
import type { Capture, Folder, Item, Page, Topic } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { Select } from '../../ui/Select';
import { Sheet } from '../../ui/Sheet';
import { TextField } from '../../ui/TextField';

type Prop = 'when' | 'people' | 'about' | 'tags' | 'folder';
const EMPTY = { folders: [], topics: [], pages: [] } as {
  folders: Folder[];
  topics: (Topic | undefined)[];
  pages: Page[];
};

const LABELS: Record<Prop, string> = {
  when: 'When',
  people: 'People',
  about: 'About',
  tags: 'Tags',
  folder: 'Folder',
};

const whenText = (iso: string) =>
  new Date(iso).toLocaleString('en-IE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** "2026-12-10T09:30" for a datetime-local field, in the device's zone. */
function localInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const splitNames = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

function Row({ prop, children, onEdit }: { prop: Prop; children: ReactNode; onEdit: () => void }) {
  return (
    <GroupedListItem>
      <div className="flex items-center gap-3">
        <span className="w-20 shrink-0 text-footnote text-fg-muted">{LABELS[prop]}</span>
        <span className="min-w-0 flex-1 text-body break-words">{children}</span>
        <Button size="sm" variant="plain" aria-label={`Edit ${LABELS[prop]}`} onClick={onEdit}>
          Edit
        </Button>
      </div>
    </GroupedListItem>
  );
}

function EditSheet({
  prop,
  item,
  when,
  people,
  tags,
  onClose,
}: {
  prop: Prop;
  item: Item;
  when: string;
  people: string[];
  tags: string[];
  onClose: () => void;
}) {
  const db = useDb();
  const { user } = useAuth();
  const folders = useLiveQuery(() => db.folders.toArray(), [db]);
  const initial: Record<Prop, string> = {
    when: localInput(when),
    people: people.join(', '),
    about: item.about ?? '',
    tags: tags.join(', '),
    folder: item.folder_id ?? '',
  };
  const [value, setValue] = useState(initial[prop]);

  const save = async () => {
    const uid = user?.id ?? '';
    if (prop === 'when') {
      const t = new Date(value);
      if (Number.isNaN(t.getTime())) return;
      await setItemMeta(db, uid, item.id, { occurred_at: t.toISOString() });
    } else if (prop === 'people')
      await setItemMeta(db, uid, item.id, { people: splitNames(value) });
    else if (prop === 'about') await setItemMeta(db, uid, item.id, { about: value });
    else if (prop === 'tags')
      await setItemMeta(db, uid, item.id, { topic_names: splitNames(value) });
    else await setItemMeta(db, uid, item.id, { folder_id: value || null });
    onClose();
  };

  const options = (folders ?? [])
    .filter((f) => !f.deleted_at && f.kind === 'user')
    .map((f) => ({
      value: f.id,
      label: folderPath(folders ?? [], f.id)
        .map((p) => p.name)
        .join(' / '),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Edit ${LABELS[prop]}`}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      {prop === 'when' && (
        <TextField
          label="When"
          type="datetime-local"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      {prop === 'people' && (
        <TextField
          label="People"
          hint="Separate names with commas."
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      {prop === 'about' && (
        <TextField
          label="About"
          hint="One line, up to 80 characters."
          maxLength={80}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      {prop === 'tags' && (
        <TextField
          label="Tags"
          hint="Separate tags with commas."
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      {prop === 'folder' && (
        <Select
          label="Folder"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          options={[{ value: '', label: 'Unfiled' }, ...options]}
        />
      )}
    </Sheet>
  );
}

/**
 * Properties (Task 21.7): When, People, About, Tags and Folder, each editable
 * in a sheet (an owner edit, so confirmed). A person with a page opens it.
 * Values Airhead proposed say so, with Looks right to confirm them.
 */
export function ItemProperties({ item, capture }: { item: Item; capture: Capture | null }) {
  const db = useDb();
  const [editing, setEditing] = useState<Prop | null>(null);
  const extra = useLiveQuery(
    async () => ({
      folders: await db.folders.toArray(),
      topics: await db.topics.bulkGet(item.topic_ids),
      pages: await db.pages.where('kind').equals('person').toArray(),
    }),
    [db, item.topic_ids.join(',')],
  );
  // Rows render at once (values fill in), so nothing below them jumps as they load.
  const loaded = extra ?? EMPTY;

  const when = whenOf(item, capture);
  const people = mentionedPeople(item);
  const tags = loaded.topics.flatMap((t) => (t && !t.deleted_at ? [t.name] : []));
  const folder = item.folder_id
    ? folderPath(loaded.folders, item.folder_id)
        .map((f) => f.name)
        .join(' / ')
    : '';
  const pageFor = (name: string) =>
    loaded.pages.find(
      (p) => !p.deleted_at && p.status === 'active' && p.name.toLowerCase() === name.toLowerCase(),
    );
  const proposed = item.meta_status === 'proposed';
  const none = <span className="text-fg-muted">None</span>;

  return (
    <Section title="Properties">
      <GroupedList label="Properties">
        <Row prop="when" onEdit={() => setEditing('when')}>
          {whenText(when)}
        </Row>
        <Row prop="people" onEdit={() => setEditing('people')}>
          {people.length === 0
            ? none
            : people.map((name, i) => {
                const page = pageFor(name);
                return (
                  <span key={name}>
                    {i > 0 && ', '}
                    {page ? (
                      <Link to={`/library/pages/${page.id}`} className="text-accent underline">
                        {name}
                      </Link>
                    ) : (
                      name
                    )}
                  </span>
                );
              })}
        </Row>
        <Row prop="about" onEdit={() => setEditing('about')}>
          {item.about || none}
        </Row>
        <Row prop="tags" onEdit={() => setEditing('tags')}>
          {tags.length ? tags.join(', ') : none}
        </Row>
        <Row prop="folder" onEdit={() => setEditing('folder')}>
          {folder || 'Unfiled'}
        </Row>
      </GroupedList>
      {proposed && (
        <div className="mt-2 flex items-center gap-3 px-4">
          <p className="flex-1 text-footnote text-fg-muted">Suggested by Airhead</p>
          <Button size="sm" onClick={() => void confirmItemMeta(db, item.id)}>
            Looks right
          </Button>
        </div>
      )}
      {editing && (
        <EditSheet
          prop={editing}
          item={item}
          when={when}
          people={people}
          tags={tags}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}
