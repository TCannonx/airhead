import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useAuth } from '../../../lib/auth/context';
import { useDb } from '../../../lib/db/context';
import { Button } from '../../../ui/Button';
import { Chip } from '../../../ui/Chip';
import { GroupedList, GroupedListItem, Section } from '../../../ui/GroupedList';
import { ListRow } from '../../../ui/ListRow';
import AppLockSettings from '../../applock/AppLockSettings';
import { PanelSection, SubPage } from '../PanelSection';

/** Settings › Account: who is signed in, Face ID / app lock, and this account's devices. */
export default function AccountPage() {
  const { user, services, deviceId } = useAuth();
  const db = useDb();
  const devices = useLiveQuery(
    () => db.devices.filter((d) => !d.deleted_at).sortBy('created_at'),
    [db],
  );
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const local = services.auth.mode === 'local';

  return (
    <SubPage title="Account">
      <Section
        title="Account"
        footer={
          signOutError ? (
            <p role="alert" className="text-danger">
              {signOutError}
            </p>
          ) : undefined
        }
      >
        <GroupedList>
          {local ? (
            <GroupedListItem>
              <p className="text-footnote text-fg-muted">
                Local mode: no server is configured, so nothing leaves this device.
              </p>
            </GroupedListItem>
          ) : (
            <ListRow
              title={<span className="font-medium">{user?.email}</span>}
              subtitle="Signed in as"
              trailing={
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() =>
                    services.auth
                      .signOut()
                      .catch((e: unknown) =>
                        setSignOutError(e instanceof Error ? e.message : String(e)),
                      )
                  }
                >
                  Sign out
                </Button>
              }
            />
          )}
        </GroupedList>
      </Section>

      <PanelSection title="Security">
        <AppLockSettings />
      </PanelSection>

      <Section title="Devices">
        {!devices && <p className="px-4 text-footnote text-fg-muted">Loading…</p>}
        {devices && (
          <GroupedList label="Devices">
            {devices.map((d) => (
              <ListRow
                key={d.id}
                title={<span className="font-medium">{d.name}</span>}
                trailing={d.id === deviceId ? <Chip tone="accent">This device</Chip> : undefined}
              />
            ))}
          </GroupedList>
        )}
      </Section>
    </SubPage>
  );
}
