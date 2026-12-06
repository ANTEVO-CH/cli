/**
 * The desk: which panels are open, which has the focus, what was typed, and
 * the frame that draws it. Nothing here touches the terminal: `frame` returns
 * lines, `exec` and `key` change state, so all of it runs in a test.
 */
import { SLOTS, type Slot } from '../sources/types.js';
import { box, clean, cut, fit, len, wrap, type Paint } from './draw.js';
import type { Data, Env } from './env.js';
import { FOLLOWS, Hint, LISTS, panel, PANELS, type PanelDef } from './panels.js';

export const MAX_TILES = 12;

export interface Tile {
  code: string;
  arg: string;
  status: 'loading' | 'ready' | 'hint' | 'error';
  data?: any;
  /** The words of a hint or an error. */
  words?: string[];
  scroll: number;
  /** Counts loads, so an answer that arrives after a newer question is dropped. */
  gen: number;
}

export interface Saved {
  tiles: { code: string; arg: string }[];
  symbol?: string;
  theme?: string;
  household?: { id: string; name: string };
}

/** What the desk asks of the machine to change sources; real in run.ts, fake in tests. */
export interface SourcesApi {
  /** Provider ids that take a key. */
  keyed(): string[];
  known(id: string): string | undefined;      // the provider's name
  hasKey(id: string): Promise<boolean>;
  /** Adds the source (saving the key when given) and returns what to say. */
  add(id: string, settings: Record<string, unknown>, key?: string): Promise<string>;
  use(slot: Slot, id: string): Promise<string>;
  /** The data access to use from now on. */
  reload(): Promise<Data>;
  save(s: Saved): Promise<void>;
}

export type Action =
  | { do: 'zoom' } | { do: 'quit' } | { do: 'refresh' } | { do: 'save' }
  | { do: 'close'; which?: number }
  | { do: 'move'; which?: number; to: string }
  | { do: 'theme'; name: string }
  | { do: 'open'; code: string; arg: string; another: boolean }
  | { do: 'symbol'; symbol: string }
  | { do: 'src'; sub: string; args: string[] }
  | { do: 'household'; pick: string }
  | { do: 'say'; text: string };

const SYMBOL = /^[A-Za-z0-9^][A-Za-z0-9.^=-]{0,14}$/;

/** A typed line as an action. Codes win over instruments; $CAL forces the instrument. */
export function parseCommand(line: string): Action {
  const t = line.trim();
  if (!t) return { do: 'zoom' };
  const another = t.startsWith('+');
  const [head, ...rest] = (another ? t.slice(1) : t).split(/\s+/);
  const H = head.toUpperCase(), arg = rest.join(' ');
  if (!another) {
    if (H === 'Q' || H === 'QUIT' || H === 'EXIT') return { do: 'quit' };
    if (H === 'R' || H === 'REFRESH') return { do: 'refresh' };
    if (H === 'SAVE') return { do: 'save' };
    if (H === '?') return { do: 'open', code: 'HELP', arg: '', another: false };
    if (H === 'ALL') return { do: 'open', code: 'HELP', arg: '', another: false };
    if (H === 'X' || H === 'CLOSE') return { do: 'close', which: /^\d+$/.test(rest[0] ?? '') ? Number(rest[0]) : undefined };
    // MOVE 3 1 puts panel 3 first; MOVE 3 UP (DOWN, FIRST, LAST) by a word; with one word, the panel in focus.
    // $MOVE is the instrument.
    if (H === 'MOVE') {
      if (rest.length === 2 && /^\d+$/.test(rest[0])) return { do: 'move', which: Number(rest[0]), to: rest[1].toUpperCase() };
      if (rest.length === 1) return { do: 'move', to: rest[0].toUpperCase() };
      return { do: 'say', text: 'MOVE 3 1 puts panel 3 first. Or MOVE 3 UP, DOWN, FIRST or LAST. With one word, it moves the panel in focus.' };
    }
    if (H === 'NIGHT' || H === 'AMBER' || H === 'PAPER') return { do: 'theme', name: H };
    if (H === 'LOGIN' || H === 'LOGOUT') return { do: 'say', text: `Leave the terminal (Q) and run  antevo ${H.toLowerCase()}  in your shell.` };
    if (H === 'HH' || H === 'HOUSEHOLD') return { do: 'household', pick: arg };
    if (H === 'SRC' && rest.length) return { do: 'src', sub: rest[0].toUpperCase(), args: rest.slice(1) };
    if (H.startsWith('$') && SYMBOL.test(H.slice(1))) return { do: 'symbol', symbol: H.slice(1) };
  }
  if (panel(H)) return { do: 'open', code: H, arg, another };
  if (!rest.length && SYMBOL.test(head)) return { do: 'symbol', symbol: H };
  return { do: 'say', text: `"${cut(clean(head), 20)}" is not a code here. HELP lists them.` };
}

interface Cell { index: number; x: number; y: number; w: number; h: number }

/** Where each visible panel goes. Panels that do not fit are on further pages; the focus picks the page. */
export function layout(n: number, w: number, h: number, focus: number, zoom: boolean): { cells: Cell[]; pages: number; page: number } {
  if (!n) return { cells: [], pages: 1, page: 0 };
  if (zoom) return { cells: [{ index: focus, x: 0, y: 0, w, h }], pages: 1, page: 0 };
  const cols = Math.min(n, w >= 150 ? 3 : w >= 84 ? 2 : 1);
  const per = cols * Math.max(1, Math.floor(h / 11));
  const pages = Math.ceil(n / per), page = Math.min(pages - 1, Math.floor(focus / per));
  const first = page * per, count = Math.min(per, n - first), rows = Math.ceil(count / cols);
  const cells: Cell[] = [];
  let y = 0;
  for (let r = 0; r < rows; r++) {
    const rh = Math.floor(h / rows) + (r < h % rows ? 1 : 0);
    const inRow = Math.min(cols, count - r * cols);
    let x = 0;
    for (let c = 0; c < inRow; c++) {
      const cw = Math.floor(w / inRow) + (c === inRow - 1 ? w % inRow : 0);
      cells.push({ index: first + r * cols + c, x, y, w: cw, h: rh });
      x += cw;
    }
    y += rh;
  }
  return { cells, pages, page };
}

export class Desk {
  tiles: Tile[] = [];
  focus = 0;
  zoom = false;
  symbol = '';
  input = '';
  /** Set while a key is being typed: the line is masked and goes to add(). */
  secret?: { id: string; name: string };
  message = '';
  theme = 'NIGHT';
  /** The list the first desk opened with, for panels that take a list. */
  watch = '';
  quit = false;
  private pending = new Set<Promise<void>>();
  /** Body height of each tile at the last frame, for scrolling by a page. */
  private heights = new Map<Tile, { body: number; lines: number }>();

  constructor(public env: Env, private api: SourcesApi, private changed: () => void = () => {}) {}

  // ---- panels --------------------------------------------------------------------------------

  private argFor(def: PanelDef, arg: string): string {
    if (arg) return arg;
    if (FOLLOWS.includes(def.code)) return this.symbol;
    // A panel that takes a list uses the watchlist: the prices panel's, when there is one.
    if (LISTS.includes(def.code)) return this.tiles.find((t) => t.code === 'PX')?.arg ?? this.watch;
    return '';
  }

  open(code: string, arg = '', another = false): Tile | undefined {
    const def = panel(code);
    if (!def) return;
    const a = this.argFor(def, arg);
    const same = this.tiles.find((t) => t.code === def.code && (!another || t.arg === a));
    if (same) {
      this.focus = this.tiles.indexOf(same);
      if (same.arg !== a || same.status !== 'ready') { same.arg = a; this.load(same); }
      return same;
    }
    if (this.tiles.length >= MAX_TILES) { this.message = `${MAX_TILES} panels is the most: close one with X first.`; return; }
    const tile: Tile = { code: def.code, arg: a, status: 'loading', scroll: 0, gen: 0 };
    this.tiles.push(tile);
    this.focus = this.tiles.length - 1;
    if (FOLLOWS.includes(def.code) && a && !this.symbol) this.symbol = a.split(/\s+/)[0].toUpperCase();
    this.load(tile);
    return tile;
  }

  /** Ask the panel's source. `quiet` keeps what is shown until the new answer is in. */
  load(tile: Tile, quiet = false): void {
    const def = panel(tile.code)!;
    const gen = ++tile.gen;
    if (!quiet || tile.status !== 'ready') { tile.status = 'loading'; tile.scroll = 0; }
    const p = def.load(this.env, tile.arg).then(
      (data) => { if (tile.gen === gen) { tile.data = data; tile.status = 'ready'; } },
      (e) => {
        if (tile.gen !== gen) return;
        if (quiet && tile.status === 'ready') return;        // keep the last good answer on screen
        tile.status = e instanceof Hint ? 'hint' : 'error';
        tile.words = e instanceof Hint ? e.lines : [clean(e?.message ?? e)];
      },
    ).finally(() => { this.pending.delete(p); this.changed(); });
    this.pending.add(p);
  }

  /** Resolves when nothing is loading (for --once and tests). */
  async settle(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  setSymbol(symbol: string): void {
    this.symbol = symbol.toUpperCase();
    const followers = this.tiles.filter((t) => FOLLOWS.includes(t.code));
    for (const t of followers) {
      const rest = t.arg.split(/\s+/).slice(1).filter((x) => t.code !== 'PEER' || !x).join(' ');
      t.arg = `${this.symbol}${rest ? ' ' + rest : ''}`;
      this.load(t);
    }
    if (!followers.length) { this.open('CHART'); this.open('TECH'); }
    const px = this.tiles.find((t) => t.code === 'PX');
    if (px && !px.arg.toUpperCase().split(/[\s,]+/).includes(this.symbol)) { px.arg = `${px.arg} ${this.symbol}`.trim(); this.load(px, true); }
    this.message = `Focus is ${this.symbol}.`;
  }

  refresh(quiet = false, only?: (t: Tile) => boolean): void {
    for (const t of this.tiles) if (!only || only(t)) this.load(t, quiet);
  }

  saved(): Saved {
    return { tiles: this.tiles.filter((t) => t.code !== 'HELP').map((t) => ({ code: t.code, arg: t.arg })), symbol: this.symbol || undefined, theme: this.theme,
      household: this.env.household };
  }

  restore(s: Saved): void {
    if (s.theme && ['NIGHT', 'AMBER', 'PAPER'].includes(s.theme)) this.theme = s.theme;
    if (s.symbol && SYMBOL.test(s.symbol)) this.symbol = s.symbol.toUpperCase();
    if (s.household && typeof s.household.id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(s.household.id)) {
      this.env = { ...this.env, household: { id: s.household.id, name: clean(s.household.name).slice(0, 80) } };
    }
    for (const t of (Array.isArray(s.tiles) ? s.tiles : []).slice(0, MAX_TILES)) {
      if (t && typeof t.code === 'string' && panel(t.code)) this.open(t.code, typeof t.arg === 'string' ? clean(t.arg).slice(0, 300) : '', true);
    }
    this.focus = 0;
  }

  // ---- the command line ----------------------------------------------------------------------

  async exec(line: string): Promise<void> {
    if (this.secret) {
      const { id, name } = this.secret, key = line.trim();
      this.secret = undefined;
      if (!key) { this.message = 'No key given; nothing changed.'; return; }
      await this.addSource(id, {}, key, name);
      return;
    }
    const a = parseCommand(line);
    this.message = '';
    switch (a.do) {
      case 'zoom': if (this.tiles.length) this.zoom = !this.zoom; break;
      case 'quit': this.quit = true; break;
      case 'refresh': this.refresh(true); this.message = 'Asking every source again.'; break;
      case 'save': await this.api.save(this.saved()).then(() => { this.message = 'This desk is kept for next time.'; }, (e) => { this.message = `Could not keep it: ${clean(e?.message ?? e)}`; }); break;
      case 'theme': this.theme = a.name; break;
      case 'say': this.message = a.text; break;
      case 'symbol': this.setSymbol(a.symbol); break;
      case 'open': this.zoom = false; this.open(a.code, a.arg, a.another); break;
      case 'close': {
        const i = a.which !== undefined ? a.which - 1 : this.focus;
        if (i < 0 || i >= this.tiles.length) { this.message = 'No such panel.'; break; }
        this.tiles.splice(i, 1);
        this.focus = Math.max(0, Math.min(this.focus > i ? this.focus - 1 : this.focus, this.tiles.length - 1));
        this.zoom = false;
        break;
      }
      case 'move': this.move(a.which, a.to); break;
      case 'src': await this.src(a.sub, a.args); break;
      case 'household': await this.household(a.pick); break;
    }
  }

  /** Reorder: the panel at `which` (from 1; the one in focus when left out) goes to a place or by a word. The focus follows it. */
  private move(which: number | undefined, to: string): void {
    const n = this.tiles.length, from = which ?? this.focus + 1;
    if (n < 2) { this.message = 'Nothing to reorder with fewer than two panels open.'; return; }
    if (from < 1 || from > n) { this.message = `No panel ${from}: there are ${n}.`; return; }
    const place = to === 'UP' ? from - 1 : to === 'DOWN' ? from + 1 : to === 'FIRST' ? 1 : to === 'LAST' ? n : /^\d+$/.test(to) ? Number(to) : NaN;
    if (Number.isNaN(place)) { this.message = 'MOVE 3 1 puts panel 3 first. Or MOVE 3 UP, DOWN, FIRST or LAST.'; return; }
    if (place < 1 || place > n) { this.message = to === 'UP' ? `Panel ${from} is already first.` : to === 'DOWN' ? `Panel ${from} is already last.` : `The place is a number from 1 to ${n}.`; return; }
    if (place === from) { this.message = `Panel ${from} is already there.`; return; }
    const [tile] = this.tiles.splice(from - 1, 1);
    this.tiles.splice(place - 1, 0, tile);
    this.focus = place - 1;
    this.zoom = false;
    this.message = `Panel ${from} is now panel ${place}. SAVE keeps the order.`;
  }

  private async src(sub: string, args: string[]): Promise<void> {
    if (sub === 'ADD') {
      const id = (args[0] ?? '').toLowerCase(), name = this.api.known(id);
      if (!name) { this.message = `SRC ADD takes: ${this.api.keyed().join(', ')}, or files <folder>.`; return; }
      if (id === 'files') {
        const dir = args.slice(1).join(' ');
        if (!dir) { this.message = 'SRC ADD files <folder of SYMBOL.csv files>'; return; }
        await this.addSource(id, { dir }, undefined, name);
        return;
      }
      if (!this.api.keyed().includes(id)) { this.message = `Add ${name} in a shell: antevo sources add ${id} …`; return; }
      if (await this.api.hasKey(id)) { await this.addSource(id, {}, undefined, name); return; }
      this.secret = { id, name };
      this.message = `Type or paste your ${name} key and press Enter. It is not shown, and it never leaves this machine. Esc cancels.`;
      return;
    }
    if (sub === 'USE') {
      const slot = (args[0] ?? '').toLowerCase() as Slot, id = (args[1] ?? '').toLowerCase();
      if (!SLOTS.includes(slot) || !id) { this.message = 'SRC USE <prices|history|fundamentals> <source|antevo>'; return; }
      try { this.message = await this.api.use(slot, id); await this.swap(); } catch (e: any) { this.message = clean(e?.message ?? e); }
      return;
    }
    this.message = `SRC ${sub}: in a shell, antevo sources ${sub.toLowerCase()} …   Here: SRC, SRC ADD, SRC USE.`;
  }

  /** HH lists the households the account can read; HH 2 or HH <name> picks one. */
  private async household(pick: string): Promise<void> {
    let list: { household_id: string; name: string }[] = [];
    try {
      const r = await this.env.antevo('wealth', 'list_households');
      list = (r.s?.items ?? r.s?.households ?? []).filter((h: any) => h && typeof h.household_id === 'string');
    } catch (e: any) {
      this.message = /needs an account/.test(String(e?.message)) ? 'Households need your Antevo account: leave (Q) and run  antevo login .' : clean(e?.message ?? e);
      return;
    }
    if (!list.length) { this.message = 'No household on this account yet.'; return; }
    const want = pick.trim().toLowerCase();
    const hit = /^\d+$/.test(want) ? list[Number(want) - 1] : want ? list.find((h) => clean(h.name).toLowerCase().includes(want)) : undefined;
    if (!hit) { this.message = `${list.map((h, i) => `${i + 1} ${clean(h.name)}`).join(' · ')}   — HH 2 picks the second`; return; }
    this.env = { ...this.env, household: { id: hit.household_id, name: clean(hit.name) } };
    this.refresh(false, (t) => panel(t.code)?.kind === 'account' && t.code !== 'DESK');
    this.message = `The book panels now read ${clean(hit.name)}. SAVE keeps it.`;
  }

  private async addSource(id: string, settings: Record<string, unknown>, key: string | undefined, name: string): Promise<void> {
    try {
      this.message = await this.api.add(id, settings, key);
      await this.swap();
    } catch (e: any) {
      this.message = `${name} was not added: ${clean(e?.message ?? e)}`;
    }
  }

  private async swap(): Promise<void> {
    this.env = { ...this.env, data: await this.api.reload() };
    this.refresh();
  }

  // ---- keys ----------------------------------------------------------------------------------

  /** One key press, named: a printable character, or enter, backspace, tab, backtab, up, down, pgup, pgdn, esc. */
  async key(k: string): Promise<void> {
    const t = this.tiles[this.focus];
    const page = (t && this.heights.get(t)?.body) || 8;
    switch (k) {
      case 'enter': { const line = this.input; this.input = ''; await this.exec(line); break; }
      case 'backspace': this.input = Array.from(this.input).slice(0, -1).join(''); break;
      case 'esc':
        if (this.secret) { this.secret = undefined; this.input = ''; this.message = 'Cancelled; nothing changed.'; }
        else if (this.input) this.input = '';
        else this.zoom = false;
        break;
      case 'tab': if (this.tiles.length) this.focus = (this.focus + 1) % this.tiles.length; break;
      case 'backtab': if (this.tiles.length) this.focus = (this.focus - 1 + this.tiles.length) % this.tiles.length; break;
      case 'up': if (t) t.scroll = Math.max(0, t.scroll - 1); break;
      case 'down': if (t) t.scroll += 1; break;
      case 'pgup': if (t) t.scroll = Math.max(0, t.scroll - page); break;
      case 'pgdn': if (t) t.scroll += page; break;
      default:
        if (Array.from(k).length === 1 && k >= ' ' && Array.from(this.input).length < 400) this.input += k;
    }
  }

  // ---- the frame -----------------------------------------------------------------------------

  private body(t: Tile, def: PanelDef, w: number, h: number, P: Paint): string[] {
    if (t.status === 'loading') return [P('dim', `Asking ${def.kind === 'own' ? 'your source' : def.kind === 'desk' ? '' : 'Antevo'}…`.replace('Asking …', 'Loading…'))];
    if (t.status === 'hint') return (t.words ?? []).flatMap((l) => (l ? wrap(l, w) : [''])).map((l, i) => (i === 0 ? P('warn', l) : l));
    if (t.status === 'error') return [...wrap(t.words?.[0] ?? 'Something went wrong.', w).map((l) => P('down', l)), '', P('dim', 'R asks again.')];
    try { return def.render(t.data, w, h, P); } catch (e: any) {
      return [P('down', 'This answer could not be drawn.'), P('dim', cut(clean(e?.message ?? e), w))];
    }
  }

  /** The whole screen: exactly `h` lines of exactly `w` visible characters. */
  frame(w: number, h: number, P: Paint): string[] {
    w = Math.max(40, w); h = Math.max(12, h);
    const out: string[] = [];

    // Top: name, focus, where each kind of data comes from, the time.
    const d = this.env.now();
    const clock = `${d.toUTCString().slice(0, 11).replace(',', '')} ${d.toISOString().slice(11, 16)} UTC`;
    const left = ` ${P.bold(P('accent', 'ANTEVO'))} ${P('dim', 'TERMINAL')}${this.symbol ? `  ${P('dim', '▸')} ${P.bold(this.symbol)}` : ''}`;
    const srcs = SLOTS.map((s) => `${P('dim', s)} ${P(this.env.data.own(s) ? 'accent' : 'dim', this.env.data.from(s))}`).join(P('dim', ' · '));
    const room = w - len(left) - len(clock) - 2;
    const mid = len(srcs) + 4 <= room ? srcs : '';
    const padL = Math.max(1, Math.floor((room - len(mid)) / 2));
    out.push(fit(left + ' '.repeat(padL) + mid + ' '.repeat(Math.max(1, room - len(mid) - padL)) + P('dim', clock) + ' ', w));

    // The panels.
    const gh = h - 3;
    this.focus = Math.max(0, Math.min(this.focus, this.tiles.length - 1));
    const { cells, pages, page } = layout(this.tiles.length, w, gh, this.focus, this.zoom);
    const grid: string[] = Array.from({ length: gh }, () => '');
    if (!cells.length) {
      const words = ['Nothing open. Type a code and press Enter:', '', ...PANELS.filter((p) => p.code !== 'HELP').map((p) => `${fit(p.code, 7)} ${p.about}`), '', 'HELP for the rest.'];
      for (let i = 0; i < gh; i++) grid[i] = fit(`  ${words[i - 1] ?? ''}`, w);
    }
    for (const c of cells) {
      const t = this.tiles[c.index], def = panel(t.code)!;
      const bw = Math.max(1, c.w - 4), bh = Math.max(1, c.h - 2);
      const lines = this.body(t, def, bw, bh, P);
      t.scroll = Math.max(0, Math.min(t.scroll, lines.length - bh));
      this.heights.set(t, { body: bh, lines: lines.length });
      const below = lines.length - bh - t.scroll;
      const right = below > 0 ? `↓ ${below} more` : t.scroll > 0 ? '↑ top' : '';
      const title = `${c.index + 1} ${t.code} · ${def.title}${t.arg && def.takes !== 'nothing' ? ` · ${clean(t.arg)}` : ''}`;
      const foot = t.status === 'ready' ? clean(def.footer?.(t.data) ?? '') : '';
      const b = box(title, lines.slice(t.scroll, t.scroll + bh), foot, right, c.w, c.h, c.index === this.focus, P);
      for (let i = 0; i < c.h; i++) grid[c.y + i] += b[i];
    }
    out.push(...grid.map((l) => fit(l, w)));

    // The message, and the line to type on.
    const hint = this.zoom ? 'Enter or Esc brings the other panels back' : 'HELP lists the codes · Tab moves the focus · Enter fills the screen · ↑↓ scroll · Q leaves';
    const pageNote = pages > 1 ? `page ${page + 1} of ${pages} (Tab) ` : '';
    const msg = this.message ? P('warn', clean(this.message)) : P('dim', hint);
    out.push(fit(` ${fit(msg, w - 2 - len(pageNote))}${P('dim', pageNote)}`, w));
    const shown = this.secret ? '•'.repeat(Array.from(this.input).length) : this.input;
    const prompt = this.secret ? `${this.secret.name} key ▸ ` : '▸ ';
    const room2 = w - 3 - len(prompt);
    const tail = Array.from(shown).slice(-room2).join('');
    out.push(fit(` ${P.bold(P('accent', prompt))}${tail}${P('accent', '█')}`, w));
    return out;
  }
}
