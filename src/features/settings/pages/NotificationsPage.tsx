import NotificationSettings from '../NotificationSettings';
import { PanelSection, SubPage } from '../PanelSection';
import TodaySettings from '../TodaySettings';

/** Settings › Notifications: push, what gets sent, and the Today brief and planner times. */
export default function NotificationsPage() {
  return (
    <SubPage title="Notifications">
      <PanelSection title="Notifications">
        <NotificationSettings />
      </PanelSection>
      <PanelSection title="Today">
        <TodaySettings />
      </PanelSection>
    </SubPage>
  );
}
