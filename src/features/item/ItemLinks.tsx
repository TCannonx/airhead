import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { addLink, removeLink } from '../../lib/db/links';
import { TYPE_LABELS } from '../../lib/db/sorting';
import { useSearch } from '../../lib/search/useSearch';
import type { Item, ItemLink } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { Sheet } from '../../ui/Sheet';
import { TextField } from '../../ui/TextField';

function LinkRow({ link, other }: { link: ItemLink; other: Item | undefined }) {
  const db = useDb();
  const title = other?.title || '(untitled)';
  return (
    <GroupedListItem>
      <div className="flex items-center gap-3">
        <Link
          to={`/library/item/${other?.id ?? ''}`}
          className="min-h-11 min-w-0 flex-1 content-center"
        >
          <span className="block text-body break-words">{title}</span>
          <span className="block text-footnote text-fg-muted">
            {[other ? TYPE_LABELS[other.type] : null, link.reason].filter(Boolean).join(' · ')}
          </span>
        </Link>
        <Button
          size="sm"
          variant="plain"
          aria-label={`Remove link to ${title}`}
          onClick={() => void removeLink(db, link.id)}
        >
          Remove
        </Button>
      </div>
    </GroupedListItem>
  );
}

function LinkSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const db = useDb();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const results = useSearch(db, query);
  const picks = (results ?? []).filter((r) => r.kind === 'item' && r.id !== item.id).slice(0, 8);
  const link = async (id: string) => {
    await addLink(db, user?.id ?? '', item.id, id);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title="Link to…">
      <TextField
        type="search"
        label="Find a note"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {picks.length > 0 && (
        <GroupedList label="Notes to link" className="mt-3">
          {picks.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => void link(r.id)}
                className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left hover:bg-fill/60"
              >
                <span className="min-w-0 flex-1 truncate text-body">{r.title || '(untitled)'}</span>
                <span className="text-footnote text-fg-muted">
                  {r.itemType ? TYPE_LABELS[r.itemType] : ''}
                </span>
              </button>
            </li>
          ))}
        </GroupedList>
      )}
    </Sheet>
  );
}

/**
 * Linked and Mentioned in (Task 21.7): this item's live links in both
 * directions, each with the other item's title, type and why; Remove hides a
 * link, Link to… adds one.
 */
export function ItemLinks({ item }: { item: Item }) {
  const db = useDb();
  const [adding, setAdding] = useState(false);
  const data = useLiveQuery(async () => {
    const [out, into] = await Promise.all([
      db.item_links.where('from_item_id').equals(item.id).toArray(),
      db.item_links.where('to_item_id').equals(item.id).toArray(),
    ]);
    const live = (l: ItemLink) => !l.deleted_at;
    const linked = out.filter(live);
    const mentioned = into.filter(live);
    const ids = [...linked.map((l) => l.to_item_id), ...mentioned.map((l) => l.from_item_id)];
    const items = await db.items.bulkGet(ids);
    const byId = new Map(items.flatMap((i) => (i && !i.deleted_at ? [[i.id, i] as const] : [])));
    return {
      linked: linked.filter((l) => byId.has(l.to_item_id)),
      mentioned: mentioned.filter((l) => byId.has(l.from_item_id)),
      byId,
    };
  }, [db, item.id]);
  if (!data) return null;

  return (
    <Section
      title="Linked"
      action={
        <Button size="sm" variant="plain" onClick={() => setAdding(true)}>
          Link to…
        </Button>
      }
    >
      {data.linked.length > 0 ? (
        <GroupedList label="Linked">
          {data.linked.map((l) => (
            <LinkRow key={l.id} link={l} other={data.byId.get(l.to_item_id)} />
          ))}
        </GroupedList>
      ) : (
        <p className="px-4 text-footnote text-fg-muted">No links yet.</p>
      )}
      {data.mentioned.length > 0 && (
        <>
          <h3 className="mt-4 mb-1.5 px-4 text-footnote font-medium tracking-wide text-fg-muted uppercase">
            Mentioned in
          </h3>
          <GroupedList label="Mentioned in">
            {data.mentioned.map((l) => (
              <LinkRow key={l.id} link={l} other={data.byId.get(l.from_item_id)} />
            ))}
          </GroupedList>
        </>
      )}
      {adding && <LinkSheet item={item} onClose={() => setAdding(false)} />}
    </Section>
  );
}
