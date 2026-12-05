import { createClient } from '@supabase/supabase-js';
import { configuredSupabaseUrl } from './supabaseUrl';
import { timedFetch } from './timedFetch';
import { webAuthnAppLock } from './applock/webauthn';
import { localServices } from './auth/localAuth';
import { supabaseAuth } from './auth/supabaseAuth';
import { supabaseStatus } from './status/supabaseStatus';
import { supabaseUsage } from './ai/supabaseUsage';
import { supabaseCalendars } from './calendar/supabaseCalendars';
import { supabaseImports } from './import/supabaseImports';
import { supabasePush } from './push/supabasePush';
import { supabaseBriefs } from './today/supabaseBriefs';
import { supabaseTokens } from './capture/supabaseTokens';
import { supabaseWorkshop } from './workshop/supabaseWorkshop';
import { supabaseAsk } from './ask/supabaseAsk';
import { supabaseReviews } from './review/supabaseReviews';
import { supabaseLeave } from './leave/supabaseLeave';
import { supabaseScout } from './scout/supabaseScout';
import { supabaseNudges } from './plan/supabaseNudges';
import { supabaseNotes } from './notes/supabaseNotes';
import { supabaseMemory } from './memory/supabaseMemory';
import { supabaseSorting } from './sort/supabaseSorting';
import { supabaseRemote } from './sync/supabaseRemote';
import type { Services } from './auth/types';

/** Real services when the Supabase env vars are set, otherwise local-only mode. */
export function createServices(): Services {
  const url = configuredSupabaseUrl();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  if (!url || !key) return localServices();

  const supabase = createClient(url, key, {
    // A stalled request must fail (and be retried), never hang sync or sorting.
    global: { fetch: timedFetch() },
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return {
    auth: supabaseAuth(supabase, { url, key }),
    appLock: webAuthnAppLock,
    remote: supabaseRemote(supabase),
    sorting: supabaseSorting(supabase),
    usage: supabaseUsage(supabase),
    systemStatus: supabaseStatus(supabase),
    memory: supabaseMemory(supabase),
    calendars: supabaseCalendars(supabase),
    imports: supabaseImports(supabase),
    push: supabasePush(supabase),
    briefs: supabaseBriefs(supabase),
    notes: supabaseNotes(supabase),
    captureTokens: supabaseTokens(supabase),
    workshop: supabaseWorkshop(supabase),
    ask: supabaseAsk(supabase),
    reviews: supabaseReviews(supabase),
    leave: supabaseLeave(supabase),
    scout: supabaseScout(supabase),
    nudges: supabaseNudges(supabase),
  };
}
