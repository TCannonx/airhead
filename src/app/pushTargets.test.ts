import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isValidElement } from 'react';
import { matchRoutes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { labRouteOpen, readLabs, type LabKey } from '../lib/labs';
import { LabRoute } from './LabRoute';
import { routes } from './routes';

/**
 * Every in-app path a server function can put in a push notification (Stage 2 final review,
 * Recommendation). `gatedBy` names the Lab that gates the job sending it, when there is one: such
 * a push may only open a page that Lab opens.
 */
const PUSH_TARGETS: { url: string; from: string; gatedBy?: LabKey }[] = [
  { url: '/today', from: 'morning brief, evening review, checklist, slip, digests, scout' },
  { url: '/calendar', from: 'event reminders (scheduler-tick)' },
  { url: '/library/item/:id', from: 'slip and plan nudges (scheduler-tick, plan-day)' },
  { url: '/work', from: 'leave run-out (scheduler-tick)' },
  { url: '/insights', from: 'weekly review (weekly-review)', gatedBy: 'weekly_review' },
  { url: '/settings', from: 'test push (send-push)' },
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

/** In-app paths in `url:` fields (and digest round-ups) of the function sources. */
function pushUrlsInSource(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of sourceFiles('supabase/functions')) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!/\burl:|digestRoundUp\(/.test(line)) continue;
      for (const m of line.matchAll(/(['`])(\/[^'`]*)\1/g)) {
        const url = (m[2] ?? '').replace(/\$\{[^}]+\}/g, ':id');
        found.set(url, [...(found.get(url) ?? []), file]);
      }
    }
  }
  return found;
}

/** The Lab(s) a path's route is gated by, or null for a core route; undefined when nothing matches. */
function routeGate(url: string): LabKey | readonly LabKey[] | null | undefined {
  const matches = matchRoutes(routes, url.replace(':id', '00000000-0000-4000-8000-000000000001'));
  const leaf = matches?.at(-1)?.route;
  if (!leaf || leaf.path === '*') return undefined;
  const el = leaf.element;
  if (isValidElement<{ lab: LabKey | readonly LabKey[] }>(el) && el.type === LabRoute) {
    return el.props.lab;
  }
  return null;
}

describe('push notification targets (Stage 2 final review)', () => {
  it('the list matches every in-app url the server functions send', () => {
    const found = pushUrlsInSource();
    expect([...found.keys()].sort()).toEqual(PUSH_TARGETS.map((t) => t.url).sort());
  });

  it.each(PUSH_TARGETS)('$url resolves to a real page', ({ url }) => {
    expect(routeGate(url)).not.toBeUndefined();
  });

  it.each(PUSH_TARGETS)(
    '$url does not end on the Labs page with default Labs, unless its job is gated',
    ({ url, gatedBy }) => {
      const gate = routeGate(url);
      const defaults = readLabs(undefined);
      if (gate === null || gate === undefined) return; // core route (or caught above)
      if (gatedBy) {
        // The job runs only with its Lab on, and then the page must open.
        expect(labRouteOpen(gate, { ...defaults, [gatedBy]: true })).toBe(true);
      } else {
        expect(labRouteOpen(gate, defaults)).toBe(true);
      }
    },
  );

  it('the weekly review job is gated by its Lab on the server', () => {
    const tick = readFileSync('supabase/functions/scheduler-tick/tick.ts', 'utf8');
    expect(tick).toMatch(/labOn\(u\.settings, 'weekly_review'\)/);
  });
});
