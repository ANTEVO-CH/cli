/**
 * antevo terminal — the desk on a real terminal: the alternate screen, raw
 * keys, a redraw when something arrives. Everything that decides what is on
 * screen is in desk.ts; this file only moves bytes.
 *
 *   antevo terminal                 your saved desk, or Antevo's open panels
 *   antevo terminal AAPL MSFT       start on these instruments
 *   antevo terminal --demo          made-up data, to see it before adding a key
 *   antevo terminal --once          draw one frame and leave (pipes, screenshots)
 */
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONFIG_DIR } from '../config.js';
import { adopt, loadSources, saveSources } from '../sources/config.js';
import { getKey, setKey } from '../sources/keys.js';
import { provider, PROVIDERS, slotsOf } from '../sources/registry.js';
import { SLOTS } from '../sources/types.js';
import { Desk, type Saved, type SourcesApi } from './desk.js';
import { load as credentials } from '../store.js';
import { demoBook, demoData, DEMO_SYMBOLS } from './demo.js';
import { painter, THEMES } from './draw.js';
import { realAntevo, realData, type Antevo, type Data, companiesPublic } from './env.js';

export const TERMINAL_USAGE = `  antevo terminal [symbol…]         the desk: charts, technical reads, peers and Antevo's reads on one screen
                                    --demo made-up data · --once one frame · --theme night|amber|paper`;

export const DESK_PATH = join(CONFIG_DIR, 'terminal.json');

const sourcesApi: SourcesApi = {
  keyed: () => PROVIDERS.filter((p) => p.needsKey).map((p) => p.id),
  known: (id) => (id === 'mcp' ? undefined : provider(id)?.name),
  hasKey: async (id) => Boolean(await getKey(id, provider(id)?.keyEnv)),
  async add(id, settings, key) {
    const p = provider(id)!;
    const config = await loadSources();
    const merged = { ...(config.providers[id] ?? {}), ...settings };
    if (key) await setKey(id, key);
    const took = adopt(config, id, merged, slotsOf(p, merged));
    await saveSources(config);
    return `Added ${p.name}.${took.length ? ` It now fills ${took.join(', ')}.` : ' SRC USE gives it a kind of data.'} Its data stays on this machine.`;
  },
  async use(slot, id) {
    const config = await loadSources();
    if (id !== 'antevo') {
      const p = provider(id);
      if (!p || !(id in config.providers)) throw new Error(`Add it first: SRC ADD ${id}`);
      if (!slotsOf(p, config.providers[id]).includes(slot)) throw new Error(`${p.name} does not fill ${slot}.`);
    }
    config.slots[slot] = id;
    await saveSources(config);
    return `${slot} now comes from ${id === 'antevo' ? 'Antevo' : provider(id)!.name}.`;
  },
  reload: () => realData(),
  async save(s) {
    await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
    await writeFile(DESK_PATH, JSON.stringify(s, null, 2) + '\n', { mode: 0o600 });
    await chmod(DESK_PATH, 0o600);
  },
};

async function savedDesk(): Promise<Saved | null> {
  try { return JSON.parse(await readFile(DESK_PATH, 'utf8')); } catch { return null; }
}

/** The panels to start with, when nothing was saved. */
export async function firstDesk(desk: Desk, data: Data, symbols: string[], signedIn = false): Promise<void> {
  const own = SLOTS.some((s) => data.own(s));
  if (!own && !symbols.length) {
    for (const code of signedIn ? ['MONEY', 'WATCH', 'LOAN', 'BAD', 'TOP', 'BRF'] : ['BRF', 'PULSE', 'TREM', 'RISK', 'CAL', 'STRAT']) desk.open(code);
    desk.message = 'Your own charts and figures: SRC ADD fmp · or look first: antevo terminal --demo' + (signedIn ? '' : ' · your book: antevo login');
  } else {
    const list = symbols.length ? symbols : (await data.suggest?.()) ?? [];
    const watch = list.length ? list : ['AAPL', 'MSFT', 'NVDA', 'SPY'];
    desk.symbol = watch[0].toUpperCase();
    desk.watch = watch.join(' ').toUpperCase();
    desk.open('CHART');
    desk.open('TECH', watch.length > 1 && data.own('history') ? `${desk.symbol} ${watch.at(-1)!.toUpperCase()}` : '');
    if (signedIn) desk.open('MONEY'); else desk.open('PX', desk.watch);
    desk.open('SCAN');
    if (watch.length > 1 && data.own('history')) desk.open('CORR'); else desk.open('TREM');
    desk.open('BRF');
  }
  desk.focus = 0;
}

function keyName(chunk: string): string[] {
  const named: Record<string, string> = {
    '\r': 'enter', '\n': 'enter', '\x7f': 'backspace', '\b': 'backspace', '\t': 'tab', '\x1b[Z': 'backtab', '\x1b': 'esc',
    '\x1b[A': 'up', '\x1b[B': 'down', '\x1bOA': 'up', '\x1bOB': 'down', '\x1b[5~': 'pgup', '\x1b[6~': 'pgdn', '\x03': 'ctrl-c', '\x04': 'ctrl-c', '\x0c': 'redraw',
  };
  if (named[chunk]) return [named[chunk]];
  if (chunk.startsWith('\x1b')) return [];                 // an escape sequence this desk has no use for
  // Typed or pasted text: each character, with Enter where a line ends.
  return Array.from(chunk.replace(/\x1b\[20[01]~/g, '')).map((c) => named[c] ?? c).filter((c) => c.length > 1 || c >= ' ');
}

export interface TerminalOptions {
  symbols: string[];
  demo: boolean;
  once: boolean;
  plain: boolean;
  theme?: string;
  width?: number;
  height?: number;
  /** For tests. */
  antevo?: Antevo;
  out?: (s: string) => void;
}

export async function terminal(o: TerminalOptions): Promise<number> {
  const out = o.out ?? ((s: string) => { process.stdout.write(s); });
  const tty = Boolean(process.stdout.isTTY && process.stdin.isTTY);
  const once = o.once || !tty;
  const plain = o.plain || Boolean(process.env.NO_COLOR) || (once && !process.stdout.isTTY && !process.env.FORCE_COLOR);
  const direct = o.antevo ?? realAntevo();
  const antevo = o.demo ? demoBook(direct) : direct;
  const data = o.demo ? demoData() : await realData();
  const signedIn = o.demo || Boolean((await credentials().catch(() => null))?.refresh_token);

  let dirty = false, scheduled = false, live = false;
  const desk: Desk = new Desk({ data, antevo, now: () => new Date(), open: companiesPublic }, sourcesApi, () => { dirty = true; schedule(); });
  const saved = o.demo || o.symbols.length ? null : await savedDesk();
  if (saved?.tiles?.length) desk.restore(saved);
  else await firstDesk(desk, data, o.demo && !o.symbols.length ? [...DEMO_SYMBOLS, 'INDEX'] : o.symbols.map((s) => s.toUpperCase()), signedIn);
  if (o.demo) desk.message = 'Demo: the instruments, prices and book are made up; Antevo\'s reads are real. Your own data: SRC ADD fmp';
  if (o.theme && THEMES[o.theme.toUpperCase()]) desk.theme = o.theme.toUpperCase();

  const size = () => ({ w: o.width ?? process.stdout.columns ?? 120, h: o.height ?? process.stdout.rows ?? 40 });
  const paint = () => {
    const P = painter(THEMES[desk.theme], plain), { w, h } = size();
    const t = P.theme, open = plain ? '' : `${t.bg !== undefined ? `\x1b[48;5;${t.bg}m` : ''}\x1b[38;5;${t.fg}m`, close = plain ? '' : '\x1b[0m';
    return desk.frame(w, h, P).map((l) => open + l + close);
  };

  if (once) {
    await Promise.race([desk.settle(), new Promise((r) => setTimeout(r, 30_000))]);
    out(paint().join('\n') + '\n');
    await antevo.close();
    return 0;
  }

  function schedule(): void {
    if (scheduled || !live) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; if (dirty) { dirty = false; draw(); } }, 16);
  }
  const draw = () => out(`\x1b[?2026h\x1b[H${paint().join('\r\n')}\x1b[?2026l`);

  const stdin = process.stdin;
  live = true;
  const leave = () => { out('\x1b[?2004l\x1b[?25h\x1b[?1049l'); try { stdin.setRawMode(false); } catch { /* not a terminal any more */ } stdin.pause(); };
  out('\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[2J');
  stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');

  return new Promise<number>((resolve) => {
    let busy = Promise.resolve();
    const clock = setInterval(() => draw(), 30_000);
    // Prices are worth asking again each minute; the rest is asked again with R.
    const prices = setInterval(() => desk.refresh(true, (t) => t.code === 'PX'), 60_000);
    const done = async (code: number) => {
      clearInterval(clock); clearInterval(prices);
      stdin.removeListener('data', onData); process.stdout.removeListener('resize', onResize);
      leave();
      await antevo.close().catch(() => {});
      resolve(code);
    };
    const onResize = () => { out('\x1b[2J'); draw(); };
    const onData = (chunk: string) => {
      const keys = keyName(chunk);
      if (keys.includes('ctrl-c')) { void done(0); return; }
      // One at a time, in order, so a pasted line cannot overtake itself.
      busy = busy.then(async () => {
        for (const k of keys) {
          if (k === 'redraw') out('\x1b[2J'); else await desk.key(k);
          if (desk.quit) { await done(0); return; }
        }
        draw();
      }).catch((e) => { desk.message = String(e?.message ?? e); draw(); });
    };
    stdin.on('data', onData);
    process.stdout.on('resize', onResize);
    process.once('SIGTERM', () => void done(0));
    draw();
  });
}
