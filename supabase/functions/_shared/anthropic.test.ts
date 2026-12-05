import { assertEquals } from 'jsr:@std/assert@1.0.19';
import {
  AI_CALL_BUDGET_MS,
  AI_LONG_TIMEOUT_MS,
  AI_MAX_RETRIES,
  AI_TIMEOUT_MS,
  anthropicClient,
} from './anthropic.ts';

Deno.test('anthropicClient caps the wait at 40 s with one SDK retry', () => {
  const c = anthropicClient('k');
  assertEquals(AI_TIMEOUT_MS, 40_000);
  assertEquals(AI_MAX_RETRIES, 1);
  assertEquals(c.timeout, 40_000);
  assertEquals(c.maxRetries, 1);
});

Deno.test('long calls get 110 s and every call stops inside the 150 s wall clock', () => {
  assertEquals(AI_LONG_TIMEOUT_MS, 110_000);
  assertEquals(AI_CALL_BUDGET_MS, 130_000);
  // One small try plus its SDK retry fits the budget, and the budget fits the wall clock.
  if (2 * AI_TIMEOUT_MS > AI_CALL_BUDGET_MS || AI_CALL_BUDGET_MS >= 150_000) throw new Error();
});
