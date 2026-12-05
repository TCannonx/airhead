import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { localServices } from '../../lib/auth/localAuth';
import type { Services } from '../../lib/auth/types';
import type { JobRow, SystemStatus } from '../../lib/status/systemStatus';
import SystemStatusRow from './SystemStatusRow';

const today = new Date().toISOString().slice(0, 10);
const job = (over: Partial<JobRow>): JobRow => ({
  job: 'morning_brief',
  local_date: today,
  status: 'done',
  attempts: 1,
  last_error: null,
  finished_at: new Date().toISOString(),
  ...over,
});

function setup(status: SystemStatus | null) {
  const services: Services = {
    ...localServices(),
    systemStatus: status ? { fetch: () => Promise.resolve(status) } : undefined,
  };
  return render(
    <AuthProvider services={services}>
      <SystemStatusRow />
    </AuthProvider>,
  );
}

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

afterEach(() => vi.restoreAllMocks());

describe('SystemStatusRow', () => {
  it('says all is working and when sorting last ran', async () => {
    setup({ jobs: [job({})], last_sorted_at: minutesAgo(7), ai_spend_month_eur: 1 });
    expect(await screen.findByText('All systems working')).toBeInTheDocument();
    expect(screen.getByText(/sorted 7 min ago/)).toBeInTheDocument();
  });

  it('names a failing job that is retrying', async () => {
    setup({
      jobs: [job({ status: 'failed', attempts: 2, last_error: 'boom' })],
      last_sorted_at: null,
      ai_spend_month_eur: 0,
    });
    expect(await screen.findByText(/Morning brief/)).toBeInTheDocument();
    expect(screen.getByText(/retrying/)).toBeInTheDocument();
  });

  it('says Needs attention when a job is out of attempts', async () => {
    setup({
      jobs: [job({ status: 'failed', attempts: 4, last_error: 'dead' })],
      last_sorted_at: null,
      ai_spend_month_eur: 0,
    });
    expect(await screen.findByText('Needs attention')).toBeInTheDocument();
  });

  it('renders nothing when offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { container } = setup({ jobs: [], last_sorted_at: null, ai_spend_month_eur: 0 });
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when there is no server', async () => {
    const { container } = setup(null);
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });
});
