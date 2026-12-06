/**
 * Second-brain settings (Task 21.1), read from `settings.data`:
 *   filing    = { enabled: boolean (default true), new_folders: 'ask' | 'auto' (default 'ask') }
 *   questions = { enabled: boolean (default true), daily_cap: integer 0–10 (default 3) }
 * Anything missing or invalid gives the default.
 *
 * This file has no imports on purpose: the same text is copied to
 * supabase/functions/_shared/brain/brainSettings.ts, and a Deno test checks
 * the two copies are identical.
 */

export interface FilingSettings {
  enabled: boolean;
  new_folders: 'ask' | 'auto';
}

export interface QuestionSettings {
  enabled: boolean;
  daily_cap: number;
}

export const DEFAULT_DAILY_CAP = 3;
export const MAX_DAILY_CAP = 10;

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function readFiling(data: Record<string, unknown> | undefined): FilingSettings {
  const filing = asObject(data?.filing);
  return {
    enabled: typeof filing?.enabled === 'boolean' ? filing.enabled : true,
    new_folders: filing?.new_folders === 'auto' ? 'auto' : 'ask',
  };
}

export function readQuestions(data: Record<string, unknown> | undefined): QuestionSettings {
  const questions = asObject(data?.questions);
  const cap = questions?.daily_cap;
  return {
    enabled: typeof questions?.enabled === 'boolean' ? questions.enabled : true,
    daily_cap:
      typeof cap === 'number' && Number.isFinite(cap)
        ? Math.min(MAX_DAILY_CAP, Math.max(0, Math.round(cap)))
        : DEFAULT_DAILY_CAP,
  };
}
