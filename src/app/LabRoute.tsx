import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { labRouteOpen, useLabsState, type LabKey } from '../lib/labs';

/**
 * Shows its page when its Lab is on, or when any of several Labs is on (a page that carries
 * blocks from more than one Lab, such as Insights). Otherwise sends deep links and bookmarks to
 * the Labs page.
 */
export function LabRoute({
  lab,
  children,
}: {
  lab: LabKey | readonly LabKey[];
  children: ReactNode;
}) {
  const labs = useLabsState();
  if (labs === undefined) return null; // still loading: don't bounce a Lab that is on
  return labRouteOpen(lab, labs) ? <>{children}</> : <Navigate to="/settings/labs" replace />;
}
