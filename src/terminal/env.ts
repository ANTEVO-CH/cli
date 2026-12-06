/**
 * What a panel reaches outside itself: the person's own market data, and
 * Antevo's servers. Both are interfaces so the screen can be drawn in a test,
 * or with made-up demo data, without a key, a file or a network.
 */
import { connect, explainRefusal, textOf } from '../client.js';
import type { ServerName } from '../config.js';
import { loadSources, sourceFor, type SourcesConfig } from '../sources/config.js';
import { askFundamentals, askHistory, askPrices, label, provider, type Answer } from '../sources/registry.js';
import type { Bar, Fundamentals, Quote, Slot } from '../sources/types.js';

export interface Data {
  /** Who fills a slot, in words: a source's name, or "Antevo". */
  from(slot: Slot): string;
  /** True when the person's own source fills it. */
  own(slot: Slot): boolean;
  prices(symbols: string[]): Promise<Answer<Quote[]> | null>;
  history(symbol: string, days: number): Promise<Answer<Bar[]> | null>;
  fundamentals(symbol: string): Promise<Answer<Fundamentals> | null>;
  /** The label that goes under every figure. */
  label(a: Answer<unknown>): string;
  /** Symbols to start with, when the source can say (a folder of files can). */
  suggest?(): Promise<string[]>;
}

export async function realData(config?: SourcesConfig): Promise<Data> {
  const c = config ?? (await loadSources());
  const o = { config: c };
  return {
    from: (s) => { const id = sourceFor(c, s); return id === 'antevo' ? 'Antevo' : provider(id)?.name ?? id; },
    own: (s) => sourceFor(c, s) !== 'antevo',
    prices: (symbols) => askPrices(symbols, o),
    history: (symbol, days) => askHistory(symbol, days, o),
    fundamentals: (symbol) => askFundamentals(symbol, o),
    label,
    async suggest() {
      const dir = sourceFor(c, 'history') === 'files' ? c.providers.files?.dir : undefined;
      if (typeof dir !== 'string') return [];
      try {
        const { readdir } = await import('node:fs/promises');
        return (await readdir(dir)).filter((f) => /\.csv$/i.test(f)).map((f) => f.replace(/\.csv$/i, '')).sort().slice(0, 8);
      } catch { return []; }
    },
  };
}

export interface AntevoAnswer {
  /** The tool's structured answer, when it gave one. */
  s: any;
  text: string;
}

export interface Antevo {
  (server: ServerName, tool: string, args?: Record<string, unknown>): Promise<AntevoAnswer>;
  close(): Promise<void>;
}

/** One connection per server, opened when first used; answers kept five minutes. */
export function realAntevo(): Antevo {
  const clients = new Map<ServerName, Promise<any>>();
  const kept = new Map<string, { at: number; v: AntevoAnswer }>();
  const call = (async (server, tool, args = {}) => {
    const k = JSON.stringify([server, tool, args]);
    const hit = kept.get(k);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.v;
    try {
      if (!clients.has(server)) clients.set(server, connect(server));
      const client = await clients.get(server)!;
      const r: any = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 300_000 });
      const text = textOf(r);
      if (r?.isError) {
        // An error with a body (Wealth says which households to pick from) keeps it for the panel.
        let payload: any; try { payload = JSON.parse(text); } catch { /* words, not data */ }
        throw Object.assign(new Error(String(payload?.human_message ?? payload?.message ?? text).slice(0, 300) || `${tool} answered with an error`), { payload });
      }
      const v = { s: r?.structuredContent, text };
      kept.set(k, { at: Date.now(), v });
      return v;
    } catch (e) {
      clients.delete(server);
      throw explainRefusal(e, server);
    }
  }) as Antevo;
  call.close = async () => {
    for (const c of clients.values()) { try { await (await c).close(); } catch { /* already gone */ } }
    clients.clear();
  };
  return call;
}

export interface Env {
  data: Data;
  antevo: Antevo;
  now: () => Date;
  /** The household the book panels read, when the account has more than one. */
  household?: { id: string; name: string };
  /** Antevo's free company lookup: public routes, asked with no account and no token. */
  open?: (route: string, query: Record<string, string>) => Promise<any>;
}

/** One public GET on the free company lookup. Nothing but the question is sent. */
export async function companiesPublic(route: string, query: Record<string, string>): Promise<any> {
  const u = new URL(`https://api.antevo.ch/companies/public/${route}`);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: { Accept: 'application/json', 'User-Agent': 'antevo-cli' }, signal: AbortSignal.timeout(20_000) });
  if (r.status === 404) return {};
  if (!r.ok) throw new Error(`The company lookup answered ${r.status}. Try again in a moment.`);
  return r.json();
}
