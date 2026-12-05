/**
 * The key-based market-data providers.
 *
 * Each adapter says which slots it fills and turns the provider's answer into
 * the shapes in types.ts. Where a provider keeps a slot behind a paid add-on
 * (Tiingo's fundamentals, Finnhub's candles, Twelve Data's statistics) the
 * adapter does not claim the slot; the terminal then says the slot comes from
 * Antevo, or from another source the person picks.
 *
 * Field names are read tolerantly (several spellings, strings or numbers):
 * providers rename fields between API versions and a terminal that breaks on
 * a rename is worse than one that shows a gap.
 */
import { daysAgo, getJson, num, pick, q, tidy } from './http.js';
import { SourceError, type Bar, type Context, type Fundamentals, type Provider, type Quote } from './types.js';

const pct = (v: unknown) => num(v);
/** A ratio a provider gives in percent (25.1) as a fraction (0.251). */
const fromPct = (v: number | undefined) => (v === undefined ? undefined : v / 100);

// ---- Financial Modeling Prep (the stable API) ----------------------------------------------

const FMP = 'https://financialmodelingprep.com/stable';

export const fmp: Provider = {
  id: 'fmp', name: 'Financial Modeling Prep', keyEnv: 'FMP_API_KEY', needsKey: true,
  keyUrl: 'https://site.financialmodelingprep.com/developer/docs',
  slots: ['prices', 'history', 'fundamentals'],

  async prices(ctx, symbols) {
    const out: Quote[] = [];
    for (const s of symbols) {
      const rows = await getJson(ctx, 'fmp', `${FMP}/quote?symbol=${q(s)}&apikey=${q(ctx.key!)}`);
      fmpError(rows);
      for (const r of Array.isArray(rows) ? rows : []) {
        const price = num(r.price);
        if (price === undefined) continue;
        out.push({ symbol: r.symbol ?? s, name: r.name, price,
          change_pct: pick(r, 'changePercentage', 'changesPercentage'),
          time: r.timestamp ? new Date(Number(r.timestamp) * 1000).toISOString() : undefined });
      }
    }
    return out;
  },

  async history(ctx, symbol, ask) {
    const rows = await getJson(ctx, 'fmp',
      `${FMP}/historical-price-eod/full?symbol=${q(symbol)}&from=${daysAgo(ask.days)}&apikey=${q(ctx.key!)}`);
    fmpError(rows);
    const list = Array.isArray(rows) ? rows : rows?.historical ?? [];
    return tidy(list.map((r: any) => ({ date: r.date, open: num(r.open), high: num(r.high), low: num(r.low),
      close: num(r.adjClose) ?? num(r.close), volume: num(r.volume) })));
  },

  async fundamentals(ctx, symbol) {
    const k = q(ctx.key!), s = q(symbol);
    const [ratios, metrics, growth, peers] = await Promise.all([
      getJson(ctx, 'fmp', `${FMP}/ratios-ttm?symbol=${s}&apikey=${k}`),
      getJson(ctx, 'fmp', `${FMP}/key-metrics-ttm?symbol=${s}&apikey=${k}`),
      getJson(ctx, 'fmp', `${FMP}/financial-growth?symbol=${s}&limit=1&apikey=${k}`),
      getJson(ctx, 'fmp', `${FMP}/stock-peers?symbol=${s}&apikey=${k}`).catch(() => []),
    ]);
    fmpError(ratios);
    const r = first(ratios), m = first(metrics), g = first(growth);
    return {
      symbol,
      revenue_growth: pick(g, 'revenueGrowth'),
      gross_margin: pick(r, 'grossProfitMarginTTM'),
      operating_margin: pick(r, 'operatingProfitMarginTTM'),
      net_margin: pick(r, 'netProfitMarginTTM'),
      roic: pick(m, 'returnOnInvestedCapitalTTM', 'roicTTM'),
      roe: pick(m, 'returnOnEquityTTM') ?? pick(r, 'returnOnEquityTTM'),
      pe: pick(r, 'priceToEarningsRatioTTM', 'peRatioTTM'),
      ev_ebitda: pick(m, 'evToEBITDATTM', 'enterpriseValueOverEBITDATTM') ?? pick(r, 'enterpriseValueMultipleTTM'),
      fcf_yield: pick(m, 'freeCashFlowYieldTTM'),
      peers: (Array.isArray(peers) ? peers : []).map((p: any) => (typeof p === 'string' ? p : p?.symbol)).filter(Boolean).slice(0, 8),
    };
  },
};

function first(v: any): any {
  return Array.isArray(v) ? v[0] ?? {} : v ?? {};
}

function fmpError(v: any): void {
  const msg = v?.['Error Message'] ?? v?.error;
  if (msg) throw new SourceError('fmp', String(msg).slice(0, 200));
}

// ---- Alpha Vantage ---------------------------------------------------------------------------

const AV = 'https://www.alphavantage.co/query';

function avError(v: any): void {
  const msg = v?.['Error Message'] ?? v?.Note ?? v?.Information;
  if (msg) throw new SourceError('alphavantage', String(msg).slice(0, 200));
}

export const alphavantage: Provider = {
  id: 'alphavantage', name: 'Alpha Vantage', keyEnv: 'ALPHAVANTAGE_API_KEY', needsKey: true,
  keyUrl: 'https://www.alphavantage.co/support/#api-key',
  slots: ['prices', 'history', 'fundamentals'],

  async prices(ctx, symbols) {
    const out: Quote[] = [];
    for (const s of symbols) {
      const v = await getJson(ctx, 'alphavantage', `${AV}?function=GLOBAL_QUOTE&symbol=${q(s)}&apikey=${q(ctx.key!)}`);
      avError(v);
      const g = v?.['Global Quote'] ?? {};
      const price = num(g['05. price']);
      if (price !== undefined) out.push({ symbol: g['01. symbol'] ?? s, price, change_pct: pct(g['10. change percent']), time: g['07. latest trading day'] });
    }
    return out;
  },

  async history(ctx, symbol, ask) {
    const size = ask.days > 140 ? 'full' : 'compact';
    const v = await getJson(ctx, 'alphavantage', `${AV}?function=TIME_SERIES_DAILY&symbol=${q(symbol)}&outputsize=${size}&apikey=${q(ctx.key!)}`);
    avError(v);
    const from = daysAgo(ask.days);
    const series = v?.['Time Series (Daily)'] ?? {};
    return tidy(Object.entries(series).filter(([d]) => d >= from).map(([date, r]: [string, any]) => ({
      date, open: num(r['1. open']), high: num(r['2. high']), low: num(r['3. low']), close: num(r['4. close']), volume: num(r['5. volume']) })));
  },

  async fundamentals(ctx, symbol) {
    const o = await getJson(ctx, 'alphavantage', `${AV}?function=OVERVIEW&symbol=${q(symbol)}&apikey=${q(ctx.key!)}`);
    avError(o);
    if (!o?.Symbol) throw new SourceError('alphavantage', `no overview for ${symbol}`);
    return {
      symbol, name: o.Name,
      revenue_growth: pick(o, 'QuarterlyRevenueGrowthYOY'),
      operating_margin: pick(o, 'OperatingMarginTTM'),
      net_margin: pick(o, 'ProfitMargin'),
      roe: pick(o, 'ReturnOnEquityTTM'),
      pe: pick(o, 'PERatio'),
      ev_ebitda: pick(o, 'EVToEBITDA'),
    };
  },
};

// ---- Twelve Data -----------------------------------------------------------------------------

const TD = 'https://api.twelvedata.com';

function tdError(v: any): void {
  if (v?.status === 'error') throw new SourceError('twelvedata', String(v.message ?? 'error').slice(0, 200));
}

export const twelvedata: Provider = {
  id: 'twelvedata', name: 'Twelve Data', keyEnv: 'TWELVEDATA_API_KEY', needsKey: true,
  keyUrl: 'https://twelvedata.com/account/api-keys',
  slots: ['prices', 'history'],

  async prices(ctx, symbols) {
    const out: Quote[] = [];
    for (const s of symbols) {
      const v = await getJson(ctx, 'twelvedata', `${TD}/quote?symbol=${q(s)}&apikey=${q(ctx.key!)}`);
      tdError(v);
      const price = num(v?.close);
      if (price !== undefined) out.push({ symbol: v.symbol ?? s, name: v.name, currency: v.currency, price,
        change_pct: num(v.percent_change), time: v.timestamp ? new Date(Number(v.timestamp) * 1000).toISOString() : v.datetime });
    }
    return out;
  },

  async history(ctx, symbol, ask) {
    const v = await getJson(ctx, 'twelvedata',
      `${TD}/time_series?symbol=${q(symbol)}&interval=1day&start_date=${daysAgo(ask.days)}&outputsize=5000&apikey=${q(ctx.key!)}`);
    tdError(v);
    return tidy((v?.values ?? []).map((r: any) => ({ date: r.datetime, open: num(r.open), high: num(r.high),
      low: num(r.low), close: num(r.close), volume: num(r.volume) })));
  },
};

// ---- EODHD -----------------------------------------------------------------------------------

const EOD = 'https://eodhd.com/api';
/** EODHD wants an exchange suffix; a bare ticker is taken as a US one. */
const eodSym = (s: string) => (s.includes('.') ? s : `${s}.US`);

export const eodhd: Provider = {
  id: 'eodhd', name: 'EODHD', keyEnv: 'EODHD_API_TOKEN', needsKey: true,
  keyUrl: 'https://eodhd.com/cp/settings',
  slots: ['prices', 'history', 'fundamentals'],

  async prices(ctx, symbols) {
    const [head, ...rest] = symbols.map(eodSym);
    const extra = rest.length ? `&s=${q(rest.join(','))}` : '';
    const v = await getJson(ctx, 'eodhd', `${EOD}/real-time/${q(head)}?api_token=${q(ctx.key!)}&fmt=json${extra}`);
    const rows = Array.isArray(v) ? v : [v];
    return rows.filter((r: any) => num(r?.close) !== undefined).map((r: any) => ({
      symbol: r.code, price: num(r.close)!, change_pct: num(r.change_p),
      time: r.timestamp ? new Date(Number(r.timestamp) * 1000).toISOString() : undefined }));
  },

  async history(ctx, symbol, ask) {
    const v = await getJson(ctx, 'eodhd', `${EOD}/eod/${q(eodSym(symbol))}?api_token=${q(ctx.key!)}&fmt=json&from=${daysAgo(ask.days)}`);
    return tidy((Array.isArray(v) ? v : []).map((r: any) => ({ date: r.date, open: num(r.open), high: num(r.high),
      low: num(r.low), close: num(r.adjusted_close) ?? num(r.close), volume: num(r.volume) })));
  },

  async fundamentals(ctx, symbol) {
    const v = await getJson(ctx, 'eodhd', `${EOD}/fundamentals/${q(eodSym(symbol))}?api_token=${q(ctx.key!)}&fmt=json`);
    const h = v?.Highlights ?? {}, val = v?.Valuation ?? {};
    return {
      symbol, name: v?.General?.Name,
      revenue_growth: pick(h, 'QuarterlyRevenueGrowthYOY'),
      operating_margin: pick(h, 'OperatingMarginTTM'),
      net_margin: pick(h, 'ProfitMargin'),
      roe: pick(h, 'ReturnOnEquityTTM'),
      pe: pick(h, 'PERatio') ?? pick(val, 'TrailingPE'),
      ev_ebitda: pick(val, 'EnterpriseValueEbitda'),
    };
  },
};

// ---- Tiingo ----------------------------------------------------------------------------------

const TI = 'https://api.tiingo.com';

export const tiingo: Provider = {
  id: 'tiingo', name: 'Tiingo', keyEnv: 'TIINGO_API_KEY', needsKey: true,
  keyUrl: 'https://www.tiingo.com/account/api/token',
  slots: ['prices', 'history'],

  async prices(ctx, symbols) {
    const v = await getJson(ctx, 'tiingo', `${TI}/iex/?tickers=${q(symbols.join(','))}`, { Authorization: `Token ${ctx.key}` });
    return (Array.isArray(v) ? v : []).flatMap((r: any) => {
      const price = num(r.last) ?? num(r.tngoLast);
      if (price === undefined) return [];
      const prev = num(r.prevClose);
      return [{ symbol: String(r.ticker).toUpperCase(), price, time: r.timestamp,
        change_pct: prev ? ((price - prev) / prev) * 100 : undefined }];
    });
  },

  async history(ctx, symbol, ask) {
    const v = await getJson(ctx, 'tiingo', `${TI}/tiingo/daily/${q(symbol.toLowerCase())}/prices?startDate=${daysAgo(ask.days)}`,
      { Authorization: `Token ${ctx.key}` });
    return tidy((Array.isArray(v) ? v : []).map((r: any) => ({ date: r.date, open: num(r.adjOpen) ?? num(r.open),
      high: num(r.adjHigh) ?? num(r.high), low: num(r.adjLow) ?? num(r.low), close: num(r.adjClose) ?? num(r.close),
      volume: num(r.adjVolume) ?? num(r.volume) })));
  },
};

// ---- Finnhub ---------------------------------------------------------------------------------

const FH = 'https://finnhub.io/api/v1';

export const finnhub: Provider = {
  id: 'finnhub', name: 'Finnhub', keyEnv: 'FINNHUB_API_KEY', needsKey: true,
  keyUrl: 'https://finnhub.io/dashboard',
  slots: ['prices', 'fundamentals'],

  async prices(ctx, symbols) {
    const out: Quote[] = [];
    for (const s of symbols) {
      const v = await getJson(ctx, 'finnhub', `${FH}/quote?symbol=${q(s)}`, { 'X-Finnhub-Token': ctx.key! });
      const price = num(v?.c);
      if (price) out.push({ symbol: s, price, change_pct: num(v.dp), time: v.t ? new Date(v.t * 1000).toISOString() : undefined });
    }
    return out;
  },

  async fundamentals(ctx, symbol) {
    const h = { 'X-Finnhub-Token': ctx.key! };
    const [m, peers] = await Promise.all([
      getJson(ctx, 'finnhub', `${FH}/stock/metric?symbol=${q(symbol)}&metric=all`, h),
      getJson(ctx, 'finnhub', `${FH}/stock/peers?symbol=${q(symbol)}`, h).catch(() => []),
    ]);
    const x = m?.metric ?? {};
    return {
      symbol,
      revenue_growth: fromPct(pick(x, 'revenueGrowthTTMYoy')),
      gross_margin: fromPct(pick(x, 'grossMarginTTM')),
      operating_margin: fromPct(pick(x, 'operatingMarginTTM')),
      net_margin: fromPct(pick(x, 'netProfitMarginTTM')),
      roic: fromPct(pick(x, 'roiTTM')),
      roe: fromPct(pick(x, 'roeTTM')),
      pe: pick(x, 'peTTM', 'peBasicExclExtraTTM'),
      ev_ebitda: pick(x, 'evEbitdaTTM'),
      peers: (Array.isArray(peers) ? peers : []).filter((p: string) => p !== symbol).slice(0, 8),
    };
  },
};

// ---- Polygon ---------------------------------------------------------------------------------

const PG = 'https://api.polygon.io';

export const polygon: Provider = {
  id: 'polygon', name: 'Polygon', keyEnv: 'POLYGON_API_KEY', needsKey: true,
  keyUrl: 'https://polygon.io/dashboard/keys',
  slots: ['prices', 'history'],

  /** The previous session's close: what every plan, free included, may read. */
  async prices(ctx, symbols) {
    const out: Quote[] = [];
    for (const s of symbols) {
      const v = await getJson(ctx, 'polygon', `${PG}/v2/aggs/ticker/${q(s)}/prev?adjusted=true&apiKey=${q(ctx.key!)}`);
      const r = v?.results?.[0];
      if (r && num(r.c) !== undefined) {
        out.push({ symbol: r.T ?? s, price: r.c, time: r.t ? new Date(r.t).toISOString() : undefined,
          change_pct: r.o ? ((r.c - r.o) / r.o) * 100 : undefined });
      }
    }
    return out;
  },

  async history(ctx, symbol, ask) {
    const to = daysAgo(0), from = daysAgo(ask.days);
    const v = await getJson(ctx, 'polygon',
      `${PG}/v2/aggs/ticker/${q(symbol)}/range/1/day/${from}/${to}?adjusted=true&sort=asc&limit=50000&apiKey=${q(ctx.key!)}`);
    if (v?.status === 'ERROR') throw new SourceError('polygon', String(v.error ?? 'error'));
    return tidy((v?.results ?? []).map((r: any) => ({ date: new Date(r.t).toISOString().slice(0, 10),
      open: num(r.o), high: num(r.h), low: num(r.l), close: num(r.c), volume: num(r.v) })));
  },
};

export const KEYED: Provider[] = [fmp, alphavantage, twelvedata, eodhd, tiingo, finnhub, polygon];

export type { Bar, Context, Fundamentals };
