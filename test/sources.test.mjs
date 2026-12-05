// Your own market data: providers, files, any MCP server, the slot routing, and the local technical read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { KEYED, fmp, alphavantage, twelvedata, eodhd, tiingo, finnhub, polygon } from '../dist/sources/providers.js';
import { files, mcpProvider, parseCsv } from '../dist/sources/local.js';
import { ask, askPrices, askHistory, askFundamentals, label, PROVIDERS } from '../dist/sources/registry.js';
import { parse, sourceFor, empty } from '../dist/sources/config.js';
import { getKey, redact } from '../dist/sources/keys.js';
import { technicalRead, readText, rsi, sma } from '../dist/sources/technical.js';
import { SLOTS } from '../dist/sources/types.js';

const KEY = 'sk-test-0123456789';

/** A fetch that answers by URL substring and records what was asked. */
function fakeFetch(routes) {
  const seen = [];
  const f = async (url, init) => {
    seen.push({ url: String(url), headers: init?.headers ?? {} });
    for (const [part, body] of routes) {
      if (String(url).includes(part)) {
        const status = typeof body === 'object' && body?.__status ? body.__status : 200;
        return new Response(JSON.stringify(body), { status });
      }
    }
    return new Response('not found', { status: 404 });
  };
  f.seen = seen;
  return f;
}

const ctx = (fetch, settings = {}) => ({ key: KEY, settings, fetch });

test('every provider says which slots it fills, all of them real slots', () => {
  for (const p of PROVIDERS) {
    assert.ok(p.slots.length, p.id);
    for (const s of p.slots) {
      assert.ok(SLOTS.includes(s), `${p.id}: ${s}`);
      assert.equal(typeof p[s], 'function', `${p.id} claims ${s} but has no method`);
    }
  }
  assert.deepEqual(KEYED.map((p) => p.id), ['fmp', 'alphavantage', 'twelvedata', 'eodhd', 'tiingo', 'finnhub', 'polygon']);
  assert.ok(KEYED.every((p) => p.needsKey && p.keyEnv && p.keyUrl?.startsWith('https://')));
});

test('FMP: quote, daily history and fundamentals with peers', async () => {
  const f = fakeFetch([
    ['/stable/quote?', [{ symbol: 'AAPL', name: 'Apple Inc.', price: 237.5, changePercentage: -1.25, timestamp: 1764950400 }]],
    ['/stable/historical-price-eod/full', [
      { symbol: 'AAPL', date: '2026-12-04', open: 240, high: 241, low: 236, close: 237.5, volume: 5e7 },
      { symbol: 'AAPL', date: '2026-12-03', open: 238, high: 241, low: 237, close: 240, volume: 4e7 }]],
    ['/stable/ratios-ttm', [{ grossProfitMarginTTM: 0.46, operatingProfitMarginTTM: 0.31, netProfitMarginTTM: 0.24, priceToEarningsRatioTTM: 36.1 }]],
    ['/stable/key-metrics-ttm', [{ returnOnInvestedCapitalTTM: 0.52, evToEBITDATTM: 26.4, freeCashFlowYieldTTM: 0.029 }]],
    ['/stable/financial-growth', [{ revenueGrowth: 0.064 }]],
    ['/stable/stock-peers', [{ symbol: 'MSFT' }, { symbol: 'GOOGL' }]],
  ]);
  const [qt] = await fmp.prices(ctx(f), ['AAPL']);
  assert.equal(qt.price, 237.5);
  assert.equal(qt.change_pct, -1.25);
  const bars = await fmp.history(ctx(f), 'AAPL', { days: 30 });
  assert.deepEqual(bars.map((b) => b.date), ['2026-12-03', '2026-12-04'], 'oldest first');
  const fu = await fmp.fundamentals(ctx(f), 'AAPL');
  assert.equal(fu.pe, 36.1);
  assert.equal(fu.roic, 0.52);
  assert.equal(fu.revenue_growth, 0.064);
  assert.deepEqual(fu.peers, ['MSFT', 'GOOGL']);
  assert.ok(f.seen.every((s) => s.url.startsWith('https://financialmodelingprep.com/stable/')));
});

test('Alpha Vantage: quote, history and the rate-limit note as an error', async () => {
  const f = fakeFetch([
    ['GLOBAL_QUOTE', { 'Global Quote': { '01. symbol': 'IBM', '05. price': '221.10', '07. latest trading day': '2026-12-04', '10. change percent': '0.84%' } }],
    ['TIME_SERIES_DAILY', { 'Time Series (Daily)': { '2099-01-02': { '1. open': '1', '2. high': '2', '3. low': '0.5', '4. close': '1.5', '5. volume': '10' } } }],
    ['OVERVIEW', { Note: 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.' }],
  ]);
  const [qt] = await alphavantage.prices(ctx(f), ['IBM']);
  assert.equal(qt.price, 221.1);
  assert.equal(qt.change_pct, 0.84);
  assert.equal((await alphavantage.history(ctx(f), 'IBM', { days: 30 }))[0].close, 1.5);
  await assert.rejects(alphavantage.fundamentals(ctx(f), 'IBM'), /alphavantage: .*rate limit/);
});

test('Twelve Data, EODHD, Tiingo, Finnhub and Polygon read their own shapes', async () => {
  const f = fakeFetch([
    ['api.twelvedata.com/quote', { symbol: 'MSFT', close: '410.2', percent_change: '0.5', currency: 'USD' }],
    ['api.twelvedata.com/time_series', { values: [{ datetime: '2099-01-03', close: '2' }, { datetime: '2099-01-02', close: '1' }] }],
    ['eodhd.com/api/real-time/NESN.SW', { code: 'NESN.SW', close: 78.4, change_p: -0.3, timestamp: 1764950400 }],
    ['eodhd.com/api/fundamentals/NESN.SW', { General: { Name: 'Nestle' }, Highlights: { PERatio: 18.2, ProfitMargin: 0.11 }, Valuation: { EnterpriseValueEbitda: 13.1 } }],
    ['api.tiingo.com/iex/', [{ ticker: 'aapl', last: 101, prevClose: 100, timestamp: '2026-12-04T20:00:00Z' }]],
    ['finnhub.io/api/v1/stock/metric', { metric: { peTTM: 30, grossMarginTTM: 45, roiTTM: 40 } }],
    ['finnhub.io/api/v1/stock/peers', ['AAPL', 'DELL', 'HPQ']],
    ['api.polygon.io/v2/aggs/ticker/AAPL/range', { results: [{ t: Date.UTC(2099, 0, 2), o: 1, h: 2, l: 0.5, c: 1.5, v: 9 }] }],
  ]);
  assert.equal((await twelvedata.prices(ctx(f), ['MSFT']))[0].price, 410.2);
  assert.deepEqual((await twelvedata.history(ctx(f), 'MSFT', { days: 10 })).map((b) => b.close), [1, 2]);
  assert.equal((await eodhd.prices(ctx(f), ['NESN.SW']))[0].price, 78.4);
  const ne = await eodhd.fundamentals(ctx(f), 'NESN.SW');
  assert.equal(ne.pe, 18.2);
  assert.equal(ne.ev_ebitda, 13.1);
  const ti = await tiingo.prices(ctx(f), ['AAPL']);
  assert.equal(ti[0].symbol, 'AAPL');
  assert.equal(Math.round(ti[0].change_pct), 1);
  const fh = await finnhub.fundamentals(ctx(f), 'AAPL');
  assert.equal(fh.gross_margin, 0.45, 'Finnhub percents become fractions');
  assert.deepEqual(fh.peers, ['DELL', 'HPQ'], 'the company itself is not its own peer');
  assert.equal((await polygon.history(ctx(f), 'AAPL', { days: 10 }))[0].date, '2099-01-02');
  // Header-keyed providers keep the key out of the URL.
  for (const s of f.seen.filter((x) => /tiingo|finnhub/.test(x.url))) assert.ok(!s.url.includes(KEY), s.url);
});

test('EODHD takes a bare ticker as a US one', async () => {
  const f = fakeFetch([['eodhd.com/api/eod/AAPL.US', [{ date: '2099-01-02', close: 1 }]]]);
  assert.equal((await eodhd.history(ctx(f), 'AAPL', { days: 5 })).length, 1);
});

test('a refused key and a provider error never echo the key', async () => {
  const f = fakeFetch([['quote', { __status: 401 }], ['time_series', { status: 'error', message: `bad apikey ${KEY}` }]]);
  await assert.rejects(fmp.prices(ctx(f), ['AAPL']), /refused the key/);
  const err = await twelvedata.history(ctx(f), 'X', { days: 5 }).catch((e) => e);
  assert.match(err.message, /twelvedata/);
  const g = fakeFetch([]);
  const boom = async () => { throw new Error(`ECONNRESET ${KEY}`); };
  const e2 = await fmp.prices({ ...ctx(g), fetch: boom }, ['AAPL']).catch((e) => e);
  assert.ok(!e2.message.includes(KEY), e2.message);
  assert.equal(redact(`x ${KEY} y`, KEY), 'x •••• y');
});

test('files: CSV per symbol, latest close as the price, no paths outside the folder', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'antevo-files-'));
  await writeFile(join(dir, 'NESN.SW.csv'), 'Date;Open;High;Low;Close;Volume\n2099-01-02;80;81;79;80;100\n2099-01-03;80;82;79;81.6;120\n');
  await writeFile(join(dir, 'fundamentals.json'), JSON.stringify({ 'NESN.SW': { pe: 18, net_margin: 0.11 } }));
  const c = { settings: { dir }, fetch };
  const [qt] = await files.prices(c, ['NESN.SW']);
  assert.equal(qt.price, 81.6);
  assert.equal(Math.round(qt.change_pct * 10) / 10, 2);
  assert.equal((await files.history(c, 'NESN.SW', { days: 10 })).length, 2);
  assert.equal((await files.fundamentals(c, 'NESN.SW')).pe, 18);
  await assert.rejects(files.history(c, '../etc/passwd', { days: 10 }), /not a symbol/);
  await assert.rejects(files.history(c, 'NOPE', { days: 10 }), /no file for NOPE/);
});

test('CSV: header names in any case, adjusted close preferred', () => {
  const bars = parseCsv('date,open,high,low,close,adj close,volume\n2099-01-03,1,1,1,10,9,5\n2099-01-02,1,1,1,8,7,5\n');
  assert.deepEqual(bars.map((b) => [b.date, b.close]), [['2099-01-02', 7], ['2099-01-03', 9]]);
  assert.throws(() => parseCsv('when,value\n1,2\n'), /date column and a close column/);
});

test('any MCP server: the tools named, its structured answer read, its own bearer key only', async () => {
  const calls = [];
  const call = async (url, key, tool, args) => {
    calls.push({ url, key, tool, args });
    if (tool === 'bars') return { structuredContent: { bars: [{ date: '2099-01-03', close: 2 }, { date: '2099-01-02', close: 1 }] } };
    if (tool === 'quotes') return { content: [{ type: 'text', text: JSON.stringify([{ symbol: 'X', price: '3.5' }]) }] };
    return { isError: true, content: [{ type: 'text', text: 'nope' }] };
  };
  const p = mcpProvider(call);
  const settings = { url: 'https://data.example/mcp', tools: { history: 'bars', prices: 'quotes', fundamentals: 'ratios' } };
  const c = { key: 'mine', settings, fetch };
  assert.deepEqual((await p.history(c, 'X', { days: 5 })).map((b) => b.close), [1, 2]);
  assert.equal((await p.prices(c, ['X']))[0].price, 3.5);
  await assert.rejects(p.fundamentals(c, 'X'), /mcp: nope/);
  assert.deepEqual(calls[0], { url: 'https://data.example/mcp', key: 'mine', tool: 'bars', args: { symbol: 'X', days: 5 } });
});

test('slots: Antevo unless a source was added and set; Antevo answers null', async () => {
  const c = parse(JSON.stringify({ slots: { history: 'fmp', prices: 'fmp', fundamentals: 'antevo' }, providers: { fmp: {} } }));
  assert.equal(sourceFor(c, 'history'), 'fmp');
  assert.equal(sourceFor(c, 'fundamentals'), 'antevo');
  assert.equal(sourceFor(parse('{"slots":{"history":"tiingo"},"providers":{}}'), 'history'), 'antevo', 'a source never added is not used');
  assert.equal(await askFundamentals('AAPL', { config: c }), null);
  assert.equal(await askPrices(['AAPL'], { config: empty() }), null);
});

test('asking a source labels the answer with it, and a missing key is said', async () => {
  const c = parse(JSON.stringify({ slots: { prices: 'fmp', history: 'twelvedata' }, providers: { fmp: {}, twelvedata: {} } }));
  const f = fakeFetch([['/stable/quote?', [{ symbol: 'AAPL', price: 1 }]]]);
  const a = await askPrices(['AAPL'], { config: c, fetch: f, key: async () => KEY, cache: false });
  assert.equal(a.source, 'fmp');
  assert.match(label(a), /^Source: Financial Modeling Prep \(your key\) · \d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  await assert.rejects(askHistory('AAPL', 30, { config: c, fetch: f, key: async () => undefined, cache: false }), /no key: antevo sources add twelvedata/);
  await assert.rejects(ask('fundamentals', ['AAPL'], { config: c, use: 'twelvedata', key: async () => KEY, cache: false }), /does not fill fundamentals/);
});

test('keys: the environment first, ANTEVO_<ID>_KEY before the provider\'s usual name', async () => {
  assert.deepEqual(await getKey('fmp', 'FMP_API_KEY', { ANTEVO_FMP_KEY: 'a', FMP_API_KEY: 'b' }), { key: 'a', where: 'env' });
  assert.deepEqual(await getKey('fmp', 'FMP_API_KEY', { FMP_API_KEY: 'b' }), { key: 'b', where: 'env' });
});

// ---- the technical read

function series(n, f) {
  const out = [];
  const start = Date.UTC(2097, 0, 1);
  for (let i = 0; i < n; i++) out.push({ date: new Date(start + i * 86_400_000).toISOString().slice(0, 10), close: f(i) });
  return out;
}

test('indicators: averages and RSI on known series', () => {
  assert.equal(sma([1, 2, 3, 4], 2), 3.5);
  assert.equal(sma([1], 2), undefined);
  assert.equal(rsi(Array.from({ length: 30 }, (_, i) => i + 1)), 100, 'only gains');
  const zig = Array.from({ length: 60 }, (_, i) => 100 + (i % 2 ? 1 : -1));
  assert.ok(Math.abs(rsi(zig) - 50) < 5, 'even gains and losses sit near 50');
});

test('a steady climb reads as trending up, a fall as down, against a benchmark', () => {
  const up = series(300, (i) => 100 * 1.002 ** i + Math.sin(i) * 0.3);
  const down = series(300, (i) => 100 * 0.998 ** i + Math.sin(i) * 0.3);
  const r = technicalRead(up, { symbol: 'BENCH', bars: down });
  assert.equal(r.trend, 'up');
  assert.match(r.regime, /^trending up/);
  assert.ok(r.vsBenchmark.y1 > 0);
  assert.equal(technicalRead(down).trend, 'down');
  assert.equal(technicalRead(series(20, (i) => 100 + i)).trend, 'too little history');
});

test('the read in words: levels from the person\'s source, its label, and never a call', () => {
  const r = technicalRead(series(300, (i) => 100 * 1.001 ** i));
  const text = readText('NESN.SW', r, 'Source: Your files (your source) · 2099-01-01 00:00 UTC');
  assert.match(text, /^NESN\.SW · technical read/);
  assert.match(text, /Last close\s+\d/);
  assert.match(text, /Source: Your files/);
  assert.match(text, /not a call to buy or sell/);
  assert.doesNotMatch(text.replace('not a call to buy or sell', ''), /\b(buy|sell|backtest)\b/i);
});
