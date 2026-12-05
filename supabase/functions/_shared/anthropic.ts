import Anthropic from 'npm:@anthropic-ai/sdk@1.6.0';

/**
 * Wait at most 40 s per attempt and let the SDK retry once. The scheduler runs
 * one AI job per tick and retries failures with backoff, so failing fast beats
 * the SDK defaults (10 min, 2 retries) tying up an Edge Function.
 */
export const AI_TIMEOUT_MS = 40_000;
export const AI_MAX_RETRIES = 1;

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
