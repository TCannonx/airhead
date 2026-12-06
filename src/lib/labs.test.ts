import { beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_USER_ID } from './auth/localAuth';
import { openUserDb } from './db/db';
import { updateSettingsData } from './db/settings';
import { INSIGHTS_LABS, LAB_KEYS, labRouteOpen, readLabs, setLab } from './labs';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);

beforeEach(async () => {
  await db().delete();
});

describe('labs (Task 20.1)', () => {
  it('readLabs(undefined) is all false', () => {
    const labs = readLabs(undefined);
    expect(Object.keys(labs)).toEqual([...LAB_KEYS]);
    expect(Object.values(labs).every((v) => v === false)).toBe(true);
  });

  it('only true counts', () => {
    const labs = readLabs({ labs: { scout: true, insights: 'yes' } });
    expect(labs.scout).toBe(true);
    expect(labs.insights).toBe(false);
    expect(readLabs({ labs: 'on' }).scout).toBe(false);
  });

  it('setLab merges and keeps the other keys in settings.data', async () => {
    await updateSettingsData(db(), U, { time_zone: 'Europe/Dublin', labs: { pages: true } });
    await setLab(db(), U, 'scout', true);
    await setLab(db(), U, 'pages', false);
    const row = await db().settings.get(U);
    expect(row?.data).toMatchObject({
      time_zone: 'Europe/Dublin',
      labs: { pages: false, scout: true },
    });
  });

  it('labRouteOpen: one Lab, or any of several (final review I2)', () => {
    const off = readLabs(undefined);
    expect(labRouteOpen('pages', off)).toBe(false);
    expect(labRouteOpen('pages', { ...off, pages: true })).toBe(true);
    expect(labRouteOpen(INSIGHTS_LABS, off)).toBe(false);
    expect(labRouteOpen(INSIGHTS_LABS, { ...off, scout: true, checkup: true })).toBe(false);
    for (const k of INSIGHTS_LABS)
      expect(labRouteOpen(INSIGHTS_LABS, { ...off, [k]: true })).toBe(true);
  });
});
