import { assertEquals, assertMatch } from 'jsr:@std/assert@1.0.19';
import { readQuestions } from './brainSettings.ts';
import { linkId } from './linkId.ts';
import { detectSecret } from './secretFact.ts';

for (const file of ['linkId.ts', 'brainSettings.ts', 'secretFact.ts']) {
  Deno.test(`the server copy of ${file} is identical to the app's`, async () => {
    const here = await Deno.readTextFile(new URL(`./${file}`, import.meta.url));
    const app = await Deno.readTextFile(
      new URL(`../../../../src/lib/brain/${file}`, import.meta.url),
    );
    assertEquals(here, app);
  });
}

Deno.test('linkId and the settings readers work on the server too', async () => {
  const u = '11111111-1111-4111-8111-111111111111';
  const id = await linkId(u, 'a', 'b', 'related');
  assertMatch(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assertEquals(await linkId(u, 'a', 'b', 'related'), id);
  assertEquals(readQuestions({ questions: { daily_cap: 99 } }).daily_cap, 10);
  assertEquals(detectSecret('door code 4821#'), { label: 'Door code', value: '4821#' });
});
