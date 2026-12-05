/**
 * ~/.antevo/sources.json: which source fills each slot, and each source's
 * settings. Never a key: keys live in keys.ts.
 *
 *   {
 *     "slots": { "history": "fmp", "fundamentals": "fmp", "prices": "fmp" },
 *     "providers": {
 *       "fmp": {},
 *       "files": { "dir": "/Users/me/market-data" },
 *       "mcp": { "url": "https://my-data.example/mcp", "tools": { "history": "get_bars" } }
 *     }
 *   }
 *
 * A slot with no entry, or "antevo", is filled by Antevo.
 *
 * JSON rather than TOML: the CLI has one dependency and a config parser is
 * not worth a second.
 */
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONFIG_DIR } from '../config.js';
import { SLOTS, type Slot } from './types.js';

export const SOURCES_PATH = join(CONFIG_DIR, 'sources.json');

export interface SourcesConfig {
  slots: Partial<Record<Slot, string>>;
  providers: Record<string, Record<string, unknown>>;
}

export function empty(): SourcesConfig {
  return { slots: {}, providers: {} };
}

export function parse(text: string): SourcesConfig {
  const raw = JSON.parse(text);
  const out = empty();
  if (raw && typeof raw === 'object') {
    for (const s of SLOTS) {
      const v = raw.slots?.[s];
      if (typeof v === 'string' && v) out.slots[s] = v;
    }
    for (const [k, v] of Object.entries(raw.providers ?? {})) {
      if (v && typeof v === 'object' && !Array.isArray(v)) out.providers[k] = v as Record<string, unknown>;
    }
  }
  return out;
}

export async function loadSources(path = SOURCES_PATH): Promise<SourcesConfig> {
  try { return parse(await readFile(path, 'utf8')); } catch (e: any) {
    if (e?.code === 'ENOENT') return empty();
    throw new Error(`${path} is not valid JSON: ${e?.message ?? e}`);
  }
}

export async function saveSources(c: SourcesConfig, path = SOURCES_PATH): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
  await writeFile(path, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 });
  await chmod(path, 0o600);
}

/** Who fills a slot: a provider id, or 'antevo'. */
export function sourceFor(c: SourcesConfig, slot: Slot): string {
  const v = c.slots[slot];
  return v && v !== 'antevo' && v in c.providers ? v : 'antevo';
}

/**
 * Add a source (or change its settings). A first source takes every slot it
 * can fill that is still Antevo's; a slot someone else fills is left alone.
 * Returns the slots it took.
 */
export function adopt(c: SourcesConfig, id: string, settings: Record<string, unknown>, fills: readonly Slot[]): Slot[] {
  c.providers[id] = settings;
  const took: Slot[] = [];
  for (const s of fills) {
    if (sourceFor(c, s) === 'antevo') { c.slots[s] = id; took.push(s); }
  }
  return took;
}
