import type { SupabaseClient } from '@supabase/supabase-js';
import type { StatusService, SystemStatus } from './systemStatus';

/** Calls public.system_status() (security invoker: only the caller's own rows). */
export function supabaseStatus(supabase: SupabaseClient): StatusService {
  return {
    async fetch() {
      const { data, error } = await supabase.rpc('system_status');
      if (error) throw new Error(error.message);
      const d = (data ?? {}) as Partial<SystemStatus>;
      return {
        jobs: d.jobs ?? [],
        last_run_at: d.last_run_at ?? null,
        last_sorted_at: d.last_sorted_at ?? null,
        ai_spend_month_eur: Number(d.ai_spend_month_eur ?? 0),
      };
    },
  };
}
