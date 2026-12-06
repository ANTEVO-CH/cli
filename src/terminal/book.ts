/**
 * Your own book, from Antevo Wealth (signed in): what you are worth, what you
 * hold, where it sits, and MONEY: which of today's risks, events and breaking
 * links touch what you own.
 *
 * MONEY matches on this machine, by words: a holding's name, the sectors and
 * countries behind the book, and bonds. A match is a pointer to what to read,
 * not a measure of impact, and the panel says so. Nothing is added to what
 * Antevo already holds for the account: the book comes from Antevo, and so
 * does the day's reading.
 */
import { bar, clean, cut, field, fit, rfit, wrap, type Paint } from './draw.js';
import type { Env } from './env.js';
import { day, Hint, md, para, type PanelDef } from './kit.js';
import { costLines } from './today.js';

// ---- reaching Wealth -------------------------------------------------------------------------

const pickHousehold = (list: any[]) => new Hint(['You belong to more than one household. Pick one:', '',
  ...list.map((h, i) => `HH ${i + 1}     ${clean(h.name)}`), '', 'It is remembered with SAVE.']);

const needAccount = () => new Hint(['Your book needs your Antevo account.', 'Leave the terminal (Q), run  antevo login , and come back.', '',
  'To see these panels first, on a made-up book:  antevo terminal --demo']);

export async function wealth(env: Env, tool: string, args: Record<string, unknown> = {}, forBook = true): Promise<any> {
  let s: any;
  try {
    const r = await env.antevo('wealth', tool, { ...(forBook && env.household ? { household_id: env.household.id } : {}), ...args });
    s = r.s;
    if (s === undefined && r.text) { try { s = JSON.parse(r.text); } catch { s = { text: r.text }; } }
  } catch (e: any) {
    if (Array.isArray(e?.payload?.details?.households)) throw pickHousehold(e.payload.details.households);
    if (/needs an account|not signed in|401/i.test(String(e?.message))) throw needAccount();
    throw e;
  }
  if (Array.isArray(s?.details?.households)) throw pickHousehold(s.details.households);
  if (s?.code && (s.human_message || s.message)) throw Object.assign(new Error(clean(s.human_message ?? s.message)), { code: s.code });
  if (s?.empty_book) throw new Hint([clean(s.next_step ?? 'Nothing has been added to this book yet.')]);
  return s;
}

export const money = (x: unknown, ccy = ''): string =>
  typeof x === 'number' && Number.isFinite(x) ? `${ccy ? ccy + ' ' : ''}${x < 0 ? '−' : ''}${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—';
const klass = (k: unknown) => { const t = clean(k).replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const when = (iso: unknown) => clean(iso).slice(0, 16).replace('T', ' ');
export const who = (env: Env) => env.household?.name ?? '';
export const foot = (d: any, asOf?: unknown) => `${clean(d?.source ?? 'Antevo Wealth')}${d?.household ? ` · ${clean(d.household)}` : ''}${asOf ? ` · as of ${when(asOf)}` : ''}`;

/** One row per security: the same holding in several portfolios is added up. */
export function merged(items: any[]): any[] {
  const by = new Map<string, any>();
  for (const i of items ?? []) {
    const k = String(i.isin ?? i.ticker ?? i.name), had = by.get(k);
    if (had) { had.market_value_portfolio_ccy = (had.market_value_portfolio_ccy ?? 0) + (i.market_value_portfolio_ccy ?? 0); had.held_in += 1; }
    else by.set(k, { ...i, held_in: 1 });
  }
  return [...by.values()].sort((a, b) => (b.market_value_portfolio_ccy ?? 0) - (a.market_value_portfolio_ccy ?? 0));
}

// ---- the panels ------------------------------------------------------------------------------

const net: PanelDef = {
  code: 'NET', title: 'What you own and owe', takes: 'nothing', kind: 'account',
  about: 'net worth, assets, liabilities, and the split by asset class',
  async load(env) {
    const [estate, alloc] = await Promise.all([wealth(env, 'get_net_worth', { scope: 'estate' }), wealth(env, 'get_net_worth', { scope: 'allocation' })]);
    return { estate, alloc, household: who(env), source: estate?.source?.name };
  },
  render(d, w, _h, P) {
    const e = d.estate, ccy = clean(e.reporting_currency), L = 13;
    const out = [`${P('dim', fit('Net worth', L))}${P.bold(P('accent', money(e.net_worth, ccy)))}`,
      `${P('dim', fit('Assets', L))}${money(e.assets?.total, ccy)}`,
      ...wrap(`securities ${money(e.assets?.securities_aum)} · real assets ${money(e.assets?.real_assets)}`, w - L).map((l) => ' '.repeat(L) + P('dim', l)),
      `${P('dim', fit('Liabilities', L))}${money(e.liabilities?.facilities_total, ccy)}`];
    const rows: any[] = d.alloc?.allocation ?? [], total = d.alloc?.total_market_value;
    if (rows.length && total) {
      const bw = Math.max(4, Math.min(30, w - 48)), count = w >= 20 + bw + 1 + 7 + 19 + 15;
      out.push('', P('dim', `${fit('Securities by class', 20)}${fit('', bw + 1)}${rfit('share', 7)}${rfit('value', 19)}`));
      for (const r of rows) {
        const share = r.market_value / total;
        out.push(`${fit(klass(r.asset_class), 20)}${P('accent', bar(share, bw))} ${rfit(`${(share * 100).toFixed(1)}%`, 7)}${rfit(money(r.market_value), 19)}${count ? P('dim', `  ${r.position_count} position${r.position_count === 1 ? '' : 's'}`) : ''}`);
      }
    }
    return out.map((l) => cut(l, w));
  },
  footer: (d) => foot(d, d.estate?.as_of),
};

const top: PanelDef = {
  code: 'TOP', title: 'Largest holdings', takes: 'nothing', kind: 'account',
  about: 'what you hold, largest first, with each one\'s share of the book',
  async load(env) {
    const [pos, alloc] = await Promise.all([wealth(env, 'get_portfolio_positions', { limit: '100' }), wealth(env, 'get_net_worth', { scope: 'allocation' })]);
    const items = merged(pos?.items ?? []);
    return { items: items.slice(0, 25), count: items.length, lines: pos?.total, total: alloc?.total_market_value, household: who(env), source: pos?.source?.name, asOf: alloc?.as_of };
  },
  render(d, w, _h, P) {
    const items: any[] = d.items;
    if (!items.length) return [P('dim', 'No holdings in this book yet.')];
    const cls = w >= 72 ? 13 : 0, nw = Math.max(10, Math.min(34, w - 34 - cls)), bw = Math.max(0, Math.min(16, w - nw - 34 - cls));
    const out = [P('dim', `${fit('', nw)} ${fit('', 8)}${fit('class', cls)}${rfit('share', 7)} ${fit('', bw)}${rfit('value', 17)}`)];
    const biggest = Math.max(...items.map((i) => i.market_value_portfolio_ccy ?? 0)) || 1;
    for (const i of items) {
      const v = i.market_value_portfolio_ccy, share = d.total ? v / d.total : undefined;
      out.push(`${fit(clean(i.name), nw)} ${P.bold(fit(clean(i.ticker ?? ''), 8))}${P('dim', fit(klass(i.asset_class), cls))}${rfit(share === undefined ? '—' : `${(share * 100).toFixed(1)}%`, 7)} ${bw ? P('accent', bar(v / biggest, bw)) : ''}${rfit(money(v), 17)}`);
    }
    if (d.count > items.length) out.push(P('dim', `and ${d.count - items.length} more`));
    if (d.lines > d.count) out.push(P('dim', cut(`${d.count} securities held as ${d.lines} positions across your portfolios, added up here.`, w)));
    return out;
  },
  footer: (d) => foot(d, d.asOf),
};

const ctry: PanelDef = {
  code: 'CTRY', title: 'Where the book sits', takes: 'nothing', kind: 'account',
  about: 'the countries and sectors behind the book, looking inside the funds it can open',
  async load(env) {
    const [country, sector] = await Promise.all([wealth(env, 'get_exposure_to', { dimension: 'country' }), wealth(env, 'get_exposure_to', { dimension: 'sector' })]);
    return { country, sector, household: who(env), source: country?.source?.name };
  },
  render(d, w, _h, P) {
    const out: string[] = [], bw = Math.max(4, Math.min(28, w - 46));
    const part = (title: string, x: any, n: number) => {
      const rows: any[] = (x?.breakdown ?? []).slice(0, n), biggest = Math.max(...rows.map((r) => r.pct_of_book ?? 0), 1);
      out.push(P('dim', `${fit(title, 26)}${fit('', bw + 1)}${rfit('of book', 8)}  in funds`));
      for (const r of rows) {
        const name = title === 'Country' ? COUNTRY_WORDS[clean(r.value)]?.[0] ?? clean(r.value) : clean(r.value);
        out.push(`${fit(name, 26)}${P('accent', bar((r.pct_of_book ?? 0) / biggest, bw))} ${rfit(`${Number(r.pct_of_book).toFixed(1)}%`, 8)}  ${P('dim', r.market_value ? `${((r.inside_funds / r.market_value) * 100).toFixed(0)}%` : '')}`);
      }
      const c = x?.coverage;
      if (c && c.classified_pct < 99.5) out.push(...para(`Known for ${c.classified_pct}% of the book. The rest is not zero exposure, only missing reference data.`, w, P, 'warn'));
      out.push('');
    };
    part('Country', d.country, 8);
    part('Sector', d.sector, 8);
    const lt = d.country?.look_through;
    if (lt?.funds_opened) out.push(...para(`${lt.funds_opened} funds (${lt.pct_of_book_opened}% of the book) are counted by what they hold. Any other fund is counted as one holding.`, w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d, d.country?.as_of),
};

const drift: PanelDef = {
  code: 'DRIFT', title: 'Against the plan', takes: 'nothing', kind: 'account',
  about: 'each portfolio against its target allocation',
  async load(env) {
    const s = await wealth(env, 'get_drift_snapshot');
    return { items: s?.items ?? [], household: who(env), source: s?.source?.name };
  },
  render(d, w, _h, P) {
    const items: any[] = d.items;
    if (!items.length) return [P('dim', 'No portfolios in this book yet.')];
    const nw = Math.max(16, Math.min(40, w - 36));
    const out = [P('dim', `${fit('Portfolio', nw)}${fit('against target', 26)}breaches`)];
    for (const i of items) {
      const none = i.reason === 'no_targets' || i.drift_pct === null || i.drift_pct === undefined;
      const state = none ? P('dim', fit('no target set', 26)) : P(i.status === 'ok' || i.status === 'in_band' ? 'up' : 'warn', fit(`${Number(i.drift_pct).toFixed(1)}% away · ${clean(i.status).replace(/_/g, ' ')}`, 26));
      out.push(`${fit(clean(i.portfolio_name), nw - 1)} ${state}${i.breaches_count ? P('down', String(i.breaches_count)) : P('dim', '0')}`);
    }
    if (items.every((i) => i.reason === 'no_targets')) out.push('', ...para('No portfolio has a target allocation yet, so there is nothing to drift from. Targets are set on your Antevo desk.', w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d, d.items?.[0]?.as_of),
};

// ---- MONEY: what today touches ---------------------------------------------------------------

export interface Book {
  holdings: { name: string; ticker?: string; share: number; fund: boolean }[];
  sectors: { value: string; pct: number }[];
  countries: { value: string; pct: number }[];
  bonds: number;                 // percent of the book
}

export interface Item { kind: 'RISK' | 'EVENT' | 'LINK'; title: string; text: string; meta?: string }
export interface Reason { why: string; pct: number; rank: number }
export interface Touch { item: Item; reasons: Reason[]; score: number }

/** Words that point at a sector. Capitalised words match exactly; lower-case ones in any case. */
const SECTOR_WORDS: Record<string, string[]> = {
  Technology: ['AI', 'chip', 'chips', 'semiconductor', 'semiconductors', 'software', 'technology', 'tech', 'data centre', 'data centres', 'data center', 'data centers', 'cloud', 'Nasdaq'],
  Financials: ['bank', 'banks', 'lender', 'lenders', 'insurer', 'insurers', 'financials', 'private credit'],
  Healthcare: ['pharma', 'drug', 'drugs', 'drugmaker', 'drugmakers', 'healthcare', 'biotech'],
  Energy: ['oil', 'crude', 'OPEC', 'gas', 'energy', 'refiner', 'refiners'],
  'Basic Materials': ['copper', 'mining', 'miners', 'metals', 'steel', 'chemicals'],
  Industrials: ['shipping', 'freight', 'airline', 'airlines', 'defence', 'industrials', 'aerospace'],
  'Consumer Cyclical': ['retail', 'retailers', 'carmaker', 'carmakers', 'autos', 'luxury', 'consumer spending'],
  'Consumer Cyclicals': ['retail', 'retailers', 'carmaker', 'carmakers', 'autos', 'luxury', 'consumer spending'],
  'Consumer Non-Cyclicals': ['food', 'staples', 'grocery', 'grocers', 'beverage', 'tobacco'],
  Utilities: ['utilities', 'electricity', 'power grid'],
  'Real Estate': ['property', 'real estate', 'housing', 'mortgage', 'mortgages'],
  'Communication Services': ['telecom', 'telecoms', 'media', 'advertising'],
};

const COUNTRY_WORDS: Record<string, [string, string[]]> = {
  US: ['United States', ['US', 'United States', 'American', 'Fed', 'Federal Reserve', 'Treasury', 'Treasuries', 'dollar', 'Wall Street', 'S&P 500', 'Nasdaq', 'payrolls', 'Washington']],
  CH: ['Switzerland', ['Swiss', 'Switzerland', 'SNB', 'franc', 'SMI']],
  JP: ['Japan', ['Japan', 'Japanese', 'yen', 'Nikkei', 'BoJ', 'Bank of Japan', 'TOPIX']],
  CN: ['China', ['China', 'Chinese', 'yuan', 'renminbi', 'Beijing', 'CSI 300']],
  GB: ['United Kingdom', ['UK', 'Britain', 'British', 'sterling', 'Bank of England', 'FTSE', 'gilt', 'gilts']],
  DE: ['Germany', ['Germany', 'German', 'DAX', 'Bund', 'Bunds']],
  FR: ['France', ['France', 'French', 'CAC']],
  IT: ['Italy', ['Italy', 'Italian', 'BTP']],
  ES: ['Spain', ['Spain', 'Spanish', 'IBEX']],
  NL: ['Netherlands', ['Netherlands', 'Dutch', 'ASML']],
  TW: ['Taiwan', ['Taiwan', 'Taiwanese', 'TAIEX', 'TSMC']],
  KR: ['South Korea', ['Korea', 'Korean', 'KOSPI']],
  IN: ['India', ['India', 'Indian', 'rupee', 'Sensex', 'Nifty']],
  AU: ['Australia', ['Australia', 'Australian', 'ASX']],
  CA: ['Canada', ['Canada', 'Canadian']],
  SA: ['Saudi Arabia', ['Saudi', 'Tadawul', 'Aramco']],
  BR: ['Brazil', ['Brazil', 'Brazilian', 'Bovespa']],
  MX: ['Mexico', ['Mexico', 'Mexican', 'peso']],
  HK: ['Hong Kong', ['Hong Kong', 'Hang Seng']],
};
const EURO = ['DE', 'FR', 'IT', 'ES', 'NL', 'BE', 'AT', 'FI', 'IE', 'PT', 'GR', 'LU'];
const EURO_WORDS = ['euro', 'ECB', 'eurozone', 'euro area', 'STOXX'];
const BOND_WORDS = ['bond', 'bonds', 'yield', 'yields', 'Treasury', 'Treasuries', 'gilt', 'gilts', 'Bund', 'Bunds', 'auction', 'duration'];
const FUND = /\b(ETF|ETFS|TRUST|FUND|FUNDS|ISHARES|VANGUARD|SPDR|INVESCO|INDEX|TREASURY|UCITS|XTRACKERS|AMUNDI|LYXOR)\b/i;
const GENERIC = new Set(['THE', 'BANK', 'FIRST', 'NATIONAL', 'AMERICAN', 'GENERAL', 'UNITED', 'INTERNATIONAL', 'GLOBAL', 'NEW', 'SWISS', 'ROYAL', 'GROUP', 'CAPITAL', 'ENERGY', 'HEALTH', 'DIGITAL', 'BLOCK', 'TARGET', 'GAP', 'KEY', 'ALLY', 'ARM']);

const plainText = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function says(text: string, words: string[]): boolean {
  return words.some((wd) => new RegExp(`(?<![A-Za-z0-9])${esc(wd)}(?![A-Za-z0-9])`, /[A-Z]/.test(wd) ? '' : 'i').test(text));
}

/** A company's name as a word a writer would use: its first word, when that is distinctive. */
function nameWord(name: string): string | undefined {
  const first = plainText(name).toUpperCase().replace(/[^A-Z0-9 &-]/g, ' ').trim().split(/\s+/)[0] ?? '';
  return first.length >= 4 && !GENERIC.has(first) && /^[A-Z]+$/.test(first) ? first : undefined;
}

function named(text: string, h: Book['holdings'][number]): boolean {
  if (h.ticker && h.ticker.length >= 3 && new RegExp(`(?<![A-Za-z0-9])${esc(h.ticker)}(?![A-Za-z0-9])`).test(text)) return true;
  if (h.fund) return false;
  const wd = nameWord(h.name);
  if (!wd) return false;
  // In any case, but written as a name: its first letter a capital.
  for (const m of text.matchAll(new RegExp(`(?<![A-Za-z0-9])${esc(wd)}(?![A-Za-z0-9])`, 'gi'))) if (/[A-Z]/.test(m[0][0])) return true;
  return false;
}

/** Which of the day's items touch the book, most specific first. Shares under 1% of the book are not counted. */
export function touches(book: Book, items: Item[]): { touched: Touch[]; untouched: number } {
  const touched: Touch[] = [];
  const euro = book.countries.filter((c) => EURO.includes(c.value)).reduce((s, c) => s + c.pct, 0);
  for (const item of items) {
    const text = plainText(`${item.title}. ${item.text}`);
    const reasons: Reason[] = [];
    for (const h of book.holdings) if (named(text, h)) reasons.push({ why: `you hold ${h.ticker ?? cut(h.name, 24)}`, pct: h.share, rank: 0 });
    for (const s of book.sectors) if (s.pct >= 1 && SECTOR_WORDS[s.value] && says(text, SECTOR_WORDS[s.value])) reasons.push({ why: s.value, pct: s.pct, rank: 1 });
    if (book.bonds >= 1 && says(text, BOND_WORDS)) reasons.push({ why: 'Bonds', pct: book.bonds, rank: 2 });
    for (const c of book.countries) {
      const known = COUNTRY_WORDS[c.value];
      if (c.pct >= 1 && known && says(text, known[1])) reasons.push({ why: known[0], pct: c.pct, rank: 3 });
    }
    if (euro >= 1 && says(text, EURO_WORDS)) reasons.push({ why: 'Euro area', pct: euro, rank: 3 });
    if (!reasons.length) continue;
    reasons.sort((a, b) => a.rank - b.rank || b.pct - a.pct);
    const score = reasons.reduce((s, r) => s + (r.rank === 0 ? 100 + r.pct : r.rank === 1 ? r.pct : r.rank === 2 ? r.pct * 0.8 : r.pct * 0.2), 0);
    touched.push({ item, reasons, score });
  }
  const order = { RISK: 0, EVENT: 1, LINK: 2 };
  touched.sort((a, b) => order[a.item.kind] - order[b.item.kind] || b.score - a.score);
  return { touched, untouched: items.length - touched.length };
}

/** The book in the shape the matcher wants, from Wealth's answers. */
export function bookFrom(positions: any, country: any, sector: any, alloc: any): Book {
  const total = alloc?.total_market_value || (positions?.items ?? []).reduce((s: number, i: any) => s + (i.market_value_portfolio_ccy ?? 0), 0) || 1;
  const fixed = (alloc?.allocation ?? []).filter((a: any) => /FIXED|BOND/i.test(String(a.asset_class))).reduce((s: number, a: any) => s + (a.market_value ?? 0), 0);
  return {
    holdings: merged(positions?.items ?? []).map((i: any) => ({ name: clean(i.name), ticker: i.ticker ? clean(i.ticker) : undefined,
      share: ((i.market_value_portfolio_ccy ?? 0) / total) * 100, fund: FUND.test(String(i.name)) })),
    sectors: (sector?.breakdown ?? []).map((r: any) => ({ value: clean(r.value), pct: Number(r.pct_of_book) || 0 })),
    countries: (country?.breakdown ?? []).map((r: any) => ({ value: clean(r.value), pct: Number(r.pct_of_book) || 0 })),
    bonds: (fixed / total) * 100,
  };
}

const moneyPanel: PanelDef = {
  code: 'MONEY', title: 'What today touches in your book', takes: 'nothing', kind: 'account',
  about: "today's risks, events and breaking links that touch what you own, and why",
  async load(env) {
    const [positions, country, sector, alloc] = await Promise.all([wealth(env, 'get_portfolio_positions', { limit: '100' }),
      wealth(env, 'get_exposure_to', { dimension: 'country' }), wealth(env, 'get_exposure_to', { dimension: 'sector' }), wealth(env, 'get_net_worth', { scope: 'allocation' })]);
    const book = bookFrom(positions, country, sector, alloc);
    const [risks, events, pairs, today] = await Promise.allSettled([env.antevo('executive', 'get_risk_radar'), env.antevo('executive', 'get_catalysts'), env.antevo('tremor', 'get_tremor_pairs'), wealth(env, 'get_today_brief')]);
    const items: Item[] = [], missing: string[] = [];
    const costs: any[] = today.status === 'fulfilled' ? today.value?.risk_scenarios ?? [] : [], ccy = today.status === 'fulfilled' ? clean(today.value?.currency ?? '') : '';
    // A risk Antevo has already costed for this book is shown with its cost, not matched again by words.
    if (risks.status === 'fulfilled' && !costs.length) for (const r of risks.value.s?.risks ?? []) items.push({ kind: 'RISK', title: md(r.title), text: md(`${r.why_it_matters ?? ''} ${r.watch_indicator ?? ''}`), meta: `${clean(r.trend)} · ${clean(r.impact)} impact` });
    else missing.push('the risk radar');
    if (events.status === 'fulfilled') for (const c of events.value.s?.items ?? []) items.push({ kind: 'EVENT', title: md(c.event), text: md(c.signal ?? ''), meta: day(c.date) });
    else missing.push('the calendar');
    if (pairs.status === 'fulfilled') for (const p of (pairs.value.s?.pairs ?? []).slice(0, 12)) items.push({ kind: 'LINK', title: `${clean(p.anchor)} ↔ ${clean(p.asset)}`, text: '', meta: clean(p.direction) === 'strengthening' ? 'moving closer' : 'coming apart' });
    else missing.push('Tremor Watch');
    const coverage = sector?.coverage?.classified_pct;
    return { ...touches(book, items), costs, ccy, read: items.length, holdings: book.holdings.length, coverage, missing, household: who(env), source: positions?.source?.name, asOf: alloc?.as_of };
  },
  render(d, w, _h, P) {
    const touched: Touch[] = d.touched, out: string[] = [];
    const costs: any[] = d.costs ?? [];
    if (costs.length) {
      out.push(P('dim', cut("WHAT TODAY'S RISKS WOULD COST YOU  ·  what-ifs, not forecasts", w)), '', ...costLines(costs, d.ccy, w, P));
      out.push(P('dim', cut(`ALSO TOUCHING YOUR ${d.holdings} HOLDINGS  ·  ${touched.length} of ${d.read} events and breaking links`, w)), '');
    } else out.push(...wrap(`${touched.length} of today's ${d.read} risks, events and breaking links touch your ${d.holdings} holdings.`, w).map((l) => P.bold(l)), '');
    const tone = { RISK: 'down', EVENT: 'accent', LINK: 'warn' } as const;
    for (const t of touched) {
      const lines = wrap(t.item.title, w - 7);
      lines.forEach((l, i) => out.push((i === 0 ? P.bold(P(tone[t.item.kind], fit(t.item.kind, 7))) : ' '.repeat(7)) + P.bold(l)));
      if (t.item.meta) out.push(' '.repeat(7) + P('dim', t.item.meta));
      const why = t.reasons.slice(0, 4).map((r) => `${r.why} ${r.pct.toFixed(1)}%`).join(' · ') + (t.reasons.length > 4 ? ` · and ${t.reasons.length - 4} more` : '');
      out.push(...field('', `In your book: ${why}`, w, 7).map((l) => P('second', l)), '');
    }
    if (!touched.length) out.push(P('dim', 'Nothing read today names a holding, a sector or a country in your book.'), '');
    if (d.untouched) out.push(P('dim', `${d.untouched} other${d.untouched === 1 ? '' : 's'} read today, with no word that points at your book.`));
    if (d.missing?.length) out.push(P('warn', `Could not read ${d.missing.join(', ')} just now; R asks again.`));
    out.push('', ...para((costs.length ? 'The costs are Antevo\'s: each risk is stood for by a what-if, run on your holdings. The rest is matched' : 'Matched') + ` on this machine by words: a holding's name, the sectors and countries behind the book, and bonds. A match is a pointer to what to read, not a measure of impact; shares are of the whole book.`
      + (d.coverage !== undefined && d.coverage < 99.5 ? ` Sector is known for ${d.coverage}% of the book.` : ''), w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d, d.asOf),
};

export const BOOK: PanelDef[] = [moneyPanel, net, top, ctry, drift];
