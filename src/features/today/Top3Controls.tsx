import { useState } from 'react';
import { useDb } from '../../lib/db/context';
import { addToTop3, removeFromTop3, swapIntoTop3 } from '../../lib/db/top3';
import type { Item } from '../../lib/schemas/records';
import { todayKey } from '../leave/useWork';
import { Button } from '../../ui/Button';

/** "Add to today's Top 3" on a task, with a swap choice when three are already picked (Task 5.8). */
export function Top3Button({ item }: { item: Item }) {
  const db = useDb();
  const today = todayKey();
  const [full, setFull] = useState<Item[] | null>(null);
  if (item.type !== 'task' || item.status !== 'open') return null;
  if (item.top3_date === today) {
    return (
      <Button size="sm" onClick={() => void removeFromTop3(db, item.id)}>
        Remove from today’s Top 3
      </Button>
    );
  }
  return (
    <div>
      <Button
        size="sm"
        onClick={() =>
          void addToTop3(db, item.id, today).then((r) => setFull(r.added ? null : r.full))
        }
      >
        Add to today’s Top 3
      </Button>
      {full && (
        <div
          role="group"
          aria-label="Swap with"
          className="mt-2 rounded-card border border-border bg-surface p-3"
        >
          <p className="mb-2 text-footnote text-fg-muted">Today’s Top 3 is full. Swap with:</p>
          <div className="flex flex-wrap gap-2">
            {full.map((f) => (
              <Button
                key={f.id}
                size="sm"
                onClick={() =>
                  void swapIntoTop3(db, f.id, item.id, today).then(() => setFull(null))
                }
              >
                {f.title}
              </Button>
            ))}
            <Button variant="plain" size="sm" onClick={() => setFull(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
