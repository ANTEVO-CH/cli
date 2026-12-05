/**
 * Drawing for `antevo terminal`: colour, text that knows its width, boxes,
 * and charts made of characters. No dependency: plain ANSI, and every
 * function here is pure, so a frame can be tested as a list of strings.
 */

// ---- colour ----------------------------------------------------------------------------------

export interface Theme {
  name: string;
  /** 256-colour codes. bg undefined leaves the terminal's own background. */
  fg: number; dim: number; accent: number; up: number; down: number; warn: number;
  border: number; second: number; third: number; bg?: number;
}

export const THEMES: Record<string, Theme> = {
  NIGHT: { name: 'NIGHT', fg: 252, dim: 244, accent: 80, up: 78, down: 203, warn: 221, border: 239, second: 215, third: 141 },
  AMBER: { name: 'AMBER', fg: 214, dim: 136, accent: 220, up: 228, down: 166, warn: 220, border: 94, second: 222, third: 130, bg: 16 },
  PAPER: { name: 'PAPER', fg: 235, dim: 243, accent: 25, up: 28, down: 124, warn: 130, border: 250, second: 166, third: 91, bg: 255 },
};

export type Tone = 'fg' | 'dim' | 'accent' | 'up' | 'down' | 'warn' | 'border' | 'second' | 'third';

export interface Paint {
  theme: Theme;
  plain: boolean;
  (tone: Tone, text: string): string;
  bold(text: string): string;
  /** up or down by the sign of n. */
  sign(n: number | undefined, text: string): string;
}

export function painter(theme: Theme, plain = false): Paint {
  const p = ((tone: Tone, text: string) =>
    plain || !text ? text : `\x1b[38;5;${theme[tone]}m${text}\x1b[38;5;${theme.fg}m`) as Paint;
  p.theme = theme;
  p.plain = plain;
  p.bold = (text) => (plain ? text : `\x1b[1m${text}\x1b[22m`);
  p.sign = (n, text) => (n === undefined || n === 0 ? p('dim', text) : p(n > 0 ? 'up' : 'down', text));
  return p;
}

// ---- text that knows its width ---------------------------------------------------------------

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** Text as it arrives from outside: no escape codes, no control characters, tabs as spaces. */
export function clean(s: unknown): string {
  return String(s ?? '').replace(ANSI, '').replace(/\t/g, ' ').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '');
}

export function len(s: string): number {
  return Array.from(s.replace(ANSI, '')).length;
}

/** The first w visible characters, escape codes kept; an ellipsis when cut. */
export function cut(s: string, w: number): string {
  if (w <= 0) return '';
  if (len(s) <= w) return s;
  let out = '', seen = 0;
  const re = /\x1b\[[0-9;?]*[A-Za-z]|[\s\S]/gu;
  for (const m of s.matchAll(re)) {
    const t = m[0];
    if (t.length > 1 && t[0] === '\x1b') { out += t; continue; }
    if (seen === w - 1) { out += '…'; seen++; continue; }
    if (seen >= w) continue;      // keep reading: trailing escape codes still apply
    out += t; seen++;
  }
  return out;
}

/** Exactly w visible characters: cut or padded on the right. */
export function fit(s: string, w: number): string {
  const c = cut(s, w);
  return c + ' '.repeat(Math.max(0, w - len(c)));
}

export function rfit(s: string, w: number): string {
  const c = cut(s, w);
  return ' '.repeat(Math.max(0, w - len(c))) + c;
}

/** Word-wrap plain text. Paragraph breaks are kept; a word longer than the line is split. */
export function wrap(text: string, w: number): string[] {
  const out: string[] = [];
  if (w < 1) return out;
  for (const para of clean(text).split(/\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = '';
    for (let word of words) {
      while (Array.from(word).length > w) {
        if (line) { out.push(line); line = ''; }
        const cs = Array.from(word);
        out.push(cs.slice(0, w).join(''));
        word = cs.slice(w).join('');
      }
      if (!line) line = word;
      else if (Array.from(line).length + 1 + Array.from(word).length <= w) line += ' ' + word;
      else { out.push(line); line = word; }
    }
    if (line) out.push(line);
  }
  return out;
}

/** label, then the text wrapped beside it with a hanging indent. */
export function field(label: string, text: string, w: number, indent: number): string[] {
  const lines = wrap(text, Math.max(8, w - indent));
  return lines.map((l, i) => (i === 0 ? fit(label, indent) : ' '.repeat(indent)) + l);
}

// ---- numbers ---------------------------------------------------------------------------------

export const pct = (x?: number, d = 1): string => {
  if (x === undefined || !Number.isFinite(x)) return '—';
  const t = Math.abs(x).toFixed(d);
  return `${Number(t) === 0 ? '' : x > 0 ? '+' : '−'}${t}%`;       // a move that rounds to nothing has no sign
};

export const price = (x?: number): string =>
  x === undefined || !Number.isFinite(x) ? '—'
    : Math.abs(x) >= 1000 ? x.toLocaleString('en-US', { maximumFractionDigits: Math.abs(x) >= 10000 ? 0 : 1 })
    : Math.abs(x) >= 1 ? x.toFixed(2) : x.toFixed(4);

// ---- charts made of characters ---------------------------------------------------------------

const BLOCKS = '▁▂▃▄▅▆▇█';

/** Pick `w` values across xs (the last one always kept). */
export function resample(xs: number[], w: number): number[] {
  if (xs.length <= w) return xs;
  const out: number[] = [];
  for (let i = 0; i < w; i++) out.push(xs[Math.round((i * (xs.length - 1)) / (w - 1))]);
  return out;
}

export function spark(xs: number[], w: number): string {
  const v = resample(xs.filter((x) => Number.isFinite(x)), Math.max(1, w));
  if (!v.length) return '';
  const lo = Math.min(...v), hi = Math.max(...v);
  return v.map((x) => BLOCKS[hi === lo ? 3 : Math.min(7, Math.floor(((x - lo) / (hi - lo)) * 8))]).join('');
}

/** A sparkline around zero: bars above it in `up`, below in `down`. */
export function sparkZero(xs: number[], w: number, P: Paint): string {
  const v = resample(xs, Math.max(1, w));
  const top = Math.max(...v.map(Math.abs), 1e-12);
  return v.map((x) => P(x >= 0 ? 'up' : 'down', BLOCKS[Math.min(7, Math.floor((Math.abs(x) / top) * 8))])).join('');
}

/** A filled bar for a share between 0 and 1. */
export function bar(frac: number, w: number): string {
  const f = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
  const eighths = Math.round(f * w * 8);
  const full = Math.floor(eighths / 8), rest = eighths % 8;
  const s = '█'.repeat(full) + (rest ? ' ▏▎▍▌▋▊▉'[rest] : '');
  return s + '░'.repeat(Math.max(0, w - len(s)));
}

/** A scale with one marker on it, and ticks at the values given: ├───┼──●──┼───┤ */
export function scale(value: number, lo: number, hi: number, w: number, ticks: number[] = []): string {
  const cells = Array.from({ length: Math.max(3, w) }, () => '─');
  const at = (x: number) => Math.max(0, Math.min(cells.length - 1, Math.round(((x - lo) / (hi - lo)) * (cells.length - 1))));
  cells[0] = '├'; cells[cells.length - 1] = '┤';
  for (const t of ticks) cells[at(t)] = '┼';
  cells[at(value)] = '●';
  return cells.join('');
}

export interface Series {
  /** One value per x position; undefined where there is none (an average's first days). */
  values: (number | undefined)[];
  tone: Tone;
}

/**
 * A line chart in braille: each character is 2 dots wide and 4 high, so a
 * 60-by-12 chart has 120-by-48 points to draw with. Series are drawn in the
 * order given; where two cross, the later one's colour wins, so the price goes
 * last. Returns `h` lines of `w` visible characters, and the range drawn.
 */
export function lineChart(series: Series[], w: number, h: number, P: Paint): { lines: string[]; lo: number; hi: number } {
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== undefined && Number.isFinite(v));
  if (!all.length || w < 2 || h < 1) return { lines: Array.from({ length: Math.max(0, h) }, () => ' '.repeat(Math.max(0, w))), lo: 0, hi: 0 };
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi === lo) { hi += Math.abs(hi) * 0.01 || 1; lo -= Math.abs(lo) * 0.01 || 1; }
  const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
  const W = w * 2, H = h * 4;
  const bits = new Uint8Array(w * h);
  const tone: (Tone | undefined)[] = new Array(w * h);
  const dot = (x: number, y: number, t: Tone) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const cx = x >> 1, cy = y >> 2, i = cy * w + cx;
    bits[i] |= (x & 1 ? [0x08, 0x10, 0x20, 0x80] : [0x01, 0x02, 0x04, 0x40])[y & 3];
    tone[i] = t;
  };
  for (const s of series) {
    const n = s.values.length;
    let px: number | undefined, py: number | undefined;
    for (let i = 0; i < n; i++) {
      const v = s.values[i];
      if (v === undefined || !Number.isFinite(v)) { px = py = undefined; continue; }
      const x = n === 1 ? W - 1 : Math.round((i * (W - 1)) / (n - 1));
      const y = Math.round((1 - (v - lo) / (hi - lo)) * (H - 1));
      if (px === undefined || py === undefined) dot(x, y, s.tone);
      else {
        const steps = Math.max(Math.abs(x - px), Math.abs(y - py), 1);
        for (let k = 1; k <= steps; k++) dot(Math.round(px + ((x - px) * k) / steps), Math.round(py + ((y - py) * k) / steps), s.tone);
      }
      px = x; py = y;
    }
  }
  const lines: string[] = [];
  for (let r = 0; r < h; r++) {
    let line = '', run = '', runTone: Tone | undefined;
    const flush = () => { if (run) line += runTone ? P(runTone, run) : run; run = ''; };
    for (let c = 0; c < w; c++) {
      const i = r * w + c, t = bits[i] ? tone[i] : undefined;
      if (t !== runTone) { flush(); runTone = t; }
      run += bits[i] ? String.fromCharCode(0x2800 + bits[i]) : ' ';
    }
    flush();
    lines.push(line);
  }
  return { lines, lo, hi };
}

/**
 * Candles: one column each, the body between open and close, the wick out to
 * the high and the low. Same return shape as lineChart.
 */
export function candleChart(cs: { open: number; high: number; low: number; close: number }[], w: number, h: number, P: Paint): { lines: string[]; lo: number; hi: number } {
  const blank = { lines: Array.from({ length: Math.max(0, h) }, () => ' '.repeat(Math.max(0, w))), lo: 0, hi: 0 };
  const shown = cs.slice(-w);
  if (!shown.length || h < 1) return blank;
  let lo = Math.min(...shown.map((c) => c.low)), hi = Math.max(...shown.map((c) => c.high));
  if (hi === lo) { hi += Math.abs(hi) * 0.01 || 1; lo -= Math.abs(lo) * 0.01 || 1; }
  const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
  // Rows in half-cells, so a body can end half way up a character.
  const H = h * 2, y = (v: number) => Math.max(0, Math.min(H - 1, Math.round((1 - (v - lo) / (hi - lo)) * (H - 1))));
  const lines: string[] = [];
  const lead = ' '.repeat(Math.max(0, w - shown.length));
  for (let r = 0; r < h; r++) {
    let line = lead;
    for (const c of shown) {
      const up = c.close >= c.open, top = y(Math.max(c.open, c.close)), bot = y(Math.min(c.open, c.close)), wt = y(c.high), wb = y(c.low);
      const a = r * 2, b = r * 2 + 1;                       // the two half-rows of this character
      const inBody = (k: number) => k >= top && k <= bot, inWick = (k: number) => k >= wt && k <= wb;
      const ch = inBody(a) && inBody(b) ? '█' : inBody(a) ? '▀' : inBody(b) ? '▄' : inWick(a) || inWick(b) ? '│' : ' ';
      line += ch === ' ' ? ' ' : P(up ? 'up' : 'down', ch);
    }
    lines.push(line);
  }
  return { lines, lo, hi };
}

/** A simple moving average at every position; undefined until there are n values. */
export function smaSeries(xs: number[], n: number): (number | undefined)[] {
  const out: (number | undefined)[] = [];
  let s = 0;
  for (let i = 0; i < xs.length; i++) {
    s += xs[i];
    if (i >= n) s -= xs[i - n];
    out.push(i >= n - 1 ? s / n : undefined);
  }
  return out;
}

// ---- boxes -----------------------------------------------------------------------------------

/**
 * A panel: a titled box `w` by `h`, the body clipped and padded to fit, a
 * footer in the bottom edge. The panel with the focus gets a heavier frame.
 */
export function box(title: string, body: string[], footer: string, right: string, w: number, h: number, focused: boolean, P: Paint): string[] {
  const [tl, tr, bl, br, hz, vt] = focused ? ['┏', '┓', '┗', '┛', '━', '┃'] : ['┌', '┐', '└', '┘', '─', '│'];
  const edge = (s: string) => P(focused ? 'accent' : 'border', s);
  const inner = Math.max(0, w - 2);
  const topText = cut(` ${title} `, Math.max(0, inner - 2));
  const top = edge(tl + hz) + (focused ? P.bold(P('accent', topText)) : P('fg', topText)) + edge(hz.repeat(Math.max(0, inner - 1 - len(topText))) + tr);
  const rightText = right ? ` ${right} ` : '';
  const footText = footer ? cut(` ${footer} `, Math.max(0, inner - 2 - len(rightText))) : '';
  const gap = Math.max(0, inner - 1 - len(footText) - len(rightText) - (rightText ? 1 : 0));
  const bottom = edge(bl + hz) + P('dim', footText) + edge(hz.repeat(gap)) + P('accent', rightText) + edge((rightText ? hz : '') + br);
  const out = [top];
  for (let i = 0; i < h - 2; i++) out.push(edge(vt) + ' ' + fit(body[i] ?? '', Math.max(0, inner - 2)) + ' ' + edge(vt));
  out.push(bottom);
  return out.map((l) => fit(l, w));
}
