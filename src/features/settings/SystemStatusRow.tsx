import { useEffect, useState } from 'react';
import { useAuth } from '../../lib/auth/context';
import {
  classifyStatus,
  fetchSystemStatus,
  jobLabel,
  type StatusLevel,
  type SystemStatus,
} from '../../lib/status/systemStatus';
import { useOnline } from '../../lib/useOnline';
import { GroupedList } from '../../ui/GroupedList';
import { ListRow } from '../../ui/ListRow';

const DOT: Record<StatusLevel, string> = {
  ok: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-danger',
};

function ago(iso: string, now: number): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** The device's own date (job rows use the person's local date, not UTC). */
function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whether background jobs (brief, sorting, AI) are working; nothing when offline or signed out. */
export default function SystemStatusRow() {
  const { services } = useAuth();
  const online = useOnline();
  const [loaded, setLoaded] = useState<{ status: SystemStatus | null; at: number } | null>(null);

  useEffect(() => {
    let live = true;
    if (!online) return;
    void fetchSystemStatus(services.systemStatus).then((s) => {
      if (live) setLoaded({ status: s, at: Date.now() });
    });
    return () => {
      live = false;
    };
  }, [services, online]);

  if (!online || !loaded?.status) return null;
  const { status, at: now } = loaded;
  const { level, failing, note } = classifyStatus(status, localDate(now), new Date(now));
  const sorted = status.last_sorted_at ? `Last sorted ${ago(status.last_sorted_at, now)}` : null;

  const title =
    level === 'ok'
      ? 'All systems working'
      : level === 'error'
        ? 'Needs attention'
        : failing.length
          ? 'Retrying'
          : status.last_run_at
            ? 'Background jobs stopped'
            : 'Not started yet';
  const names = failing.map((f) => jobLabel(f.job)).join(', ');
  const jobsLine = failing.length
    ? `${names}${level === 'warning' ? ': retrying' : ': stopped after repeated failures'}`
    : null;
  const subtitle = [jobsLine, note, sorted].filter(Boolean).join('. ') || null;

  return (
    <GroupedList label="System status">
      <ListRow
        title={
          <span className="flex items-center gap-2 font-medium">
            <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-full ${DOT[level]}`} />
            {title}
          </span>
        }
        subtitle={subtitle}
      />
    </GroupedList>
  );
}
