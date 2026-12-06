/**
 * The analyst's panels: several instruments on one scale, drawdowns, a
 * correlation grid, the calendar, and a screen across a list. All from the
 * person's own price history, worked out on this machine.
 */
import type { Bar } from '../sources/types.js';
import { correlation, drawdowns, indexed, returns, scan, seasonality, together, type Episode, type Month, type ScanRow } from './analysis.js';
import { bar, fit, len, lineChart, pct, price, rfit, type Paint, type Tone } from './draw.js';
import type { Env } from './env.js';
import { Hint, needOwn, needSymbol, para, type PanelDef } from './kit.js';

const RANGES: Record<string, number> = { '1M': 31, '3M': 92, '6M': 183, '1Y': 366, '2Y': 731, '3Y': 1096, '5Y': 1827 };
const TONES: Tone[] = ['accent', 'second', 'third', 'up', 'warn'];

function split(arg: string, fallback: string): { symbols: string[]; range: string } {
  const words = arg.toUpperCase().split(/[\s,]+/).filter(Boolean);
  return { symbols: [...new Set(words.filter((w) => !RANGES[w]))], range: words.find((w) => RANGES[w]) ?? fallback };
}

/** History for each symbol; the ones the source has nothing for are named, not fatal. */
async function histories(env: Env, code: string, symbols: string[], days: number): Promise<{ got: { symbol: string; bars: Bar[] }[]; gaps: string[]; label: string }> {
  const got: { symbol: string; bars: Bar[] }[] = [], gaps: string[] = [];
  let label = '';
  const all = await Promise.allSettled(symbols.map((s) => env.data.history(s, days)));
  all.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value === null) throw needOwn('history', code);
    if (r.status === 'fulfilled' && r.value && r.value.data.length > 1) { got.push({ symbol: symbols[i], bars: r.value.data }); label ||= env.data.label(r.value); }
    else gaps.push(symbols[i]);
  });
  return { got, gaps, label };
}

const dateRow = (dates: string[], w: number, P: Paint): string => {
  const a = dates[0] ?? '', z = dates.at(-1) ?? '', mid = dates[Math.floor(dates.length / 2)] ?? '';
  const gap = Math.max(1, Math.floor((w - a.length - mid.length - z.length) / 2));
  return P('dim', fit(a + ' '.repeat(gap) + mid + ' '.repeat(gap) + z, w));
};

const comp: PanelDef = {
  code: 'COMP', title: 'On one scale', takes: 'symbols', kind: 'own',
  about: 'two to five instruments from 100 at the start: COMP AAPL MSFT NVDA 1Y',
  async load(env, arg) {
    const { symbols, range } = split(arg, '1Y');
    if (symbols.length < 2) throw new Hint(['COMP needs two to five instruments: COMP AAPL MSFT NVDA 1Y']);
    const { got, gaps, label } = await histories(env, 'COMP', symbols.slice(0, 5), RANGES[range]);
    if (got.length < 2) throw new Error(`fewer than two of ${symbols.join(', ')} have history from this source`);
    const t = together(got.map((g) => g.bars));
    if (t.dates.length < 2) throw new Error('these instruments share no dates in this range');
    return { symbols: got.map((g) => g.symbol), gaps, range, dates: t.dates, cols: t.cols.map(indexed), label };
  },
  render(d, w, h, P) {
    const cols: number[][] = d.cols, axis = 8, cw = Math.max(10, w - axis), ch = Math.max(3, h - 3 - (cols.length * 16 > w ? 1 : 0));
    // Drawn last to first, so the first instrument named is on top where lines cross.
    const c = lineChart(cols.map((values, i) => ({ values, tone: TONES[i] })).reverse(), cw, ch, P);
    const row = (v: number) => Math.max(0, Math.min(ch - 1, Math.round((1 - (v - c.lo) / (c.hi - c.lo)) * (ch - 1))));
    const labels: Record<number, string> = { 0: P('dim', c.hi.toFixed(0)), [ch - 1]: P('dim', c.lo.toFixed(0)) };
    if (c.lo < 100 && c.hi > 100) labels[row(100)] = P('dim', '100');
    const out = c.lines.map((l, i) => l + ' ' + (labels[i] ?? ''));
    out.push(dateRow(d.dates, cw, P));
    let legend = '';
    (d.symbols as string[]).forEach((s, i) => {
      const part = `${P(TONES[i], '━━')} ${P.bold(s)} ${P.sign(cols[i].at(-1)! - 100, pct(cols[i].at(-1)! - 100))}`;
      if (legend && len(legend) + 3 + len(part) > w) { out.push(legend); legend = ''; }
      legend += (legend ? '   ' : '') + part;
    });
    out.push(legend);
    out.push(P('dim', `Each starts at 100 on ${d.dates[0]}.` + (d.gaps.length ? ` No history for ${d.gaps.join(', ')}.` : '')));
    return out;
  },
  footer: (d) => d.label,
};

const dd: PanelDef = {
  code: 'DD', title: 'Drawdown', takes: 'symbol', kind: 'own',
  about: 'how far below its high, and the deepest falls: DD AAPL 3Y',
  async load(env, arg) {
    const { symbols, range } = split(arg, '3Y');
    if (!symbols[0]) throw needSymbol('DD');
    const a = await env.data.history(symbols[0], RANGES[range]);
    if (!a) throw needOwn('history', 'DD');
    if (a.data.length < 20) throw new Error(`too little history for ${symbols[0]} from ${a.sourceName}`);
    return { symbol: symbols[0], range, dates: a.data.map((b: Bar) => b.date), ...drawdowns(a.data), label: env.data.label(a) };
  },
  render(d, w, h, P) {
    const eps: Episode[] = d.episodes, worst = eps[0];
    const head = `${P.bold(P('accent', d.symbol))}  ${d.current < 0 ? `${P.bold(P('down', pct(d.current * 100)))} ${P('dim', 'below its high now')}` : P('up', 'at its high')}`
      + (worst ? `  ${P('dim', `deepest in ${d.range}`)} ${P('down', pct(worst.depth * 100))}` : '');
    const rows = Math.min(3, eps.length), axis = 8, cw = Math.max(10, w - axis), ch = Math.max(3, h - 4 - (rows ? rows + 1 : 0));
    const c = lineChart([{ values: d.series.map((v: number) => v * 100), tone: 'down' }], cw, ch, P);
    const out = [head, ...c.lines.map((l, i) => l + ' ' + (i === 0 ? P('dim', '0%') : i === ch - 1 ? P('dim', pct(c.lo, 0)) : '')), dateRow(d.dates, cw, P)];
    if (rows) {
      out.push(P('dim', `${rfit('fall', 8)}  ${fit('high on', 12)}${fit('lowest on', 12)}${fit('back by', 12)}sessions`));
      for (const e of eps.slice(0, rows)) {
        out.push(`${P('down', rfit(pct(e.depth * 100), 8))}  ${fit(e.peak, 12)}${fit(e.trough, 12)}${fit(e.recovered ?? P('warn', 'not yet'), 12)}${e.sessions}`);
      }
    }
    return out;
  },
  footer: (d) => d.label,
};

const corr: PanelDef = {
  code: 'CORR', title: 'How they move together', takes: 'symbols', kind: 'own',
  about: 'correlation of daily moves across a list, a year against the last 60 days: CORR AAPL MSFT GLD TLT',
  async load(env, arg) {
    const { symbols } = split(arg, '1Y');
    if (symbols.length < 2) throw new Hint(['CORR needs two to eight instruments: CORR AAPL MSFT GLD TLT']);
    const { got, gaps, label } = await histories(env, 'CORR', symbols.slice(0, 8), 400);
    if (got.length < 2) throw new Error(`fewer than two of ${symbols.join(', ')} have history from this source`);
    const t = together(got.map((g) => g.bars));
    const r = t.cols.map(returns);
    const grid = (take: number) => r.map((a) => r.map((b) => correlation(a.slice(-take), b.slice(-take))));
    return { symbols: got.map((g) => g.symbol), gaps, sessions: r[0]?.length ?? 0, year: grid(252), recent: grid(60), label };
  },
  render(d, w, _h, P) {
    const syms: string[] = d.symbols, year: (number | undefined)[][] = d.year, recent: (number | undefined)[][] = d.recent;
    if (d.sessions < 20) return [P('warn', `Only ${d.sessions} sessions in common: too few to say how these move together.`)];
    const cwid = Math.max(6, Math.min(9, Math.floor((w - 8) / syms.length)));
    const cell = (v?: number) => {
      if (v === undefined) return P('dim', rfit('—', cwid));
      const t = rfit(`${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`, cwid);
      return v >= 0.7 ? P.bold(P('accent', t)) : v >= 0.3 ? t : v > -0.3 ? P('dim', t) : P.bold(P('warn', t));
    };
    const out = [P('dim', fit('', 8) + syms.map((s) => rfit(s.slice(0, cwid - 1), cwid)).join(''))];
    syms.forEach((s, i) => out.push(P.bold(fit(s, 8)) + syms.map((_, j) => (i === j ? P('border', rfit('·', cwid)) : cell(year[i][j]))).join('')));
    out.push('', `${P.bold(P('accent', '+0.70'))} ${P('dim', 'up: together')}   ${P.bold(P('warn', '−0.30'))} ${P('dim', 'down: against each other')}`);
    const moved: { a: string; b: string; y: number; r: number }[] = [];
    for (let i = 0; i < syms.length; i++) for (let j = i + 1; j < syms.length; j++) {
      const y = year[i][j], r = recent[i][j];
      if (y !== undefined && r !== undefined && Math.abs(r - y) >= 0.25) moved.push({ a: syms[i], b: syms[j], y, r });
    }
    moved.sort((x, y) => Math.abs(y.r - y.y) - Math.abs(x.r - x.y));
    if (moved.length) {
      out.push('', P('dim', 'Changed lately: the year → the last 60 sessions'));
      for (const m of moved.slice(0, 5)) {
        const n = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;
        out.push(`${fit(`${m.a} ↔ ${m.b}`, 16)}${rfit(n(m.y), 6)} ${P('dim', '→')} ${P.bold(rfit(n(m.r), 5))}  ${P(m.r > m.y ? 'accent' : 'warn', m.r > m.y ? 'moving closer' : 'coming apart')}`);
      }
    } else out.push('', ...para('No pair has changed much in the last 60 sessions against the year.', w, P, 'dim'));
    if (d.gaps.length) out.push('', P('dim', `No history for ${d.gaps.join(', ')}.`));
    return out;
  },
  footer: (d) => `${d.label} · ${Math.min(252, d.sessions)} sessions of daily moves`,
};

const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const seas: PanelDef = {
  code: 'SEAS', title: 'By calendar month', takes: 'symbol', kind: 'own',
  about: 'what each calendar month has done on average, and how often it rose: SEAS AAPL',
  async load(env, arg) {
    const symbol = arg.toUpperCase().split(/\s+/)[0];
    if (!symbol) throw needSymbol('SEAS');
    const a = await env.data.history(symbol, 3700);
    if (!a) throw needOwn('history', 'SEAS');
    const s = seasonality(a.data);
    if (s.years < 2) throw new Error(`${symbol}: this needs at least two years of history, and ${a.sourceName} gave ${a.data.length} days`);
    return { symbol, ...s, now: env.now().getUTCMonth() + 1, label: env.data.label(a) };
  },
  render(d, w, _h, P) {
    const months: Month[] = d.months, top = Math.max(...months.map((m) => Math.abs(m.avg)), 1e-9);
    const half = Math.max(4, Math.min(16, Math.floor((w - 34) / 2)));
    const out = [P('dim', `${fit('', 5)}${fit('average month', half * 2 + 9)}rose in`)];
    for (const m of months) {
      const n = Math.round((Math.abs(m.avg) / top) * half);
      const left = m.avg < 0 ? ' '.repeat(half - n) + P('down', '█'.repeat(n)) : ' '.repeat(half);
      const right = m.avg >= 0 ? P('up', '█'.repeat(n)) + ' '.repeat(half - n) : ' '.repeat(half);
      const hit = m.years ? `${Math.round(m.hit * m.years)} of ${m.years}` : '—';
      out.push(`${m.month === d.now ? P.bold(P('accent', fit(NAMES[m.month - 1], 5))) : fit(NAMES[m.month - 1], 5)}${left}${P('border', '│')}${right} ${P.sign(m.avg, rfit(pct(m.avg * 100), 7))}  ${fit(hit, 9)}`
        + (w >= half * 2 + 52 && m.years ? P('dim', `best ${pct(m.best * 100, 0)} worst ${pct(m.worst * 100, 0)}`) : ''));
    }
    out.push('', ...para(`Complete months from ${d.from}, ${d.years} year${d.years === 1 ? '' : 's'} at most each. What happened, not what will: a few years is a small sample.`, w, P, 'dim'));
    return out;
  },
  footer: (d) => d.label,
};

const scanPanel: PanelDef = {
  code: 'SCAN', title: 'Across the list', takes: 'symbols', kind: 'own',
  about: 'trend, distance from the averages, RSI and what each did lately, across a list: SCAN AAPL MSFT NVDA',
  async load(env, arg) {
    const { symbols } = split(arg, '1Y');
    if (!symbols.length) throw new Hint(['SCAN needs instruments: SCAN AAPL MSFT NVDA']);
    const { got, gaps, label } = await histories(env, 'SCAN', symbols.slice(0, 20), 420);
    if (!got.length) throw new Error(`none of ${symbols.join(', ')} has history from this source`);
    return { rows: got.map((g) => ({ symbol: g.symbol, ...scan(g.bars) })), gaps, label };
  },
  render(d, w, _h, P) {
    const rows: (ScanRow & { symbol: string })[] = d.rows;
    const wide = w >= 96, c50 = w >= 67, c1m = w >= 59;
    const p = (x?: number) => P.sign(x, rfit(pct(x === undefined ? undefined : x * 100), 8));
    const out = [P('dim', `${fit('', 8)}${rfit('last', 10)}  ${fit('trend', 9)}${c50 ? rfit('vs 50d', 8) : ''}${rfit('vs 200d', 8)}${rfit('RSI', 5)}${rfit('off high', 9)}${c1m ? rfit('1m', 8) : ''}${wide ? '  lately' : ''}`)];
    for (const r of rows) {
      const t: Tone = r.trend === 'up' ? 'up' : r.trend === 'down' ? 'down' : 'dim';
      const rs = r.rsi === undefined ? P('dim', rfit('—', 5)) : P(r.rsi >= 70 || r.rsi <= 30 ? 'warn' : 'fg', rfit(r.rsi.toFixed(0), 5));
      const line = `${P.bold(fit(r.symbol, 8))}${rfit(price(r.last), 10)}  ${P(t, fit(r.trend, 9))}${c50 ? p(r.vs50) : ''}${p(r.vs200)}${rs}${P.sign(r.fromHigh, rfit(pct((r.fromHigh ?? 0) * 100), 9))}${c1m ? p(r.m1) : ''}`;
      const flags = r.flags.join(' · ');
      if (wide || !flags) out.push(line + (flags ? `  ${P('warn', flags)}` : ''));
      else out.push(line, ...para(flags, w - 8, P, 'warn').map((l) => ' '.repeat(8) + l));
    }
    if (d.gaps.length) out.push('', P('dim', `No history for ${d.gaps.join(', ')}.`));
    out.push('', ...para('What each series did, from your own prices. Says nothing about what to do.', w, P, 'dim'));
    return out;
  },
  footer: (d) => d.label,
};

export const ANALYST: PanelDef[] = [comp, dd, corr, seas, scanPanel];

export { bar, len };
