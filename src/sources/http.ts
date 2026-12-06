/** Shared plumbing for the key-based providers. */
import { redact } from './keys.js';
import { SourceError, type Context } from './types.js';

/**
 * GET a provider URL and parse JSON. The key may be in the URL (most providers
 * want it as a query parameter), so every error message has it masked.
 */
export async function getJson(ctx: Context, provider: string, url: string, headers: Record<string, string> = {}): Promise<any> {
  let res: Response;
  try {
    res = await ctx.fetch(url, { headers: { Accept: 'application/json', ...headers } });
  } catch (e: any) {
    throw new SourceError(provider, redact(`could not reach it (${e?.message ?? e})`, ctx.key));
  }
  const body = await res.text();
  if (res.status === 401 || res.status === 403) {
    throw new SourceError(provider, `refused the key (HTTP ${res.status}): check it, or whether your plan covers this`);
  }
  if (res.status === 429) {
    throw new SourceError(provider, 'rate limit reached for your plan; try again later');
  }
  if (!res.ok) {
    throw new SourceError(provider, redact(`HTTP ${res.status}: ${body.slice(0, 200)}`, ctx.key));
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new SourceError(provider, redact(`answered with something other than JSON: ${body.slice(0, 120)}`, ctx.key));
  }
}

export function num(v: unknown): number | undefined {
  if (v === null || v === undefined || v === '' || v === 'None' || v === '-') return undefined;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/%$/, ''));
  return Number.isFinite(n) ? n : undefined;
}

/** The first of several field names a provider may use, as a number. */
export function pick(o: any, ...names: string[]): number | undefined {
  for (const n of names) {
    const v = num(o?.[n]);
    if (v !== undefined) return v;
  }
  return undefined;
}

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function daysAgo(days: number, now = new Date()): string {
  return isoDay(new Date(now.getTime() - days * 86_400_000));
}

/** Oldest first, one bar per date, closes only where the source gave one. */
export function tidy(bars: Array<{ date: string; close?: number } & Record<string, any>>): any[] {
  const seen = new Map<string, any>();
  for (const b of bars) {
    if (b && typeof b.date === 'string' && typeof b.close === 'number' && Number.isFinite(b.close)) {
      seen.set(b.date.slice(0, 10), { ...b, date: b.date.slice(0, 10) });
    }
  }
  return [...seen.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export const q = encodeURIComponent;
