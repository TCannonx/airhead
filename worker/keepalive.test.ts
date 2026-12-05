// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { keepAlive, parseTargets } from './keepalive.ts';

const target = { name: 'dev', url: 'https://x.supabase.co', key: 'k' };
const res = (status: number) => new Response(null, { status });

describe('parseTargets', () => {
  it('returns [] for missing or invalid input', () => {
    expect(parseTargets(undefined)).toEqual([]);
    expect(parseTargets('not json')).toEqual([]);
    expect(parseTargets('{"a":1}')).toEqual([]);
  });
  it('parses valid targets and drops incomplete ones', () => {
    expect(parseTargets(JSON.stringify([target]))).toEqual([target]);
    expect(parseTargets(JSON.stringify([target, { name: 'live', url: 'u' }, null]))).toEqual([
      target,
    ]);
  });
});

describe('keepAlive', () => {
  it('calls the keepalive RPC with the key', async () => {
    const f = vi.fn().mockResolvedValue(res(200));
    const out = await keepAlive([target], f as unknown as typeof fetch);
    expect(out).toEqual([{ name: 'dev', ok: true, status: 200 }]);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://x.supabase.co/rest/v1/rpc/keepalive');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      apikey: 'k',
      Authorization: 'Bearer k',
      'Content-Type': 'application/json',
    });
    expect(init.body).toBe('{}');
  });
  it('retries once after a 500', async () => {
    const f = vi.fn().mockResolvedValueOnce(res(500)).mockResolvedValueOnce(res(200));
    const out = await keepAlive([target], f as unknown as typeof fetch);
    expect(out[0]).toEqual({ name: 'dev', ok: true, status: 200 });
  });
  it('fails after two 500s', async () => {
    const f = vi.fn().mockResolvedValue(res(500));
    const out = await keepAlive([target], f as unknown as typeof fetch);
    expect(out[0]).toEqual({ name: 'dev', ok: false, status: 500 });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('reports status 0 when fetch throws', async () => {
    const f = vi.fn().mockRejectedValue(new Error('net'));
    const out = await keepAlive([target], f as unknown as typeof fetch);
    expect(out[0]).toEqual({ name: 'dev', ok: false, status: 0 });
  });
});
