import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import { DataProvider } from '../../lib/db/DataProvider';
import { openUserDb } from '../../lib/db/db';
import { newItem, save } from '../../lib/db/repository';
import { AppLockProvider } from '../applock/AppLockProvider';

vi.mock('../../lib/files/image', async (orig) => ({
  ...(await orig<typeof import('../../lib/files/image')>()),
  compressImage: vi.fn(async () => new Blob(['small'], { type: 'image/webp' })),
}));

function renderCapture(width = 1440) {
  return renderAt('/capture', width);
}
function renderAt(path: string, width = 1440) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <AuthProvider services={localServices()}>
      <DataProvider userId={LOCAL_USER_ID}>
        <AppLockProvider>
          <RouterProvider router={router} />
        </AppLockProvider>
      </DataProvider>
    </AuthProvider>,
  );
  return Object.assign(view, { router });
}

const db = () => openUserDb(LOCAL_USER_ID);

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});
afterEach(() => {
  vi.restoreAllMocks();
  // @ts-expect-error jsdom has no matchMedia; remove the test stub
  delete window.matchMedia;
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
});

describe('Capture tab', () => {
  it('capture shows only the box and five buttons', async () => {
    renderCapture();
    const box = await screen.findByLabelText('Capture');
    expect(box).toHaveAttribute(
      'placeholder',
      'Dump it here. A thought, a note, a link, a door code…',
    );
    for (const name of ['Handwrite', 'Dictate', 'Photo', 'Paste link', 'Save'])
      expect(screen.getByRole('button', { name })).toBeVisible();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText('Recent')).not.toBeInTheDocument();
  });

  it('save shows Saved toast with View', async () => {
    renderCapture();
    await userEvent.type(await screen.findByLabelText('Capture'), 'call the bank');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Saved. Airhead will file it');
    expect(within(toast).getByRole('button', { name: 'View' })).toBeVisible();
  });

  it('View opens the item when sorted', async () => {
    const view = renderCapture();
    await userEvent.type(await screen.findByLabelText('Capture'), 'call the bank');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const toast = await screen.findByRole('status');
    const [c] = await db().captures.toArray();
    const item = await save(
      db(),
      'items',
      newItem(LOCAL_USER_ID, { type: 'task', title: 'Call the bank', capture_id: c?.id ?? null }),
    );
    await userEvent.click(within(toast).getByRole('button', { name: 'View' }));
    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe(`/library/item/${item.id}`),
    );
  });

  it('View opens the capture panel in Library when it made no item yet (final review I5)', async () => {
    const view = renderCapture();
    await userEvent.type(await screen.findByLabelText('Capture'), 'call the bank');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(
      within(await screen.findByRole('status')).getByRole('button', { name: 'View' }),
    );
    const [c] = await db().captures.toArray();
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/library'));
    expect(view.router.state.location.search).toBe(`?capture=${c?.id}`);
    const panel = await screen.findByRole('region', { name: 'Capture' });
    expect(within(panel).getByText('call the bank')).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Unfiled' })).toBeVisible();
  });

  it('Handwrite opens a new ink note', async () => {
    const view = renderCapture();
    await userEvent.click(await screen.findByRole('button', { name: 'Handwrite' }));
    await waitFor(() => expect(view.router.state.location.pathname).toMatch(/^\/notes\/.+/));
    const [n] = await db().items.toArray();
    expect(n?.data.doc_kind).toBe('ink');
    expect(view.router.state.location.pathname).toBe(`/notes/${n?.id}`);
  });

  it('Dictate without speech support focuses the box and shows the keyboard hint', async () => {
    renderCapture();
    await screen.findByLabelText('Capture');
    await userEvent.click(screen.getByRole('button', { name: 'Photo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    expect(screen.getByText(/Use the microphone on your keyboard/)).toBeVisible();
    expect(screen.getByLabelText('Capture')).toHaveFocus();
  });

  it('Dictate shows Microphone not available when start throws', async () => {
    class Broken {
      start() {
        throw new Error('busy');
      }
      stop() {}
    }
    (window as unknown as Record<string, unknown>).SpeechRecognition = Broken;
    renderCapture();
    await userEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
    expect(await screen.findByText('Microphone not available')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Dictate' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('a double tap on Handwrite makes one note', async () => {
    renderCapture();
    const btn = await screen.findByRole('button', { name: 'Handwrite' });
    await userEvent.dblClick(btn);
    await waitFor(() => expect(window.location.pathname).toBeDefined());
    await waitFor(async () => expect(await db().items.count()).toBeGreaterThan(0));
    expect(await db().items.count()).toBe(1);
  });

  it('Dictate with speech support appends the recognised text with a space', async () => {
    class Fake {
      lang = '';
      interimResults = true;
      continuous = true;
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start() {
        setTimeout(() => {
          this.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: 'and milk' } }],
          });
          this.onend?.();
        }, 0);
      }
      stop() {
        this.onend?.();
      }
    }
    (window as unknown as Record<string, unknown>).SpeechRecognition = Fake;
    renderCapture();
    const box = await screen.findByLabelText('Capture');
    await userEvent.type(box, 'buy eggs');
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    await waitFor(() => expect(box).toHaveValue('buy eggs and milk'));
  });

  it('says it is listening while Dictate is on, and stops on a second tap (final review M2)', async () => {
    class Listening {
      lang = '';
      interimResults = true;
      continuous = true;
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start() {}
      stop() {
        this.onend?.();
      }
      abort() {
        this.onend?.();
      }
    }
    (window as unknown as Record<string, unknown>).SpeechRecognition = Listening;
    renderCapture();
    const dictate = await screen.findByRole('button', { name: 'Dictate' });
    await userEvent.click(dictate);
    expect(await screen.findByText('Listening… tap Dictate to stop')).toBeVisible();
    expect(dictate).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(dictate);
    await waitFor(() =>
      expect(screen.queryByText('Listening… tap Dictate to stop')).not.toBeInTheDocument(),
    );
    expect(dictate).toHaveAttribute('aria-pressed', 'false');
  });

  it('focuses the capture box on open', async () => {
    renderCapture();
    await waitFor(() => expect(screen.getByLabelText('Capture')).toHaveFocus());
  });

  it('saves with Enter on desktop and clears the box', async () => {
    renderCapture();
    const box = await screen.findByLabelText('Capture');
    await userEvent.type(box, 'ring the plumber{Enter}');

    await waitFor(() => expect(box).toHaveValue(''));
    const saved = await db().captures.toArray();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      kind: 'text',
      text: 'ring the plumber',
      source: 'app',
      status: 'unsorted',
    });
    expect(
      await db()
        .outbox.where('row_id')
        .equals(saved[0]?.id ?? '')
        .count(),
    ).toBe(1);
  });

  it('Shift+Enter adds a new line instead of saving', async () => {
    renderCapture();
    const box = await screen.findByLabelText('Capture');
    await userEvent.type(box, 'line one{Shift>}{Enter}{/Shift}line two');
    expect(box).toHaveValue('line one\nline two');
    expect(await db().captures.count()).toBe(0);
  });

  it('has a visible Save button (touch) and ignores empty captures', async () => {
    renderCapture(390);
    const save = await screen.findByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Capture'), '   ');
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Capture'), 'buy milk');
    await userEvent.click(save);
    await waitFor(async () => expect(await db().captures.count()).toBe(1));
  });

  it('on touch, Enter makes a new line (the Save button saves)', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (q: string) => ({
        matches: q.includes('coarse'),
        media: q,
        addEventListener() {},
        removeEventListener() {},
      }),
    });
    renderCapture(390);
    const box = await screen.findByLabelText('Capture');
    await userEvent.type(box, 'a{Enter}b');
    expect(box).toHaveValue('a\nb');
    expect(await db().captures.count()).toBe(0);
  });

  it('Paste link reads the clipboard only on tap and saves a link', async () => {
    const readText = vi.fn(async () => 'https://example.com/article');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } });
    renderCapture();
    await screen.findByLabelText('Capture');
    expect(readText).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Paste link' }));
    expect(readText).toHaveBeenCalledOnce();
    await waitFor(async () => expect(await db().captures.count()).toBe(1));
    const [c] = await db().captures.toArray();
    expect(c).toMatchObject({ kind: 'link', url: 'https://example.com/article' });
  });

  it('Paste link with plain text on the clipboard puts it in the box instead', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => 'not a link' },
    });
    renderCapture();
    await userEvent.click(await screen.findByRole('button', { name: 'Paste link' }));
    expect(screen.getByLabelText('Capture')).toHaveValue('not a link');
    expect(await db().captures.count()).toBe(0);
  });

  it('attaches a photo: compressed on the device and queued for upload', async () => {
    renderCapture();
    const input = await screen.findByLabelText('Attach photo');
    await userEvent.type(screen.getByLabelText('Capture'), 'receipt');
    await userEvent.upload(input, new File(['big'], 'photo.jpg', { type: 'image/jpeg' }));
    expect(screen.getByRole('button', { name: 'Photo' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => expect(await db().captures.count()).toBe(1));
    const [c] = await db().captures.toArray();
    expect(c?.kind).toBe('image');
    expect(c?.text).toBe('receipt');
    const files = await db().files.toArray();
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ capture_id: c?.id, uploaded: false, mime: 'image/webp' });
    expect((c?.payload as { files?: unknown[] }).files).toHaveLength(1);
  });
});
