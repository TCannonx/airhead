import { useSync } from '../../../lib/sync/context';
import { readSyncLog } from '../../../lib/sync/syncLog';
import { loadLatestVersion } from '../../../lib/pwa/loadLatest';
import { Button } from '../../../ui/Button';
import { Card } from '../../../ui/Card';
import { GroupedList, GroupedListItem, Section } from '../../../ui/GroupedList';
import { ListRow } from '../../../ui/ListRow';
import { lastSyncedText } from '../../sync/labels';
import ExportSettings from '../ExportSettings';
import { PanelSection, SubPage } from '../PanelSection';

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit' });

/** Settings › Export, backup, sync: sync status, your data, the app version and the design kit. */
export default function DataPage() {
  const sync = useSync();
  return (
    <SubPage title="Export, backup, sync">
      <Section title="Sync">
        {sync.status ? (
          <GroupedList>
            <GroupedListItem>
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-footnote text-fg-muted">Last successful sync</p>
                  <p className="font-medium">{lastSyncedText(sync.status.lastSyncedAt)}</p>
                  {sync.status.message && (
                    <p className="text-footnote text-fg-muted">{sync.status.message}</p>
                  )}
                  {sync.status.state === 'syncing' && sync.status.since && (
                    <p className="text-caption text-fg-muted">
                      Syncing since {timeOf(sync.status.since)}
                      {sync.status.stage ? `: ${sync.status.stage}` : ''}
                    </p>
                  )}
                  {sync.status.state === 'error' && sync.status.detail && (
                    <p className="text-caption break-words text-fg-muted">{sync.status.detail}</p>
                  )}
                </div>
                {/* Never disabled: it restarts a run that is taking too long. */}
                <Button size="sm" onClick={() => void sync.syncNow({ force: true })}>
                  Sync now
                </Button>
              </div>
            </GroupedListItem>
            <GroupedListItem>
              <details>
                <summary className="cursor-pointer text-footnote text-fg-muted">Sync log</summary>
                <ol className="mt-2 space-y-0.5 font-mono text-caption break-words text-fg-muted">
                  {readSyncLog(15)
                    .reverse()
                    .map((x, i) => (
                      <li key={`${x.t}-${i}`}>
                        {timeOf(x.t)} {x.e}
                        {x.d ? ` · ${x.d}` : ''}
                      </li>
                    ))}
                </ol>
              </details>
            </GroupedListItem>
            <ListRow
              title={<span className="text-footnote text-fg-muted">Version {__APP_BUILD__}</span>}
              trailing={
                <Button variant="plain" size="sm" onClick={() => void loadLatestVersion()}>
                  Load latest version
                </Button>
              }
            />
          </GroupedList>
        ) : (
          <Card>
            <p className="text-footnote text-fg-muted">
              Not syncing: no server is configured, so everything stays on this device.
            </p>
          </Card>
        )}
      </Section>

      <PanelSection title="Your data">
        <ExportSettings />
      </PanelSection>

      <Section title="About">
        <GroupedList>
          <ListRow
            icon="info"
            title="Design kit"
            subtitle="Every shared component, light and dark"
            to="/ui"
          />
        </GroupedList>
      </Section>
    </SubPage>
  );
}
