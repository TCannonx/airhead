import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { maskValue } from '../../lib/brain/secretFact';
import { useDb } from '../../lib/db/context';
import { copyFact, factValue, isSecretFact } from '../../lib/db/facts';
import type { Item } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Toast } from '../../ui/Toast';
import { useReveal } from './useReveal';

/**
 * A quick fact as a card (Task 21.5): the label, then the value (masked when
 * secret; tap it to show it for 10 s) and Copy. Used in search, Ask and the
 * facts page.
 */
export function FactCard({ fact }: { fact: Item }) {
  const db = useDb();
  const secret = isSecretFact(fact);
  const [shown, reveal] = useReveal();
  const [toast, setToast] = useState<string | null>(null);
  const value = secret && !shown ? maskValue(factValue(fact)) : factValue(fact);

  return (
    <Card role="group" className="flex items-center gap-3" aria-label={`Quick fact: ${fact.title}`}>
      <div className="min-w-0 flex-1">
        <p className="text-footnote text-fg-muted">{fact.title}</p>
        {secret ? (
          <button
            type="button"
            onClick={reveal}
            className="min-h-11 text-left font-mono text-body"
            aria-label={shown ? value : `Show ${fact.title}`}
          >
            {value}
          </button>
        ) : (
          <p className="min-h-11 content-center font-mono text-body break-all">{value}</p>
        )}
      </div>
      <Button
        size="sm"
        onClick={() =>
          void copyFact(db, fact.id).then(
            () => setToast('Copied'),
            () => setToast('Couldn’t copy. Select the value instead.'),
          )
        }
        aria-label={`Copy ${fact.title}`}
      >
        Copy
      </Button>
      {toast && <Toast message={toast} duration={2000} onDismiss={() => setToast(null)} />}
    </Card>
  );
}

/** A quick fact in the search results: its card, as a list row. */
export function FactResult({ id }: { id: string }) {
  const db = useDb();
  const fact = useLiveQuery(() => db.items.get(id), [db, id]);
  if (!fact) return null;
  return (
    <li className="p-2">
      <FactCard fact={fact} />
    </li>
  );
}
