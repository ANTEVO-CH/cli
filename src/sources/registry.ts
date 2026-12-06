/**
 * Which source fills a slot, and asking it — with a small cache so a free or
 * cheap plan's call limit lasts the day.
 *
 * Cache: ~/.antevo/cache, one file per answer, kept for a minute (prices),
 * twelve hours (history) or a week (fundamentals). The cache holds the
 * person's own data under their own licence, on their own machine, like
 * everything else here.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONFIG_DIR } from '../config.js';
import { getKey } from './keys.js';
import { KEYED } from './providers.js';
import { files, mcpProvider, mcpSlots } from './local.js';
import { loadSources, sourceFor, type SourcesConfig } from './config.js';
import { SourceError, type Bar, type Fundamentals, type Provider, type Quote, type Slot } from './types.js';

export const PROVIDERS: Provider[] = [...KEYED, files, mcpProvider()];

export function provider(id: string): Provider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

/** The slots a configured provider can fill (for MCP, the tools it was given). */
export function slotsOf(p: Provider, settings: Record<string, unknown> = {}): readonly Slot[] {
  return p.id === 'mcp' ? mcpSlots(settings) : p.slots;
}

export const TTL: Record<Slot, number> = { prices: 60, history: 12 * 3600, fundamentals: 7 * 86400 };
const CACHE_DIR = join(CONFIG_DIR, 'cache');

export interface Answer<T> {
  data: T;
  /** Provider id, for the label on every figure. */
  source: string;
  sourceName: string;
  cached: boolean;
  /** When the source was asked (ISO). */
  asked: string;
}

export interface AskOptions {
  config?: SourcesConfig;
  fetch?: typeof fetch;
  key?: (p: Provider) => Promise<string | undefined>;
  cache?: boolean;
  /** Ask this provider, whatever the slot is set to (antevo sources test). */
  use?: string;
}

async function cached<T>(name: string, ttl: number): Promise<{ data: T; asked: string } | null> {
  try {
    const v = JSON.parse(await readFile(join(CACHE_DIR, name), 'utf8'));
    return Date.now() - Date.parse(v.asked) < ttl * 1000 ? v : null;
  } catch { return null; }
}

async function keep(name: string, v: unknown): Promise<void> {
  try {
    await mkdir(CACHE_DIR, { recursive: true, mode: 0o700 });
    await writeFile(join(CACHE_DIR, name), JSON.stringify(v), { mode: 0o600 });
  } catch { /* a cache that cannot be written is only slower */ }
}

/**
 * Ask whoever fills `slot`. Returns null when that is Antevo: the caller then
 * uses the panel's Antevo tools, which have their own rules (no price levels).
 */
export async function ask<T>(slot: Slot, args: unknown[], opts: AskOptions = {}): Promise<Answer<T> | null> {
  const config = opts.config ?? (await loadSources());
  const id = opts.use ?? sourceFor(config, slot);
  if (id === 'antevo') return null;
  const p = provider(id);
  if (!p) throw new Error(`unknown source "${id}" in sources.json`);
  const settings = config.providers[id] ?? {};
  if (!slotsOf(p, settings).includes(slot)) {
    throw new SourceError(id, `does not fill ${slot}${p.id === 'mcp' ? ' (no tool set for it)' : ' on its plans this CLI reads'}`);
  }
  const key = await (opts.key ?? (async (pr) => (await getKey(pr.id, pr.keyEnv))?.key))(p);
  if (p.needsKey && !key) throw new SourceError(id, `no key: antevo sources add ${id}`);

  const name = createHash('sha256').update(JSON.stringify([id, slot, args, settings])).digest('hex').slice(0, 32) + '.json';
  if (opts.cache !== false) {
    const hit = await cached<T>(name, TTL[slot]);
    if (hit) return { data: hit.data, source: id, sourceName: p.name, cached: true, asked: hit.asked };
  }
  const ctx = { key, settings, fetch: opts.fetch ?? fetch };
  const fn = (p as any)[slot] as ((...a: any[]) => Promise<T>) | undefined;
  if (!fn) throw new SourceError(id, `does not fill ${slot}`);
  const data = await fn.call(p, ctx, ...args);
  const asked = new Date().toISOString();
  if (opts.cache !== false) await keep(name, { data, asked });
  return { data, source: id, sourceName: p.name, cached: false, asked };
}

export const askPrices = (symbols: string[], o?: AskOptions) => ask<Quote[]>('prices', [symbols], o);
export const askHistory = (symbol: string, days: number, o?: AskOptions) => ask<Bar[]>('history', [symbol, { days }], o);
export const askFundamentals = (symbol: string, o?: AskOptions) => ask<Fundamentals>('fundamentals', [symbol], o);

/** The label that goes with every figure from a person's own source. */
export function label(a: Answer<unknown>): string {
  const when = a.asked.slice(0, 16).replace('T', ' ');
  return `Source: ${a.sourceName} (your ${a.source === 'files' || a.source === 'mcp' ? 'source' : 'key'}) · ${when} UTC${a.cached ? ' · from cache' : ''}`;
}
