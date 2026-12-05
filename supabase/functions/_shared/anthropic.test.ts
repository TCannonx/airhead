import { assertEquals } from 'jsr:@std/assert@1.0.19';
import { AI_MAX_RETRIES, AI_TIMEOUT_MS, anthropicClient } from './anthropic.ts';

Deno.test('anthropicClient caps the wait at 40 s with one SDK retry', () => {
  const c = anthropicClient('k');
  assertEquals(AI_TIMEOUT_MS, 40_000);
  assertEquals(AI_MAX_RETRIES, 1);
  assertEquals(c.timeout, 40_000);
  assertEquals(c.maxRetries, 1);
});
