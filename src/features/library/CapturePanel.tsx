import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router';
import { captureChip } from '../../lib/db/captures';
import { useDb } from '../../lib/db/context';
import { Chip } from '../../ui/Chip';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { Receipt } from '../capture/Receipt';

/**
 * One capture with what Airhead did with it (Stage 2 final review, I5): where View and a capture
 * search result land when the capture made no item. Library shows it for `?capture=<id>`.
 */
export function CapturePanel({ captureId }: { captureId: string }) {
  const db = useDb();
  const capture = useLiveQuery(
    async () => (await db.captures.get(captureId)) ?? null,
    [db, captureId],
  );
  const actions = useLiveQuery(
    () => db.ai_actions.where('capture_id').equals(captureId).toArray(),
    [db, captureId],
  );
  if (capture === undefined || actions === undefined) return null;
  const close = (
    <Link
      to="/library"
      className="-mr-2 inline-flex min-h-11 items-center px-2 text-footnote font-medium text-accent"
    >
      Close
    </Link>
  );
  return (
    <Section title="Capture" label="Capture" action={close}>
      <GroupedList>
        <GroupedListItem>
          {!capture || capture.deleted_at ? (
            <p className="text-body text-fg-muted">This capture is no longer here.</p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 flex-1 text-body break-words whitespace-pre-wrap">
                  {capture.text ?? capture.url ?? (capture.kind === 'image' ? 'Photo' : '')}
                </p>
                <Chip className="max-w-[45%] shrink-0">{captureChip(capture, actions)}</Chip>
              </div>
              <Receipt capture={capture} defaultOpen />
            </>
          )}
        </GroupedListItem>
      </GroupedList>
    </Section>
  );
}
