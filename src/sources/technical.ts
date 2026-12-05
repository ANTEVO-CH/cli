/**
 * A technical read, worked out on this machine from the person's own price
 * history: how the indicators lean, the regime, and how the instrument has
 * done against a benchmark. The TECH panel, filled locally.
 *
 * It describes. It never says buy or sell, and there is no backtest here: a
 * rule's made-up past returns are the nearest thing to advice the terminal
 * could show, and it does not.
 */
import type { Bar } from './types.js';

export function sma(xs: number[], n: number): number | undefined {
  if (xs.length < n) return undefined;
  let s = 0;
  for (let i = xs.length - n; i < xs.length; i++) s += xs[i];
  return s / n;
}

export function emaSeries(xs: number[], n: number): number[] {
  if (!xs.length) return [];
  const k = 2 / (n + 1);
  const out = [xs[0]];
  for (let i = 1; i < xs.length; i++) out.push(xs[i] * k + out[i - 1] * (1 - k));
  return out;
}

/** Wilder's RSI. */
export function rsi(xs: number[], n = 14): number | undefined {
  if (xs.length <= n) return undefined;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = xs[i] - xs[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= n; loss /= n;
  for (let i = n + 1; i < xs.length; i++) {
    const d = xs[i] - xs[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}

export function macd(xs: number[]): { macd: number; signal: number } | undefined {
  if (xs.length < 35) return undefined;
  const a = emaSeries(xs, 12), b = emaSeries(xs, 26);
  const line = a.map((v, i) => v - b[i]);
  const sig = emaSeries(line.slice(25), 9);
  return { macd: line.at(-1)!, signal: sig.at(-1)! };
}

/** Annualised standard deviation of daily log returns over the last n sessions. */
export function vol(xs: number[], n = 20): number | undefined {
  if (xs.length <= n) return undefined;
  const r: number[] = [];
  for (let i = xs.length - n; i < xs.length; i++) r.push(Math.log(xs[i] / xs[i - 1]));
  const m = r.reduce((s, v) => s + v, 0) / r.length;
  const v = r.reduce((s, x) => s + (x - m) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v) * Math.sqrt(252);
}

export function change(xs: number[], sessions: number): number | undefined {
  if (xs.length <= sessions) return undefined;
  return xs.at(-1)! / xs[xs.length - 1 - sessions] - 1;
}

export interface Read {
  last: number;
  date: string;
  sma50?: number;
  sma200?: number;
  rsi14?: number;
  macd?: { macd: number; signal: number };
  vol20?: number;
  volYearMedian?: number;
  m1?: number;
  m3?: number;
  y1?: number;
  fromHigh?: number;
  trend: 'up' | 'down' | 'sideways' | 'too little history';
  regime: string;
  vsBenchmark?: { symbol: string; m3?: number; y1?: number };
}

function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function technicalRead(bars: Bar[], benchmark?: { symbol: string; bars: Bar[] }): Read {
  const xs = bars.map((b) => b.close);
  if (!xs.length) throw new Error('no price history to read');
  const last = xs.at(-1)!;
  const s50 = sma(xs, 50), s200 = sma(xs, 200);
  let trend: Read['trend'] = 'too little history';
  if (s50 !== undefined && s200 !== undefined) {
    trend = last > s50 && s50 > s200 ? 'up' : last < s50 && s50 < s200 ? 'down' : 'sideways';
  } else if (s50 !== undefined) {
    trend = last > s50 * 1.02 ? 'up' : last < s50 * 0.98 ? 'down' : 'sideways';
  }
  const v20 = vol(xs, 20);
  const rolling: number[] = [];
  for (let end = Math.max(21, xs.length - 252); end <= xs.length; end += 5) {
    const v = vol(xs.slice(0, end), 20);
    if (v !== undefined) rolling.push(v);
  }
  const vMed = median(rolling);
  const calm = v20 !== undefined && vMed !== undefined ? (v20 > vMed * 1.5 ? 'volatile' : v20 < vMed * 0.75 ? 'quiet' : 'normal') : undefined;
  const regime = trend === 'too little history' ? 'too little history for a regime'
    : `${trend === 'sideways' ? 'moving sideways' : `trending ${trend}`}${calm ? `, ${calm} for this instrument` : ''}`;
  const high = Math.max(...xs.slice(-252));
  const read: Read = {
    last, date: bars.at(-1)!.date, sma50: s50, sma200: s200, rsi14: rsi(xs), macd: macd(xs),
    vol20: v20, volYearMedian: vMed, m1: change(xs, 21), m3: change(xs, 63), y1: change(xs, 252),
    fromHigh: last / high - 1, trend, regime,
  };
  if (benchmark?.bars.length) {
    const bx = benchmark.bars.map((b) => b.close);
    const rel = (a?: number, b?: number) => (a === undefined || b === undefined ? undefined : a - b);
    read.vsBenchmark = { symbol: benchmark.symbol, m3: rel(read.m3, change(bx, 63)), y1: rel(read.y1, change(bx, 252)) };
  }
  return read;
}

const P = (x?: number, d = 1) => (x === undefined ? 'n/a' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)}%`);
const F = (x?: number) => (x === undefined ? 'n/a' : x >= 1000 ? x.toLocaleString('en-US', { maximumFractionDigits: 0 }) : x.toFixed(2));

/** The read in words, with levels — they come from the person's own source. */
export function readText(symbol: string, r: Read, sourceLabel: string): string {
  const lines: string[] = [];
  lines.push(`${symbol} · technical read · ${r.date}`);
  lines.push('');
  lines.push(`Last close   ${F(r.last)}   ${P(r.fromHigh)} from its 52-week high`);
  lines.push(`Moves        1 month ${P(r.m1)} · 3 months ${P(r.m3)} · 1 year ${P(r.y1)}`);
  lines.push(`Regime       ${r.regime}`);
  const avg = r.sma50 === undefined ? 'n/a'
    : `${r.last >= r.sma50 ? 'above' : 'below'} its 50-day average (${F(r.sma50)})` +
      (r.sma200 === undefined ? '' : `, ${r.last >= r.sma200 ? 'above' : 'below'} its 200-day (${F(r.sma200)})`);
  lines.push(`Averages     ${avg}`);
  if (r.rsi14 !== undefined) {
    const lean = r.rsi14 >= 70 ? 'stretched upwards' : r.rsi14 <= 30 ? 'stretched downwards' : r.rsi14 >= 55 ? 'leaning up' : r.rsi14 <= 45 ? 'leaning down' : 'neutral';
    lines.push(`Momentum     RSI ${r.rsi14.toFixed(0)}, ${lean}`);
  }
  if (r.macd) lines.push(`MACD         ${r.macd.macd >= r.macd.signal ? 'above' : 'below'} its signal line`);
  if (r.vol20 !== undefined) {
    lines.push(`Volatility   ${(r.vol20 * 100).toFixed(0)}% a year over 20 days` +
      (r.volYearMedian !== undefined ? ` (its usual: ${(r.volYearMedian * 100).toFixed(0)}%)` : ''));
  }
  if (r.vsBenchmark) {
    lines.push(`Against ${r.vsBenchmark.symbol}  3 months ${P(r.vsBenchmark.m3)} · 1 year ${P(r.vsBenchmark.y1)} (difference in return)`);
  }
  lines.push('');
  lines.push(sourceLabel);
  lines.push('Worked out on this machine. Describes how the indicators lean; not a call to buy or sell.');
  return lines.join('\n');
}
