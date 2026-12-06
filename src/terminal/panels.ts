/**
 * The panels `antevo terminal` can draw. Each has the code a person types
 * (the catalogue's codes: CHART, TECH, PX, PEER, BRF, TREM …), a loader and a
 * renderer. A loader reaches the person's own source or an Antevo server
 * through Env; a renderer is pure: data in, lines out.
 *
 * Two rules carried from the catalogue. A price level or a statement figure
 * from the person's own source is shown, labelled with that source; Antevo's
 * own panels show what Antevo publishes and nothing is added to it. And
 * nothing here says buy or sell.
 */
import { SLOTS, SLOT_MEANS, type Bar, type Fundamentals, type Quote } from '../sources/types.js';
import { emaSeries, technicalRead, type Read } from '../sources/technical.js';
import { candles } from './analysis.js';
import { bar, candleChart, clean, cut, field, fit, len, lineChart, pct, price, rfit, scale, smaSeries, spark, sparkZero, wrap, type Paint, type Tone } from './draw.js';
import type { Env } from './env.js';

import { antevoFooter, day, Hint, md, needOwn, needSymbol, para, type PanelDef } from './kit.js';
import { ANALYST } from './analyst.js';
import { BOOK, wealth } from './book.js';
import { TODAY } from './today.js';
import { ESTATE } from './estate.js';
import { MORE_ACCOUNT, MORE_DESK, MORE_OPEN } from './more.js';

export { Hint, type PanelDef };

// ---- your own source -------------------------------------------------------------------------

const RANGES: Record<string, number> = { '1M': 31, '3M': 92, '6M': 183, '1Y': 366, '2Y': 731, '3Y': 1096 };

/**
 * Antevo's own history for an instrument, when the person has no source of their own (needs the
 * account). It is drawn in percent only: a price level is shown only from the person's own source.
 */
async function antevoBars(env: Env, symbol: string, days: number, benchmark?: string): Promise<{ bars: Bar[]; name: string; label: string } | undefined> {
  let s: any;
  try { s = await wealth(env, 'run_technical_analysis', { identifier: symbol, analysis_mode: 'analysis', history_days: String(days), ...(benchmark ? { benchmark } : {}) }, false); }
  catch (e) { if (e instanceof Hint) return undefined; throw e; }
  const rows: any[] = s?.charts?.price_with_indicators ?? [];
  const bars = rows.filter((r) => typeof r?.close === 'number' && r.date).map((r) => ({ date: String(r.date).slice(0, 10), open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume }));
  if (bars.length < 2) throw new Error(`Antevo has no price history for ${symbol}`);
  return { bars, name: clean(s?.instrument?.company_name ?? ''), label: `In percent only: prices need your own source · ${clean(s?.source?.name ?? 'Antevo Wealth')} · ${bars.at(-1)!.date}` };
}

const chart: PanelDef = {
  code: 'CHART', title: 'Price', takes: 'symbol', kind: 'own',
  about: 'price with its 50- and 200-day averages, or candles: CHART AAPL 6M, CHART AAPL 3M CANDLE',
  async load(env, arg) {
    const [symbol, ...opts] = arg.toUpperCase().split(/\s+/);
    if (!symbol) throw needSymbol('CHART');
    const range = opts.find((o) => RANGES[o]) ?? '1Y';
    const candle = opts.some((o) => o === 'CANDLE' || o === 'CANDLES' || o === 'C');
    const from = new Date(env.now().getTime() - RANGES[range] * 86400_000).toISOString().slice(0, 10);
    const a = await env.data.history(symbol, RANGES[range] + 310);
    if (!a) {
      const b = await antevoBars(env, symbol, RANGES[range] + 310);
      if (!b) throw needOwn('history', 'CHART');
      return { symbol, range, candle, bars: b.bars, shown: Math.max(2, b.bars.filter((x) => x.date >= from).length), label: b.label, name: b.name, percent: true };
    }
    if (a.data.length < 2) throw new Error(`no price history for ${symbol} from ${a.sourceName}`);
    return { symbol, range, candle, bars: a.data, shown: Math.max(2, a.data.filter((b: Bar) => b.date >= from).length), label: env.data.label(a) };
  },
  render(d, w, h, P) {
    const bars: Bar[] = d.bars, xs = bars.map((b) => b.close), n = Math.min(d.shown, bars.length);
    const view = bars.slice(-n), closes = xs.slice(-n);
    const s50 = smaSeries(xs, 50).slice(-n), s200 = smaSeries(xs, 200).slice(-n);
    const last = closes.at(-1)!, prev = closes.at(-2)!, first = closes[0];
    // From Antevo's history every level is a move from the start of the range, never a price.
    const lv = (v: number) => (d.percent ? pct((v / first - 1) * 100) : price(v));
    let head = `${P.bold(P('accent', d.symbol))}  ${d.percent ? P('dim', cut(d.name ?? '', 22)) : P.bold(price(last))}`;
    for (const part of [`${P.sign(last - prev, pct((last / prev - 1) * 100, 2))} ${P('dim', 'on the day')}`, `${P.sign(last - first, pct((last / first - 1) * 100))} ${P('dim', `over ${d.range}`)}`,
      P('dim', `high ${lv(Math.max(...closes))}`), P('dim', `low ${lv(Math.min(...closes))}`)]) {
      if (len(head) + 2 + len(part) > w) break;
      head += '  ' + part;
    }
    const axis = 9, cw = Math.max(10, w - axis), ch = Math.max(3, h - 4);
    const cs = d.candle ? candles(view, cw) : [];
    const c = d.candle ? candleChart(cs, cw, ch, P)
      : lineChart([{ values: s200, tone: 'third' }, { values: s50, tone: 'second' }, { values: closes, tone: 'accent' }], cw, ch, P);
    const rowOf = (v: number) => Math.max(0, Math.min(ch - 1, Math.round((1 - (v - c.lo) / (c.hi - c.lo)) * (ch - 1))));
    const labels: Record<number, string> = { 0: P('dim', lv(c.hi)), [ch - 1]: P('dim', lv(c.lo)), [Math.floor(ch / 2)]: P('dim', lv((c.hi + c.lo) / 2)) };
    labels[rowOf(last)] = P.bold(P('accent', `◀${lv(last)}`));
    const out = [head];
    c.lines.forEach((l, i) => out.push(l + ' ' + (labels[i] ?? '')));
    const vols = view.map((b) => b.volume ?? 0);
    if (vols.some((v) => v > 0)) out.push(P('border', spark(vols, cw)) + ' ' + P('dim', 'volume'));
    const a = view[0].date, z = view.at(-1)!.date, mid = view[Math.floor(view.length / 2)].date;
    const gap = Math.max(1, Math.floor((cw - a.length - mid.length - z.length) / 2));
    out.push(P('dim', fit(a + ' '.repeat(gap) + mid + ' '.repeat(gap) + z, cw)));
    out.push(d.candle
      ? `${P('up', '█')} closed higher  ${P('down', '█')} closed lower  ${P('dim', `each candle is ${(cs.at(-1)?.sessions ?? 1) === 1 ? 'one session' : `${cs.at(-1)!.sessions} sessions`}`)}`
      : `${P('accent', '━━')} price  ${P('second', '━━')} 50-day average  ${P('third', '━━')} 200-day average${w >= 78 ? P('dim', `  · CHART ${d.symbol} ${d.range} CANDLE`) : ''}`);
    return out;
  },
  footer: (d) => d.label,
};

const tech: PanelDef = {
  code: 'TECH', title: 'Technical read', takes: 'symbol', kind: 'own',
  about: 'trend, regime, RSI, MACD, volatility, against a benchmark: TECH AAPL SPY',
  async load(env, arg) {
    const [symbol, benchmark] = arg.toUpperCase().split(/\s+/);
    if (!symbol) throw needSymbol('TECH');
    let a: { data: Bar[]; sourceName: string } | null = await env.data.history(symbol, 620), label: string | undefined, percent = false;
    if (!a) {
      // No history of your own: the same read, worked out here from Antevo's history, in percent only.
      const b = await antevoBars(env, symbol, 760);
      if (!b) throw needOwn('history', 'TECH');
      a = { data: b.bars, sourceName: 'Antevo' }; label = b.label; percent = true;
    }
    if (a.data.length < 30) throw new Error(`${a.data.length} days of ${symbol} from ${a.sourceName}: too few for a read`);
    let bench: { symbol: string; bars: Bar[] } | undefined;
    if (benchmark) { try { const b = percent ? { data: (await antevoBars(env, benchmark, 760))?.bars ?? [] } : await env.data.history(benchmark, 620); if (b?.data.length) bench = { symbol: benchmark, bars: b.data }; } catch { /* the read stands without it */ } }
    const xs = a.data.map((b: Bar) => b.close);
    const line = emaSeries(xs, 12).map((v, i) => v - emaSeries(xs, 26)[i]).slice(25);
    const sig = emaSeries(line, 9);
    return { symbol, read: technicalRead(a.data, bench), closes: xs.slice(-120), hist: line.map((v, i) => v - sig[i]).slice(-60),
      label: label ?? env.data.label(a as any), percent, missing: benchmark && !bench ? benchmark : undefined };
  },
  render(d, w, _h, P) {
    const r: Read = d.read, L = 12, f = (x?: number) => (x === undefined ? undefined : x * 100);
    const row = (k: string, v: string) => P('dim', fit(k, L)) + v;
    const out: string[] = [];
    const tone: Tone = r.trend === 'up' ? 'up' : r.trend === 'down' ? 'down' : 'warn';
    const move = (k: string, v?: number) => `${P('dim', k)} ${P.sign(v, pct(f(v)))}`;
    out.push(row('Regime', P.bold(P(tone, r.regime))));
    out.push(row(d.percent ? 'Off high' : 'Last close', `${d.percent ? '' : P.bold(price(r.last)) + '  '}${P.sign(r.fromHigh, pct(f(r.fromHigh)))} ${P('dim', 'from its 52-week high')}`));
    out.push(row('Moves', `${move('1m', r.m1)}   ${move('3m', r.m3)}   ${move('1y', r.y1)}`));
    out.push(row('120 days', P(tone, spark(d.closes, Math.max(8, Math.min(60, w - L))))));
    if (r.sma50 !== undefined) {
      const side = (avg: number) => (r.last >= avg ? P('up', 'above') : P('down', 'below'));
      const at = (avg: number) => P('dim', d.percent ? `by ${pct((r.last / avg - 1) * 100).replace(/^[+−]/, '')}` : price(avg));
      out.push(row('Averages', `${side(r.sma50)} 50-day ${at(r.sma50)}` + (r.sma200 === undefined ? '' : ` · ${side(r.sma200)} 200-day ${at(r.sma200)}`)));
    }
    if (r.rsi14 !== undefined) {
      const lean = r.rsi14 >= 70 ? 'stretched upwards' : r.rsi14 <= 30 ? 'stretched downwards' : r.rsi14 >= 55 ? 'leaning up' : r.rsi14 <= 45 ? 'leaning down' : 'neutral';
      const sw = Math.max(12, Math.min(40, w - L - 25));
      const marks = Array.from({ length: sw }, () => ' ');
      for (const [x, t] of [[0, '0'], [30, '30'], [70, '70'], [100, '100']] as [number, string][]) {
        const i = Math.max(0, Math.min(sw - t.length, Math.round((x / 100) * (sw - 1)) - (t.length > 1 ? 1 : 0)));
        for (let j = 0; j < t.length; j++) marks[i + j] = t[j];
      }
      out.push(row('RSI 14', `${P.bold(rfit(r.rsi14.toFixed(0), 3))}  ${P(r.rsi14 >= 70 || r.rsi14 <= 30 ? 'warn' : 'fg', scale(r.rsi14, 0, 100, sw, [30, 70]))}  ${lean}`));
      out.push(row('', P('dim', `     ${marks.join('')}`)));
    }
    if (r.macd) out.push(row('MACD', `${r.macd.macd >= r.macd.signal ? P('up', 'above') : P('down', 'below')} its signal line  ${sparkZero(d.hist, Math.max(8, Math.min(40, w - L - 24)), P)}`));
    if (r.vol20 !== undefined) {
      const usual = r.volYearMedian, top = Math.max(r.vol20, usual ?? 0) * 1.25 || 1;
      out.push(row('Volatility', `${P.bold(`${(r.vol20 * 100).toFixed(0)}%`)} a year  ${P(usual !== undefined && r.vol20 > usual * 1.5 ? 'warn' : 'accent', bar(r.vol20 / top, Math.max(6, Math.min(24, w - L - 34))))}`
        + (usual !== undefined ? P('dim', `  its usual ${(usual * 100).toFixed(0)}%`) : '')));
    }
    if (r.vsBenchmark) {
      const v = `${move('3m', r.vsBenchmark.m3)}   ${move('1y', r.vsBenchmark.y1)}`;
      out.push(row(cut(`vs ${r.vsBenchmark.symbol}`, L - 1), v + (L + len(v) + 22 <= w ? P('dim', '  difference in return') : '')));
    }
    if (d.missing) out.push(P('dim', `No history for ${d.missing} from this source, so no comparison.`));
    out.push('', ...para('Worked out on this machine. Describes how the indicators lean; not a call to buy or sell.', w, P, 'dim'));
    return out;
  },
  footer: (d) => d.label ?? "Antevo's technical read",
};

const px: PanelDef = {
  code: 'PX', title: 'Prices', takes: 'symbols', kind: 'own',
  about: 'latest prices for a list: PX AAPL MSFT NESN.SW',
  async load(env, arg) {
    const symbols = arg.toUpperCase().split(/[\s,]+/).filter(Boolean).slice(0, 20);
    if (!symbols.length) throw new Hint(['PX needs instruments: PX AAPL MSFT NVDA']);
    const a = await env.data.prices(symbols);
    if (!a) throw needOwn('prices', 'PX');
    const sparks: Record<string, number[]> = {};
    if (env.data.own('history')) {
      await Promise.allSettled(symbols.slice(0, 10).map(async (s) => {
        const h = await env.data.history(s, 90);
        if (h?.data.length) sparks[s] = h.data.map((b: Bar) => b.close);
      }));
    }
    return { symbols, quotes: a.data, sparks, label: env.data.label(a) };
  },
  render(d, w, _h, P) {
    const quotes: Quote[] = d.quotes, names = w >= 72;
    const sw = Math.max(0, Math.min(32, w - 30 - (names ? 24 : 0)));
    const out = [P('dim', `${fit('', 9)}${rfit('last', 10)}${rfit('day', 9)}  ${sw ? '90 days' : ''}`)];
    for (const s of d.symbols as string[]) {
      const qt = quotes.find((x) => x.symbol.toUpperCase() === s) ?? quotes.find((x) => x.symbol.toUpperCase().startsWith(s));
      if (!qt) { out.push(`${fit(s, 9)}${P('dim', '  no price from this source')}`); continue; }
      const xs = d.sparks[s] as number[] | undefined;
      const sp = xs && sw ? P.sign(xs.at(-1)! - xs[0], fit(spark(xs, sw), sw)) : ' '.repeat(sw);
      out.push(`${P.bold(fit(s, 9))}${rfit(price(qt.price), 10)}${P.sign(qt.change_pct, rfit(pct(qt.change_pct, 2), 9))}  ${sp}${names ? `  ${P('dim', clean(qt.name ?? qt.currency ?? ''))}` : ''}`);
    }
    return out;
  },
  footer: (d) => d.label,
};

const peer: PanelDef = {
  code: 'PEER', title: 'Against peers', takes: 'symbol', kind: 'own',
  about: 'margins, growth and multiples against peers: PEER AAPL MSFT GOOGL',
  async load(env, arg) {
    const [symbol, ...named] = arg.toUpperCase().split(/[\s,]+/).filter(Boolean);
    if (!symbol) throw needSymbol('PEER');
    const first = await env.data.fundamentals(symbol);
    if (!first) throw needOwn('fundamentals', 'PEER');
    const list = (named.length ? named : first.data.peers ?? []).map((s: string) => s.toUpperCase()).filter((s: string) => s !== symbol).slice(0, 5);
    const rows: Fundamentals[] = [first.data], gaps: string[] = [];
    const got = await Promise.allSettled(list.map((s: string) => env.data.fundamentals(s)));
    got.forEach((g, i) => (g.status === 'fulfilled' && g.value ? rows.push(g.value.data) : gaps.push(list[i])));
    return { symbol, rows, gaps, label: env.data.label(first) };
  },
  render(d, w, _h, P) {
    const rows: Fundamentals[] = d.rows;
    const P1 = (x?: number) => (x === undefined ? '—' : `${(x * 100).toFixed(1)}%`), X = (x?: number) => (x === undefined ? '—' : `${x.toFixed(1)}×`);
    const cols: [string, (r: Fundamentals) => string][] = [['growth', (r) => (r.revenue_growth === undefined ? '—' : pct(r.revenue_growth * 100))], ['gross', (r) => P1(r.gross_margin)], ['op.', (r) => P1(r.operating_margin)],
      ['net', (r) => P1(r.net_margin)], ['return', (r) => P1(r.roic ?? r.roe)], ['P/E', (r) => X(r.pe)], ['EV/EBITDA', (r) => X(r.ev_ebitda)], ['FCF yld', (r) => P1(r.fcf_yield)]];
    const cwid = Math.max(7, Math.min(10, Math.floor((w - 9) / cols.length)));
    const shown = cols.slice(0, Math.max(3, Math.floor((w - 9) / cwid)));
    const out = [P('dim', fit('', 9) + shown.map(([k]) => rfit(k, cwid)).join(''))];
    rows.forEach((r, i) => out.push((i === 0 ? P.bold(P('accent', fit(r.symbol, 9))) : fit(r.symbol, 9)) + shown.map(([, f]) => rfit(f(r), cwid)).join('')));
    const bars = (title: string, get: (r: Fundamentals) => number | undefined, show: (x: number) => string) => {
      const vals = rows.map(get);
      if (vals.filter((v) => v !== undefined).length < 2) return;
      const top = Math.max(...vals.map((v) => Math.abs(v ?? 0))) || 1, bw = Math.max(6, Math.min(36, w - 22));
      out.push('', P('dim', title));
      rows.forEach((r, i) => {
        const v = vals[i];
        out.push(fit(r.symbol, 9) + (v === undefined ? P('dim', '—') : `${P(v < 0 ? 'down' : i === 0 ? 'accent' : 'border', bar(Math.abs(v) / top, bw))} ${show(v)}`));
      });
    };
    bars('Operating margin', (r) => r.operating_margin ?? r.net_margin, (x) => `${(x * 100).toFixed(1)}%`);
    bars('Revenue growth', (r) => r.revenue_growth, (x) => pct(x * 100));
    bars('Price to earnings', (r) => r.pe, (x) => `${x.toFixed(1)}×`);
    if (d.gaps.length) out.push('', P('dim', `Nothing for ${d.gaps.join(', ')} from this source.`));
    if (rows.length === 1) out.push('', P('dim', `No peers from this source: name them, PEER ${d.symbol} A B C`));
    if (rows.some((r) => r.roic === undefined && r.roe !== undefined)) out.push(P('dim', 'Return is on invested capital, or on equity where the source gives only that.'));
    out.push('', P('dim', 'Compares; does not say which is cheap to buy.'));
    return out;
  },
  footer: (d) => d.label,
};

// ---- Antevo, no account ----------------------------------------------------------------------

const grade = (v: unknown, P: Paint) => { const s = clean(v); return P(s === 'high' ? 'down' : s === 'medium' ? 'warn' : 'dim', s); };
const trend = (v: unknown, P: Paint) => {
  const s = clean(v);
  return s === 'rising' ? P('down', '▲ rising') : s === 'falling' || s === 'easing' ? P('up', '▼ ' + s) : s === 'new' ? P('accent', '✦ new') : P('dim', `▬ ${s || 'steady'}`);
};

const brf: PanelDef = {
  code: 'BRF', title: 'The 07:00 Brief', takes: 'nothing', kind: 'open',
  about: "this morning's brief: regime, what matters, the take, what to watch",
  load: async (env) => (await env.antevo('0700', 'get_morning_brief')).s,
  render(s, w, _h, P) {
    const b = s?.brief;
    if (!b) return [P('dim', 'No brief published yet today.')];
    const out = [...wrap(md(b.title), w).map((l) => P.bold(P('accent', l))), ...para(b.subtitle, w, P, 'dim'), ''];
    if (b.regime?.label) out.push(`${P('dim', 'REGIME  ')}${P.bold(P('warn', md(b.regime.label)))}`, ...para(b.regime.narrative, w, P), '');
    (b.what_matters ?? []).forEach((m: any, i: number) => {
      out.push(...field(`${i + 1}`, md(m.headline), w, 3).map((l) => P.bold(l)));
      out.push(...wrap(md(m.why), w - 3).map((l) => '   ' + l));
      if (m.so_what) out.push(...wrap(`So what: ${md(m.so_what)}`, w - 3).map((l) => '   ' + P('dim', l)));
      out.push('');
    });
    if (b.take) out.push(P('dim', 'THE TAKE'), ...para(b.take, w, P), '');
    if (b.signal?.indicator) out.push(P('dim', 'THE SIGNAL'), ...para(b.signal.indicator, w, P), ...para(b.signal.why_it_leads, w, P, 'dim'), '');
    if (b.watch?.length) { out.push(P('dim', 'WATCH')); for (const x of b.watch) out.push(...field(' ·', md(x), w, 3)); }
    return out;
  },
  footer: (s) => antevoFooter('The 07:00 Brief by Antevo', s?.date),
};

const risk: PanelDef = {
  code: 'RISK', title: 'Risk radar', takes: 'nothing', kind: 'open',
  about: 'the risks Antevo is tracking, graded in words',
  load: async (env) => (await env.antevo('executive', 'get_risk_radar')).s,
  render(s, w, _h, P) {
    const out: string[] = [];
    if (s?.regime?.label) out.push(`${P('dim', 'REGIME  ')}${P.bold(P('warn', md(s.regime.label)))}`, '');
    for (const r of s?.risks ?? []) {
      out.push(...wrap(md(r.title), w).map((l) => P.bold(l)));
      out.push(`${trend(r.trend, P)} ${P('dim', '·')} ${grade(r.impact, P)} ${P('dim', 'impact ·')} ${grade(r.probability, P)} ${P('dim', 'probability')}`
        + (r.mornings_on_radar ? P('dim', ` · ${r.mornings_on_radar} mornings on the radar`) : ''));
      out.push(...para(r.why_it_matters, w, P, 'dim'));
      if (r.watch_indicator) out.push(...field('Watch', md(r.watch_indicator), w, 6));
      out.push('');
    }
    return out.length ? out : [P('dim', 'No risks on the radar today.')];
  },
  footer: (s) => antevoFooter('Antevo Executive Brief', s?.as_of),
};

const cal: PanelDef = {
  code: 'CAL', title: 'Coming up', takes: 'nothing', kind: 'open',
  about: 'the dated events ahead and what each would signal',
  load: async (env) => (await env.antevo('executive', 'get_catalysts')).s,
  render(s, w, _h, P) {
    const out: string[] = [];
    for (const c of s?.items ?? []) {
      out.push(...field(day(c.date), md(c.event), w, 12).map((l, i) => (i === 0 ? P('accent', l.slice(0, 12)) + P.bold(l.slice(12)) : P.bold(l))));
      if (c.signal) out.push(...wrap(md(c.signal), w - 12).map((l) => ' '.repeat(12) + P('dim', l)));
      out.push('');
    }
    for (const c of s?.undated ?? []) out.push(...field('undated', md(c.event ?? c), w, 12));
    return out.length ? out : [P('dim', 'Nothing dated in the next two weeks.')];
  },
  footer: (s) => antevoFooter('Antevo Executive Brief', s?.as_of),
};

const trem: PanelDef = {
  code: 'TREM', title: 'Tremor Watch', takes: 'nothing', kind: 'open',
  about: 'how many market relationships stopped behaving this week',
  load: async (env) => (await env.antevo('tremor', 'get_tremor_index')).s,
  render(s, w, _h, P) {
    const r = s?.reading;
    if (!r) return [P('dim', "No reading yet for this week.")];
    const tone: Tone = r.status === 'Calm' ? 'up' : r.status === 'Elevated' ? 'warn' : 'down';
    const out = [`${P.bold(P(tone, clean(r.status).toUpperCase()))}  ${P.bold(`${r.times_normal}×`)} a normal Friday  ${P('dim', `week of ${clean(s.week)}`)}`];
    const L = s.lines;
    if (L?.severe) {
      const sw = Math.max(20, Math.min(70, w - 14)), top = L.severe * 1.15;
      out.push(`${P('dim', 'calm ')}${P(tone, scale(r.level, 0, top, sw, [L.elevated, L.high, L.severe]))}${P('dim', ' severe')}`);
      const n = s.normal_friday;
      if (n) out.push(P('dim', cut(`     ┼ elevated ${(L.elevated / n).toFixed(1)}× · high ${(L.high / n).toFixed(1)}× · severe ${(L.severe / n).toFixed(1)}×`, w)));
    }
    out.push(`${r.pairs_breaking} of ${r.pairs_read} pairs breaking` + (r.rank_since_2001 ? P('dim', ` · rank ${r.rank_since_2001} of ${r.fridays_since_2001} Fridays since 2001`) : ''));
    if (s.last_week) out.push(P('dim', `Last week ${s.last_week.times_normal}×, ${clean(s.last_week.status)}`));
    const fams: any[] = s.families ?? [];
    if (fams.length) {
      const top = Math.max(4, ...fams.map((f) => f.times_normal ?? 0)), bw = Math.max(8, Math.min(30, w - 40));
      out.push('', P('dim', `${fit('Family', 18)}${fit('× its normal', bw + 1)}${rfit('pairs', 7)}`));
      for (const f of fams) {
        const t: Tone = f.times_normal >= 2 ? 'warn' : f.times_normal >= 1 ? 'accent' : 'border';
        out.push(`${fit(clean(f.family), 18)}${P(t, bar((f.times_normal ?? 0) / top, bw))} ${rfit(`${f.breaking}/${f.pairs}`, 7)} ${P(t, rfit(`${f.times_normal}×`, 6))}`);
      }
    }
    if (s.provisional) out.push('', ...para(s.provisional, w, P, 'dim'));
    return out;
  },
  footer: (s) => `Antevo Tremor Index · ${clean(s?.week)} · descriptive, not a forecast`,
};

const links: PanelDef = {
  code: 'LINKS', title: 'Links breaking', takes: 'maybe', kind: 'open',
  about: 'the market pairs furthest from their own usual: LINKS, or LINKS gold',
  load: async (env, arg) => ({ ...(await env.antevo('tremor', 'get_tremor_pairs', arg ? { market: arg } : {})).s, asked: arg }),
  render(s, w, _h, P) {
    const pairs: any[] = s?.pairs ?? [];
    if (!pairs.length) return [P('dim', s?.asked ? `No pair with "${clean(s.asked)}" is breaking this week.` : 'No pairs breaking this week.')];
    const nw = Math.max(16, w - 38);
    const out = [P('dim', `${fit('pair', nw)}${rfit('corr', 7)}${rfit('usual', 7)}${rfit('z', 7)}  direction`)];
    for (const p of pairs) {
      const up = clean(p.direction) === 'strengthening';
      out.push(`${fit(`${clean(p.anchor)} ↔ ${clean(p.asset)}`, nw)}${rfit(Number(p.correlation).toFixed(2), 7)}${P('dim', rfit(p.correlation_52w === undefined ? '' : Number(p.correlation_52w).toFixed(2), 7))}`
        + `${P.bold(rfit(`${p.z >= 0 ? '+' : '−'}${Math.abs(p.z).toFixed(1)}`, 7))}  ${P(up ? 'accent' : 'warn', up ? '→← closer' : '←→ apart')}`);
    }
    if (s.more) out.push(P('dim', `and ${s.more} more`));
    return out;
  },
  footer: (s) => `Antevo Tremor Index · ${clean(s?.week)} · ${s?.pairs_breaking ?? '?'} of ${s?.pairs_read ?? '?'} pairs breaking`,
};

const strat: PanelDef = {
  code: 'STRAT', title: 'Strategy Radar', takes: 'nothing', kind: 'open',
  about: "today's business board: risks and opportunities for companies",
  load: async (env) => (await env.antevo('strategy', 'get_business_board')).s,
  render(s, w, _h, P) {
    const out: string[] = [];
    for (const e of s?.entries ?? []) {
      const opp = clean(e.kind) === 'opportunity';
      out.push(`${P(opp ? 'up' : 'down', opp ? '◆ OPPORTUNITY' : '◆ RISK')} ${P('dim', `· ${clean(e.theme).replace(/_/g, ' ')}`)}`);
      out.push(...wrap(md(e.title), w).map((l) => P.bold(l)));
      out.push(`${grade(e.impact, P)} ${P('dim', 'impact ·')} ${grade(e.likelihood, P)} ${P('dim', 'likelihood ·')} ${trend(e.trend, P)}` + (e.mornings_on_board > 1 ? P('dim', ` · ${e.mornings_on_board} mornings`) : ''));
      if (e.watch) out.push(...field('Watch', md(e.watch), w, 6).map((l) => P('dim', l)));
      out.push('');
    }
    return out.length ? out : [P('dim', 'No board published yet today.')];
  },
  footer: (s) => `${clean(s?.credit ?? 'Antevo Strategy Radar')} · possible responses, never advice`,
};

const pulse: PanelDef = {
  code: 'PULSE', title: 'Market pulse', takes: 'nothing', kind: 'open',
  about: 'the indices and markets Antevo publishes each morning',
  load: async (env) => (await env.antevo('executive', 'get_market_snapshot')).s,
  render(s, w, _h, P) {
    const items: any[] = s?.items ?? [];
    if (!items.length) return [P('dim', 'No snapshot published yet today.')];
    const cw = w >= 60 ? 8 : 7, nw = Math.max(10, Math.min(26, w - 10 - cw * 4 - 2)), sw = Math.max(0, Math.min(20, w - nw - 10 - cw * 4 - 2));
    const out = [P('dim', `${fit('', nw)}${rfit('last', 10)}${rfit('day', cw)}${rfit('week', cw)}${rfit('month', cw)}${rfit('year', cw)}  ${sw >= 8 ? '52-week range' : ''}`)];
    for (const i of items) {
      const c = (x: unknown) => P.sign(Number(x), rfit(pct(x === null || x === undefined ? undefined : Number(x)), cw));
      const range = sw >= 8 && i.high_52w > i.low_52w ? P('dim', scale(i.price, i.low_52w, i.high_52w, sw)) : '';
      out.push(`${P.bold(fit(clean(i.display_name ?? i.ticker), nw))}${rfit(price(i.price), 10)}${c(i.pct_change_1d)}${c(i.pct_change_1w)}${c(i.pct_change_1m)}${c(i.pct_change_ytd)}  ${range}`);
    }
    return out;
  },
  footer: (s) => antevoFooter('Antevo Executive Brief', s?.as_of),
};

const exec: PanelDef = {
  code: 'EXEC', title: 'Executive Brief', takes: 'nothing', kind: 'open',
  about: "Antevo's daily read on markets and the world",
  load: async (env) => (await env.antevo('executive', 'get_executive_brief')).s,
  render(s, w, _h, P) {
    const b = s?.brief;
    if (!b) return [P('dim', 'No brief published yet today.')];
    const out = [...wrap(md(b.title), w).map((l) => P.bold(P('accent', l))), ...para(b.hero, w, P), ''];
    for (const m of b.market_snapshot ?? []) out.push(...field(' ·', md(m), w, 3));
    if (b.take) out.push('', P('dim', 'THE TAKE'), ...para(b.take, w, P));
    const d = b.plain_language?.decode;
    if (d?.lesson) out.push('', P('dim', 'IN PLAIN WORDS'), ...para(d.tape_says, w, P), ...para(d.capital_does, w, P), ...para(d.lesson, w, P, 'accent'));
    return out;
  },
  footer: (s) => antevoFooter('Antevo Executive Brief', s?.as_of),
};

const cover: PanelDef = {
  code: 'COVER', title: 'Coverage', takes: 'maybe', kind: 'open',
  about: "Antevo's longer note on an area: COVER lists them, COVER energy opens one",
  async load(env, arg) {
    const list = (await env.antevo('executive', 'list_coverage')).s;
    if (!arg) return { list };
    const want = arg.toLowerCase(), areas: any[] = list?.areas ?? [];
    const hit = areas.find((a) => a.area === want) ?? areas.find((a) => `${a.area} ${a.name}`.toLowerCase().includes(want));
    if (!hit) return { list, miss: arg };
    return { note: (await env.antevo('executive', 'get_coverage', { area: hit.area })).s };
  },
  render(d, w, _h, P) {
    if (d.note) return [P.bold(P('accent', clean(d.note.name))), '', ...para(d.note.note, w, P)];
    const out = d.miss ? [P('warn', `No coverage area matches "${clean(d.miss)}".`), ''] : [];
    out.push(P('dim', 'Type COVER and a word from the name:'), '');
    for (const a of d.list?.areas ?? []) out.push(`${fit(clean(a.name), Math.min(34, w - 26))} ${P('dim', `latest ${clean(a.latest)} · ${a.days_published} days published`)}`);
    return out;
  },
  footer: (d) => antevoFooter('Antevo Executive Brief', d.note?.as_of),
};

// ---- Antevo, signed in -----------------------------------------------------------------------

const desk: PanelDef = {
  code: 'DESK', title: 'Research desk', takes: 'text', kind: 'account',
  about: 'put a question to an Antevo research desk: DESK rates the next SNB decision?',
  async load(env, arg) {
    const [d, ...q] = arg.split(/\s+/);
    if (!d || !q.length) throw new Hint(['DESK needs a desk and a question: DESK rates what does the desk make of the next SNB decision?']);
    try {
      const r = await env.antevo('research', 'ask_desk', { desk: d.toLowerCase(), question: q.join(' ') });
      return { desk: d.toLowerCase(), question: q.join(' '), text: r.s?.answer ?? r.text, note: r.s?.note };
    } catch (e: any) {
      if (/needs an account/.test(String(e?.message))) throw new Hint(['The research desks need your Antevo account.', 'Leave the terminal (Q), run  antevo login , and come back.']);
      throw e;
    }
  },
  render: (d, w, _h, P) => [...wrap(clean(d.question), w).map((l) => P.bold(l)), '', ...para(d.text, w, P), ...(d.note ? ['', ...para(d.note, w, P, 'dim')] : [])],
  footer: (d) => `Antevo Research · ${d.desk} desk · editorial research, not investment advice`,
};

// ---- the terminal's own ----------------------------------------------------------------------

const src: PanelDef = {
  code: 'SRC', title: 'Your sources', takes: 'nothing', kind: 'desk',
  about: 'where each kind of market data comes from, and how to change it',
  load: async (env) => ({ rows: SLOTS.map((s) => ({ slot: s, means: SLOT_MEANS[s], from: env.data.from(s), own: env.data.own(s) })) }),
  render(d, w, _h, P) {
    const out = [P('dim', `${fit('Market data', 14)}from`)];
    for (const r of d.rows) out.push(`${P.bold(fit(r.slot, 14))}${P(r.own ? 'accent' : 'dim', r.from)}${P('dim', `  ${r.means}`)}`);
    out.push('');
    const cmd = (k: string, v: string) => out.push(...field(k, v, w, Math.min(26, Math.max(12, Math.floor(w / 2)))).map((l, i) => (i === 0 ? P.bold(P('accent', l.slice(0, Math.min(26, Math.max(12, Math.floor(w / 2)))))) + l.slice(Math.min(26, Math.max(12, Math.floor(w / 2)))) : l)));
    cmd('SRC ADD fmp', 'a provider you hold a key for: fmp, alphavantage, twelvedata, eodhd, tiingo, finnhub, polygon. The key is typed hidden.');
    cmd('SRC ADD files <folder>', 'a folder of SYMBOL.csv files: date and close, and open, high, low, volume when there');
    cmd('SRC USE history antevo', 'hand a kind of data back to Antevo, or to another source you added');
    out.push('', ...para('What comes from your sources stays on this machine and is never sent to Antevo. A key is kept in your keychain. An MCP server of your own is added in a shell: antevo sources add mcp --url …', w, P, 'dim'));
    return out;
  },
};

export const PANELS: PanelDef[] = [px, chart, tech, peer, ...ANALYST, ...BOOK, ...TODAY, ...ESTATE, ...MORE_ACCOUNT, brf, pulse, risk, cal, trem, links, strat, exec, cover, ...MORE_OPEN, desk, ...MORE_DESK, src];

const help: PanelDef = {
  code: 'HELP', title: 'How it works', takes: 'nothing', kind: 'desk',
  about: 'this page',
  load: async () => ({}),
  render(_d, w, _h, P) {
    const out: string[] = [];
    const group = (title: string, kind: PanelDef['kind']) => {
      out.push(P('dim', title));
      for (const p of PANELS.filter((x) => x.kind === kind)) out.push(...field(p.code, p.about, w, 8).map((l, i) => (i === 0 ? P.bold(P('accent', l.slice(0, 8))) + l.slice(8) : l)));
      out.push('');
    };
    out.push(...para('Type a code and Enter to open a panel. Type an instrument on its own (AAPL) to point the chart, the technical read and the peers at it.', w, P), '');
    group('FROM YOUR OWN SOURCE: price levels and figures, labelled, never sent to Antevo', 'own');
    group('FROM ANTEVO, NO ACCOUNT', 'open');
    group('YOUR BOOK AND THE DESKS: FROM ANTEVO, SIGNED IN (antevo login)', 'account');
    out.push(P('dim', 'THE DESK'));
    const keys: [string, string][] = [['SRC', 'your sources; SRC ADD fmp adds one without leaving'], ['HH', 'the households your account reads; HH 2 picks one'], ['+CODE', 'a second panel of the same kind: +CHART MSFT'], ['X', 'close the panel in focus; X 3 closes the third'],
      ['Tab', 'move the focus to the next panel; Shift+Tab goes back'], ['Enter', 'on an empty line: the panel in focus fills the screen, and back'],
      ['↑ ↓', 'scroll the panel in focus; PgUp and PgDn by a page'], ['R', 'ask every source again'], ['MOVE', 'reorder: MOVE 3 1 puts panel 3 first; also UP, DOWN, FIRST, LAST'], ['SAVE', 'keep this desk for next time'],
      ['NIGHT', 'the colours; also AMBER and PAPER'], ['Q', 'leave']];
    for (const [k, v] of keys) out.push(P.bold(P('accent', fit(k, 8))) + v);
    return out.map((l) => cut(l, w));
  },
};

PANELS.push(help);

export function panel(code: string): PanelDef | undefined {
  return PANELS.find((p) => p.code === code.toUpperCase());
}

/** Panels that follow the focus instrument. */
export const FOLLOWS = ['CHART', 'TECH', 'PEER', 'DD', 'SEAS'];

/** Panels that take a list, and use the watchlist when none is typed. */
export const LISTS = ['COMP', 'CORR', 'SCAN'];

export { len };
