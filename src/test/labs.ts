import type { LabKey } from '../lib/labs';

/** Every Lab on: for tests that visit a gated page. */
export const ALL_LABS_ON: Record<LabKey, boolean> = {
  insights: true,
  scout: true,
  pages: true,
  checkup: true,
  plan_costs: true,
  weekly_review: true,
};
