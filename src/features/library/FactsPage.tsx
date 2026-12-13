import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Page } from '../../app/Page';
import { useDb } from '../../lib/db/context';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { FactCard } from './FactCard';
import { NewFactSheet } from './QuickFacts';

/** All quick facts (Task 21.5), by label, each with Copy; secret ones masked. */
export default function FactsPage() {
  const db = useDb();
  const [adding, setAdding] = useState(false);
  const facts = useLiveQuery(
    () =>
      db.items
        .where('type')
        .equals('fact')
        .filter((f) => !f.deleted_at)
        .sortBy('title'),
    [db],
  );
  return (
    <Page
      title="Quick facts"
      back={{ to: '/library', label: 'Library' }}
      actions={
        <Button size="sm" onClick={() => setAdding(true)}>
          New quick fact
        </Button>
      }
    >
      {facts && facts.length === 0 && (
        <EmptyState
          icon="library"
          title="No quick facts yet"
          message="Save door codes, wifi passwords and other things you look up often."
        />
      )}
      <ul aria-label="Quick facts" className="space-y-2">
        {facts?.map((f) => (
          <li key={f.id}>
            <FactCard fact={f} />
          </li>
        ))}
      </ul>
      <NewFactSheet open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}
