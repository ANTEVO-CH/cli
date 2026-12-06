/**
 * Your own market data.
 *
 * The Antevo terminal fills three kinds of market data — slots — from the
 * person's own source when they have one, and from Antevo otherwise. The slot
 * names are the catalogue's (DATA_SLOTS in the API's wealth_terminal.py), so a
 * panel that says it takes `history` means the same thing here and on the web.
 *
 * What a source returns is the source's data under the person's own licence.
 * It stays on this machine: nothing here sends it, or the key that fetched it,
 * to Antevo. That is also why a price level or a statement figure may be shown
 * when it comes from here, where from Antevo it may not.
 */
export const SLOTS = ['prices', 'history', 'fundamentals'] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_MEANS: Record<Slot, string> = {
  prices: 'latest prices for the instruments named',
  history: 'daily price history for one instrument',
  fundamentals: "a company's ratios, growth and peers",
};

export interface Quote {
  symbol: string;
  price: number;
  currency?: string;
  /** Percent, e.g. -1.2 for a 1.2% fall. */
  change_pct?: number;
  /** ISO time the price is from, as the source gave it. */
  time?: string;
  name?: string;
}

export interface Bar {
  /** YYYY-MM-DD. */
  date: string;
  open?: number;
  high?: number;
  low?: number;
  close: number;
  volume?: number;
}

/** Ratios as fractions (0.25 for 25%) except the multiples (pe, ev_ebitda). */
export interface Fundamentals {
  symbol: string;
  name?: string;
  revenue_growth?: number;
  gross_margin?: number;
  operating_margin?: number;
  net_margin?: number;
  roic?: number;
  roe?: number;
  pe?: number;
  ev_ebitda?: number;
  fcf_yield?: number;
  peers?: string[];
}

/** What every adapter is given: a key (when it needs one), its settings, and fetch. */
export interface Context {
  key?: string;
  settings: Record<string, unknown>;
  fetch: typeof fetch;
}

export interface HistoryAsk {
  /** Calendar days back from today. */
  days: number;
}

export interface Provider {
  id: string;
  name: string;
  /** Where people get a key; shown by `antevo sources add`. */
  keyUrl?: string;
  /** The env var people already use for this provider's key, read first. */
  keyEnv?: string;
  needsKey: boolean;
  slots: readonly Slot[];
  prices?(ctx: Context, symbols: string[]): Promise<Quote[]>;
  history?(ctx: Context, symbol: string, ask: HistoryAsk): Promise<Bar[]>;
  fundamentals?(ctx: Context, symbol: string): Promise<Fundamentals>;
}

/** A source answered, but with an error of its own (bad key, plan, limit). */
export class SourceError extends Error {
  constructor(public provider: string, message: string) {
    super(`${provider}: ${message}`);
  }
}
