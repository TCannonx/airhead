// Worker entry: static assets (with SPA fallback) plus a daily keep-alive cron.
import { keepAlive, parseTargets } from './keepalive.ts';

type Env = {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  KEEPALIVE_TARGETS?: string;
};
type ScheduledController = { scheduledTime: number; cron: string };
type ExecutionContext = { waitUntil: (promise: Promise<unknown>) => void };

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return env.ASSETS.fetch(request);
  },
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(
      keepAlive(parseTargets(env.KEEPALIVE_TARGETS), fetch).then((results) => {
        for (const r of results) console.log(`keepalive ${r.name}: ok=${r.ok} status=${r.status}`);
      }),
    );
  },
};
