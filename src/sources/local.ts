/**
 * Two sources that need no provider: the person's own files, and any MCP
 * server they point a slot at.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { num, tidy, daysAgo } from './http.js';
import { SLOTS, SourceError, type Bar, type Context, type Fundamentals, type Provider, type Quote, type Slot } from './types.js';

// ---- files -----------------------------------------------------------------------------------
//
// A folder of CSV files, one per instrument: <dir>/<SYMBOL>.csv with a header
// row naming at least date and close (open, high, low, volume, adj close are
// read when there). Comma or semicolon. The latest close is the price.
// Fundamentals, optionally, from <dir>/fundamentals.json: { "NESN.SW": { "pe": 19.2, ... } }
// in the field names of types.ts.

export function parseCsv(text: string): Bar[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const sep = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const head = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/["']/g, '').replace(/[\s_]+/g, ' '));
  const col = (...names: string[]) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const d = col('date', 'datetime', 'time', 'timestamp');
  const c = col('adj close', 'adjusted close', 'adjclose', 'close', 'price', 'last');
  if (d < 0 || c < 0) throw new Error('a CSV needs a header row with a date column and a close column');
  const o = col('open'), h = col('high'), l = col('low'), v = col('volume');
  const at = (cells: string[], i: number) => (i >= 0 ? num(cells[i]?.trim().replace(/"/g, '')) : undefined);
  return tidy(lines.slice(1).map((line) => {
    const cells = line.split(sep);
    return { date: (cells[d] ?? '').trim().replace(/"/g, ''), open: at(cells, o), high: at(cells, h), low: at(cells, l),
      close: at(cells, c), volume: at(cells, v) };
  }));
}

function dirOf(ctx: Context): string {
  const dir = ctx.settings.dir;
  if (typeof dir !== 'string' || !dir) throw new SourceError('files', 'no folder set: antevo sources add files --dir <folder>');
  return dir;
}

/** A symbol as a file name: no path separators or parent references. */
function safeName(symbol: string): string {
  if (!/^[A-Za-z0-9._^=-]{1,32}$/.test(symbol) || symbol.includes('..')) {
    throw new SourceError('files', `"${symbol}" is not a symbol a file can be named for`);
  }
  return symbol;
}

async function readBars(ctx: Context, symbol: string): Promise<Bar[]> {
  const path = join(dirOf(ctx), `${safeName(symbol)}.csv`);
  let text: string;
  try { text = await readFile(path, 'utf8'); } catch {
    throw new SourceError('files', `no file for ${symbol} (looked for ${path})`);
  }
  try { return parseCsv(text); } catch (e: any) { throw new SourceError('files', `${path}: ${e.message}`); }
}

export const files: Provider = {
  id: 'files', name: 'Your files', needsKey: false,
  slots: ['prices', 'history', 'fundamentals'],

  async prices(ctx, symbols) {
    const out: Quote[] = [];
    for (const s of symbols) {
      const bars = await readBars(ctx, s);
      const last = bars.at(-1), prev = bars.at(-2);
      if (last) out.push({ symbol: s, price: last.close, time: last.date,
        change_pct: prev ? ((last.close - prev.close) / prev.close) * 100 : undefined });
    }
    return out;
  },

  async history(ctx, symbol, ask) {
    const from = daysAgo(ask.days);
    return (await readBars(ctx, symbol)).filter((b) => b.date >= from);
  },

  async fundamentals(ctx, symbol) {
    const path = join(dirOf(ctx), 'fundamentals.json');
    let all: any;
    try { all = JSON.parse(await readFile(path, 'utf8')); } catch {
      throw new SourceError('files', `no fundamentals for ${symbol} (looked for ${path})`);
    }
    const f = all?.[symbol];
    if (!f || typeof f !== 'object') throw new SourceError('files', `${path} has nothing for ${symbol}`);
    return { ...f, symbol };
  },
};

// ---- any MCP server --------------------------------------------------------------------------
//
// settings: { "url": "https://…/mcp", "tools": { "prices": "get_quotes", "history": "get_bars",
//             "fundamentals": "get_ratios" } }
// Each tool is called with { symbols } / { symbol, days } / { symbol }, and its
// structured answer (or JSON text) is read as types.ts's shapes: a list of
// quotes or { quotes }, a list of bars or { bars }, one fundamentals object.
// The Antevo sign-in is never sent to it; a bearer key, when the server needs
// one, is the person's own (antevo sources add mcp asks for it).

export function mcpSlots(settings: Record<string, unknown>): Slot[] {
  const tools = (settings.tools ?? {}) as Record<string, unknown>;
  return SLOTS.filter((s) => typeof tools[s] === 'string' && tools[s]);
}

function answerOf(result: any): any {
  if (result?.isError) throw new SourceError('mcp', textOf(result).slice(0, 200) || 'the tool answered with an error');
  if (result?.structuredContent !== undefined) return result.structuredContent;
  const t = textOf(result);
  try { return JSON.parse(t); } catch { throw new SourceError('mcp', 'the tool answered with text, not data'); }
}

function textOf(result: any): string {
  return (result?.content ?? []).filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('\n');
}

export type McpCall = (url: string, key: string | undefined, tool: string, args: Record<string, unknown>) => Promise<any>;

export const realMcpCall: McpCall = async (url, key, tool, args) => {
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: key ? { headers: { Authorization: `Bearer ${key}` } } : undefined,
  });
  const client = new Client({ name: 'antevo-cli', version: '0.8.0' }, { capabilities: {} });
  await client.connect(transport);
  try { return await client.callTool({ name: tool, arguments: args }); } finally { await client.close(); }
};

export function mcpProvider(call: McpCall = realMcpCall): Provider {
  const go = async (ctx: Context, slot: Slot, args: Record<string, unknown>) => {
    const url = ctx.settings.url, tool = (ctx.settings.tools as any)?.[slot];
    if (typeof url !== 'string' || !url) throw new SourceError('mcp', 'no server set: antevo sources add mcp --url <address>');
    if (typeof tool !== 'string' || !tool) throw new SourceError('mcp', `no tool set for ${slot}`);
    try { return answerOf(await call(url, ctx.key, tool, args)); } catch (e: any) {
      throw e instanceof SourceError ? e : new SourceError('mcp', e?.message ?? String(e));
    }
  };
  return {
    id: 'mcp', name: 'Your MCP server', needsKey: false,
    slots: SLOTS,
    async prices(ctx, symbols) {
      const v = await go(ctx, 'prices', { symbols });
      const rows = Array.isArray(v) ? v : v?.quotes ?? [];
      return rows.filter((r: any) => num(r?.price) !== undefined).map((r: any) => ({ ...r, price: num(r.price)! }));
    },
    async history(ctx, symbol, ask) {
      const v = await go(ctx, 'history', { symbol, days: ask.days });
      const rows = Array.isArray(v) ? v : v?.bars ?? [];
      return tidy(rows.map((r: any) => ({ ...r, close: num(r.close) })));
    },
    async fundamentals(ctx, symbol): Promise<Fundamentals> {
      const v = await go(ctx, 'fundamentals', { symbol });
      return { ...(v ?? {}), symbol };
    },
  };
}
