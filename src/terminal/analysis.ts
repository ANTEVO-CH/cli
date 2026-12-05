/**
 * The analyst's working set, worked out on this machine from the person's own
 * price history: series on one scale, drawdowns, correlations, the calendar,
 * and a screen across a list. All pure: bars in, numbers out.
 *
 * Like the technical read, these describe. A flag here says what a series did
 * ("crossed below its 200-day average six sessions ago"), never what to do.
 */
import type { Bar } from '../sources/types.js';
import { rsi, sma, vol } from '../sources/technical.js';

/** The closes of several instruments on the dates they all have. */
export function together(series: Bar[][]): { dates: string[]; cols: number[][] } {
  if (!series.length) return { dates: [], cols: [] };
  const maps = series.map((bars) => new Map(bars.map((b) => [b.date, b.close])));
  const dates = series[0].map((b) => b.date).filter((d) => maps.every((m) => m.has(d)));
  return { dates, cols: maps.map((m) => dates.map((d) => m.get(d)!)) };
}

export function returns(xs: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) out.push(Math.log(xs[i] / xs[i - 1]));
  return out;
}

export function correlation(a: number[], b: number[]): number | undefined {
  const n = Math.min(a.length, b.length);
  if (n < 20) return undefined;
  const x = a.slice(-n), y = b.slice(-n);
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx < 1e-18 || syy < 1e-18 ? undefined : sxy / Math.sqrt(sxx * syy);       // a flat series moves with nothing
}

/** Each series as 100 at its first value. */
export function indexed(xs: number[]): number[] {
  return xs.length && xs[0] ? xs.map((v) => (v / xs[0]) * 100) : [];
}

export interface Episode { peak: string; trough: string; depth: number; recovered?: string; sessions: number }

/** The fall from the running high at every bar, and the episodes, deepest first. */
export function drawdowns(bars: Bar[]): { series: number[]; current: number; episodes: Episode[] } {
  const series: number[] = [], episodes: Episode[] = [];
  let high = -Infinity, highDate = '', open: Episode | undefined, start = 0;
  bars.forEach((b, i) => {
    if (b.close >= high) {
      if (open) { open.recovered = b.date; open.sessions = i - start; episodes.push(open); open = undefined; }
      high = b.close; highDate = b.date; start = i;
    }
    const dd = b.close / high - 1;
    series.push(dd);
    if (dd < 0) {
      if (!open) open = { peak: highDate, trough: b.date, depth: dd, sessions: 0 };
      if (dd < open.depth) { open.depth = dd; open.trough = b.date; }
      open.sessions = i - start;
    }
  });
  if (open) episodes.push(open);
  episodes.sort((a, b) => a.depth - b.depth);
  return { series, current: series.at(-1) ?? 0, episodes };
}

export interface Month { month: number; avg: number; hit: number; years: number; best: number; worst: number }

/** Average return of each calendar month over the complete months in the history. */
export function seasonality(bars: Bar[]): { months: Month[]; years: number; from?: string } {
  const last = new Map<string, number>();
  for (const b of bars) last.set(b.date.slice(0, 7), b.close);
  const keys = [...last.keys()].sort();
  keys.pop();                                   // the month still running is not a month's return yet
  const by: number[][] = Array.from({ length: 12 }, () => []);
  for (let i = 1; i < keys.length; i++) {
    const [y, m] = keys[i].split('-').map(Number), [py, pm] = keys[i - 1].split('-').map(Number);
    if (y * 12 + m - (py * 12 + pm) !== 1) continue;        // a gap in the history
    by[m - 1].push(last.get(keys[i])! / last.get(keys[i - 1])! - 1);
  }
  const months = by.map((r, i) => ({ month: i + 1, years: r.length, avg: r.length ? r.reduce((s, v) => s + v, 0) / r.length : 0,
    hit: r.length ? r.filter((v) => v > 0).length / r.length : 0, best: r.length ? Math.max(...r) : 0, worst: r.length ? Math.min(...r) : 0 }));
  return { months, years: Math.max(0, ...months.map((m) => m.years)), from: keys[0] };
}

export interface ScanRow {
  last: number; date: string; trend: 'up' | 'down' | 'sideways' | 'too short';
  vs50?: number; vs200?: number; rsi?: number; fromHigh?: number; m1?: number; volRatio?: number;
  /** What the series did lately, in words. Never what to do about it. */
  flags: string[];
}

export function scan(bars: Bar[]): ScanRow {
  const xs = bars.map((b) => b.close), last = xs.at(-1)!, n = xs.length;
  const s50 = sma(xs, 50), s200 = sma(xs, 200), r = rsi(xs);
  const year = xs.slice(-252), hi = Math.max(...year), lo = Math.min(...year);
  const flags: string[] = [];
  const trend: ScanRow['trend'] = s50 === undefined || s200 === undefined ? 'too short'
    : last > s50 && s50 > s200 ? 'up' : last < s50 && s50 < s200 ? 'down' : 'sideways';
  if (n >= 252 && last === hi) flags.push('new 52-week high');
  if (n >= 252 && last === lo) flags.push('new 52-week low');
  if (r !== undefined && r >= 70) flags.push('stretched upwards');
  if (r !== undefined && r <= 30) flags.push('stretched downwards');
  // Which side of its 200-day average it closed on, session by session, for the last ten.
  if (n >= 211) {
    const side = (i: number) => xs[i] >= sma(xs.slice(0, i + 1), 200)!;
    for (let k = 1; k <= 10; k++) {
      if (side(n - k) !== side(n - k - 1)) {
        flags.push(`crossed ${side(n - k) ? 'above' : 'below'} its 200-day average ${k === 1 ? 'today' : `${k - 1} session${k === 2 ? '' : 's'} ago`}`);
        break;
      }
    }
  }
  if (n >= 221) {
    const above = (i: number) => sma(xs.slice(0, i + 1), 50)! >= sma(xs.slice(0, i + 1), 200)!;
    for (let k = 1; k <= 20; k++) {
      if (above(n - k) !== above(n - k - 1)) { flags.push(`50-day average crossed ${above(n - k) ? 'above' : 'below'} the 200-day`); break; }
    }
  }
  const v = vol(xs, 20), rolling: number[] = [];
  for (let end = Math.max(21, n - 252); end <= n; end += 5) { const x = vol(xs.slice(0, end), 20); if (x !== undefined) rolling.push(x); }
  const usual = rolling.length ? [...rolling].sort((a, b) => a - b)[Math.floor(rolling.length / 2)] : undefined;
  const volRatio = v !== undefined && usual ? v / usual : undefined;
  if (volRatio !== undefined && volRatio > 1.5) flags.push('more volatile than its usual');
  return { last, date: bars.at(-1)!.date, trend, vs50: s50 ? last / s50 - 1 : undefined, vs200: s200 ? last / s200 - 1 : undefined, rsi: r,
    fromHigh: last / hi - 1, m1: n > 21 ? last / xs[n - 22] - 1 : undefined, volRatio, flags };
}

export interface Candle { date: string; open: number; high: number; low: number; close: number; sessions: number }

/** At most `cols` candles: sessions are merged in equal groups when there are more bars than columns. */
export function candles(bars: Bar[], cols: number): Candle[] {
  const per = Math.max(1, Math.ceil(bars.length / Math.max(1, cols)));
  const out: Candle[] = [];
  // Group from the end, so the latest candle is always a whole group's worth or the newest sessions.
  for (let end = bars.length; end > 0; end -= per) {
    const g = bars.slice(Math.max(0, end - per), end);
    out.unshift({ date: g.at(-1)!.date, open: g[0].open ?? g[0].close, close: g.at(-1)!.close,
      high: Math.max(...g.map((b) => b.high ?? Math.max(b.open ?? b.close, b.close))), low: Math.min(...g.map((b) => b.low ?? Math.min(b.open ?? b.close, b.close))), sessions: g.length });
  }
  return out;
}
