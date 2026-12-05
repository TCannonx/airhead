import { describe, expect, it } from 'vitest';
import { classifyStatus, jobLabel, type JobRow } from './systemStatus';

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
    const r = classifyStatus([row({}), row({ job: 'weekly_review' })], '2026-12-05');
    expect(r).toEqual({ level: 'ok', failing: [] });
  });

  it('warns, naming the job, when a failed job can still retry', () => {
    const r = classifyStatus(
      [row({ status: 'failed', attempts: 2, last_error: 'boom' })],
      '2026-12-05',
    );
    expect(r.level).toBe('warning');
    expect(r.failing).toEqual([{ job: 'morning_brief', error: 'boom' }]);
  });

  it('is an error after 4 failed attempts', () => {
    const r = classifyStatus(
      [row({ status: 'failed', attempts: 4, last_error: 'dead' })],
      '2026-12-05',
    );
    expect(r.level).toBe('error');
    expect(r.failing).toEqual([{ job: 'morning_brief', error: 'dead' }]);
  });

  it('is an error when a job failed on two different dates', () => {
    const r = classifyStatus(
      [
        row({ status: 'failed', attempts: 1, local_date: '2026-12-04' }),
        row({ status: 'failed', attempts: 1, local_date: '2026-12-05' }),
      ],
      '2026-12-05',
    );
    expect(r.level).toBe('error');
  });

  it('is ok when a failure yesterday was followed by a done today', () => {
    const r = classifyStatus(
      [
        row({ status: 'failed', attempts: 4, local_date: '2026-12-04' }),
        row({ status: 'done', local_date: '2026-12-05' }),
      ],
      '2026-12-05',
    );
    expect(r).toEqual({ level: 'ok', failing: [] });
  });

  it('ignores running rows and failures older than a day that can no longer retry', () => {
    const r = classifyStatus(
      [
        row({ status: 'running' }),
        row({ job: 'slip', status: 'failed', local_date: '2026-12-02' }),
      ],
      '2026-12-05',
    );
    expect(r.level).toBe('ok');
  });
});

describe('jobLabel', () => {
  it('maps known jobs to plain words and tidies unknown ones', () => {
    expect(jobLabel('morning_brief')).toBe('Morning brief');
    expect(jobLabel('some_new_job')).toBe('Some new job');
  });
});
