import { TZDate } from '@date-fns/tz';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { summariseUsage } from '../../lib/ai/usage';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { DEFAULT_TIME_ZONE } from '../../lib/rules';
import { useSync } from '../../lib/sync/context';
import type { SettingsSummaryInput } from './settingsIndex';

/** This month's AI spend: 'none' without a server, 'error' when the log can't be read. */
export type MonthUsage =
  { status: 'none' | 'loading' | 'error' } | { status: 'ready'; spend: number; calls: number };

export function useMonthUsage(): MonthUsage {
  const { services, user } = useAuth();
  const db = useDb();
  const usage = services.usage;
  const settings = useLiveQuery(() => db.settings.get(user?.id ?? ''), [db, user?.id]);
  const timeZone = (settings?.data.time_zone as string | undefined) ?? DEFAULT_TIME_ZONE;
  const [state, setState] = useState<MonthUsage>({ status: usage ? 'loading' : 'none' });

  useEffect(() => {
    if (!usage) return;
    let alive = true;
    const local = new TZDate(new Date(), timeZone);
    const since = new TZDate(local.getFullYear(), local.getMonth(), 1, timeZone).toISOString();
    usage.monthRows(since).then(
      (rows) => {
        if (!alive) return;
        const s = summariseUsage(rows, new Date(), timeZone);
        setState({ status: 'ready', spend: s.monthToDate, calls: s.calls });
      },
      () => alive && setState({ status: 'error' }),
    );
    return () => {
      alive = false;
    };
  }, [usage, timeZone]);

  return usage ? state : { status: 'none' };
}

/** Everything the overview needs to show each row's current value, from real data. */
export function useSettingsSummary(): SettingsSummaryInput {
  const { services, user } = useAuth();
  const db = useDb();
  const sync = useSync();
  const month = useMonthUsage();
  const settings = useLiveQuery(() => db.settings.get(user?.id ?? ''), [db, user?.id]);
  const calendars = useLiveQuery(
    async () =>
      (await db.feeds.where('kind').equals('linked_in').toArray()).filter((f) => !f.deleted_at)
        .length,
    [db],
  );
  const notificationsOn = useLiveQuery(
    async () => (await db.devices.toArray()).some((d) => !d.deleted_at && d.receives_notifications),
    [db],
  );
  const tokenService = services.captureTokens;
  const [tokens, setTokens] = useState<number | null>(null);
  useEffect(() => {
    if (!tokenService) return;
    let alive = true;
    tokenService.list().then(
      (rows) => alive && setTokens(rows.filter((r) => !r.revoked_at).length),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [tokenService]);

  return {
    settings,
    email: services.auth.mode === 'local' ? null : (user?.email ?? null),
    calendars: calendars ?? 0,
    sync: sync.status ?? null,
    notificationsOn: notificationsOn ?? false,
    monthSpend: month.status === 'ready' ? month.spend : null,
    tokens: tokenService ? tokens : null,
    now: new Date(),
  };
}
