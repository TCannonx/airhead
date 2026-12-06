import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { euro } from '../../lib/ai/usage';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { updateSettingsData } from '../../lib/db/settings';
import { Button } from '../../ui/Button';
import { FIELD_INLINE } from '../../ui/fieldParts';
import { useMonthUsage } from './useSettingsSummary';

/** Settings › Airhead and AI › Monthly AI budget: this month's spend against the limit, and the limit. */
export default function AiBudget() {
  const { user } = useAuth();
  const db = useDb();
  const month = useMonthUsage();
  const [draft, setDraft] = useState<string | null>(null);
  const settings = useLiveQuery(() => db.settings.get(user?.id ?? ''), [db, user?.id]);
  const cap = settings?.data.ai_monthly_cap_eur;
  const limit = typeof cap === 'number' && cap > 0 ? cap : null;
  const value = draft ?? (limit !== null ? String(limit) : '');
  const spend = month.status === 'ready' ? month.spend : null;

  return (
    <div className="space-y-4">
      {month.status === 'none' && (
        <p className="text-footnote text-fg-muted">
          AI usage shows here once Airhead is connected to its server.
        </p>
      )}
      {month.status === 'error' && (
        <p className="text-footnote text-fg-muted">
          AI usage couldn’t be loaded. Check your connection and try again.
        </p>
      )}
      {spend !== null && (
        <div>
          <p className="text-footnote text-fg-muted">This month so far</p>
          <p className="text-2xl font-semibold tabular-nums">
            {euro(spend)}
            {limit !== null && (
              <span className="text-body font-normal text-fg-muted"> of {euro(limit)}</span>
            )}
          </p>
          {limit !== null && (
            <div
              role="progressbar"
              aria-label="AI spend this month"
              aria-valuemin={0}
              aria-valuemax={limit}
              aria-valuenow={Math.min(spend, limit)}
              className="mt-2 h-2 overflow-hidden rounded-full bg-fill"
            >
              <div
                className={`h-full ${spend >= limit ? 'bg-danger' : 'bg-accent'}`}
                style={{ width: `${Math.min(100, (spend / limit) * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(value);
          void updateSettingsData(db, user?.id ?? '', {
            ai_monthly_cap_eur: Number.isFinite(n) && n > 0 ? n : null,
          });
          setDraft(null);
        }}
      >
        <label className="flex flex-col gap-1 text-caption text-fg-muted">
          Monthly limit (€)
          <input
            inputMode="decimal"
            className={`${FIELD_INLINE} w-24 text-right tabular-nums`}
            value={value}
            placeholder="none"
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <Button size="sm" type="submit">
          Save limit
        </Button>
        <p className="w-full text-caption text-fg-muted">
          At the limit, background sorting pauses (captures still save); on-demand AI says so. Empty
          or 0 = no limit.
        </p>
      </form>
    </div>
  );
}
