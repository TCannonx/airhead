import LinkedCalendars from '../LinkedCalendars';
import { PanelSection, SubPage } from '../PanelSection';
import PrepRules from '../PrepRules';
import SharingSettings from '../SharingSettings';

/** Settings › Calendars: linked calendars, sharing links and prep reminders. */
export default function CalendarsPage() {
  return (
    <SubPage title="Calendars">
      <PanelSection title="Linked calendars">
        <LinkedCalendars />
      </PanelSection>
      <PanelSection title="Sharing">
        <SharingSettings />
      </PanelSection>
      <PanelSection title="Prep reminders">
        <PrepRules />
      </PanelSection>
    </SubPage>
  );
}
