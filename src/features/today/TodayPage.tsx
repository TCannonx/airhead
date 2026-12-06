import { useLab } from '../../lib/labs';
import { Page } from '../../app/Page';
import ScoutCards from './ScoutCards';
import { TodayEvents, TodaySuggestions, TodayTasks } from './TodayParts';
import { useToday } from './useToday';

/** Today (Tasks 5.7, 20.5): Events, Tasks and Suggestions; Scout ideas below when that Lab is on. */
export default function TodayPage() {
  const view = useToday();
  const scout = useLab('scout');
  return (
    <Page title="Today">
      {view && (
        <>
          <TodayEvents view={view} />
          <TodayTasks view={view} />
        </>
      )}
      <TodaySuggestions />
      {scout && <ScoutCards title="Scout ideas" />}
    </Page>
  );
}
