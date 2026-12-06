import { Fragment, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useDb } from '../../lib/db/context';
import { update } from '../../lib/db/repository';
import { completeTask } from '../../lib/db/review';
import { removeFromTop3 } from '../../lib/db/top3';
import type { Item } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { buttonClasses } from '../../ui/buttonClasses';
import { cx } from '../../ui/cx';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { IconButton } from '../../ui/IconButton';
import { ListRow } from '../../ui/ListRow';
import StartNotesButton from '../notes/StartNotesButton';
import { SuggestionCard } from '../suggestions/SuggestionCard';
import { useSuggestions } from '../suggestions/useSuggestions';
import { hhmmOf, slotTimes, type TodayView, type TopTask } from './useToday';

/** The planner's one-line prep per event (brief.prep), by the event's item id. */
function prepByItem(view: TodayView): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of view.brief?.content.prep ?? [])
    if (p.item_id && !m.has(p.item_id)) m.set(p.item_id, p.text);
  return m;
}

/**
 * Plan lines that name no event (the plan's prepare, clash, ready and read
 * lines) as one footnote. Lines that match an event show under it instead.
 */
function planFootnote(view: TodayView): ReactNode {
  const plan = view.brief?.content.plan;
  if (!plan) return null;
  const parts: ReactNode[] = [
    ...(plan.prepare_now.length ? [`Prepare: ${plan.prepare_now.join(', ')}`] : []),
    ...plan.clashes.map((c) => `Clash: ${c}`),
    ...plan.surfacing.map((x) => (
      <Link key={x.item_id} to={`/library/item/${x.item_id}`} className="text-accent">
        Ready today: {x.title}
      </Link>
    )),
    ...(plan.reading
      ? [
          <Link
            key={plan.reading.item_id}
            to={`/library/item/${plan.reading.item_id}`}
            className="text-accent"
          >
            Read: {plan.reading.title}
          </Link>,
        ]
      : []),
    ...(plan.left_out ? [plan.left_out] : []),
  ];
  if (!parts.length) return null;
  return (
    <>
      From your plan:{' '}
      {parts.map((x, i) => (
        <Fragment key={i}>
          {i > 0 && ' · '}
          {x}
        </Fragment>
      ))}
    </>
  );
}

export function TodayEvents({ view, compact = false }: { view: TodayView; compact?: boolean }) {
  const prep = prepByItem(view);
  const note = compact ? null : planFootnote(view);
  return (
    <Section
      title="Events"
      className={compact ? 'mb-6' : undefined}
      action={
        <Link
          to="/calendar"
          className="-mr-2 inline-flex min-h-11 items-center px-2 text-footnote font-medium text-accent"
        >
          Calendar ›
        </Link>
      }
      footer={note}
    >
      <GroupedList label="Today's events">
        {view.events.length === 0 && (
          <GroupedListItem>
            <p className="text-body text-fg-muted">No events today.</p>
          </GroupedListItem>
        )}
        {view.events.map((e) => {
          const line = e.extendedProps.itemId ? prep.get(e.extendedProps.itemId) : undefined;
          return (
            <GroupedListItem key={e.id} className="flex min-h-11 items-center gap-3 py-2">
              <span className="w-14 shrink-0 text-footnote text-fg-muted tabular-nums">
                {e.allDay ? 'All day' : hhmmOf(e.start)}
              </span>
              <span
                aria-hidden="true"
                className="h-5 w-1 shrink-0 rounded-full"
                style={{ background: e.color }}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-body break-words">{e.title}</span>
                {line && <span className="block text-footnote text-fg-muted">{line}</span>}
              </span>
              {e.extendedProps.itemId && (
                <StartNotesButton
                  eventKey={
                    e.extendedProps.occurrence
                      ? `${e.extendedProps.itemId}|${e.extendedProps.occurrence}`
                      : e.extendedProps.itemId
                  }
                  title={e.title}
                  date={view.date}
                  className={buttonClasses('plain', 'sm', '-mr-2')}
                />
              )}
            </GroupedListItem>
          );
        })}
      </GroupedList>
    </Section>
  );
}

/** A round tick box, 44 px to tap, that completes or reopens a task. */
function Done({ item }: { item: Item }) {
  const db = useDb();
  const done = item.status === 'done';
  return (
    <label className="-my-2 -ml-2 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center">
      <input
        type="checkbox"
        aria-label={`Done: ${item.title}`}
        checked={done}
        className="size-5 cursor-pointer accent-accent"
        onChange={() =>
          void (done
            ? update(db, 'items', item.id, { status: 'open', completed_at: null })
            : completeTask(db, item.id))
        }
      />
    </label>
  );
}

function TopRow({
  t,
  date,
  compact,
  overdue,
}: {
  t: TopTask;
  date: string;
  compact: boolean;
  overdue: boolean;
}) {
  const db = useDb();
  const blocked = !!t.item.start_at;
  return (
    <GroupedListItem className="flex items-start gap-2">
      <Done item={t.item} />
      <div className="min-w-0 flex-1">
        <p
          className={cx(
            'text-body break-words',
            t.item.status === 'done' ? 'text-fg-muted line-through' : 'font-medium',
          )}
        >
          {t.item.title}
        </p>
        {overdue && <p className="text-footnote text-danger">Overdue</p>}
        {t.why && <p className="text-footnote text-fg-muted">{t.why}</p>}
        {t.item.status === 'open' &&
          (blocked ? (
            <p className="mt-0.5 text-footnote text-fg-muted">
              On the calendar at {hhmmOf(t.item.start_at ?? '')}
            </p>
          ) : t.slot ? (
            <Button
              variant="plain"
              size="sm"
              className="-ml-3"
              onClick={() =>
                void update(
                  db,
                  'items',
                  t.item.id,
                  slotTimes(date, t.slot ?? { start: '', end: '' }),
                )
              }
            >
              Block {t.slot.start}–{t.slot.end}
            </Button>
          ) : (
            <p className="mt-0.5 text-footnote text-fg-muted">No free slot today</p>
          ))}
      </div>
      {!compact && t.item.status === 'open' && t.item.top3_date === date && (
        <IconButton
          icon="close"
          label={`Remove from Top 3: ${t.item.title}`}
          className="-my-2 -mr-2"
          onClick={() => void removeFromTop3(db, t.item.id)}
        />
      )}
    </GroupedListItem>
  );
}

const SHOWN = 5;

/** Tasks (Task 20.5): Top 3, due today, then overdue, with a done count and "N more". */
export function TodayTasks({ view, compact = false }: { view: TodayView; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const entries = view.tasks;
  const done = entries.filter((e) => e.item.status === 'done').length;
  const shown = all ? entries : entries.slice(0, SHOWN);
  const more = entries.length - shown.length;
  return (
    <Section
      title="Tasks"
      className={compact ? 'mb-6' : undefined}
      action={
        entries.length > 0 ? (
          <span className="text-footnote text-fg-muted">{done} done</span>
        ) : undefined
      }
    >
      {entries.length === 0 ? (
        <GroupedList>
          <GroupedListItem>
            <p className="text-body text-fg-muted">Nothing pressing today.</p>
          </GroupedListItem>
        </GroupedList>
      ) : (
        <>
          <GroupedList label="Tasks">
            {shown.map((e) =>
              e.top ? (
                <TopRow
                  key={e.item.id}
                  t={e.top}
                  overdue={e.overdue}
                  date={view.date}
                  compact={compact}
                />
              ) : (
                <GroupedListItem key={e.item.id} className="flex items-center gap-2 py-2">
                  <Done item={e.item} />
                  <Link
                    to={`/library/item/${e.item.id}`}
                    className={cx(
                      'min-w-0 flex-1 py-1 text-body break-words hover:text-accent',
                      e.item.status === 'done' && 'text-fg-muted line-through',
                    )}
                  >
                    {e.item.title}
                    {e.overdue && e.item.status === 'open' && (
                      <span className="block text-footnote text-danger">Overdue</span>
                    )}
                  </Link>
                </GroupedListItem>
              ),
            )}
          </GroupedList>
          {(more > 0 || all) && (
            <Button
              variant="plain"
              size="sm"
              className="mt-1"
              aria-expanded={all}
              onClick={() => setAll((v) => !v)}
            >
              {all ? 'Show fewer' : `${more} more`}
            </Button>
          )}
        </>
      )}
    </Section>
  );
}

/**
 * Suggestions (Task 20.5): at most two cards, with "All N ›" to the full list. With no cards, a
 * quiet row still leads to Done by Airhead, so its Undo stays reachable on the phone (Stage 2
 * final review, I4).
 */
export function TodaySuggestions() {
  const list = useSuggestions();
  const [status, setStatus] = useState<{ text: string; undo?: () => Promise<void> }>({ text: '' });
  if (!list) return null;
  return (
    <Section
      title="Suggestions"
      action={
        list.length > 0 ? (
          <Link
            to="/suggestions"
            className="-mr-2 inline-flex min-h-11 items-center px-2 text-footnote font-medium text-accent"
          >
            All {list.length} ›
          </Link>
        ) : undefined
      }
    >
      {list.length > 0 ? (
        <GroupedList label="Suggestions">
          {list.slice(0, 2).map((s) => (
            <SuggestionCard key={s.key} s={s} onDone={(text, undo) => setStatus({ text, undo })} />
          ))}
        </GroupedList>
      ) : (
        <GroupedList>
          <ListRow title="Nothing needs you · Done by Airhead" to="/suggestions/done" />
        </GroupedList>
      )}
      <p className="mt-2 px-4 text-footnote text-fg-muted" role="status" aria-live="polite">
        {status.text}
        {status.undo && (
          <Button
            size="sm"
            variant="plain"
            className="ml-2"
            onClick={() => {
              const undo = status.undo;
              setStatus({ text: 'Back in the list.' });
              void undo?.();
            }}
          >
            Undo
          </Button>
        )}
      </p>
    </Section>
  );
}
