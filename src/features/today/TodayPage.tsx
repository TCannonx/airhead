import { Link } from 'react-router';
import { useLayout } from '../../app/layout';
import { Page } from '../../app/Page';
import { buttonClasses } from '../../ui/buttonClasses';
import { GroupedList, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';
import LeaveCounter from '../leave/LeaveCounter';
import LeaveProposals from '../leave/LeaveProposals';
import LocationPicker from '../work/LocationPicker';
import ScoutCards from './ScoutCards';
import QuestionsCard from './QuestionsCard';
import Suggestions from './Suggestions';
import { CarryOverCards } from './Top3Controls';
import { AlsoToday, BriefLines, PlanLines, Top3, TodayEvents } from './TodayParts';
import { useToday } from './useToday';

/** Today (Task 5.7): brief, events, Top 3 with slots, Also today, suggestion cards. */
export default function TodayPage() {
  const view = useToday();
  const layout = useLayout();
  return (
    <Page
      title="Today"
      actions={
        // Until the Events section links to it (Task 20.5), the phone opens Calendar here.
        layout === 'phone' ? (
          <Link to="/calendar" className={buttonClasses('plain', 'md')}>
            Calendar
          </Link>
        ) : undefined
      }
    >
      <LocationPicker />
      {view && (
        <>
          <BriefLines view={view} />
          <PlanLines view={view} />
          <TodayEvents view={view} />
          <Top3 view={view} />
          <AlsoToday view={view} />
        </>
      )}
      <QuestionsCard />
      <CarryOverCards />
      <LeaveProposals />
      <Suggestions />
      <ScoutCards />
      <LeaveCounter />
      <Section>
        <GroupedList>
          <ListRow icon="check" iconTint="bg-success" title="Evening review" to="/review" />
        </GroupedList>
      </Section>
    </Page>
  );
}
