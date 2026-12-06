import { GroupedList, Section } from '../../../ui/GroupedList';
import { ListRow } from '../../../ui/ListRow';
import LocationPicker from '../../work/LocationPicker';
import { PanelSection, SubPage } from '../PanelSection';
import WorkSettings from '../WorkSettings';

/** Settings › Work and leave: the work settings, today's location and the leave page. */
export default function WorkLeavePage() {
  return (
    <SubPage title="Work and leave">
      <Section title="Leave">
        <GroupedList>
          <ListRow
            title="Leave and days off"
            subtitle="Your leave counter, bookings and bridge days"
            to="/work"
          />
        </GroupedList>
      </Section>

      <Section title="Today’s location">
        <LocationPicker />
      </Section>

      <PanelSection title="Work">
        <WorkSettings />
      </PanelSection>
    </SubPage>
  );
}
