import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import { DataProvider } from '../../lib/db/DataProvider';
import { openUserDb } from '../../lib/db/db';
import { updateSettingsData } from '../../lib/db/settings';
import { ALL_LABS_ON } from '../../test/labs';
import { AppLockProvider } from '../applock/AppLockProvider';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);
const LABELS = [
  'Insights and AI costs',
  'Scout ideas',
  'Pages and Topics',
  'Memory check-up',
  'Planner costs',
  'Weekly review',
];

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

function setup(path: string) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  render(
    <AuthProvider services={localServices()}>
      <DataProvider userId={U}>
        <AppLockProvider>
          <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
        </AppLockProvider>
      </DataProvider>
    </AuthProvider>,
  );
}

describe('Labs (Task 20.1)', () => {
  it('labs page lists six toggles, all off', async () => {
    setup('/settings/labs');
    for (const label of LABELS) {
      expect(await screen.findByRole('switch', { name: label })).toHaveAttribute(
        'aria-checked',
        'false',
      );
    }
    expect(screen.getAllByRole('switch')).toHaveLength(6);
  });

  it('toggling Scout ideas saves labs.scout', async () => {
    setup('/settings/labs');
    await userEvent.click(await screen.findByRole('switch', { name: 'Scout ideas' }));
    await waitFor(async () =>
      expect((await db().settings.get(U))?.data).toMatchObject({ labs: { scout: true } }),
    );
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Scout ideas' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
  });

  it('labs page explains that data is kept', async () => {
    setup('/settings/labs');
    expect(
      await screen.findByText(/Turning a Lab off hides it\. Nothing is deleted\./),
    ).toBeInTheDocument();
  });

  it('a gated route redirects to Labs when off', async () => {
    setup('/insights');
    expect(await screen.findByRole('heading', { name: 'Labs', level: 1 })).toBeInTheDocument();
  });

  it('a gated route renders when on', async () => {
    await updateSettingsData(db(), U, { labs: { insights: true } });
    setup('/insights');
    expect(await screen.findByRole('heading', { name: 'Insights', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Labs' })).not.toBeInTheDocument();
  });

  describe.each([
    ['/insights', 'plan_costs', 'region', 'Planner costs'],
    ['/insights', 'checkup', 'region', 'Memory check-up'],
    ['/insights', 'weekly_review', 'region', 'This week'],
    ['/settings/labs', 'scout', 'heading', 'Scout'],
    ['/settings/labs', 'checkup', 'heading', 'Check-up'],
  ] as const)('%s with the %s Lab', (path, lab, role, name) => {
    const find = () => screen.queryByRole(role, { name });
    it('hides it when off', async () => {
      await updateSettingsData(db(), U, {
        labs: { ...ALL_LABS_ON, [lab]: false },
      });
      setup(path);
      // Wait for the page itself, then check the part is missing.
      await screen.findByRole('heading', {
        level: 1,
        name: path === '/insights' ? 'Insights' : 'Labs',
      });
      expect(find()).not.toBeInTheDocument();
    });
    it('shows it when on', async () => {
      await updateSettingsData(db(), U, { labs: ALL_LABS_ON });
      setup(path);
      await waitFor(() => expect(find()).toBeInTheDocument());
    });
  });
  describe('Insights opens with any of its Labs (final review I2)', () => {
    const blocks = [
      'This week',
      'Patterns',
      'Success measures',
      'Notes handled',
      'AI usage',
      'Planner costs',
      'Where I worked',
    ];
    it.each([
      ['weekly_review', ['This week']],
      ['plan_costs', ['Planner costs']],
      ['insights', ['Patterns', 'Success measures', 'Notes handled', 'AI usage', 'Where I worked']],
    ] as const)('with only %s on, Insights shows just its blocks', async (lab, shown) => {
      await updateSettingsData(db(), U, { labs: { [lab]: true } });
      setup('/insights');
      expect(
        await screen.findByRole('heading', { name: 'Insights', level: 1 }),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole('region', { name: shown[0] })).toBeInTheDocument(),
      );
      for (const b of blocks) {
        if ((shown as readonly string[]).includes(b)) {
          expect(screen.getByRole('region', { name: b })).toBeInTheDocument();
        } else {
          expect(screen.queryByRole('region', { name: b })).not.toBeInTheDocument();
        }
      }
    });

    it('with insights, weekly_review and plan_costs all off, Insights goes to Labs', async () => {
      await updateSettingsData(db(), U, {
        labs: { ...ALL_LABS_ON, insights: false, weekly_review: false, plan_costs: false },
      });
      setup('/insights');
      expect(await screen.findByRole('heading', { name: 'Labs', level: 1 })).toBeInTheDocument();
    });

    it('the Labs page links Weekly review and Planner costs to Insights', async () => {
      await updateSettingsData(db(), U, { labs: { weekly_review: true, plan_costs: true } });
      setup('/settings/labs');
      expect(await screen.findByRole('link', { name: /Open the weekly review/ })).toHaveAttribute(
        'href',
        '/insights',
      );
      expect(screen.getByRole('link', { name: /Open Planner costs/ })).toHaveAttribute(
        'href',
        '/insights',
      );
      expect(screen.queryByRole('link', { name: /Open Insights/ })).not.toBeInTheDocument();
    });
  });
});
