/**
 * antevo sources | px | history | peers | tech — the commands for a person's
 * own market data.
 */
import { getKey, removeKey, setKey } from './keys.js';
import { adopt, loadSources, saveSources, sourceFor } from './config.js';
import { askFundamentals, askHistory, askPrices, label, PROVIDERS, provider, slotsOf } from './registry.js';
import { readText, technicalRead } from './technical.js';
import { SLOT_MEANS, SLOTS, type Fundamentals, type Slot } from './types.js';

export const SOURCES_USAGE = `  antevo sources                    where each kind of market data comes from
  antevo sources add <provider>     add a source: fmp, alphavantage, twelvedata, eodhd, tiingo,
                                    finnhub, polygon (asks for your key), files --dir <folder>,
                                    mcp --url <address> --prices <tool> --history <tool> --fundamentals <tool>
  antevo sources use <slot> <provider|antevo>   prices, history or fundamentals
  antevo sources test [provider] [--symbol AAPL]
  antevo sources remove <provider>
  antevo px <symbol…>               latest prices, from your source
  antevo history <symbol> [--days 365]
  antevo peers <symbol> [--peers A,B,C]   ratios against peers, from your source
  antevo tech <symbol> [--benchmark SPY] [--days 400]   technical read, worked out here`;

/** --name value from the raw argv, or undefined. */
export function valueOf(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined;
}

/** argv without --name value pairs for the names given, so values are not read as positionals. */
export function stripValues(argv: string[], names: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (names.includes(argv[i].replace(/^--/, '')) && argv[i].startsWith('--')) { i++; continue; }
    out.push(argv[i]);
  }
  return out;
}

export const VALUE_FLAGS = ['dir', 'url', 'prices', 'history', 'fundamentals', 'symbol', 'days', 'peers', 'benchmark', 'theme', 'width', 'height'];

/** Read a key without echoing it: hidden on a terminal, one line from stdin when piped. */
async function readSecret(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    let data = '';
    for await (const chunk of stdin) data += chunk;
    return data.split(/\r?\n/)[0].trim();
  }
  process.stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let v = '';
    const done = (fn: () => void) => { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', on); process.stdout.write('\n'); fn(); };
    const on = (ch: string) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') return done(() => resolve(v.trim()));
        if (c === '\u0003') return done(() => reject(new Error('cancelled')));
        if (c === '\u007f' || c === '\b') v = v.slice(0, -1); else v += c;
      }
    };
    stdin.on('data', on);
  });
}

const PCT = (x?: number) => (x === undefined ? '—' : `${(x * 100).toFixed(1)}%`);
const X = (x?: number) => (x === undefined ? '—' : `${x.toFixed(1)}×`);
const pad = (s: string, n: number) => (s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length));
const lpad = (s: string, n: number) => (s.length >= n ? s : ' '.repeat(n - s.length) + s);

export async function sources(positional: string[], argv: string[], asJson: boolean): Promise<number> {
  const sub = positional[0];
  const config = await loadSources();

  if (!sub) {
    const rows = [];
    for (const s of SLOTS) rows.push({ slot: s, means: SLOT_MEANS[s], from: sourceFor(config, s) });
    const added = [];
    for (const [id, settings] of Object.entries(config.providers)) {
      const p = provider(id);
      if (!p) continue;
      const k = p.needsKey ? await getKey(id, p.keyEnv) : null;
      added.push({ id, name: p.name, fills: slotsOf(p, settings), key: p.needsKey ? (k ? k.where : 'missing') : 'not needed' });
    }
    if (asJson) { console.log(JSON.stringify({ slots: rows, sources: added }, null, 2)); return 0; }
    console.log('  Market data          from');
    for (const r of rows) console.log(`  ${pad(r.slot, 20)} ${r.from === 'antevo' ? 'Antevo' : provider(r.from)!.name}`);
    console.log('');
    if (!added.length) {
      console.log('  No sources of your own yet. Add one: antevo sources add fmp');
    } else {
      console.log('  Your sources');
      for (const a of added) console.log(`  ${pad(a.id, 14)} ${pad(a.name, 26)} fills ${a.fills.join(', ') || 'nothing yet'} · key ${a.key}`);
    }
    console.log('\n  What comes from your sources stays on this machine and is never sent to Antevo.');
    return 0;
  }

  if (sub === 'add') {
    const id = positional[1];
    const p = id ? provider(id) : undefined;
    if (!p) { console.error(`  usage: antevo sources add <${PROVIDERS.map((x) => x.id).join('|')}>`); return 2; }
    const settings: Record<string, unknown> = { ...(config.providers[id] ?? {}) };
    if (id === 'files') {
      const dir = valueOf(argv, 'dir');
      if (!dir) { console.error('  usage: antevo sources add files --dir <folder of SYMBOL.csv files>'); return 2; }
      settings.dir = dir;
    }
    if (id === 'mcp') {
      const url = valueOf(argv, 'url');
      if (!url || !/^https?:\/\//.test(url)) { console.error('  usage: antevo sources add mcp --url <address> --history <tool> …'); return 2; }
      const tools: Record<string, string> = { ...((settings.tools as Record<string, string>) ?? {}) };
      for (const s of SLOTS) { const t = valueOf(argv, s); if (t) tools[s] = t; }
      settings.url = url; settings.tools = tools;
    }
    if (p.needsKey || id === 'mcp') {
      const existing = await getKey(id, p.keyEnv);
      if (existing?.where === 'env') {
        console.log(`  Using the key in your environment (${p.keyEnv ?? `ANTEVO_${id.toUpperCase()}_KEY`}).`);
      } else {
        const hint = p.keyUrl ? `  Your ${p.name} key is at ${p.keyUrl}\n` : '';
        if (hint && process.stdin.isTTY) process.stdout.write(hint);
        const key = await readSecret(id === 'mcp' ? '  Bearer key for the server (Enter for none): ' : `  ${p.name} key: `);
        if (!key && p.needsKey) { console.error('  No key given; nothing changed.'); return 1; }
        if (key) {
          const where = await setKey(id, key);
          console.log(where === 'keychain' ? '  Key saved in your keychain.' : '  Key saved in ~/.antevo/keys.json (0600): no keychain tool on this system.');
        }
      }
    }
    const took = adopt(config, id, settings, slotsOf(p, settings));
    await saveSources(config);
    console.log(`  Added ${p.name}.${took.length ? ` It now fills ${took.join(', ')}.` : ''} Try: antevo sources test ${id}`);
    console.log(`  Its data and its terms are yours: it stays on this machine and is never sent to Antevo.`);
    return 0;
  }

  if (sub === 'use') {
    const slot = positional[1] as Slot, id = positional[2];
    if (!SLOTS.includes(slot) || !id) { console.error('  usage: antevo sources use <prices|history|fundamentals> <provider|antevo>'); return 2; }
    if (id !== 'antevo') {
      const p = provider(id);
      if (!p || !(id in config.providers)) { console.error(`  add it first: antevo sources add ${id}`); return 2; }
      if (!slotsOf(p, config.providers[id]).includes(slot)) { console.error(`  ${p.name} does not fill ${slot}.`); return 2; }
    }
    config.slots[slot] = id;
    await saveSources(config);
    console.log(`  ${slot} now comes from ${id === 'antevo' ? 'Antevo' : provider(id)!.name}.`);
    return 0;
  }

  if (sub === 'remove') {
    const id = positional[1];
    if (!id || !(id in config.providers)) { console.error('  usage: antevo sources remove <provider you added>'); return 2; }
    delete config.providers[id];
    for (const s of SLOTS) if (config.slots[s] === id) delete config.slots[s];
    await saveSources(config);
    await removeKey(id);
    console.log(`  Removed ${id} and its key. Its slots are Antevo's again.`);
    return 0;
  }

  if (sub === 'test') {
    const ids = positional[1] ? [positional[1]] : Object.keys(config.providers);
    if (!ids.length) { console.log('  No sources to test. Add one: antevo sources add fmp'); return 1; }
    const symbol = valueOf(argv, 'symbol') ?? 'AAPL';
    let bad = 0;
    for (const id of ids) {
      const p = provider(id);
      if (!p || !(id in config.providers)) { console.log(`  ${id}: not added`); bad++; continue; }
      for (const s of slotsOf(p, config.providers[id])) {
        try {
          const o = { config, use: id, cache: false };
          const a = s === 'prices' ? await askPrices([symbol], o) : s === 'history' ? await askHistory(symbol, 30, o) : await askFundamentals(symbol, o);
          const d: any = a!.data;
          const what = s === 'prices' ? `${d.length} price${d.length === 1 ? '' : 's'}` : s === 'history' ? `${d.length} days` : `${Object.values(d).filter((v) => v !== undefined).length - 1} fields`;
          console.log(`  ${pad(id, 14)} ${pad(s, 13)} ok · ${what} for ${symbol}`);
        } catch (e: any) {
          bad++;
          console.log(`  ${pad(id, 14)} ${pad(s, 13)} ${e?.message ?? e}`);
        }
      }
    }
    return bad ? 1 : 0;
  }

  console.error(`  unknown: antevo sources ${sub}\n\n${SOURCES_USAGE}`);
  return 2;
}

function needSource(slot: Slot): number {
  console.error(`  ${slot} comes from Antevo, which does not show ${slot === 'fundamentals' ? 'statement figures' : 'price levels'}.`);
  console.error(`  Add your own source to see them here: antevo sources add fmp (or files, mcp, …)`);
  return 1;
}

export async function px(symbols: string[], asJson: boolean): Promise<number> {
  if (!symbols.length) { console.error('  usage: antevo px <symbol…>'); return 2; }
  const a = await askPrices(symbols.map((s) => s.toUpperCase()));
  if (!a) return needSource('prices');
  if (asJson) { console.log(JSON.stringify(a, null, 2)); return 0; }
  for (const qt of a.data) {
    const ch = qt.change_pct === undefined ? '' : `${qt.change_pct >= 0 ? '+' : '−'}${Math.abs(qt.change_pct).toFixed(2)}%`;
    console.log(`  ${pad(qt.symbol, 12)} ${lpad(qt.price.toFixed(2), 12)} ${lpad(ch, 8)}  ${qt.currency ?? ''} ${qt.time ? String(qt.time).slice(0, 16).replace('T', ' ') : ''}`);
  }
  const missing = symbols.filter((s) => !a.data.some((qt) => qt.symbol.toUpperCase().startsWith(s.toUpperCase())));
  if (missing.length) console.log(`  No price for ${missing.join(', ')} from this source.`);
  console.log(`\n  ${label(a)}`);
  return 0;
}

export async function history(symbol: string | undefined, days: number, asJson: boolean): Promise<number> {
  if (!symbol) { console.error('  usage: antevo history <symbol> [--days 365]'); return 2; }
  const a = await askHistory(symbol.toUpperCase(), days);
  if (!a) return needSource('history');
  if (asJson) { console.log(JSON.stringify(a, null, 2)); return 0; }
  console.log('  date         open       high       low        close      volume');
  for (const b of a.data.slice(-30)) {
    const f = (x?: number) => lpad(x === undefined ? '—' : x.toFixed(2), 10);
    console.log(`  ${b.date}  ${f(b.open)} ${f(b.high)} ${f(b.low)} ${f(b.close)} ${lpad(b.volume === undefined ? '—' : String(b.volume), 11)}`);
  }
  console.log(`\n  ${a.data.length} days${a.data.length > 30 ? '; the last 30 shown (--json for all)' : ''}. ${label(a)}`);
  return 0;
}

export async function peers(symbol: string | undefined, named: string | undefined, asJson: boolean): Promise<number> {
  if (!symbol) { console.error('  usage: antevo peers <symbol> [--peers A,B,C]'); return 2; }
  const first = await askFundamentals(symbol.toUpperCase());
  if (!first) return needSource('fundamentals');
  const list = (named ? named.split(',') : first.data.peers ?? []).map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 8);
  const rows: Fundamentals[] = [first.data];
  const gaps: string[] = [];
  for (const s of list) {
    try { rows.push((await askFundamentals(s))!.data); } catch { gaps.push(s); }
  }
  if (asJson) { console.log(JSON.stringify({ rows, source: first.source, asked: first.asked }, null, 2)); return 0; }
  console.log(`  ${pad('', 10)} ${lpad('growth', 8)} ${lpad('gross', 8)} ${lpad('op.', 8)} ${lpad('net', 8)} ${lpad('ROIC', 8)} ${lpad('P/E', 8)} ${lpad('EV/EBITDA', 10)} ${lpad('FCF yld', 8)}`);
  for (const r of rows) {
    console.log(`  ${pad(r.symbol, 10)} ${lpad(PCT(r.revenue_growth), 8)} ${lpad(PCT(r.gross_margin), 8)} ${lpad(PCT(r.operating_margin), 8)} ${lpad(PCT(r.net_margin), 8)} ${lpad(PCT(r.roic ?? r.roe), 8)} ${lpad(X(r.pe), 8)} ${lpad(X(r.ev_ebitda), 10)} ${lpad(PCT(r.fcf_yield), 8)}`);
  }
  if (!list.length) console.log('  No peers from this source: name them with --peers A,B,C');
  if (gaps.length) console.log(`  Nothing for ${gaps.join(', ')} from this source.`);
  if (rows.some((r) => r.roic === undefined && r.roe !== undefined)) console.log('  ROIC column shows return on equity where the source gives no ROIC.');
  console.log(`\n  ${label(first)}`);
  console.log('  Compares; does not say which is cheap to buy.');
  return 0;
}

export async function tech(symbol: string | undefined, benchmark: string | undefined, days: number, asJson: boolean,
  antevo: (symbol: string) => Promise<number>): Promise<number> {
  if (!symbol) { console.error('  usage: antevo tech <symbol> [--benchmark SPY]'); return 2; }
  const a = await askHistory(symbol.toUpperCase(), days);
  if (!a) return antevo(symbol);       // no history source: Antevo's own technical read
  const bench = benchmark ? await askHistory(benchmark.toUpperCase(), days) : null;
  const r = technicalRead(a.data, bench ? { symbol: benchmark!.toUpperCase(), bars: bench.data } : undefined);
  if (asJson) { console.log(JSON.stringify({ symbol, read: r, source: a.source, asked: a.asked }, null, 2)); return 0; }
  console.log(readText(symbol.toUpperCase(), r, label(a)));
  return 0;
}
