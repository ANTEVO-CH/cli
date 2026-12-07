/**
 * antevo terminal: the drawing, the command line and the desk, without a
 * terminal, a key or a network. The data is the demo's (made up) and Antevo
 * is a fake that records what it was asked.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, cut, fit, len, lineChart, painter, pct, spark, THEMES, wrap } from '../dist/terminal/draw.js';
import { Desk, layout, parseCommand } from '../dist/terminal/desk.js';
import { demoBars, demoBook, demoData, DEMO_LABEL } from '../dist/terminal/demo.js';
import { candles, correlation, drawdowns, indexed, returns, scan, seasonality, together } from '../dist/terminal/analysis.js';
import { bookFrom, touches } from '../dist/terminal/book.js';
import { candleChart } from '../dist/terminal/draw.js';
import { PANELS } from '../dist/terminal/panels.js';
import { firstDesk } from '../dist/terminal/run.js';

const NOW = () => new Date('2026-12-05T10:00:00Z');
const plain = painter(THEMES.NIGHT, true);
const colour = painter(THEMES.NIGHT, false);

const ANSWERS = {
  get_morning_brief: { date: '2026-12-05', brief: { title: 'Jobs fell', subtitle: 'And nobody was rescued', regime: { label: 'Bad news', narrative: 'A weak report.' },
    what_matters: [{ headline: 'The market looked through it', why: 'Payrolls fell.', so_what: 'Yields held.' }], take: 'Step back.', watch: ['The Fed'] } },
  get_tremor_index: { week: '2026-12-04', normal_friday: 0.0335, lines: { elevated: 0.07, high: 0.12, severe: 0.23 },
    reading: { level: 0.086, times_normal: 2.56, status: 'Elevated', pairs_read: 669, pairs_breaking: 61 },
    families: [{ family: 'Bonds', pairs: 112, breaking: 18, times_normal: 2.38 }] },
  get_risk_radar: { as_of: '2026-12-05', risks: [{ title: 'Lenders balk', trend: 'rising', impact: 'high', probability: 'medium', why_it_matters: 'Debt.' }] },
  get_catalysts: { as_of: '2026-12-05', items: [{ date: '2026-12-08', event: 'Ten-year auction', signal: 'Supply.' }] },
  get_business_board: { as_of: '2026-12-05', credit: 'Antevo Executive Brief, 2026-12-05', entries: [{ kind: 'risk', theme: 'funding_rates', title: 'Yields held', impact: 'high', likelihood: 'high', trend: 'steady' }] },
  get_market_snapshot: { as_of: '2026-12-05', items: [{ display_name: 'S&P 500', price: 7297.07, pct_change_1d: -1.47, pct_change_1w: -0.004, pct_change_1m: -5.1, pct_change_ytd: 6.6, high_52w: 7844, low_52w: 6316 }] },
};

function fakeAntevo(over = {}) {
  const calls = [];
  const f = async (server, tool, args = {}) => {
    calls.push({ server, tool, args });
    const s = over[tool] ?? ANSWERS[tool];
    if (s instanceof Error) throw s;
    if (!s) throw new Error(`${server} needs an account — run \`antevo login\` first`);
    return { s, text: '' };
  };
  f.close = async () => {};
  f.calls = calls;
  return f;
}

function fakeApi(log = []) {
  return {
    keyed: () => ['fmp', 'polygon'],
    known: (id) => ({ fmp: 'Financial Modeling Prep', polygon: 'Polygon', files: 'Your files' })[id],
    hasKey: async () => false,
    add: async (id, settings, key) => { log.push({ id, settings, key }); return `Added ${id}.`; },
    use: async (slot, id) => `${slot} now comes from ${id}.`,
    reload: async () => demoData(NOW),
    save: async (s) => { log.push({ saved: s }); },
  };
}

/** A source with nothing of its own: every slot is Antevo's. */
const noData = { from: () => 'Antevo', own: () => false, label: () => '', prices: async () => null, history: async () => null, fundamentals: async () => null };

async function demoDesk(antevo = fakeAntevo(), api = fakeApi()) {
  const data = demoData(NOW);
  const desk = new Desk({ data, antevo, now: NOW }, api);
  await firstDesk(desk, data, ['ALPEN', 'GLACR', 'INDEX']);
  await desk.settle();
  return desk;
}

test('text knows its width, with or without colour', () => {
  const red = colour('down', 'falling');
  assert.equal(len(red), 7);
  assert.equal(len(cut(red, 4)), 4);
  assert.ok(cut(red, 4).includes('…'));
  assert.equal(len(fit(red, 12)), 12);
  assert.equal(len(fit('héllo — ✦', 6)), 6);
  assert.deepEqual(wrap('one two three', 7), ['one two', 'three']);
  assert.deepEqual(wrap('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
  assert.equal(pct(-0.004), '0.0%');
  assert.equal(pct(1.26), '+1.3%');
});

test('text from outside cannot carry escape codes onto the screen', () => {
  assert.equal(clean('Acme\x1b[2J\x1b[31m Corp\x07\x9b'), 'Acme Corp');
  assert.equal(clean('a\tb\r'), 'a b');
});

test('a chart is exactly the size asked, and a flat or empty series still draws', () => {
  const xs = demoBars('ALPEN', NOW()).map((b) => b.close);
  for (const [w, h] of [[60, 12], [10, 3], [2, 1]]) {
    const c = lineChart([{ values: xs, tone: 'accent' }], w, h, plain);
    assert.equal(c.lines.length, h);
    for (const l of c.lines) assert.equal(len(l), w);
    assert.ok(c.hi > c.lo);
  }
  assert.equal(lineChart([{ values: [5, 5, 5], tone: 'accent' }], 8, 2, plain).lines.length, 2);
  assert.equal(lineChart([], 8, 2, plain).lines.join(''), ' '.repeat(16));
  assert.equal(len(spark(xs, 20)), 20);
});

test('the command line: codes, instruments, and the words that run the desk', () => {
  assert.deepEqual(parseCommand(''), { do: 'zoom' });
  assert.deepEqual(parseCommand('q'), { do: 'quit' });
  assert.deepEqual(parseCommand('chart aapl 6m'), { do: 'open', code: 'CHART', arg: 'aapl 6m', another: false });
  assert.deepEqual(parseCommand('+CHART MSFT'), { do: 'open', code: 'CHART', arg: 'MSFT', another: true });
  assert.deepEqual(parseCommand('nesn.sw'), { do: 'symbol', symbol: 'NESN.SW' });
  // CAL is a panel; $CAL is the instrument.
  assert.equal(parseCommand('CAL').do, 'open');
  assert.deepEqual(parseCommand('$CAL'), { do: 'symbol', symbol: 'CAL' });
  assert.deepEqual(parseCommand('x 3'), { do: 'close', which: 3 });
  assert.deepEqual(parseCommand('SRC ADD fmp'), { do: 'src', sub: 'ADD', args: ['fmp'] });
  assert.equal(parseCommand('amber').do, 'theme');
  assert.equal(parseCommand('rm -rf /').do, 'say');
  assert.equal(parseCommand('LOGIN').do, 'say');
  assert.deepEqual(parseCommand('move 3 1'), { do: 'move', which: 3, to: '1' });
  assert.deepEqual(parseCommand('MOVE 2 up'), { do: 'move', which: 2, to: 'UP' });
  assert.deepEqual(parseCommand('move last'), { do: 'move', to: 'LAST' });
  assert.equal(parseCommand('MOVE').do, 'say');
  assert.equal(parseCommand('MOVE 1 2 3').do, 'say');
  assert.deepEqual(parseCommand('$MOVE'), { do: 'symbol', symbol: 'MOVE' });
});

test('MOVE reorders the panels, the focus follows, and SAVE keeps the order', async () => {
  const desk = await demoDesk();
  const before = desk.tiles.map((t) => t.code);
  assert.ok(before.length >= 4);
  await desk.exec('MOVE 3 1');
  assert.deepEqual(desk.tiles.map((t) => t.code), [before[2], before[0], before[1], ...before.slice(3)]);
  assert.equal(desk.focus, 0);
  assert.deepEqual(desk.saved().tiles.map((t) => t.code), desk.tiles.filter((t) => t.code !== 'HELP').map((t) => t.code));
  await desk.exec('MOVE DOWN');                      // one word: the panel in focus
  assert.equal(desk.tiles[1].code, before[2]);
  assert.equal(desk.focus, 1);
  await desk.exec('MOVE 1 LAST');
  assert.equal(desk.tiles.at(-1).code, before[0]);
  const order = desk.tiles.map((t) => t.code);
  for (const bad of ['MOVE 1 UP', `MOVE ${order.length} DOWN`, 'MOVE 99 1', 'MOVE 1 99', 'MOVE 2 2', 'MOVE 1 SIDEWAYS']) {
    await desk.exec(bad);
    assert.deepEqual(desk.tiles.map((t) => t.code), order, bad);
    assert.ok(desk.message, bad);
  }
});

test('panels tile the screen exactly, and the focus picks the page', () => {
  for (const [n, w, h] of [[1, 80, 30], [3, 100, 40], [6, 170, 50], [9, 170, 50], [12, 100, 30], [5, 60, 40]]) {
    const { cells, pages } = layout(n, w, h, 0, false);
    const area = cells.reduce((s, c) => s + c.w * c.h, 0);
    assert.equal(area, w * h, `${n} panels at ${w}x${h}`);
    assert.ok(pages >= 1);
  }
  const paged = layout(12, 100, 30, 11, false);
  assert.ok(paged.pages > 1);
  assert.ok(paged.cells.some((c) => c.index === 11));
  assert.deepEqual(layout(6, 100, 40, 4, true).cells, [{ index: 4, x: 0, y: 0, w: 100, h: 40 }]);
});

test('every frame is exactly the size of the screen, at any size and in colour', async () => {
  const desk = await demoDesk();
  for (const [w, h] of [[170, 50], [120, 40], [100, 30], [84, 24], [60, 20], [40, 12]]) {
    for (const P of [plain, colour]) {
      const f = desk.frame(w, h, P);
      assert.equal(f.length, h, `${w}x${h} height`);
      f.forEach((l, i) => assert.equal(len(l), w, `${w}x${h} line ${i}`));
    }
  }
  desk.zoom = true;
  desk.frame(120, 40, plain).forEach((l) => assert.equal(len(l), 120));
});

test('the demo desk shows levels, labels them as made up, and never says buy or sell', async () => {
  const desk = await demoDesk();
  const text = desk.frame(200, 60, plain).join('\n');
  assert.ok(text.includes(DEMO_LABEL));
  assert.match(text, /CHART · Price · ALPEN/);
  assert.match(text, /50-day average/);
  assert.match(text, /RSI 14/);
  assert.match(text, /not a call to buy or sell/);
  assert.match(text, /Jobs fell/);                     // Antevo's brief beside it
  assert.doesNotMatch(text.replace(/not a call to buy or sell/g, '').replace(/cheap to buy/g, ''), /\b(buy|sell|overweight|underweight|target price)\b/i);
  for (const t of desk.tiles) assert.equal(t.status, 'ready', `${t.code}: ${t.words}`);
});

test("what comes from the person's own source is never sent to Antevo", async () => {
  const antevo = fakeAntevo();
  const desk = await demoDesk(antevo);
  await desk.exec('GLACR');
  await desk.exec('PEER GLACR ALPEN');
  await desk.exec('PX ALPEN TRAMS');
  await desk.settle();
  const sent = JSON.stringify(antevo.calls);
  for (const s of ['ALPEN', 'GLACR', 'TRAMS', 'INDEX']) assert.ok(!sent.includes(s), `${s} went to Antevo`);
  assert.ok(antevo.calls.every((c) => ['0700', 'tremor', 'executive', 'strategy'].includes(c.server)));
});

test('with no source of your own, a chart explains itself and Antevo shows no levels', async () => {
  const antevo = fakeAntevo();
  const desk = new Desk({ data: noData, antevo, now: NOW }, fakeApi());
  await firstDesk(desk, noData, []);
  await desk.exec('CHART AAPL');
  await desk.exec('PX AAPL');
  await desk.settle();
  const chart = desk.tiles.find((t) => t.code === 'CHART');
  assert.equal(chart.status, 'hint');
  assert.match(chart.words.join(' '), /SRC ADD fmp/);
  assert.equal(desk.tiles.find((t) => t.code === 'PX').status, 'hint');
  assert.deepEqual(desk.tiles.slice(0, 6).map((t) => t.code), ['BRF', 'PULSE', 'TREM', 'RISK', 'CAL', 'STRAT']);
  // The instrument reached Antevo only through the technical read, never through CHART or PX.
  assert.ok(antevo.calls.every((c) => c.tool !== 'get_market_data' && c.tool !== 'get_equity_fundamentals'));
  desk.frame(120, 40, plain).forEach((l) => assert.equal(len(l), 120));
});

test('a key typed in the terminal is masked, handed to the key store, and on no frame', async () => {
  const log = [];
  const desk = new Desk({ data: noData, antevo: fakeAntevo(), now: NOW }, fakeApi(log));
  await desk.exec('SRC ADD fmp');
  assert.equal(desk.secret.id, 'fmp');
  for (const c of 'sk-live-SECRET') await desk.key(c);
  const during = desk.frame(120, 30, plain).join('\n');
  assert.ok(!during.includes('SECRET'));
  assert.match(during, /Financial Modeling Prep key ▸ •{14}/);
  await desk.key('enter');
  await desk.settle();
  assert.deepEqual(log, [{ id: 'fmp', settings: {}, key: 'sk-live-SECRET' }]);
  assert.equal(desk.secret, undefined);
  assert.ok(!desk.frame(120, 30, plain).join('\n').includes('SECRET'));
  assert.equal(desk.env.data.from('history'), 'Demo data');          // the desk now reads the reloaded sources

  // Esc cancels without saving anything.
  await desk.exec('SRC ADD polygon');
  for (const c of 'abc') await desk.key(c);
  await desk.key('esc');
  assert.equal(desk.secret, undefined);
  assert.equal(desk.input, '');
  assert.equal(log.length, 1);
});

test('an instrument on its own moves the chart, the read and the peers, and keeps a range', async () => {
  const desk = await demoDesk();
  await desk.exec('CHART ALPEN 3M');
  await desk.exec('PEER'); await desk.exec('PX ALPEN'); await desk.exec('DD ALPEN 1Y'); await desk.exec('SEAS');
  await desk.exec('GLACR');
  await desk.settle();
  assert.equal(desk.symbol, 'GLACR');
  assert.equal(desk.tiles.find((t) => t.code === 'CHART').arg, 'GLACR 3M');
  assert.equal(desk.tiles.find((t) => t.code === 'PEER').arg, 'GLACR');
  assert.match(desk.tiles.find((t) => t.code === 'TECH').arg, /^GLACR/);
  assert.ok(desk.tiles.find((t) => t.code === 'PX').arg.includes('GLACR'));
  assert.equal(desk.tiles.find((t) => t.code === 'DD').arg, 'GLACR 1Y');
  assert.equal(desk.tiles.find((t) => t.code === 'SEAS').arg, 'GLACR');
});

test('an answer that arrives after a newer question is dropped', async () => {
  let release;
  const slow = { ...demoData(NOW), history: (symbol) => symbol === 'SLOW'
    ? new Promise((r) => { release = () => r({ data: demoBars('ALPEN', NOW()), source: 'demo', sourceName: 'Demo', cached: false, asked: NOW().toISOString() }); })
    : demoData(NOW).history(symbol, 700) };
  const desk = new Desk({ data: slow, antevo: fakeAntevo(), now: NOW }, fakeApi());
  const tile = desk.open('CHART', 'SLOW');
  desk.open('CHART', 'GLACR');
  await new Promise((r) => setTimeout(r, 20));
  release();
  await desk.settle();
  assert.equal(tile.arg, 'GLACR');
  assert.equal(tile.data.symbol, 'GLACR');
});

test('a source that fails says so in its own panel and leaves the rest standing', async () => {
  const desk = await demoDesk(fakeAntevo({ get_tremor_index: new Error('the server is busy') }));
  await desk.exec('TREM');
  await desk.settle();
  const trem = desk.tiles.find((t) => t.code === 'TREM');
  assert.equal(trem.status, 'error');
  const text = desk.frame(170, 50, plain).join('\n');
  assert.match(text, /the server is busy/);
  assert.match(text, /CHART · Price · ALPEN/);
  await desk.exec('NOPE NOPE');
  assert.match(desk.message, /not a code here/);
});

test('hostile text from a source is cleaned before it is drawn', async () => {
  const data = { ...demoData(NOW), prices: async () => ({ data: [{ symbol: 'ALPEN', price: 1, name: 'Evil\x1b[2J\x1b]0;pwn\x07 Corp' }], source: 'demo', sourceName: 'Demo', cached: false, asked: NOW().toISOString() }) };
  const desk = new Desk({ data, antevo: fakeAntevo({ get_morning_brief: { date: 'x', brief: { title: 'Hi\x1b[31m there\x1b[2J' } } }), now: NOW }, fakeApi());
  desk.open('PX', 'ALPEN'); desk.open('BRF');
  await desk.settle();
  const f = desk.frame(140, 30, plain).join('\n');
  assert.ok(!f.includes('\x1b'));
  assert.ok(!f.includes('\x07'));
});

test('every panel has a code, says what it is, and the desk is saved without help pages', async () => {
  const codes = PANELS.map((p) => p.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const p of PANELS) assert.ok(p.about && p.title, p.code);
  const log = [];
  const desk = await demoDesk(fakeAntevo(), fakeApi(log));
  await desk.exec('HELP');
  await desk.exec('SAVE');
  const saved = log.at(-1).saved;
  assert.ok(saved.tiles.length >= 5);
  assert.ok(!saved.tiles.some((t) => t.code === 'HELP'));
  assert.equal(saved.symbol, 'ALPEN');
  const again = new Desk({ data: demoData(NOW), antevo: fakeAntevo(), now: NOW }, fakeApi());
  again.restore({ ...saved, tiles: [...saved.tiles, { code: 'BOGUS', arg: '' }, null] });
  await again.settle();
  assert.deepEqual(again.tiles.map((t) => t.code), saved.tiles.map((t) => t.code));
});

// ---- the analyst's working set ---------------------------------------------------------------

const bars = (closes, start = '2024-01-01') => closes.map((close, i) => {
  const d = new Date(`${start}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i);
  return { date: d.toISOString().slice(0, 10), open: close, high: close * 1.01, low: close * 0.99, close };
});

test('drawdowns: the fall from the running high, its low, and when it was made back', () => {
  const d = drawdowns(bars([100, 110, 99, 88, 95, 110, 121, 115]));
  assert.equal(d.series[1], 0);
  assert.ok(Math.abs(d.series[3] - (88 / 110 - 1)) < 1e-12);
  assert.ok(Math.abs(d.current - (115 / 121 - 1)) < 1e-12);
  assert.equal(d.episodes[0].peak, '2024-01-02');
  assert.equal(d.episodes[0].trough, '2024-01-04');
  assert.equal(d.episodes[0].recovered, '2024-01-06');
  assert.ok(Math.abs(d.episodes[0].depth + 0.2) < 1e-12);
  assert.equal(d.episodes[1].recovered, undefined);            // still under water
});

test('correlation, a shared scale and shared dates', () => {
  const a = Array.from({ length: 60 }, (_, i) => Math.sin(i) * 0.01), b = a.map((v) => v * 2), c = a.map((v) => -v);
  assert.ok(Math.abs(correlation(a, b) - 1) < 1e-9);
  assert.ok(Math.abs(correlation(a, c) + 1) < 1e-9);
  assert.equal(correlation(a.slice(0, 5), b.slice(0, 5)), undefined);     // too few to say
  assert.equal(correlation(a, a.map(() => 0.01)), undefined);              // a flat series has none
  assert.deepEqual(indexed([50, 55, 45]).map((v) => Math.round(v * 1e6) / 1e6), [100, 110, 90]);
  assert.equal(returns([100, 110]).length, 1);
  const t = together([bars([1, 2, 3, 4]), bars([5, 6, 7], '2024-01-02')]);
  assert.deepEqual(t.dates, ['2024-01-02', '2024-01-03', '2024-01-04']);
  assert.deepEqual(t.cols, [[2, 3, 4], [5, 6, 7]]);
});

test('the calendar counts complete months only, and skips a gap in the history', () => {
  const rows = [['2024-01-31', 100], ['2024-02-29', 110], ['2024-03-28', 99], ['2025-01-31', 100], ['2025-02-28', 105], ['2025-03-14', 500]]
    .map(([date, close]) => ({ date, close }));
  const s = seasonality(rows);
  const feb = s.months[1], mar = s.months[2], jan = s.months[0];
  assert.equal(feb.years, 2);
  assert.ok(Math.abs(feb.avg - (0.10 + 0.05) / 2) < 1e-12);
  assert.equal(feb.hit, 1);
  assert.equal(mar.years, 1);                 // March 2025 is still running: not counted
  assert.equal(jan.years, 0);                 // January 2025 follows a ten-month gap: not a month's return
});

test('the screen says what a series did lately, never what to do', () => {
  const up = Array.from({ length: 300 }, (_, i) => 100 + i * 0.5);
  const r = scan(bars(up));
  assert.equal(r.trend, 'up');
  assert.ok(r.flags.includes('new 52-week high'));
  assert.ok(r.flags.includes('stretched upwards'));
  // A long rise, then a fall through the 200-day average three sessions before the end.
  const broke = [...up.slice(0, 290), ...Array.from({ length: 10 }, (_, i) => (i < 7 ? 244 - i : 150 - i))];
  const b = scan(bars(broke));
  assert.ok(b.flags.some((f) => /^crossed below its 200-day average \d+ sessions? ago$|^crossed below its 200-day average today$/.test(f)), b.flags.join('; '));
  assert.equal(scan(bars(up.slice(0, 40))).trend, 'too short');
  for (const f of [...r.flags, ...b.flags]) assert.doesNotMatch(f, /buy|sell|avoid|should/i);
});

test('candles merge sessions to fit, keep the range, and draw at the size asked', () => {
  const b = demoBars('ALPEN', NOW()).slice(-100);
  const cs = candles(b, 30);
  assert.ok(cs.length <= 30);
  assert.equal(cs.at(-1).close, b.at(-1).close);
  assert.equal(Math.max(...cs.map((c) => c.high)), Math.max(...b.map((x) => x.high)));
  assert.equal(cs.reduce((s, c) => s + c.sessions, 0), 100);
  const drawn = candleChart(cs, 40, 10, plain);
  assert.equal(drawn.lines.length, 10);
  for (const l of drawn.lines) assert.equal(len(l), 40);
  assert.equal(candleChart([], 8, 2, plain).lines.join(''), ' '.repeat(16));
});

test('every analyst panel draws on the demo data, at the size of the screen', async () => {
  const desk = new Desk({ data: demoData(NOW), antevo: fakeAntevo(), now: NOW }, fakeApi());
  desk.symbol = 'ALPEN'; desk.watch = 'ALPEN GLACR LAKEB TRAMS';
  for (const c of ['CHART ALPEN 6M CANDLE', 'COMP ALPEN GLACR LAKEB 1Y', 'DD TRAMS', 'SEAS', 'CORR', 'SCAN']) await desk.exec(c);
  await desk.settle();
  for (const t of desk.tiles) assert.equal(t.status, 'ready', `${t.code}: ${t.words}`);
  assert.equal(desk.tiles.find((t) => t.code === 'CORR').arg, 'ALPEN GLACR LAKEB TRAMS');      // a list panel takes the watchlist
  for (const [w, h] of [[170, 44], [100, 40], [60, 30]]) desk.frame(w, h, colour).forEach((l, i) => assert.equal(len(l), w, `${w}x${h} line ${i}`));
  const text = desk.frame(200, 60, plain).join('\n');
  assert.match(text, /closed higher/);
  assert.match(text, /Each starts at 100/);
  assert.match(text, /rose in/);
  assert.match(text, /coming apart|moving closer|No pair has changed/);
  assert.doesNotMatch(text.replace(/not a call to buy or sell/g, ''), /\b(buy|sell|overweight|underweight)\b/i);
  // One instrument is not a comparison, and says so instead of failing.
  await desk.exec('COMP ALPEN');
  await desk.settle();
  assert.equal(desk.tiles.find((t) => t.code === 'COMP').status, 'hint');
});

// ---- your book -------------------------------------------------------------------------------

const BOOK = {
  holdings: [{ name: 'ORACLE CORP', ticker: 'ORCL', share: 2.1, fund: false }, { name: 'NESTLE SA-REG', ticker: 'NESN', share: 6.0, fund: false },
    { name: 'TARGET CORP', ticker: 'TGT', share: 1.0, fund: false }, { name: 'VANGUARD TOT WORLD STK ETF', ticker: 'VT', share: 8.0, fund: true }],
  sectors: [{ value: 'Technology', pct: 38.7 }, { value: 'Energy', pct: 0.3 }],
  countries: [{ value: 'US', pct: 81.3 }, { value: 'CH', pct: 15.4 }, { value: 'TW', pct: 0.3 }, { value: 'DE', pct: 0.6 }, { value: 'FR', pct: 0.6 }],
  bonds: 12.9,
};

test('what today touches: a holding by name, then sector, bonds and country; small shares and loose words are left out', () => {
  const items = [
    { kind: 'RISK', title: 'Lenders balk at AI data centres', text: "Oracle's shares are heading for their worst year." },
    { kind: 'RISK', title: 'Oil spikes', text: 'Crude jumps on supply fears.' },                         // energy is 0.3% of the book: not counted
    { kind: 'EVENT', title: 'US ten-year note auction', text: '' },
    { kind: 'EVENT', title: 'Retailers miss their target', text: 'Tell us more.' },                       // "target" and "us" are words, not holdings
    { kind: 'RISK', title: 'Nestlé recalls a product', text: '' },                                         // the accent does not hide it
    { kind: 'LINK', title: 'TAIEX ↔ VIX (equity vol)', text: '' },                                         // Taiwan is 0.3%: not counted
    { kind: 'EVENT', title: 'ECB decision', text: '' },                                                    // the euro area together is 1.2%
  ];
  const { touched, untouched } = touches(BOOK, items);
  const by = (t) => touched.find((x) => x.item.title.startsWith(t));
  assert.deepEqual(by('Lenders').reasons.map((r) => r.why), ['you hold ORCL', 'Technology']);
  assert.equal(by('Oil'), undefined);
  assert.deepEqual(by('US ten-year').reasons.map((r) => r.why), ['Bonds', 'United States']);
  assert.equal(by('Retailers'), undefined);
  assert.deepEqual(by('Nestl').reasons.map((r) => r.why), ['you hold NESN']);
  assert.equal(by('TAIEX'), undefined);
  assert.deepEqual(by('ECB').reasons.map((r) => r.why), ['Euro area']);
  assert.equal(untouched, 3);
  assert.equal(touched[0].item.kind, 'RISK');
  assert.ok(touched[0].reasons[0].why.startsWith('you hold'));           // a named holding ranks first
});

test("the book is read from Wealth's answers: shares of the whole book, funds marked, bonds summed", () => {
  const b = bookFrom(
    { items: [{ name: 'APPLE INC', ticker: 'AAPL', market_value_portfolio_ccy: 250 }, { name: 'ISHARES 1-3 YEAR TREASURY BO', ticker: 'SHY', market_value_portfolio_ccy: 100 }] },
    { breakdown: [{ value: 'US', pct_of_book: 81.3 }] }, { breakdown: [{ value: 'Technology', pct_of_book: 38.7 }] },
    { total_market_value: 1000, allocation: [{ asset_class: 'EQUITY', market_value: 871 }, { asset_class: 'FIXED_INCOME', market_value: 129 }] });
  assert.equal(b.holdings[0].share, 25);
  assert.equal(b.holdings[0].fund, false);
  assert.equal(b.holdings[1].fund, true);
  assert.ok(Math.abs(b.bonds - 12.9) < 1e-9);
});

test('the book panels draw on the demo book, say it is made up, and send Antevo nothing new', async () => {
  const inner = fakeAntevo();
  const desk = new Desk({ data: demoData(NOW), antevo: demoBook(inner, NOW), now: NOW }, fakeApi());
  for (const c of ['MONEY', 'NET', 'TOP', 'CTRY', 'DRIFT']) await desk.exec(c);
  await desk.settle();
  for (const t of desk.tiles) assert.equal(t.status, 'ready', `${t.code}: ${t.words}`);
  const text = desk.frame(220, 70, plain).join('\n');
  assert.match(text, /Demo book, made up/);
  assert.match(text, /In your book: /);
  assert.match(text, /not a measure of impact/);
  assert.match(text, /Net worth/);
  assert.ok(inner.calls.every((c) => c.server !== 'wealth'));               // the demo book never reaches Antevo
  assert.ok(inner.calls.every((c) => Object.keys(c.args).length === 0));    // and the day's reads are asked for with nothing about the book
  for (const [w, h] of [[170, 50], [90, 36], [60, 24]]) desk.frame(w, h, colour).forEach((l, i) => assert.equal(len(l), w, `${w}x${h} line ${i}`));
});

test('signed out, the book panels say how to sign in; several households ask which, and HH picks', async () => {
  const out = new Desk({ data: noData, antevo: fakeAntevo(), now: NOW }, fakeApi());
  await out.exec('NET');
  await out.settle();
  assert.equal(out.tiles[0].status, 'hint');
  assert.match(out.tiles[0].words.join(' '), /antevo login/);

  const households = [{ household_id: 'h-1', name: 'Family' }, { household_id: 'h-2', name: 'Model Book' }];
  const seen = [];
  const antevo = async (server, tool, args = {}) => {
    seen.push({ tool, args });
    if (tool === 'list_households') return { s: { items: households }, text: '' };
    if (!args.household_id) return { s: { code: 'missing_required_argument', details: { households } }, text: '' };
    if (tool === 'get_drift_snapshot') return { s: { items: [{ portfolio_name: 'Growth', reason: 'no_targets', drift_pct: null }] }, text: '' };
    throw new Error('not in this test');
  };
  antevo.close = async () => {};
  const log = [];
  const desk = new Desk({ data: noData, antevo, now: NOW }, fakeApi(log));
  await desk.exec('DRIFT');
  await desk.settle();
  assert.equal(desk.tiles[0].status, 'hint');
  assert.match(desk.tiles[0].words.join('\n'), /HH 2 +Model Book/);
  await desk.exec('HH');
  assert.match(desk.message, /1 Family · 2 Model Book/);
  await desk.exec('HH model');
  await desk.settle();
  assert.equal(desk.env.household.id, 'h-2');
  assert.equal(desk.tiles[0].status, 'ready');
  assert.equal(seen.at(-1).args.household_id, 'h-2');
  assert.match(desk.frame(120, 30, plain).join('\n'), /no target set/);
  await desk.exec('SAVE');
  assert.deepEqual(log.at(-1).saved.household, { id: 'h-2', name: 'Model Book' });
  // A saved household is restored, and a malformed one is not.
  const again = new Desk({ data: noData, antevo, now: NOW }, fakeApi());
  again.restore({ tiles: [], household: { id: 'h-2', name: 'Model Book' } });
  assert.equal(again.env.household.id, 'h-2');
  const bad = new Desk({ data: noData, antevo, now: NOW }, fakeApi());
  bad.restore({ tiles: [], household: { id: 'x y; drop', name: 'n' } });
  assert.equal(bad.env.household, undefined);
});

// ---- today, in your own money ----------------------------------------------------------------

test('holdings in several portfolios are added up into one row', async () => {
  const { merged } = await import('../dist/terminal/book.js');
  const rows = merged([{ isin: 'X1', ticker: 'AAA', market_value_portfolio_ccy: 10 }, { isin: 'X2', ticker: 'BBB', market_value_portfolio_ccy: 25 }, { isin: 'X1', ticker: 'AAA', market_value_portfolio_ccy: 20 }]);
  assert.deepEqual(rows.map((r) => [r.ticker, r.market_value_portfolio_ccy, r.held_in]), [['AAA', 30, 2], ['BBB', 25, 1]]);
});

test('today\'s risks are shown costliest first, with the loan when it leaves its limit and no figure when there is no what-if', async () => {
  const { costLines, costed } = await import('../dist/terminal/today.js');
  const loan = (after, status) => ({ lender: 'Bank One', loan_to_value_now: 0.4, loan_to_value_after: after, status_after: status, reads: 'Past the agreed limit.' });
  const list = [
    { title: 'Small one', trend: 'rising', impact: 'high', probability: 'medium', scenario: { name: 'Rates +200bp' }, household_impact_abs: -1000, household_impact_pct: -0.01, loans: [loan(0.4, 'within_limit')] },
    { title: 'No figure', trend: 'stable', impact: 'medium', probability: 'low', scenario: null },
    { title: 'Big one', trend: 'rising', impact: 'medium', probability: 'medium', scenario: { name: 'Equity −20%' }, household_impact_abs: -90000, household_impact_pct: -0.2, loans: [loan(0.61, 'past_limit')] },
  ];
  assert.deepEqual(costed(list).map((r) => r.title), ['Big one', 'Small one', 'No figure']);
  const text = costLines(list, 'CHF', 90, plain).join('\n');
  assert.match(text, /CHF −90,000\.00 {2}−20\.0% of the book/);
  assert.match(text, /Loan at Bank One: 40\.0% → 61\.0% of the pledged holdings\. Past the agreed limit\./);
  assert.equal(text.match(/Loan at/g).length, 1);                           // a loan that stays inside its limit is not mentioned
  assert.match(text, /no figure for it\. That is\s+not the same as\s+no effect/);
});

test('MONEY, TODAY, LOAN, BAD and WATCH draw on the demo book; the watchlist shows no price', async () => {
  const desk = new Desk({ data: demoData(NOW), antevo: demoBook(fakeAntevo(), NOW), now: NOW }, fakeApi());
  for (const c of ['MONEY', 'TODAY', 'LOAN', 'BAD', 'WATCH']) await desk.exec(c);
  await desk.settle();
  for (const t of desk.tiles) assert.equal(t.status, 'ready', `${t.code}: ${t.words}`);
  const text = desk.frame(240, 80, plain).join('\n');
  assert.match(text, /WHAT TODAY'S RISKS WOULD COST YOU/);
  assert.match(text, /what-ifs, not forecasts/);
  assert.match(text, /limit 50%/);
  assert.match(text, /margin call 60%/);
  assert.match(text, /35 what-ifs run: 4 past the limit/);
  assert.match(text, /Dot-com Crash 2000, replayed on the whole book/);
  assert.match(text, /shown as moves in percent/);
  const watch = PANELS.find((p) => p.code === 'WATCH');
  const lines = watch.render(desk.tiles.find((t) => t.code === 'WATCH').data, 130, 30, plain).join('\n');
  const last = demoBars('ALPEN', NOW()).at(-1).close;
  assert.ok(!lines.includes(last.toFixed(2)), 'no price level from Antevo\'s market data');
  for (const [w, h] of [[170, 50], [90, 36], [60, 24]]) desk.frame(w, h, colour).forEach((l, i) => assert.equal(len(l), w, `${w}x${h} line ${i}`));
});

test('with no source of your own, CHART and TECH use Antevo\'s history in percent and never show a price', async () => {
  const bars = demoBars('GLACR', NOW());
  const ta = { instrument: { company_name: 'GLACIER CO' }, source: { name: 'Antevo Wealth' }, charts: { price_with_indicators: bars.map((b) => ({ ...b, SMA_50: 1 })) } };
  const antevo = fakeAntevo({ run_technical_analysis: ta });
  const desk = new Desk({ data: noData, antevo, now: NOW, household: { id: 'h1', name: 'One' } }, fakeApi());
  await desk.exec('CHART GLACR 6M');
  await desk.exec('+TECH GLACR');
  await desk.settle();
  for (const t of desk.tiles) assert.equal(t.status, 'ready', `${t.code}: ${t.words}`);
  const text = desk.frame(200, 44, plain).join('\n');
  assert.match(text, /In percent only: prices need your own source/);
  assert.match(text, /over 6M/);
  for (const b of bars.slice(-130)) assert.ok(!text.includes(b.close.toFixed(2)), `price level ${b.close} shown`);
  const asked = antevo.calls.filter((c) => c.tool === 'run_technical_analysis');
  assert.ok(asked.length >= 1);
  assert.ok(asked.every((c) => c.args.analysis_mode === 'analysis' && !('household_id' in c.args)));     // a read, never a backtest; nothing about the book
});

test('signed out with no source, CHART still says how to add one', async () => {
  const desk = new Desk({ data: noData, antevo: fakeAntevo(), now: NOW }, fakeApi());
  await desk.exec('CHART AAPL');
  await desk.settle();
  assert.equal(desk.tiles[0].status, 'hint');
  assert.match(desk.tiles[0].words.join(' '), /SRC ADD fmp/);
});

test('the estate panels draw on the demo book: succession, rehearsal, documents, family, goals, property, alerts, limits, rates', async () => {
  const { ESTATE, ruleName, basisPoints } = await import('../dist/terminal/estate.js');
  const desk = new Desk({ data: demoData(NOW), antevo: demoBook(fakeAntevo(), NOW), now: NOW }, fakeApi());
  for (const p of ESTATE) await desk.exec(p.code === 'RATE' ? 'RATE 50' : p.code);
  await desk.settle();
  for (const t of desk.tiles) assert.equal(t.status, 'ready', `${t.code}: ${t.words}`);
  const one = async (code) => { const d = new Desk({ data: demoData(NOW), antevo: demoBook(fakeAntevo(), NOW), now: NOW }, fakeApi()); await d.exec(code); await d.settle(); return d.frame(120, 60, plain).join('\n'); };
  const succ = await one('SUCC');
  assert.match(succ, /Partly ready/);
  assert.match(succ, /5 of 9 in place/);
  assert.match(succ, /✕ Power of attorney/);
  assert.match(succ, /3 confirmed · 3 open · 1 not relevant/);
  assert.match(succ, /reads the file, not the law/);
  const rehr = await one('REHR');
  assert.match(rehr, /1 step would stop your family/);
  assert.match(rehr, /Day 1 +Who is called/);
  assert.match(rehr, /✕ Someone can sign for the company +blocked/);
  assert.match(rehr, /2 checklist items are not confirmed yet/);
  const docs = await one('DOCS');
  assert.match(docs, /5 documents · 2 sealed/);
  assert.match(docs, /never read here/);
  assert.match(await one('FAM'), /Principal → owner → Company 1 +100%/);
  assert.match(await one('GOAL'), /CHF 390,000\.00 to go · 7 months behind/);
  assert.match(await one('PROP'), /Chalet \(made up\) +CHF 2,400,000\.00/);
  assert.match(await one('ALERT'), /3 unread/);
  const plan = await one('PLAN');
  assert.match(plan, /2 limits crossed in 1 portfolio: 1 hard · 1 soft/);
  assert.match(plan, /Demo growth \(made up\)/);
  assert.match(plan, /does not say what\s+to do/);
  const rate = await one('RATE 50');
  assert.match(rate, /0\.50 pts higher +1\.95% +CHF 29,250\.00 +\+7,500\.00/);
  assert.match(rate, /runs to 2029-03-31/);
  assert.match(rate, /says nothing about where rates will go/);
  for (const text of [succ, rehr, plan, rate]) assert.doesNotMatch(text, /\b(buy|sell|should)\b/i);
  assert.equal(ruleName("UCITS: Position NESN.SW is 21.6% (limit: 10%)"), 'UCITS: Position NESN.SW');
  assert.equal(ruleName("UCITS: Positions >5% sum to 100.0% (limit: 40%)"), 'UCITS: Positions above 5%, added up');
  assert.deepEqual(['', '50', '0.5%', '25bp', '-100'].map(basisPoints), [100, 50, 50, 25, 100]);
  for (const [w, h] of [[170, 50], [90, 36], [60, 24]]) desk.frame(w, h, colour).forEach((l, i) => assert.equal(len(l), w, `${w}x${h} line ${i}`));
});

test('succession is refused to a role that may not read it: the panel says who may, as a hint and not a failure', async () => {
  const refused = { code: 'forbidden_household', human_message: "Succession details are shared with the household's principals only. Ask the account owner if you expected to see them." };
  const antevo = Object.assign(async (server, tool) => ({ s: tool.includes('succession') ? refused : {}, text: '' }), { close: async () => {} });
  for (const code of ['SUCC', 'REHR']) {
    const desk = new Desk({ data: noData, antevo, now: NOW, household: { id: 'h', name: 'Book' } }, fakeApi());
    await desk.exec(code);
    await desk.settle();
    assert.equal(desk.tiles[0].status, 'hint', code);
    assert.match(desk.tiles[0].words.join(' '), /principals only.*owner, admins, members and spouse/);
  }
});

const TRADE = {
  screen_mark: { mark: 'Glacier', count: 40, registers: ['EM', 'CA'], source: { name: 'Antevo Trademark' },
    conflicts: [{ mark_text: 'GLACIER', jurisdiction: 'EM', status: 'REGISTERED', applicant: 'Loft Management GmbH', nice_classes: [9], filing_date: '2019-04-15', tier: 'identical' }] },
  holder_read: { name: 'Rolex SA', found: true, holder: 'Rolex SA', matched_on: 'name', confidence: 'moderate', marks_held: 638, distinct_marks: 167, offices: ['CH', 'EM'], classes: [14, 35],
    breakdown: { registered: 482, pending: 115, opposed: 0, dead: 2 }, first_filing: '1913-12-16', last_filing: '2026-12-03', label: 'Trades under its marks', blurb: 'Few names, tight classes.',
    signals: [{ key: 'conversion', label: 'Reaches registration', value: 0.996, reading: 'operator', evidence: '482 of 484 decided filings reached the register' }], leverage: [], source: { name: 'Antevo Trademark' } },
  opposition_window: { office: 'CH', name: 'Switzerland', window_months: 3, window_days: null, runs_from: 'publication of the registration', stage: 'after registration', citation: 'MSchG (Switzerland) Art. 31(2)', confidence: 'statutory',
    caveat: "Read from the cited provision. The user's counsel confirms it before acting.", source: { name: 'Antevo Trademark' } },
  get_sector_notes: { notes: [{ sector: 'real-assets-energy', title: 'Energy', text: 'Oil prices fell on Friday.\n\n**What to watch.** Hormuz.', as_of: '2026-12-05' }], publication: 'The 07:00 Brief by Antevo' },
  find_company: { candidates: [{ entity_id: 'ch_uid:CHE105909036', name: 'Nestlé AG', country: 'CH', uid: 'CHE-105.909.036', seat: 'Cham', match: 'identical' }], complete: false, charged: 0, source: 'Zefix', not_included: 'It is not a KYC, AML or sanctions-compliance screen.' },
  company_file: { charged: 50, summary: 'Nestlé AG, Cham. Register entry changed 2026-12-01.', sanctions: [{ list: 'SECO', checked_at: '2026-12-05', result: 'no entry found on this list' }], not_included: 'It is not a KYC, AML or sanctions-compliance screen.' },
  my_alerts: { alerts: [{ id: 'a', code: 'address_changed', statement: 'The registered address changed.', created_at: '2026-12-01', payee_id: 'p' }] },
  my_payees: { payees: [{ id: 'p', display_name: 'A Supplier AG', country: 'CH', reg_number: 'CHE-000.000.000', open_alerts: 1, checked_at: '2026-12-04' }] },
};
const OPEN = async (route, q) => route === 'find' ? { query: q.q, complete: false, results: [{ uid: 'CHE-105.909.036', name: 'Nestlé AG', legal_form: { label: 'company limited by shares (AG/SA)' }, seat: 'Cham' }, { uid: 'CHE-101.237.723', name: 'Nestlé Suisse S.A.', seat: 'Vevey' }] }
  : route === 'company' ? { uid: q.uid, name: 'Nestlé AG', names: ['Nestlé AG', 'Nestlé S.A.'], legal_form: { label: 'company limited by shares (AG/SA)' }, seats: ['Cham', 'Vevey'], notices: [{ date: '2026-12-01', what: 'Register entry changed', number: 'HR02-1006825570' }], notices_found: 98 }
  : { canton: q.canton, week: { start: '2026-11-23', end: '2026-11-29' }, new_entries: 82, deletions: 28, changes: 394, company_bankruptcies: 33, source: 'SHAB' };

test('the rest of the catalogue draws: due, banks, income, the map, collectibles, published, sectors, registers, companies, payments, a note', async () => {
  const { MORE_ACCOUNT, MORE_OPEN, MORE_DESK } = await import('../dist/terminal/more.js');
  const codes = new Set(PANELS.map((p) => p.code));
  for (const c of ['DUE', 'BANK', 'INC', 'GEO', 'COLL', 'AUCT', 'IDX', 'NEW', 'SECT', 'MARK', 'HOLD', 'OPP', 'CO', 'CANT', 'FIND', 'FILE', 'PAY', 'TM', 'CLASS', 'BOOK', 'FILER', 'NOTE']) assert.ok(codes.has(c), c);
  assert.equal(MORE_ACCOUNT.length + MORE_OPEN.length + MORE_DESK.length, 22);
  const inner = fakeAntevo(TRADE);
  const one = async (cmd, wide = 130) => { const d = new Desk({ data: demoData(NOW), antevo: demoBook(inner, NOW), now: NOW, open: OPEN }, fakeApi()); await d.exec(cmd); await d.settle();
    for (const [w, h] of [[170, 50], [60, 24]]) d.frame(w, h, colour).forEach((l, i) => assert.equal(len(l), w, `${cmd} ${w}x${h} line ${i}`));
    return { text: d.frame(wide, 60, plain).join('\n'), tile: d.tiles[0] }; };
  const ready = async (cmd) => { const r = await one(cmd); assert.equal(r.tile.status, 'ready', `${cmd}: ${r.tile.words}`); return r.text; };
  const dueText = await ready('DUE');
  assert.match(dueText, /6 dates ahead: 2 on your own book · 2 on what you hold · 1 high-impact releases/);
  assert.match(dueText, /loan +Mortgage from Made-up Bank: rate reset/);
  assert.match(dueText, /papers +Passport expires/);
  assert.match(await ready('BANK'), /2 accounts at 2 banks/);
  assert.match(await ready('INC'), /Past 12 months +CHF 212,400\.00/);
  assert.match(await ready('GEO CH'), /CH 7 ransomware victims/);
  assert.match(await ready('COLL'), /Fine art \(made up\)/);
  const auct = await ready('AUCT');
  assert.match(auct, /A made-up chronograph, 1968 +Watches +CHF 190,000\.00/);
  assert.doesNotMatch(auct, /\b(buy|sell)\b/i);
  assert.match(auct, /Share of lots sold +82\.5 %/);
  const idx = await ready('IDX rolex');
  assert.match(idx, /\+4\.0%/);
  assert.doesNotMatch(idx, /104/);                      // the index level is never shown
  assert.match(await ready('NEW'), /A made-up research note/);
  assert.match(await ready('SECT energy'), /Energy +2026-12-05/);
  const mark = await ready('MARK Glacier');
  assert.match(mark, /40 marks on file near "Glacier"/);
  assert.match(mark, /not clearance/);
  assert.doesNotMatch(mark, /free to use\b(?!\.)|is free|is clear\b/i);
  const hold = await ready('HOLD Rolex SA');
  assert.match(hold, /Trades under its marks/);
  assert.match(hold, /not a verdict on the holder/);
  assert.doesNotMatch(hold, /squatter/i);
  const opp = await ready('OPP CH');
  assert.match(opp, /Window +3 months/);
  assert.match(opp, /counsel confirms/);
  const co = await ready('CO Nestlé');
  assert.match(co, /Nestlé AG +CHE-105\.909\.036/);
  assert.match(co, /authoritative text is on shab\.ch/);
  assert.match(await ready('CANT zg'), /Bankruptcies .* 33/);
  assert.match(await ready('FIND Nestlé'), /ch_uid:CHE105909036/);
  assert.match(await ready('PAY'), /1 payee · 1 open alert/);
  assert.match(await ready('NOTE call the bank about the loan'), /call the bank about the loan/);
});

test('FILE spends nothing until the person types OPEN, and then says what was charged', async () => {
  const inner = fakeAntevo(TRADE);
  const desk = new Desk({ data: noData, antevo: inner, now: NOW }, fakeApi());
  await desk.exec('FILE ch_uid:CHE105909036');
  await desk.settle();
  assert.equal(desk.tiles[0].status, 'hint');
  assert.match(desk.tiles[0].words.join(' '), /50 credits.*FILE ch_uid:CHE105909036 OPEN/);
  assert.equal(inner.calls.length, 0);                                           // nothing was asked, so nothing was charged
  await desk.exec('FILE ch_uid:CHE105909036 OPEN');
  await desk.settle();
  assert.deepEqual(inner.calls.map((c) => [c.server, c.tool, c.args]), [['companies', 'company_file', { entity_id: 'ch_uid:CHE105909036' }]]);
  const text = desk.frame(120, 40, plain).join('\n');
  assert.match(text, /50 credits were charged/);
  assert.match(text, /does not call\s+[┃\s]*a company safe or risky/);
});

test("the trademark account panels say the terminal cannot sign in there, and the token is not offered", async () => {
  const refuse = new Error('this trademark tool needs a sign-in on trademark.antevo.ch, which the CLI does not support yet.');
  const inner = fakeAntevo({ my_watches: refuse, my_conflicts: refuse, my_deadlines: refuse, filing_landscape: refuse, company_file: refuse, filer_activity: refuse });
  for (const cmd of ['TM', 'CLASS 9', 'BOOK Rolex SA', 'FILER']) {
    const desk = new Desk({ data: noData, antevo: inner, now: NOW }, fakeApi());
    await desk.exec(cmd);
    await desk.settle();
    assert.equal(desk.tiles[0].status, 'hint', cmd);
    assert.match(desk.tiles[0].words.join(' '), /its own sign-in.*never sent to it/);
  }
  assert.ok(inner.calls.every((c) => c.server === 'trademark'));
});
