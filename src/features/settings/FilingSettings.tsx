import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useAuth } from '../../lib/auth/context';
import { MAX_DAILY_CAP, readFiling, readQuestions } from '../../lib/brain/brainSettings';
import { useDb } from '../../lib/db/context';
import { updateSettingsData } from '../../lib/db/settings';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { TextField } from '../../ui/TextField';
import { Toggle } from '../../ui/Toggle';
import { PanelSection } from './PanelSection';

/**
 * Filing and "Structure and questions" (Task 21.6), in Airhead and AI.
 * Each setting writes its whole object, because settings data merges shallowly.
 */
export default function FilingSettings() {
  const db = useDb();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const row = useLiveQuery(
    async () => ({ data: (await db.settings.get(userId))?.data ?? {} }),
    [db, userId],
  );
  // Older notes the server has not filed yet (Task 21.8): the backfill's own rule.
  const older = useLiveQuery(
    () =>
      db.items
        .filter(
          (i) =>
            i.meta_status == null &&
            !i.deleted_at &&
            i.type !== 'list_entry' &&
            (i.status === 'open' || i.status === 'done'),
        )
        .count(),
    [db],
  );
  const [capText, setCapText] = useState<string | null>(null);
  if (!row) return null;
  const filing = readFiling(row.data);
  const questions = readQuestions(row.data);
  const saveFiling = (patch: Partial<typeof filing>) =>
    void updateSettingsData(db, userId, { filing: { ...filing, ...patch } });
  const saveQuestions = (patch: Partial<typeof questions>) =>
    void updateSettingsData(db, userId, { questions: { ...questions, ...patch } });

  const commitCap = () => {
    if (capText === null) return;
    const n = Number.parseInt(capText, 10);
    if (Number.isFinite(n)) saveQuestions({ daily_cap: Math.min(MAX_DAILY_CAP, Math.max(0, n)) });
    setCapText(null);
  };

  return (
    <>
      <PanelSection title="Filing">
        <div className="space-y-4">
          <Toggle
            label="File captures into folders"
            hint="Airhead picks a folder for each capture when it sorts."
            checked={filing.enabled}
            onChange={(enabled) => saveFiling({ enabled })}
          />
          <div className="space-y-1.5">
            <p className="text-body">New folders</p>
            <SegmentedControl
              label="New folders"
              value={filing.new_folders}
              onChange={(new_folders) => saveFiling({ new_folders })}
              options={[
                { value: 'ask', label: 'Ask me first' },
                { value: 'auto', label: 'Automatic' },
              ]}
            />
          </div>
          {!!older && (
            <p className="text-footnote text-fg-muted">Filing older notes: {older} left</p>
          )}
        </div>
      </PanelSection>
      <PanelSection title="Structure and questions">
        <div className="space-y-4">
          <Toggle
            label="Ask for missing details"
            hint="For example who a conversation was with, or what it was about."
            checked={questions.enabled}
            onChange={(enabled) => saveQuestions({ enabled })}
          />
          <TextField
            label="At most N questions a day"
            type="number"
            min={0}
            max={MAX_DAILY_CAP}
            inputMode="numeric"
            value={capText ?? String(questions.daily_cap)}
            onChange={(e) => setCapText(e.target.value)}
            onBlur={commitCap}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitCap();
            }}
          />
          <p className="text-footnote text-fg-muted">
            Questions only appear under Today › Suggestions.
          </p>
        </div>
      </PanelSection>
    </>
  );
}
