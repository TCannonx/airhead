import { expect, test, type Page } from '@playwright/test';
import { lit, sql, userIdFor, waitForSql } from './db.ts';
import { openDone, openLibrary, openSuggestions, signIn } from './helpers.ts';

// AI sorting end to end: the app, the real sort-batch Edge Function and the
// database, with tests/mock-ai standing in for the Anthropic API (it rejects
// requests the real API would reject). Then the result reaches a second device.

async function capture(page: Page, text: string) {
  await page.getByRole('link', { name: 'Capture' }).first().click();
  const box = page.getByLabel('Capture', { exact: true });
  await box.fill(text);
  await box.press('Enter');
  // The box clears once the save went through (an earlier toast cannot satisfy this).
  await expect(page.getByLabel('Capture', { exact: true })).toHaveValue('');
}

async function sortNow(page: Page) {
  await openLibrary(page);
  await page.getByRole('button', { name: 'Sort now' }).click();
}

test.describe.configure({ timeout: 150_000 });

test('Sort now sorts a capture with AI; a plain note becomes an item', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  await signIn(a, `e2e-ai-note-${Date.now()}@example.test`);
  await capture(a, 'buy milk');
  await sortNow(a);
  await expect(a.getByText(/^Sorted 1 capture/)).toBeVisible({ timeout: 60_000 });
  await expect(a.getByText('Nothing waiting. Everything is sorted.')).toBeVisible({
    timeout: 30_000,
  });
});

test('a leave note becomes an action: booked, seen on the other device, undone', async ({
  browser,
}) => {
  const email = `e2e-ai-leave-${Date.now()}@example.test`;
  const a = await (await browser.newContext()).newPage();
  await signIn(a, email);
  const b = await (await browser.newContext()).newPage();
  await signIn(b, email);

  // Without an entitlement set, the balance waits for an OK and says why.
  await capture(a, 'I have 9.5 days annual leave left');
  await sortNow(a);
  // Sort now lives on Library (Unfiled); the questions are on Suggestions.
  await openSuggestions(a);
  const asks = a.getByRole('list', { name: 'Needs you' });
  await expect(asks.getByText('Leave left set to 9.5 days')).toBeVisible({ timeout: 60_000 });
  await expect(asks.getByText('Set your yearly entitlement first (Settings → Work)')).toBeVisible();
  await expect(
    asks.getByRole('link', { name: 'Change: Leave left set to 9.5 days' }),
  ).toHaveAttribute('href', '/work');

  // A clear booking is applied straight away, with Undo.
  await capture(a, 'off 22-24 Dec');
  await sortNow(a);
  await openDone(a);
  const done = a.getByRole('list', { name: 'Done by Airhead' });
  await expect(done.getByText(/^Annual leave booked: 22–24 Dec/)).toBeVisible({
    timeout: 60_000,
  });

  // The other device receives the booking.
  await b.goto('/work');
  const bookingsB = b.getByRole('list', { name: /leave year/ });
  await expect(bookingsB.getByText(/22 Dec – 24 Dec/)).toBeVisible({ timeout: 60_000 });

  // Undo removes it, and the other device follows.
  await done.getByRole('button', { name: /^Undo: Annual leave booked/ }).click();
  await expect(done).toHaveCount(0, { timeout: 30_000 });
  await b.reload();
  await expect(b.getByText(/22 Dec – 24 Dec/)).toHaveCount(0, { timeout: 60_000 });
});

test('"dentist moved to thursday 4pm" moves the existing event', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  await signIn(a, `e2e-ai-move-${Date.now()}@example.test`);
  // The free rules make this a confident event straight away.
  await capture(a, 'dentist friday 3pm');
  await capture(a, 'dentist moved to thursday 4pm');
  await sortNow(a);
  await openDone(a);
  const done = a.getByRole('list', { name: 'Done by Airhead' });
  await expect(done.getByText(/^Moved “Dentist” to Thu /)).toBeVisible({ timeout: 60_000 });
});

test('"remind me every 2 weeks to …" becomes a repeating task with a first reminder', async ({
  browser,
}) => {
  const a = await (await browser.newContext()).newPage();
  await signIn(a, `e2e-ai-repeat-${Date.now()}@example.test`);
  await capture(a, 'remind me every 2 weeks to text the barber');
  await sortNow(a);
  await expect(a.getByText(/^Sorted 1 capture/)).toBeVisible({ timeout: 60_000 });

  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('link', { name: 'Text the barber' }).first().click();
  const line = a.getByText(/^Due: .* · repeats every 2 weeks$/);
  await expect(line).toBeVisible({ timeout: 30_000 });
});

test('the haircut note: a repeating reminder, and a cash reminder before every barber booking', async ({
  browser,
}) => {
  const a = await (await browser.newContext()).newPage();
  await signIn(a, `e2e-ai-prep-${Date.now()}@example.test`);
  await capture(
    a,
    'I get a haircut every 2-3 weeks. Requires €20 cash. Remind me every 2-3 weeks to text barber for haircut and once booked, ensure I have cash for appointment',
  );
  await sortNow(a);
  await openDone(a);
  const done = a.getByRole('list', { name: 'Done by Airhead' });
  await expect(
    done.getByText('Prep reminder: “Bring €20 cash” before “barber” or “haircut” events'),
  ).toBeVisible({ timeout: 60_000 });

  // The rule is listed in Settings › Calendars.
  await a.getByRole('link', { name: 'Settings' }).first().click();
  await a.getByRole('link', { name: /^Calendars/ }).click();
  const rules = a.getByRole('list', { name: 'Prep reminders' });
  await expect(rules.getByText('Bring €20 cash')).toBeVisible({ timeout: 30_000 });

  // A barber booking made later shows the cash reminder.
  await capture(a, 'barber friday 5pm');
  await a.getByRole('link', { name: 'Library' }).first().click();
  await a
    .getByRole('link', { name: /^Barber/ })
    .first()
    .click();
  await expect(a.getByText('Before this: Bring €20 cash (12 h before)')).toBeVisible({
    timeout: 30_000,
  });

  // And the repeating reminder to text the barber has a first due time.
  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('link', { name: 'Text barber for haircut' }).first().click();
  await expect(a.getByText(/^Due: .* · repeats every 2 weeks$/)).toBeVisible({ timeout: 30_000 });
});

test('a longer dated note: its event shows at once, then sorting tidies it and adds the lost task', async ({
  browser,
}) => {
  const a = await (await browser.newContext()).newPage();
  await signIn(a, `e2e-ai-tidy-${Date.now()}@example.test`);
  const note = 'Training on Tuesday. Need a reminder to send report to Trevor';
  await capture(a, note);
  // The instant event is there straight away (the Saved toast says so), and the note still waits.
  await expect(a.getByText(/^Saved[.] (?:Event added: |Airhead will file it)/)).toBeVisible();

  await sortNow(a);
  await openDone(a);
  const done = a.getByRole('list', { name: 'Done by Airhead' });
  await expect(done.getByText('Tidied “Training” and added 1 item')).toBeVisible({
    timeout: 60_000,
  });

  // One event, now called "Training", and the task the note asked for.
  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('link', { name: 'All', exact: true }).click();
  const items = a.getByRole('list', { name: 'Items' });
  await expect(items.getByText('Training', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(items.getByText('Send report to Trevor', { exact: true })).toBeVisible();
  await expect(items.getByText(/^Training \. Need/)).toHaveCount(0);
});

test('"Quiz every Thursday 8pm-12pm" keeps its end time', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  await signIn(a, `e2e-ai-quiz-${Date.now()}@example.test`);
  await capture(a, 'Quiz every Thursday 8pm-12pm');
  await expect(a.getByText(/^Saved[.] Event added: Thu/)).toBeVisible();

  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('link', { name: 'All', exact: true }).click();
  await a.getByRole('list', { name: 'Items' }).getByText('Quiz', { exact: true }).click();
  await expect(a.getByText(/20:00\s*[–-]\s*00:00/)).toBeVisible({ timeout: 30_000 });
});

test('a typed note is read by AI: the task it asks for appears, the note is unchanged', async ({
  browser,
}) => {
  const a = await (await browser.newContext()).newPage();
  await signIn(a, `e2e-ai-notes-${Date.now()}@example.test`);
  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('button', { name: 'New note' }).click();
  await expect(a).toHaveURL(/\/notes\//);
  const noteUrl = a.url();
  const text = 'need to send the report to Trevor by Friday';
  const editor = a.getByLabel('Note', { exact: true });
  await editor.click();
  await a.keyboard.type(text);
  // Saved after a short pause; Sort now syncs it first.
  await a.waitForTimeout(1500);

  // Only a note is waiting (no capture): Sort now still looks at it.
  await sortNow(a);
  await expect(a.getByText(/^Looked at 1 note/)).toBeVisible({ timeout: 60_000 });

  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('link', { name: 'All', exact: true }).click();
  const items = a.getByRole('list', { name: 'Items' });
  await expect(items.getByText('Send the report to Trevor', { exact: true })).toBeVisible({
    timeout: 30_000,
  });

  // The note itself is exactly as written.
  await a.goto(noteUrl);
  await expect(a.getByLabel('Note', { exact: true })).toHaveText(text, { timeout: 30_000 });
});

// Workshop routing (Task 11.2): nothing a note says is lost.
test('Send to Workshop on a fresh capture: it is in "To flesh out" here and on the other device', async ({
  browser,
}) => {
  const email = `e2e-ws-send-${Date.now()}@example.test`;
  const a = await (await browser.newContext()).newPage();
  await signIn(a, email);
  await capture(a, 'plan the attic conversion');
  await openLibrary(a);
  const row = a
    .getByRole('list', { name: 'Unfiled' })
    .getByRole('listitem')
    .filter({ hasText: 'plan the attic conversion' });
  await row.getByRole('button', { name: 'Send to Workshop' }).click();
  const flesh = a.getByRole('list', { name: 'To flesh out' });
  await expect(flesh.getByRole('link', { name: 'Plan the attic conversion' })).toBeVisible();

  // The other device receives the Workshop note once the first has pushed it.
  const b = await (await browser.newContext()).newPage();
  await signIn(b, email);
  await openLibrary(b);
  const fleshB = b
    .getByRole('list', { name: 'To flesh out' })
    .getByRole('link', { name: 'Plan the attic conversion' });
  await expect(async () => {
    await b.reload();
    await expect(fleshB).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
});

test('Sort now on a placeholder note: the event, a planning task with steps, and one question (Tasks 12.1, 21.2)', async ({
  browser,
}) => {
  const email = `e2e-trust-plan-${Date.now()}@example.test`;
  const a = await (await browser.newContext()).newPage();
  await signIn(a, email);
  await capture(
    a,
    'Planning Christmas sandwiches every week on a Friday. Still need to plan but keep as a placeholder',
  );
  await sortNow(a);
  await expect(a.getByText(/^Sorted 1 capture.*1 question/)).toBeVisible({ timeout: 60_000 });

  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('link', { name: 'All', exact: true }).click();
  const items = a.getByRole('list', { name: 'Items' });
  await expect(items.getByText('Christmas sandwiches', { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(items.getByText('Plan Christmas sandwiches', { exact: true })).toBeVisible();

  // The server holds the planning task (due before the first Friday, with its
  // checklist) and one open question about the event, from the same batch
  // (at most one question per capture, Task 21.2).
  const user = userIdFor(email);
  const due = sql(
    `select (t.due_at < e.start_at)::text || ' ' || (t.body like '- [ ] %')::text
       from public.items t join public.items e on e.capture_id = t.capture_id and e.type = 'event'
      where t.user_id = ${lit(user)} and t.title = 'Plan Christmas sandwiches'`,
  );
  expect(due).toBe('true true');
  const asked = sql(
    `select string_agg(f.question, ' | ' order by f.question)
       from public.follow_ups f join public.items i on i.id = f.item_id
      where f.user_id = ${lit(user)} and f.status = 'open' and i.title = 'Christmas sandwiches'`,
  );
  expect(asked).toBe('Who are the sandwiches for?');
});

test('words sorting cannot place are kept in the Workshop, next to what it could place', async ({
  browser,
}) => {
  const a = await (await browser.newContext()).newPage();
  await signIn(a, `e2e-ws-leftover-${Date.now()}@example.test`);
  await capture(a, 'Call the plumber. Maybe something about the shed');
  await sortNow(a);
  const flesh = a.getByRole('list', { name: 'To flesh out' });
  await expect(flesh.getByRole('link', { name: 'Maybe something about the shed' })).toBeVisible({
    timeout: 60_000,
  });

  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('link', { name: 'All', exact: true }).click();
  const items = a.getByRole('list', { name: 'Items' });
  await expect(items.getByText('Call the plumber', { exact: true })).toBeVisible({
    timeout: 30_000,
  });
});

test('a note sorting cannot place goes to the Workshop instead of being lost', async ({
  browser,
}) => {
  const a = await (await browser.newContext()).newPage();
  await signIn(a, `e2e-ws-vague-${Date.now()}@example.test`);
  await capture(a, 'hmm the thing with the stuff');
  await sortNow(a);
  await expect(a.getByText(/^Sorted 1 capture/)).toBeVisible({ timeout: 60_000 });
  const flesh = a.getByRole('list', { name: 'To flesh out' });
  await expect(flesh.getByRole('link', { name: 'Hmm the thing with the stuff' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(a.getByText('Nothing waiting. Everything is sorted.')).toBeVisible();
});

test('a question asked on A is answered on B; the new task and details reach A; Dismiss is a correction (Task 12.2)', async ({
  browser,
}) => {
  const email = `e2e-trust-answer-${Date.now()}@example.test`;
  const a = await (await browser.newContext()).newPage();
  await signIn(a, email);
  const b = await (await browser.newContext()).newPage();
  await signIn(b, email);

  await capture(
    a,
    'Planning Christmas sandwiches every week on a Friday. Still need to plan but keep as a placeholder',
  );
  // A second capture with its own question, to dismiss later (one question per capture).
  await capture(a, 'Need to sort out car insurance before it renews end of month');
  await sortNow(a);
  await openSuggestions(a);
  const askedA = a.getByRole('list', { name: 'Needs you' });
  await expect(askedA.getByText('Who are the sandwiches for?', { exact: true })).toBeVisible({
    timeout: 60_000,
  });

  // B gets the questions too, and answers one with a quick answer.
  await openSuggestions(b);
  const askedB = b.getByRole('list', { name: 'Needs you' });
  await expect(askedB.getByText('Who are the sandwiches for?', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await askedB.getByRole('button', { name: 'Work', exact: true }).click();
  await expect(b.getByText('Thanks. Airhead will use that the next time it sorts.')).toBeVisible();
  await openLibrary(b);
  await b.getByRole('button', { name: 'Sort now' }).click();
  await expect(b.getByText(/^Sorted 1 capture/)).toBeVisible({ timeout: 60_000 });

  // A: the answer is in the event's details, and the next step is a new task.
  await expect(askedA.getByText('Who are the sandwiches for?', { exact: true })).toHaveCount(0, {
    timeout: 60_000,
  });
  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('link', { name: 'All', exact: true }).click();
  const items = a.getByRole('list', { name: 'Items' });
  await expect(items.getByText('Sandwiches for Work', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await items.getByText('Christmas sandwiches', { exact: true }).click();
  await expect(a.getByLabel('Notes')).toHaveValue(/Who are the sandwiches for\? Work/, {
    timeout: 30_000,
  });

  // Skipping the other capture's question on A counts as a correction on the server.
  await openSuggestions(a);
  await a.getByRole('button', { name: 'Skip: When exactly does it renew?' }).click();
  await expect(a.getByText('Skipped. Airhead will ask less like that.')).toBeVisible();
  const user = userIdFor(email);
  await expect
    .poll(
      () =>
        sql(
          `select count(*) from public.corrections
            where user_id = ${lit(user)} and to_value ->> 'follow_up' = 'dismissed'`,
        ),
      { timeout: 60_000 },
    )
    .toBe('1');
  expect(
    sql(
      `select status || ' ' || coalesce(answer, '') from public.follow_ups
        where user_id = ${lit(user)} and question = 'Who are the sandwiches for?'`,
    ),
  ).toBe('answered Work');
});

test('What Airhead did: waiting before sorting, then every outcome with its words, on both devices (Task 12.3)', async ({
  browser,
}) => {
  const email = `e2e-trust-receipt-${Date.now()}@example.test`;
  const a = await (await browser.newContext()).newPage();
  await signIn(a, email);
  const b = await (await browser.newContext()).newPage();
  await signIn(b, email);

  const text =
    'Planning Christmas sandwiches every week on a Friday. Still need to plan but keep as a placeholder';
  await capture(a, text);
  // Before sorting, the waiting capture and its receipt are listed in Library under Unfiled.
  await openLibrary(a);
  const rowA = a
    .getByRole('list', { name: 'Unfiled' })
    .getByRole('listitem')
    .filter({ hasText: text });
  await rowA.getByText('What Airhead did', { exact: true }).click();
  await expect(
    rowA.getByText(/^Waiting for AI sorting [(]next check by \d\d:\d\d[)]$/),
  ).toBeVisible();

  await sortNow(a);
  await expect(a.getByText(/^Sorted 1 capture/)).toBeVisible({ timeout: 60_000 });

  // After sorting, the receipt lives on the item page ("What Airhead did").
  for (const page of [a, b]) {
    // Wait for the Library row once and open it once; only the assertions are retried.
    await page.getByRole('link', { name: 'Library' }).first().click();
    await page.getByRole('link', { name: 'All', exact: true }).click();
    const row = page
      .getByRole('list', { name: 'Items' })
      .getByText('Christmas sandwiches', { exact: true })
      .first();
    await expect(row).toBeVisible({ timeout: 60_000 });
    await row.click();
    await expect(page).toHaveURL(/\/library\/item\//);
    const itemUrl = page.url();
    await expect(page.getByRole('heading', { name: 'What Airhead did' })).toBeVisible({
      timeout: 30_000,
    });
    // Under a day old, the receipt starts open on the item page (Task 21.7).
    const lines = page.getByRole('list', { name: 'What Airhead did' });
    await expect(async () => {
      // The receipt may reach this device late: reload the item, never re-click the list.
      if (!(await lines.isVisible())) {
        await page.goto(itemUrl);
        await lines.waitFor({ timeout: 5_000 });
      }
      await expect(
        lines.getByRole('link', { name: 'Made a task with 3 steps: Plan Christmas sandwiches' }),
      ).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 60_000 });
    await expect(
      lines.getByRole('link', { name: 'Made an event: Christmas sandwiches' }),
    ).toBeVisible();
    await expect(lines.getByText('from “Still need to plan”', { exact: true })).toBeVisible();
    await expect(
      lines.getByText('Asked: Who are the sandwiches for?', { exact: true }),
    ).toBeVisible();
  }
});

test('a work capture is filed into Work with its about line, on both devices (Task 21.2)', async ({
  browser,
}) => {
  const email = `e2e-meta-work-${Date.now()}@example.test`;
  const a = await (await browser.newContext()).newPage();
  await signIn(a, email);
  const b = await (await browser.newContext()).newPage();
  await signIn(b, email);
  const user = userIdFor(email);
  // The seeded folders (Work, Home and the smart ones), as the server seeds them.
  sql(`select public.seed_folders(${lit(user)})`);
  const work = sql(
    `select id from public.folders where user_id = ${lit(user)} and name = 'Work' and kind = 'user'`,
  );
  expect(work).toMatch(/^[0-9a-f-]{36}$/);

  // The stand-in files any "Work:" capture into Work with this about line.
  const text = 'Work: send the Q3 numbers to Anna';
  await capture(a, text);
  await sortNow(a);
  await expect(a.getByText(/^Sorted 1 capture/)).toBeVisible({ timeout: 60_000 });
  expect(
    sql(
      `select folder_id || ' | ' || about || ' | ' || meta_status from public.items
        where user_id = ${lit(user)} and title = ${lit(text)} and deleted_at is null`,
    ),
  ).toBe(`${work} | Q3 numbers for Anna | proposed`);

  // Device B receives the folder and the about line.
  await expect
    .poll(
      async () => {
        await b.evaluate(() => window.dispatchEvent(new Event('online')));
        return b.evaluate(
          async ({ name, title }) => {
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
              const r = indexedDB.open(name);
              r.onsuccess = () => resolve(r.result);
              r.onerror = () => reject(r.error);
            });
            const all = await new Promise<
              { title: string; folder_id?: string | null; about?: string | null }[]
            >((resolve, reject) => {
              const r = db.transaction('items').objectStore('items').getAll();
              r.onsuccess = () => resolve(r.result as never);
              r.onerror = () => reject(r.error);
            });
            db.close();
            const it = all.find((i) => i.title === title);
            return it ? `${it.folder_id ?? ''} | ${it.about ?? ''}` : '';
          },
          { name: `airhead-${user}`, title: text },
        );
      },
      { timeout: 60_000, intervals: [3_000] },
    )
    .toBe(`${work} | Q3 numbers for Anna`);
});

test('a related link made by sorting shows as Linked on one note and Mentioned in on the other, on both devices (Task 21.7)', async ({
  browser,
}) => {
  const email = `e2e-links-${Date.now()}@example.test`;
  const a = await (await browser.newContext()).newPage();
  await signIn(a, email);
  const b = await (await browser.newContext()).newPage();
  await signIn(b, email);
  const user = userIdFor(email);

  // The earlier note.
  const first = 'Boiler service booked with Pat';
  await capture(a, first);
  await sortNow(a);
  await expect(a.getByText(/^Sorted 1 capture/)).toBeVisible({ timeout: 60_000 });
  const firstId = sql(
    `select id from public.items where user_id = ${lit(user)} and title = ${lit(first)} and deleted_at is null`,
  );
  expect(firstId).toMatch(/^[0-9a-f-]{36}$/);
  // Embedding never runs here (preflight I9): seed its chunk so the related search finds it,
  // by keyword (every word of the next capture) and by vector.
  sql(
    `insert into public.chunks (user_id, item_id, chunk_index, content, content_hash, embedding)
     values (${lit(user)}, ${lit(firstId)}, 0,
       'Boiler service booked with Pat; says it needs a new valve', 'e2e',
       array_fill(0.05::real, array[384])::extensions.vector)`,
  );

  // The stand-in links a boiler capture to the first related candidate about a boiler.
  const second = 'Pat says the boiler needs a new valve';
  await capture(a, second);
  await sortNow(a);
  await expect(a.getByText(/^Sorted 1 capture/)).toBeVisible({ timeout: 60_000 });
  expect(
    sql(
      `select count(*) from public.item_links l join public.items i on i.id = l.from_item_id
        where l.user_id = ${lit(user)} and l.to_item_id = ${lit(firstId)}
          and i.title = ${lit(second)} and l.deleted_at is null`,
    ),
  ).toBe('1');

  // A: the new note lists the first under Linked.
  await a.getByRole('link', { name: 'Library' }).first().click();
  await a.getByRole('link', { name: 'All', exact: true }).click();
  await a.getByRole('list', { name: 'Items' }).getByText(second, { exact: true }).click();
  await expect(a.getByRole('list', { name: 'Linked' })).toContainText(first, { timeout: 30_000 });

  // B: the first note lists the new one under Mentioned in, once the link has synced.
  await expect
    .poll(
      async () => {
        await b.evaluate(() => window.dispatchEvent(new Event('online')));
        await b.goto(`/library/item/${firstId}`);
        // The page renders after the navigation: give the list a moment to appear.
        const list = b.getByRole('list', { name: 'Mentioned in' });
        await list.waitFor({ timeout: 4_000 }).catch(() => undefined);
        return (await list.count()) > 0 ? list.innerText() : '';
      },
      { timeout: 60_000, intervals: [5_000] },
    )
    .toContain(second);
});

test('an old note is filed by the backfill and shows its folder on the device (Task 21.8)', async ({
  page,
}) => {
  const email = `e2e-backfill-${Date.now()}@example.test`;
  await signIn(page, email);
  const user = userIdFor(email);
  sql(`select public.seed_folders(${lit(user)})`);
  // A note from before the second brain: never processed (meta_status NULL).
  const id = crypto.randomUUID();
  sql(
    `insert into public.items (id, user_id, type, title, body, status, meta_status, created_at)
     values (${lit(id)}, ${lit(user)}, 'note', 'Boiler warranty papers', 'In the kitchen drawer',
             'open', null, now() - interval '400 days')`,
  );
  // The stand-in files "Boiler" notes under Home. Another AI job may take a
  // tick, so up to three ticks.
  const filed = `select coalesce(meta_status, '') || '|' || coalesce(f.name, '')
                   from public.items i left join public.folders f on f.id = i.folder_id
                  where i.id = ${lit(id)}`;
  for (let tick = 1; ; tick++) {
    sql('select public.dispatch_scheduler_tick()');
    try {
      await waitForSql(filed, 'confirmed|Home', 30_000);
      break;
    } catch (e) {
      if (tick >= 3) throw e;
    }
  }

  await expect
    .poll(
      async () => {
        await page.evaluate(() => window.dispatchEvent(new Event('online')));
        await page.goto(`/library/item/${id}`);
        const props = page.getByRole('list', { name: 'Properties' });
        await props.waitFor({ timeout: 4_000 }).catch(() => undefined);
        return (await props.count()) > 0 ? props.innerText() : '';
      },
      { timeout: 60_000, intervals: [5_000] },
    )
    .toContain('Home');
  await expect(page.getByText('Suggested by Airhead')).toHaveCount(0);
});
