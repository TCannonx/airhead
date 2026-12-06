import { useState } from 'react';
import { Page } from '../../app/Page';
import type { SuggestionKind } from '../../lib/suggestions/build';
import { EmptyState } from '../../ui/EmptyState';
import { GroupedList, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { ToFleshOut, UnsortedSection } from '../inbox/Waiting';
import { SuggestionCard } from './SuggestionCard';
import { useDoneThisWeek, useSuggestions } from './useSuggestions';

type Filter = 'all' | SuggestionKind;

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'question', label: 'Questions' },
  { value: 'suggested', label: 'Suggested' },
  { value: 'approve', label: 'Approve' },
] as const;

/**
 * Suggestions (Task 20.4): one list of everything that needs you, filtered by
 * kind, and a row to what Airhead did by itself this week. Captures waiting to
 * be filed stay here (temporarily) until Task 20.6 moves them into Library.
 */
export default function SuggestionsPage() {
  const list = useSuggestions();
  const done = useDoneThisWeek();
  const [filter, setFilter] = useState<Filter>('all');
  const [status, setStatus] = useState('');
  const shown = list?.filter((s) => filter === 'all' || s.kind === filter);
  const changes = done?.length ?? 0;

  return (
    <Page title="Suggestions">
      <SegmentedControl
        label="Show"
        options={FILTERS}
        value={filter}
        onChange={setFilter}
        className="mb-4 flex w-full"
      />
      <Section>
        {shown && shown.length > 0 && (
          <GroupedList label="Needs you">
            {shown.map((s) => (
              <SuggestionCard key={s.key} s={s} onDone={setStatus} />
            ))}
          </GroupedList>
        )}
        {shown && shown.length === 0 && (
          <GroupedList>
            <li>
              <EmptyState
                icon="check"
                title="Nothing needs you"
                message={
                  filter === 'all'
                    ? 'Questions and suggestions from Airhead show up here.'
                    : 'Nothing of this kind right now.'
                }
                className="py-6"
              />
            </li>
          </GroupedList>
        )}
        <p className="mt-2 px-4 text-footnote text-fg-muted" role="status" aria-live="polite">
          {status}
        </p>
      </Section>

      {changes > 0 && (
        <Section>
          <GroupedList>
            <ListRow
              icon="check"
              iconTint="bg-success"
              title={`Done by Airhead this week · ${changes} change${changes === 1 ? '' : 's'} · each can be undone`}
              to="/suggestions/done"
            />
          </GroupedList>
        </Section>
      )}

      <h2 className="mt-10 mb-3 px-4 text-headline">Waiting to be filed</h2>
      <UnsortedSection />
      <ToFleshOut />
    </Page>
  );
}
