// Keep-alive pings for the Supabase projects (free plan pauses after 7 idle days).
export type Target = { name: string; url: string; key: string };
export type PingResult = { name: string; ok: boolean; status: number };

/** Parse the KEEPALIVE_TARGETS secret. Invalid or missing input gives []; never throws. */
export function parseTargets(raw: string | undefined): Target[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const targets: Target[] = [];
  for (const item of data) {
    if (typeof item !== 'object' || item === null) continue;
    const { name, url, key } = item as Record<string, unknown>;
    if (
      typeof name === 'string' &&
      name &&
      typeof url === 'string' &&
      url &&
      typeof key === 'string' &&
      key
    ) {
      targets.push({ name, url, key });
    }
  }
  return targets;
}

async function ping(target: Target, fetchFn: typeof fetch): Promise<PingResult> {
  // A tiny RPC anon may call (migration 0063): anon cannot read any table.
  const url = `${target.url.replace(/\/+$/, '')}/rest/v1/rpc/keepalive`;
  let status = 0;
  // One immediate retry.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: {
          apikey: target.key,
          Authorization: `Bearer ${target.key}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
      status = res.status;
      if (res.ok) return { name: target.name, ok: true, status };
    } catch {
      status = 0;
    }
  }
  return { name: target.name, ok: false, status };
}

export function keepAlive(targets: Target[], fetchFn: typeof fetch): Promise<PingResult[]> {
  return Promise.all(targets.map((t) => ping(t, fetchFn)));
}
