import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useLabState, type LabKey } from '../lib/labs';

/** Shows its page when the Lab is on. Otherwise sends deep links and bookmarks to the Labs page. */
export function LabRoute({ lab, children }: { lab: LabKey; children: ReactNode }) {
  const on = useLabState(lab);
  if (on === undefined) return null; // still loading: don't bounce a Lab that is on
  return on ? <>{children}</> : <Navigate to="/settings/labs" replace />;
}
