/**
 * What every panel file shares: the shape of a panel, the hint a panel gives
 * when it needs something from the person first, and a few text helpers.
 */
import { SLOT_MEANS } from '../sources/types.js';
import { clean, wrap, type Paint, type Tone } from './draw.js';
import type { Env } from './env.js';

/** Not an error: the panel needs something from the person first, and says what. */
export class Hint extends Error {
  constructor(public lines: string[]) { super(lines[0]); }
}

export interface PanelDef {
  code: string;
  title: string;
  about: string;
  /** What follows the code on the command line. */
  takes: 'nothing' | 'symbol' | 'symbols' | 'text' | 'maybe';
  /** own: the person's own source. open: Antevo, no account. account: Antevo, signed in. */
  kind: 'own' | 'open' | 'account' | 'desk';
  load(env: Env, arg: string): Promise<any>;
  render(d: any, w: number, h: number, P: Paint): string[];
  footer?(d: any): string;
}

export const md = (s: unknown) => clean(s).replace(/\*\*/g, '').replace(/^#+\s*/gm, '');
export const day = (iso: unknown): string => {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? clean(iso) : d.toUTCString().slice(0, 11).replace(',', '');
};
export const para = (text: unknown, w: number, P: Paint, tone: Tone = 'fg'): string[] => wrap(md(text), w).map((l) => P(tone, l));
export const antevoFooter = (what: string, date?: unknown) => `${what}${date ? ` · ${clean(date).slice(0, 10)}` : ''} · editorial, not investment advice`;

export const needOwn = (slot: 'prices' | 'history' | 'fundamentals', code: string) => new Hint([
  `${code} needs ${SLOT_MEANS[slot]} from a source of your own.`,
  `Antevo does not show ${slot === 'fundamentals' ? 'statement figures' : 'price levels'}; your own source may, under your own licence.`,
  '',
  'Add one here:   SRC ADD fmp          (asks for your key, hidden)',
  '                SRC ADD files <folder of SYMBOL.csv>',
  'Or look first:  antevo terminal --demo',
]);

export const needSymbol = (code: string) => new Hint([`${code} needs an instrument: type ${code} AAPL, or just AAPL to set the focus.`]);

