import { describe, expect, it } from 'vitest';
import { classifyStatus, jobLabel, sinceLabel, type JobRow } from './systemStatus';

const NOW = new Date('2026-12-05T12:00:00Z');
const RECENT = '2026-12-05T08:00:00Z';
/** The jobs with a recent run, so only the failures decide. */
const recent = (jobs: JobRow[]) => ({ jobs, last_run_at: RECENT });

const row = (over: Partial<JobRow>): JobRow => ({
  job: 'morning_brief',
  local_date: '2026-12-05',
  status: 'done',
  attempts: 1,
  last_error: null,
  finished_at: '2026-12-05T08:00:00Z',
  ...over,
});

describe('classifyStatus', () => {
  it('is ok when every job is done', () => {
    const r = classifyStatus(recent([row({}), row({ job: 'weekly_review' })]), '2026-12-05', NOW);
    expect(r).toEqual({ level: 'ok', failing: [], note: null });
  });

  it('warns, naming the job, when a failed job can still retry', () => {
    const r = classifyStatus(
      recent([row({ status: 'failed', attempts: 2, last_error: 'boom' })]),
      '2026-12-05',
      NOW,
    );
    expect(r.level).toBe('warning');
    expect(r.failing).toEqual([{ job: 'morning_brief', error: 'boom' }]);
  });

  it('is an error after 4 failed attempts', () => {
    const r = classifyStatus(
      recent([row({ status: 'failed', attempts: 4, last_error: 'dead' })]),
      '2026-12-05',
      NOW,
    );
    expect(r.level).toBe('error');
    expect(r.failing).toEqual([{ job: 'morning_brief', error: 'dead' }]);
  });

  it('is an error when a job failed on two different dates', () => {
    const r = classifyStatus(
      recent([
        row({ status: 'failed', attempts: 1, local_date: '2026-12-04' }),
        row({ status: 'failed', attempts: 1, local_date: '2026-12-05' }),
      ]),
      '2026-12-05',
      NOW,
    );
    expect(r.level).toBe('error');
  });

  it('is ok when a failure yesterday was followed by a done today', () => {
    const r = classifyStatus(
      recent([
        row({ status: 'failed', attempts: 4, local_date: '2026-12-04' }),
        row({ status: 'done', local_date: '2026-12-05' }),
      ]),
      '2026-12-05',
      NOW,
    );
    expect(r).toEqual({ level: 'ok', failing: [], note: null });
  });

  it('ignores running rows and failures older than a day that can no longer retry', () => {
    const r = classifyStatus(
      recent([
        row({ status: 'running' }),
        row({ job: 'slip', status: 'failed', local_date: '2026-12-02' }),
      ]),
      '2026-12-05',
      NOW,
    );
    expect(r.level).toBe('ok');
  });
});

describe('classifyStatus: a quiet scheduler', () => {
  it('warns when no job has run for more than 26 hours, saying since when', () => {
    const last = '2026-12-04T09:00:00Z'; // 27 h before NOW
    const r = classifyStatus({ jobs: [row({})], last_run_at: last }, '2026-12-05', NOW);
    expect(r.level).toBe('warning');
    expect(r.failing).toEqual([]);
    expect(r.note).toBe(`Background jobs haven't run since ${sinceLabel(last)}`);
  });

  it('is ok when a job ran within 26 hours', () => {
    const r = classifyStatus(
      { jobs: [row({})], last_run_at: '2026-12-04T11:00:00Z' },
      '2026-12-05',
      NOW,
    );
    expect(r).toEqual({ level: 'ok', failing: [], note: null });
  });

  it('warns while waiting for the first run (no rows at all)', () => {
    const r = classifyStatus({ jobs: [], last_run_at: null }, '2026-12-05', NOW);
    expect(r).toEqual({
      level: 'warning',
      failing: [],
      note: 'Waiting for the first background run',
    });
  });

  it('keeps an error an error, with the note alongside', () => {
    const r = classifyStatus(
      { jobs: [row({ status: 'failed', attempts: 4 })], last_run_at: '2026-12-01T08:00:00Z' },
      '2026-12-05',
      NOW,
    );
    expect(r.level).toBe('error');
    expect(r.note).toMatch(/^Background jobs haven't run since /);
  });
});

describe('jobLabel', () => {
  it('maps known jobs to plain words and tidies unknown ones', () => {
    expect(jobLabel('morning_brief')).toBe('Morning brief');
    expect(jobLabel('some_new_job')).toBe('Some new job');
  });

  it('backfill slots read as Filing older notes', () => {
    expect(jobLabel('backfill:14')).toBe('Filing older notes');
    expect(jobLabel('backfill:03')).toBe('Filing older notes');
  });
});

describe('backfill slots (Task 21.8)', () => {
  it('a later hour that succeeded clears an earlier failed hour the same day', () => {
    const row = (job: string, status: 'done' | 'failed', attempts = 1): JobRow => ({
      job,
      local_date: '2026-12-10',
      status,
      attempts,
      last_error: status === 'failed' ? 'timeout' : null,
      finished_at: '2026-12-10T15:00:00Z',
    });
    const r = classifyStatus(
      {
        jobs: [row('backfill:14', 'failed', 4), row('backfill:15', 'done')],
        last_run_at: '2026-12-10T15:00:00Z',
      },
      '2026-12-10',
      new Date('2026-12-10T15:30:00Z'),
    );
    expect(r.level).toBe('ok');
  });
});
