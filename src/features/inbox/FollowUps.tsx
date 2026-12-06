import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { answerFollowUp, dismissFollowUp, openFollowUps } from '../../lib/db/followUps';
import type { FollowUp } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { TextField } from '../../ui/TextField';

/**
 * How a question is answered (Task 12.2): quick-answer chips, a text box with
 * Send, and Dismiss (or Skip on a suggestion card, Task 20.4). Both count:
 * an answer becomes a capture for the next batch, a skip is a correction.
 */
export function Answers({
  f,
  onDone,
  skipLabel = 'Dismiss',
}: {
  f: FollowUp;
  onDone: (text: string) => void;
  skipLabel?: 'Dismiss' | 'Skip';
}) {
  const db = useDb();
  const { user } = useAuth();
  const uid = user?.id ?? '';
  const [text, setText] = useState('');

  async function answer(value: string) {
    if (!value.trim()) return;
    const saved = await answerFollowUp(db, uid, f.id, value);
    if (saved) onDone('Thanks. Airhead will use that the next time it sorts.');
  }
  async function skip() {
    await dismissFollowUp(db, uid, f.id);
    onDone(`${skipLabel === 'Skip' ? 'Skipped' : 'Dismissed'}. Airhead will ask less like that.`);
  }

  return (
    <>
      {f.options.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Quick answers">
          {f.options.map((o) => (
            <Button key={o} size="sm" onClick={() => void answer(o)}>
              {o}
            </Button>
          ))}
        </div>
      )}
      <form
        className="mt-2 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void answer(text);
        }}
      >
        <TextField
          label={`Answer: ${f.question}`}
          hideLabel
          placeholder="Your answer"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button type="submit" size="sm" variant="primary" disabled={!text.trim()}>
          Send
        </Button>
        <Button
          size="sm"
          variant="plain"
          aria-label={`${skipLabel}: ${f.question}`}
          onClick={() => void skip()}
        >
          {skipLabel}
        </Button>
      </form>
    </>
  );
}

/**
 * The open questions about one item, on its page (Task 12.2). Suggestions
 * shows every open question as a card instead (Task 20.4).
 */
export function FollowUpList({ itemId, title }: { itemId: string; title: string }) {
  const db = useDb();
  const [status, setStatus] = useState('');
  const rows = useLiveQuery(() => openFollowUps(db, itemId), [db, itemId]);
  if (!rows || (rows.length === 0 && !status)) return null;
  return (
    <Section title={title}>
      {rows.length > 0 && (
        <GroupedList label={title}>
          {rows.map((f) => (
            <GroupedListItem key={f.id}>
              <p className="text-body font-medium break-words">{f.question}</p>
              <Answers f={f} onDone={setStatus} />
            </GroupedListItem>
          ))}
        </GroupedList>
      )}
      <p className="mt-2 px-4 text-footnote text-fg-muted" role="status" aria-live="polite">
        {status}
      </p>
    </Section>
  );
}
