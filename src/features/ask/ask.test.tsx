import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { describe, expect, it } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import { DataProvider } from '../../lib/db/DataProvider';
import { AppLockProvider } from '../applock/AppLockProvider';

describe('Ask tab (Task 20.2)', () => {
  it('/ask renders the Ask box', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    render(
      <AuthProvider services={localServices()}>
        <DataProvider userId={LOCAL_USER_ID}>
          <AppLockProvider>
            <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/ask'] })} />
          </AppLockProvider>
        </DataProvider>
      </AuthProvider>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Ask' })).toBeInTheDocument();
    // The local (signed-out) services have no Ask service, so the panel says so.
    expect(screen.getByText(/Ask Airhead needs Airhead.s server/)).toBeInTheDocument();
  });
});
