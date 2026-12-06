import { TodayEvents, TodayTasks } from './TodayParts';
import { useToday } from './useToday';

/** The desktop right panel: today's events and tasks at a glance (Task 5.7). */
export default function TodayGlance() {
  const view = useToday();
  if (!view) return null;
  return (
    <div aria-label="Today at a glance">
      <TodayTasks view={view} compact />
      <TodayEvents view={view} compact />
    </div>
  );
}
