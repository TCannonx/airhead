import Anthropic from 'npm:@anthropic-ai/sdk@1.6.0';

/**
 * Client defaults: wait at most 40 s per attempt and let the SDK retry once.
 * callAI overrides both per call (see requestLimits in ai.ts): long calls get
 * 110 s and no SDK retry, and every call stops at a 130 s budget, so the
 * worst case stays inside the 150 s Edge Function wall clock.
 */
export const AI_TIMEOUT_MS = 40_000;
export const AI_MAX_RETRIES = 1;
/** Large-tier and long-output calls (max_tokens of 8,000 or more): one try of up to 110 s. */
export const AI_LONG_TIMEOUT_MS = 110_000;
/** Everything one callAI may spend, SDK retries and the invalid-output re-ask included. */
export const AI_CALL_BUDGET_MS = 130_000;

/**
 * The Anthropic client every function uses. ANTHROPIC_BASE_URL is set only in
 * CI's end-to-end job, where it points at tests/mock-ai (a stand-in that
 * answers with saved outputs and rejects requests the real API would reject),
 * so the whole app runs end to end without the paid API.
 */
export function anthropicClient(apiKey: string): Anthropic {
  const baseURL = Deno.env.get('ANTHROPIC_BASE_URL');
  return new Anthropic({
    apiKey,
    timeout: AI_TIMEOUT_MS,
    maxRetries: AI_MAX_RETRIES,
    ...(baseURL ? { baseURL } : {}),
  });
}
