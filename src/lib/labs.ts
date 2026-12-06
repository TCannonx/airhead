import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from './auth/context';
import { useDb } from './db/context';
import type { AirheadDb } from './db/db';
import { updateSettingsData } from './db/settings';

/** Labs (Task 20.1): secondary features, off by default. Off hides the UI and pauses its AI jobs. */
export const LAB_KEYS = [
  'insights',
  'scout',
  'pages',
  'checkup',
  'plan_costs',
  'weekly_review',
] as const;
export type LabKey = (typeof LAB_KEYS)[number];

export const LAB_INFO: Record<LabKey, { label: string; about: string }> = {
  insights: {
    label: 'Insights and AI costs',
    about: 'The Insights page: patterns, success measures and what the AI costs.',
  },
  scout: {
    label: 'Scout ideas',
    about: 'Each week Airhead searches the web for ideas that fit you and offers them as cards.',
  },
  pages: {
    label: 'Pages and Topics',
    about:
      'The Pages index under Library, and pages for projects, places and repeating events. People and topics stay on.',
  },
  checkup: {
    label: 'Memory check-up',
    about: 'Asks you to confirm or fix what Airhead remembers about you.',
  },
  plan_costs: {
    label: 'Planner costs',
    about: 'What the day planner spends, shown on Insights.',
  },
  weekly_review: {
    label: 'Weekly review',
    about:
      'The Sunday review on Insights, its evening page and the notification that goes with it.',
  },
};

/** The Labs that open Insights: each adds blocks to it (Stage 2 final review, I2). */
export const INSIGHTS_LABS = ['insights', 'weekly_review', 'plan_costs'] as const;

/** Whether a gated page opens with these Labs: any one of its Labs being on is enough. */
export function labRouteOpen(lab: LabKey | readonly LabKey[], labs: Record<LabKey, boolean>) {
  const keys: readonly LabKey[] = typeof lab === 'string' ? [lab] : lab;
  return keys.some((k) => labs[k]);
}

/**
 * Spec §13: person and topic pages stay core. The pages Lab hides only the Pages index and project,
 * place and series pages (Stage 2 final review, I3).
 */
export function pageNeedsLab(kind: string): boolean {
  return kind !== 'person' && kind !== 'topic';
}

/** Only a real `true` turns a Lab on; anything missing or invalid is off. */
export function readLabs(data: Record<string, unknown> | undefined): Record<LabKey, boolean> {
  const raw = data?.labs;
  const labs = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(LAB_KEYS.map((k) => [k, labs[k] === true])) as Record<LabKey, boolean>;
}

/** Every Lab's state, or undefined while the settings row loads. */
export function useLabsState(): Record<LabKey, boolean> | undefined {
  const db = useDb();
  const userId = useAuth().user?.id ?? '';
  // Wrapped, because a missing row is undefined and would look like "still loading". The result
  // carries its user id because useLiveQuery keeps the previous result while the deps change.
  const res = useLiveQuery(
    async () => ({ id: userId, row: await db.settings.get(userId) }),
    [db, userId],
  );
  // No user yet (auth still loading) also counts as loading, so a gated route doesn't bounce.
  return res && userId && res.id === userId ? readLabs(res.row?.data) : undefined;
}

/** Whether a Lab is on, or undefined while the settings row loads. */
export function useLabState(key: LabKey): boolean | undefined {
  return useLabsState()?.[key];
}

/** Whether a Lab is on. False while the settings row loads. */
export function useLab(key: LabKey): boolean {
  return useLabState(key) === true;
}

/** Turns a Lab on or off. Other labs and other settings keys are kept. */
export async function setLab(
  db: AirheadDb,
  userId: string,
  key: LabKey,
  on: boolean,
): Promise<void> {
  // updateSettingsData merges shallowly, so write the whole labs object back.
  const current = await db.settings.get(userId);
  const raw = current?.data?.labs;
  const labs = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  await updateSettingsData(db, userId, { labs: { ...labs, [key]: on } });
}
