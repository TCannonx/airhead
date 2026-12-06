import type { ReactNode } from 'react';
import { Page } from '../../app/Page';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { LAB_INFO, LAB_KEYS, setLab, useLab, type LabKey } from '../../lib/labs';
import { GroupedList, GroupedListItem, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';
import { Toggle } from '../../ui/Toggle';
import CheckupPanel from './CheckupPanel';
import ScoutSettingsPanel from './ScoutSettings';

/** Insights has no tab any more: it opens from here once its Lab is on. */
function OpenInsights() {
  const on = useLab('insights');
  return on ? <ListRow icon="insights" title="Open Insights" to="/insights" /> : null;
}

/** What a Lab adds once it is on: its settings panel, or a link to where it lives. */
function LabExtra({ lab }: { lab: LabKey }) {
  const on = useLab(lab);
  if (!on) return null;
  const panel = (title: string, body: ReactNode) => (
    <GroupedListItem>
      <h3 className="mb-2 text-footnote font-medium">{title}</h3>
      {body}
    </GroupedListItem>
  );
  if (lab === 'scout') return panel('Scout', <ScoutSettingsPanel />);
  if (lab === 'checkup') return panel('Check-up', <CheckupPanel />);
  // The weekly review and Planner costs show on Insights, which opens with either Lab on its own.
  if (lab === 'weekly_review') {
    return (
      <>
        <ListRow icon="insights" title="Open the weekly review" to="/insights" />
        <ListRow icon="list" title="Open the evening review" to="/review" />
      </>
    );
  }
  if (lab === 'plan_costs') {
    return <ListRow icon="insights" title="Open Planner costs" to="/insights" />;
  }
  return null;
}

function LabRow({ lab }: { lab: LabKey }) {
  const db = useDb();
  const userId = useAuth().user?.id ?? '';
  const on = useLab(lab);
  const { label, about } = LAB_INFO[lab];
  return (
    <>
      <ListRow
        title={
          <Toggle
            label={label}
            hint={about}
            checked={on}
            disabled={!userId}
            onChange={(v) => userId && void setLab(db, userId, lab, v)}
          />
        }
      />
      <LabExtra lab={lab} />
    </>
  );
}

/** Settings, Labs (Task 20.1, 20.7): secondary features, off until you switch them on. */
export default function LabsPage() {
  return (
    <Page title="Labs" back={{ to: '/settings', label: 'Settings' }}>
      <Section
        label="Labs"
        footer={
          <p>
            Turning a Lab off hides it. Nothing is deleted. Turn it back on and everything that is
            already there comes back, and its background jobs start again.
          </p>
        }
      >
        <GroupedList label="Lab list">
          <OpenInsights />
          {LAB_KEYS.map((k) => (
            <LabRow key={k} lab={k} />
          ))}
        </GroupedList>
      </Section>
    </Page>
  );
}
