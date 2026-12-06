import { useState } from 'react';
import { Page } from '../../app/Page';
import { EmptyState } from '../../ui/EmptyState';
import { GroupedList, Section } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';
import { TextField } from '../../ui/TextField';
import {
  GROUP_TITLES,
  SETTINGS_INDEX,
  searchSettings,
  type SettingsEntry,
  type SettingsSummaryInput,
} from './settingsIndex';
import SystemStatusRow from './SystemStatusRow';
import { useSettingsSummary } from './useSettingsSummary';

function Row({ entry, summary }: { entry: SettingsEntry; summary: SettingsSummaryInput }) {
  return <ListRow title={entry.title} trailing={entry.value(summary)} to={entry.path} />;
}

/** Settings overview (Task 20.7): search, the account card, system status, then three groups. */
export default function SettingsPage() {
  const summary = useSettingsSummary();
  const [query, setQuery] = useState('');
  const matches = searchSettings(query);
  const searching = query.trim() !== '';
  const account = SETTINGS_INDEX.find((e) => e.group === 'top');

  return (
    <Page title="Settings">
      <TextField
        type="search"
        label="Search settings"
        hideLabel
        placeholder="Search settings"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="mb-6"
      />

      {searching ? (
        <Section title="Results">
          {matches.length === 0 ? (
            <GroupedList>
              <li>
                <EmptyState
                  icon="search"
                  title="Nothing found"
                  message={`No settings match “${query.trim()}”.`}
                  className="py-6"
                />
              </li>
            </GroupedList>
          ) : (
            <GroupedList label="Matching settings">
              {matches.map((e) => (
                <Row key={e.path} entry={e} summary={summary} />
              ))}
            </GroupedList>
          )}
        </Section>
      ) : (
        <>
          {account && (
            <Section label="Account">
              <GroupedList>
                <Row entry={account} summary={summary} />
              </GroupedList>
            </Section>
          )}
          <SystemStatusRow />
          {(['brain', 'day', 'data'] as const).map((group) => (
            <Section key={group} title={GROUP_TITLES[group]}>
              <GroupedList>
                {SETTINGS_INDEX.filter((e) => e.group === group).map((e) => (
                  <Row key={e.path} entry={e} summary={summary} />
                ))}
              </GroupedList>
            </Section>
          ))}
        </>
      )}
    </Page>
  );
}
