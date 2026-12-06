import { Page } from '../../app/Page';
import { EmptyState } from '../../ui/EmptyState';
import { GroupedList, Section } from '../../ui/GroupedList';
import { DoneLog } from '../inbox/AiActions';
import { useDoneThisWeek } from './useSuggestions';

/** What Airhead changed by itself this week (Monday start), each with Undo (Task 20.4). */
export default function DoneByAirheadPage() {
  const done = useDoneThisWeek();
  return (
    <Page title="Done by Airhead" back={{ to: '/suggestions', label: 'Suggestions' }}>
      <Section footer="Each change can be undone. If you changed it since, Airhead leaves it as it is.">
        {done && done.length > 0 && <DoneLog actions={done} label="Done by Airhead" />}
        {done && done.length === 0 && (
          <GroupedList>
            <li>
              <EmptyState
                icon="check"
                title="Nothing this week"
                message="Changes Airhead makes by itself show up here, each with Undo."
                className="py-6"
              />
            </li>
          </GroupedList>
        )}
      </Section>
    </Page>
  );
}
