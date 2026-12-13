import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Page } from '../../app/Page';
import { captureViewPath } from '../../lib/db/captureView';
import { useDb } from '../../lib/db/context';
import { useLab } from '../../lib/labs';
import { TYPE_LABELS } from '../../lib/db/sorting';
import { useSearch } from '../../lib/search/useSearch';
import { EmptyState } from '../../ui/EmptyState';
import { GroupedList, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';
import { TextField } from '../../ui/TextField';
import NewNoteButtons from '../notes/NewNoteButtons';
import { CapturePanel } from './CapturePanel';
import { FoldersSection } from './FoldersSection';
import { FactResult } from './FactCard';
import { ItemLink } from './ItemLink';
import { QuickFacts } from './QuickFacts';
import { RecentSection } from './RecentSection';
import { ToFleshOut } from './ToFleshOut';
import { UnfiledSection } from './UnfiledSection';

/** A capture search result: to what it became, else to its panel here (Stage 2 final review, I5). */
function CaptureLink({ id, title }: { id: string; title: string }) {
  const db = useDb();
  const to = useLiveQuery(() => captureViewPath(db, id), [db, id]);
  return <ItemLink to={to ?? `/library?capture=${id}`} title={title} kind="Capture" />;
}

export default function LibraryPage() {
  const db = useDb();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const focusSearch = (location.state as { focusSearch?: number } | null)?.focusSearch;
  const results = useSearch(db, query);
  const pagesLab = useLab('pages');
  const captureId = useSearchParams()[0].get('capture');

  // "/" (desktop) navigates here asking for the search box.
  useEffect(() => {
    if (focusSearch) searchRef.current?.focus();
  }, [focusSearch]);

  return (
    <Page title="Library">
      <TextField
        ref={searchRef}
        type="search"
        label="Search"
        hideLabel
        placeholder="Search everything (press / on desktop)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="mb-6"
      />

      {captureId && <CapturePanel captureId={captureId} />}

      {query.trim() ? (
        <Section title="Results">
          {results && results.length === 0 ? (
            <GroupedList>
              <li>
                <EmptyState
                  icon="search"
                  title="Nothing found"
                  message={`No matches for “${query.trim()}”.`}
                  className="py-6"
                />
              </li>
            </GroupedList>
          ) : (
            <GroupedList label="Search results">
              {results?.map((r) =>
                r.kind === 'item' && r.itemType === 'fact' ? (
                  <FactResult key={`${r.kind}:${r.id}`} id={r.id} />
                ) : r.kind === 'item' ? (
                  <ItemLink
                    key={`${r.kind}:${r.id}`}
                    to={`/library/item/${r.id}`}
                    title={r.title}
                    kind={r.itemType ? TYPE_LABELS[r.itemType] : 'Capture'}
                  />
                ) : (
                  <CaptureLink key={`${r.kind}:${r.id}`} id={r.id} title={r.title} />
                ),
              )}
            </GroupedList>
          )}
        </Section>
      ) : (
        <>
          <UnfiledSection />
          <QuickFacts />
          <FoldersSection />
          <RecentSection />
          <ToFleshOut />
          <Section title="New">
            <NewNoteButtons size="sm" />
          </Section>
          <Section>
            <GroupedList>
              <ListRow icon="list" iconTint="bg-accent" title="Lists" to="/library/lists" />
              {pagesLab && (
                <ListRow icon="library" iconTint="bg-accent" title="Pages" to="/library/pages" />
              )}
              <ListRow icon="library" iconTint="bg-accent" title="Topics" to="/library/topics" />
              <ListRow icon="trash" iconTint="bg-fg-subtle" title="Trash" to="/library/trash" />
            </GroupedList>
          </Section>
        </>
      )}
    </Page>
  );
}
