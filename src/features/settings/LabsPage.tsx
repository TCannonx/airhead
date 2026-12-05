import { Page } from '../../app/Page';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { LAB_INFO, LAB_KEYS, setLab, useLab, type LabKey } from '../../lib/labs';
import { GroupedList, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';
import { Toggle } from '../../ui/Toggle';

/** Insights has no tab any more: it opens from here once its Lab is on. */
function OpenInsights() {
  const on = useLab('insights');
  return on ? <ListRow icon="insights" title="Open Insights" to="/insights" /> : null;
}

function LabRow({ lab }: { lab: LabKey }) {
  const db = useDb();
  const userId = useAuth().user?.id ?? '';
  const on = useLab(lab);
  const { label, about } = LAB_INFO[lab];
  return (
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
  );
}

/** Settings, Labs (Task 20.1): secondary features, off until you switch them on. */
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
