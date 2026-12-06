import { useLiveQuery } from 'dexie-react-hooks';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../lib/auth/context';
import { canApply, dismissAction, fixLink } from '../../lib/db/aiActions';
import { useDb } from '../../lib/db/context';
import type { AirheadDb } from '../../lib/db/db';
import { acceptSuggestion, dismissSuggestion, eventLabel } from '../../lib/db/events';
import { bookLeaveProposal, dismissLeaveProposal } from '../../lib/db/leave';
import { createListFromSuggestion } from '../../lib/db/lists';
import { approveFact, rejectFact } from '../../lib/db/memory';
import { dropSuggestion, resolveSuggestion } from '../../lib/db/sorting';
import type { AiAction, Capture, FollowUp, Item, MemoryFact } from '../../lib/schemas/records';
import type { Suggestion, SuggestionSource } from '../../lib/suggestions/build';
import { Button } from '../../ui/Button';
import { buttonClasses } from '../../ui/buttonClasses';
import { GroupedListItem } from '../../ui/GroupedList';
import { ApproveButtons } from '../inbox/AiActions';
import { Answers } from '../inbox/FollowUps';
import { useWork } from '../leave/useWork';

/** Until Settings › Airhead and AI exists (Task 20.7), a fact's Change opens Settings. */
const MEMORY_SETTINGS = '/settings';

type SourceRecord =
  | { type: 'follow_up'; row: FollowUp }
  | { type: 'event' | 'item'; row: Item }
  | { type: 'fact'; row: MemoryFact }
  | { type: 'leave'; row: Capture }
  | { type: 'ai_action'; row: AiAction };

async function loadSource(db: AirheadDb, src: SuggestionSource): Promise<SourceRecord | null> {
  switch (src.type) {
    case 'follow_up': {
      const row = await db.follow_ups.get(src.id);
      return row ? { type: src.type, row } : null;
    }
    case 'event':
    case 'item': {
      const row = await db.items.get(src.id);
      return row ? { type: src.type, row } : null;
    }
    case 'fact': {
      const row = await db.memory_facts.get(src.id);
      return row ? { type: src.type, row } : null;
    }
    case 'leave': {
      const row = await db.captures.get(src.id);
      return row ? { type: src.type, row } : null;
    }
    case 'ai_action': {
      const row = await db.ai_actions.get(src.id);
      return row ? { type: src.type, row } : null;
    }
  }
}

/** Accept, Change (a link) and Dismiss, named after the card for screen readers. */
function Actions({
  title,
  accept,
  change,
  dismiss,
}: {
  title: string;
  accept: ReactNode;
  change: string;
  dismiss: () => Promise<unknown>;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {accept}
      <Link
        to={change}
        aria-label={`Change: ${title}`}
        className={buttonClasses('secondary', 'sm')}
      >
        Change
      </Link>
      <Button
        size="sm"
        variant="plain"
        aria-label={`Dismiss: ${title}`}
        onClick={() => void dismiss()}
      >
        Dismiss
      </Button>
    </div>
  );
}

function AcceptButton({ title, onClick }: { title: string; onClick: () => Promise<unknown> }) {
  return (
    <Button
      size="sm"
      variant="primary"
      aria-label={`Accept: ${title}`}
      onClick={() => void onClick()}
    >
      Accept
    </Button>
  );
}

/**
 * One thing that needs the owner (Task 20.4): what it is, where it came from
 * and why, with Accept / Change / Dismiss, or answer chips for a question.
 * Every action is the existing local write, so it works offline and syncs.
 */
export function SuggestionCard({ s, onDone }: { s: Suggestion; onDone?: (text: string) => void }) {
  const db = useDb();
  const { user } = useAuth();
  const uid = user?.id ?? '';
  const work = useWork();
  const rec = useLiveQuery(() => loadSource(db, s.source), [db, s.source.type, s.source.id]);

  let detail: string | null = null;
  let actions: ReactNode = null;
  if (rec?.type === 'follow_up') {
    actions = <Answers f={rec.row} skipLabel="Skip" onDone={(t) => onDone?.(t)} />;
  } else if (rec?.type === 'event') {
    const ev = rec.row;
    detail = eventLabel(ev) || null;
    actions = (
      <Actions
        title={s.title}
        accept={<AcceptButton title={s.title} onClick={() => acceptSuggestion(db, ev.id)} />}
        change={`/library/item/${ev.id}`}
        dismiss={() => dismissSuggestion(db, ev.id)}
      />
    );
  } else if (rec?.type === 'item') {
    const item = rec.row;
    const keep = () =>
      typeof item.data.proposed_list === 'string'
        ? createListFromSuggestion(db, uid, item.id)
        : resolveSuggestion(db, uid, item.id, item.type);
    actions = (
      <Actions
        title={s.title}
        accept={<AcceptButton title={s.title} onClick={keep} />}
        change={`/library/item/${item.id}`}
        dismiss={() => dropSuggestion(db, uid, item.id)}
      />
    );
  } else if (rec?.type === 'fact') {
    const f = rec.row;
    actions = (
      <Actions
        title={s.title}
        accept={<AcceptButton title={s.title} onClick={() => approveFact(db, f.id)} />}
        change={MEMORY_SETTINGS}
        dismiss={() => rejectFact(db, f.id)}
      />
    );
  } else if (rec?.type === 'leave') {
    const c = rec.row;
    actions = (
      <Actions
        title={s.title}
        accept={
          work && (
            <AcceptButton
              title={s.title}
              onClick={() => bookLeaveProposal(db, uid, c, work.work)}
            />
          )
        }
        change="/work"
        dismiss={() => dismissLeaveProposal(db, c)}
      />
    );
  } else if (rec?.type === 'ai_action') {
    const a = rec.row;
    actions = (
      <Actions
        title={s.title}
        accept={canApply(a) && <ApproveButtons a={a} title={s.title} />}
        change={fixLink(a)}
        dismiss={() => dismissAction(db, uid, a)}
      />
    );
  }

  return (
    <GroupedListItem>
      <p className="text-body font-medium break-words">{s.title}</p>
      {detail && <p className="text-footnote text-fg-muted">{detail}</p>}
      {s.from && <p className="text-footnote break-words text-fg-muted italic">{s.from}</p>}
      <p className="text-footnote text-fg-muted">{s.why}</p>
      {actions}
    </GroupedListItem>
  );
}
