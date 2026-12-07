/**
 * The rest of the catalogue: what is due, which bank holds what, income, the
 * world map, collectibles, what Antevo published, sector notes, the trademark
 * registers, the company register, payment checks, and the person's own note.
 *
 * The same rules as everywhere: Antevo's answers are shown as returned, with
 * their source and date. The public record is said as what is on file, never
 * as a verdict: a name is never "free", a company never "safe", a deadline
 * never certain. Nothing is spent without the person typing that it may be.
 */
import { bar, clean, cut, fit, pct, rfit, wrap, type Paint, type Tone } from './draw.js';
import type { Env } from './env.js';
import type { ServerName } from '../config.js';
import { antevoFooter, day, Hint, para, type PanelDef } from './kit.js';
import { foot, money, wealth, who } from './book.js';

const words = (k: unknown) => { const t = clean(k).replace(/[_-]/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ymd = (iso: unknown) => clean(iso).slice(0, 10);
const srcName = (d: any) => (typeof d?.source === 'string' ? d.source : d?.source?.name) ?? 'Antevo';
const share = (x: unknown, digits = 1) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(digits)}%` : '—');

/** One call to an Antevo server other than Wealth, with its refusals said as what to do next. */
async function ask(env: Env, server: ServerName, tool: string, args: Record<string, unknown> = {}): Promise<any> {
  try {
    const r = await env.antevo(server, tool, args);
    if (r.s !== undefined) return r.s;
    try { return JSON.parse(r.text); } catch { return { text: r.text }; }
  } catch (e: any) {
    const m = String(e?.message ?? e);
    if (/needs a sign-in on/.test(m)) throw new Hint(['This reads your own Antevo Trademark account, which has its own sign-in.', 'The terminal cannot sign in there yet, and your Antevo sign-in is never sent to it.', '', 'MARK, HOLD and OPP need no account and work here.']);
    if (/needs an account|not signed in|\b401\b/i.test(m)) throw new Hint(['This needs your Antevo account.', 'Leave the terminal (Q), run  antevo login , and come back.']);
    throw e;
  }
}

const scalar = (v: unknown): string => (v === null || v === undefined || v === '' ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'string' ? clean(v) : '');
const SKIP = /(^|_)(id|uuid|url|permid|cursor|token)$|^(source|next_step|next|confirm_with|charged|notes_sealed)$/;

/** An answer whose shape the terminal does not know by heart, as plain lines: names and values, lists by their first few fields. */
export function plainLines(o: any, w: number, P: Paint, depth = 0, max = 60): string[] {
  const out: string[] = [], pad = '  '.repeat(depth);
  if (Array.isArray(o)) {
    for (const x of o.slice(0, 8)) {
      const parts = x && typeof x === 'object' ? Object.entries(x).filter(([k, v]) => !SKIP.test(k) && scalar(v)).slice(0, 5).map(([, v]) => scalar(v)) : [scalar(x)];
      if (parts.join('')) out.push(cut(`${pad}${P('dim', '·')} ${parts.join(' · ')}`, w));
    }
    if (o.length > 8) out.push(P('dim', `${pad}and ${o.length - 8} more`));
    return out;
  }
  for (const [k, v] of Object.entries(o ?? {})) {
    if (SKIP.test(k) || out.length >= max) continue;
    if (v && typeof v === 'object') {
      const inner = plainLines(v, w, P, depth + 1, max - out.length);
      if (inner.length) out.push(`${pad}${P('dim', words(k))}${Array.isArray(v) ? P('dim', ` · ${v.length}`) : ''}`, ...inner);
    } else if (scalar(v)) out.push(...wrap(`${words(k)}: ${scalar(v)}`, Math.max(10, w - pad.length)).map((l) => pad + l));
  }
  return out;
}

// ---- your book, signed in --------------------------------------------------------------------

// The household's own dates from the calendar: loans (and loans it made), held bonds and products
// maturing, coupons, options expiring, papers and bank links to renew. The label says what it is.
const OWN: Record<string, string> = { loan: 'loan', maturity: 'yours', coupon: 'yours', expiry: 'yours', papers: 'papers', bank_link: 'bank' };

const due: PanelDef = {
  code: 'DUE', title: 'What is due', takes: 'nothing', kind: 'account',
  about: 'what falls due in the coming weeks: your loans and the loans you made, bonds maturing, papers and bank links to renew, then the dates that touch what you hold',
  async load(env) {
    const r = await wealth(env, 'get_upcoming_calendar', { days: '30' });
    return { r, household: who(env), source: srcName(r) };
  },
  render(d, w, h, P) {
    const items: any[] = d.r.items ?? [];
    if (!items.length) return [P('dim', 'Nothing dated in the coming weeks.')];
    const own = items.filter((i) => OWN[i.kind]);
    const yours = (i: any) => !OWN[i.kind] && i.kind !== 'macro' && i.kind !== 'lifestyle';
    const mine = items.filter(yours), high = items.filter((i) => i.kind === 'macro' && i.severity === 'High');
    const head = [own.length ? P('accent', `${own.length} on your own book`) : '', P('accent', `${mine.length} on what you hold`), P('warn', `${high.length} high-impact releases`)].filter(Boolean);
    const out = [`${P.bold(plural(d.r.total ?? items.length, 'date'))} ahead: ${head.join(' · ')}`, ''];
    const room = Math.max(4, h - 5), first = [...own, ...mine], rest = items.filter((i) => !OWN[i.kind] && !yours(i) && !high.includes(i));
    const shown = [...first, ...high.slice(0, Math.max(0, room - first.length)), ...rest.slice(0, Math.max(0, room - first.length - high.length))].slice(0, room)
      .sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)));
    let last = '';
    for (const i of shown) {
      const dt = day(i.due_at), ticker = yours(i) ? clean(String(i.id).split(':')[2] ?? '') : '';
      const label = clean(i.label).replace(/\s*\([A-Z][a-z]+ \d{1,2}, \d{2,4}\)\s*$/, '');
      const tag = OWN[i.kind] ? `${P('accent', fit(OWN[i.kind], 7))}` : yours(i) ? `${P('accent', 'yours ')}${P.bold(ticker)} ` : '';
      out.push(cut(`${P('dim', fit(dt === last ? '' : dt, 11))}${tag}${i.kind === 'lifestyle' ? P('dim', label) : label}${i.severity === 'High' ? P('warn', '  high impact') : ''}`, w));
      last = dt;
    }
    if (items.length > shown.length) out.push(P('dim', `and ${items.length - shown.length} more, lower impact`));
    return out;
  },
  footer: (d) => foot(d),
};

const bank: PanelDef = {
  code: 'BANK', title: 'Where it sits', takes: 'nothing', kind: 'account',
  about: 'which bank holds what: each account, what is in it and its share of the book',
  async load(env) {
    const [a, p] = await Promise.all([wealth(env, 'list_accounts'), wealth(env, 'get_portfolio_positions', { limit: '100' })]);
    return { a, p, household: who(env), source: srcName(a) };
  },
  render(d, w, _h, P) {
    const accounts: any[] = d.a.items ?? [], pos: any[] = d.p.items ?? [];
    if (!accounts.length) return [P('dim', 'No accounts are recorded in this book.')];
    const value = new Map<string, number>(), count = new Map<string, number>();
    for (const p of pos) { value.set(p.account_id, (value.get(p.account_id) ?? 0) + (p.market_value_portfolio_ccy ?? 0)); count.set(p.account_id, (count.get(p.account_id) ?? 0) + 1); }
    const total = [...value.values()].reduce((s, v) => s + v, 0);
    const banks = new Map<string, any[]>();
    for (const a of accounts) banks.set(clean(a.institution_name ?? 'No bank recorded'), [...(banks.get(clean(a.institution_name ?? 'No bank recorded')) ?? []), a]);
    const sum = (as: any[]) => as.reduce((s, a) => s + (value.get(a.account_id) ?? 0), 0);
    const bw = Math.max(6, Math.min(26, w - 60)), out = [`${P.bold(plural(accounts.length, 'account'))} at ${plural(banks.size, 'bank')}`, ''];
    for (const [name, as] of [...banks].sort((x, y) => sum(y[1]) - sum(x[1]))) {
      const v = sum(as);
      out.push(cut(`${P.bold(fit(name, 24))}${P('accent', bar(total ? v / total : 0, bw))} ${rfit(total ? share(v / total) : '—', 7)}${rfit(money(v), 19)}  ${P('dim', clean(as[0].institution_country ?? ''))}`, w));
      for (const a of as) out.push(P('dim', cut(`  ${clean(a.account_name)} · ${clean(a.type).toLowerCase()} · ${clean(a.currency)} · ${plural(count.get(a.account_id) ?? 0, 'position')}`, w)));
    }
    out.push('', ...para('Values are the holdings in each account, in the currency the book reports in. A loan is not taken off here; NET shows what is left.', w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d),
};

const inc: PanelDef = {
  code: 'INC', title: 'Income from what you hold', takes: 'nothing', kind: 'account',
  about: 'dividends and interest over the past year, what is already known for the next, and the next payment',
  async load(env) {
    const b = await wealth(env, 'get_today_brief');
    return { i: b.income ?? {}, household: who(env), source: srcName(b), at: b.generated_at };
  },
  render(d, w, _h, P) {
    const i = d.i, ccy = clean(i.reporting_currency), L = 16, out: string[] = [];
    if (!i.trailing && !i.forward) return [P('dim', 'No income is recorded for this book.')];
    const row = (k: string, v: string) => P('dim', fit(k, L)) + v;
    const by = (b: any) => { const e = Object.keys(b ?? {}); return e.length ? P('dim', `  paid in ${e.join(', ')}`) : ''; };
    if (i.trailing) out.push(row('Past 12 months', `${P.bold(P('accent', money(i.trailing.total_chf, ccy)))}  ${P('dim', `${share(i.trailing.yield_pct)} of the book`)}${by(i.trailing.currency_breakdown)}`));
    if (i.forward) out.push(row('Known ahead', `${money(i.forward.total_chf, ccy)}  ${P('dim', `${share(i.forward.yield_pct, 2)} of the book so far`)}`));
    const np = i.forward?.next_payment;
    if (np) out.push(row('Next payment', `${P.bold(clean(np.ticker))} ${day(np.date)} · ${money(np.amount_chf, ccy)}`));
    out.push('', ...para('Known ahead counts only payments already declared, so it starts small and grows through the year. Fund distributions are not always on the calendar, so the true figures can be higher.', w, P, 'dim'));
    return out.map((l) => cut(l, w));
  },
  footer: (d) => foot(d, d.at),
};

const GROUPS: [string, string[]][] = [['Conflict', ['armed_conflicts', 'hotspots', 'displacement', 'gdelt']], ['At sea', ['waterways', 'vessels']],
  ['Infrastructure', ['military_bases', 'nuclear_sites', 'airport_delays']], ['Hazards', ['disasters']], ['Sanctions, cyber and rules', ['sanctions', 'cyber', 'regulatory']]];

const geo: PanelDef = {
  code: 'GEO', title: 'The world map', takes: 'maybe', kind: 'account',
  about: 'what is happening in the world as layers over the past week: GEO for everywhere, GEO CH for a country, GEO europe for a region',
  async load(env, arg) {
    const where = arg.trim(), args: Record<string, unknown> = { days_back: '7' };
    if (/^[A-Za-z]{2}$/.test(where)) args.country = where.toUpperCase(); else if (where) args.region = where.toLowerCase();
    const r = await wealth(env, 'get_geo_map', args, false);
    return { r, where: args.country ?? args.region ?? 'everywhere', source: srcName(r) };
  },
  render(d, w, _h, P) {
    const layers = d.r.layers ?? {}, out: string[] = [`${P.bold(/^[A-Z]{2}$/.test(String(d.where)) ? String(d.where) : words(d.where))}  ${P('dim', `the past ${d.r.meta?.days_back ?? 7} days`)}`];
    let any = false;
    for (const [group, names] of GROUPS) {
      const have = names.filter((n) => layers[n] !== null && layers[n] !== undefined);
      if (!have.length) continue;
      any = true;
      out.push('', P.bold(P('accent', group)));
      for (const n of have) {
        const v = layers[n];
        if (n === 'sanctions') {
          const ch = v.recent_changes ?? {};
          out.push(`${P('dim', fit('Sanctions', 16))}${P.bold(String(v.total_entities ?? '—'))} listed names${ch.added_30d !== undefined ? P('dim', ` · ${ch.added_30d} added and ${ch.removed_30d} removed in 30 days`) : ''}`);
          for (const c of (v.countries ?? []).slice(0, 5)) out.push(...wrap(`${clean(c.country_code)} ${c.count}: ${(c.programs ?? []).slice(0, 8).join(', ')}${(c.programs ?? []).length > 8 ? ` and ${(c.programs.length - 8)} more programmes` : ''}`, w - 16).map((l) => ' '.repeat(16) + P('dim', l)));
        } else if (n === 'cyber') {
          const heat: any[] = v.ransomware_heatmap ?? [];
          out.push(`${P('dim', fit('Cyber', 16))}${heat.length ? heat.slice(0, 5).map((x) => `${clean(x.country_code)} ${P.bold(String(x.victim_count))} ransomware victims${x.top_group ? P('dim', `, most by ${clean(x.top_group)}`) : ''}`).join(' · ') : P('dim', 'no ransomware victims listed')}`);
          if ((v.attack_flows ?? []).length) out.push(' '.repeat(16) + P('dim', `${v.attack_flows.length} attack flows seen`));
        } else {
          const list = Array.isArray(v) ? v : Array.isArray(v?.items) ? v.items : Array.isArray(v?.events) ? v.events : undefined;
          out.push(`${P('dim', fit(words(n), 16))}${list ? P.bold(String(list.length)) : ''}`);
          out.push(...plainLines(list ? list.slice(0, 4) : v, w - 2, P, 1, 8));
        }
      }
    }
    if (!any) out.push('', P('dim', 'Nothing on the map for this place in the past week.'));
    out.push('', ...para(`${clean(d.r.meta?.note ?? '')} This describes what was recorded. It does not say what happens next.`.trim(), w, P, 'dim'));
    return out.map((l) => cut(l, w));
  },
  footer: (d) => `${clean(d.source)}${d.r?.meta?.as_of ? ` · ${ymd(d.r.meta.as_of)}` : ''}`,
};

const NOTHING = 'Nothing to show: Antevo has no entries here at the moment.';
/** A collectibles line never carries a call: a field that reads like one is left out. */
const calm = (x: any) => Object.fromEntries(Object.entries(x ?? {}).filter(([, v]) => !/\b(buy|sell|long|short|overweight|underweight)\b/i.test(String(v).replace(/[_-]/g, ' '))));

const coll: PanelDef = {
  code: 'COLL', title: 'Collectibles and wealth', takes: 'nothing', kind: 'account',
  about: 'how fine art, collectible cars, watches and handbags have moved with wealth',
  async load(env) { const r = await wealth(env, 'get_correlations', { limit: '30' }, false); return { r, source: srcName(r) }; },
  render(d, w, _h, P) {
    const items: any[] = d.r.items ?? [];
    if (!items.length) return para(NOTHING, w, P, 'dim');
    return [...plainLines(items.map(calm), w, P), '', ...para('How things have moved together in the past. It does not say how they will move.', w, P, 'dim')];
  },
  footer: (d) => clean(d.source),
};

const auct: PanelDef = {
  code: 'AUCT', title: 'The collectibles market', takes: 'nothing', kind: 'account',
  about: 'recent auction results and signals in art, cars, watches and other collectibles',
  async load(env) {
    const [a, s] = await Promise.all([wealth(env, 'get_recent_results', { days_back: '30', limit: '25' }, false), wealth(env, 'get_signals_recent', { days_back: '14', limit: '30' }, false)]);
    return { a, s, source: srcName(a) };
  },
  render(d, w, h, P) {
    const res: any[] = d.a.items ?? [], sig: any[] = d.s.items ?? [], out: string[] = [];
    if (!res.length && !sig.length) return para(NOTHING, w, P, 'dim');
    if (res.length) {
      out.push(P('dim', `RESULTS · the past 30 days · ${res.length}`));
      for (const r of res.slice(0, Math.max(4, Math.floor(h / 2)))) out.push(cut(`${P('dim', fit(ymd(r.observation_date), 12))}${fit(clean(r.name), Math.max(12, w - 52))} ${P('dim', fit(words(r.category ?? ''), 14))}${rfit(typeof r.price_native === 'number' ? money(r.price_native, clean(r.currency ?? '')) : typeof r.price_usd === 'number' ? money(r.price_usd, 'USD') : '—', 22)}`, w));
    }
    if (sig.length) {
      out.push('', P('dim', `SIGNALS · the past 14 days · ${sig.length}`));
      for (const s of sig.map(calm).slice(0, 8)) out.push(cut(`${P('dim', fit(ymd(s.date), 12))}${fit(clean(s.name ?? ''), Math.max(12, w - 52))} ${P('dim', fit(words(s.signal_kind ?? ''), 24))}${rfit(typeof s.value === 'number' ? `${s.value.toFixed(1)}${s.unit ? ` ${clean(s.unit)}` : ''}` : '', 14)}`, w));
    }
    out.push('', ...para('A price is quoted only where the result carries it. A signal describes what was seen; it is not a call.', w, P, 'dim'));
    return out;
  },
  footer: (d) => clean(d.source),
};

const idx: PanelDef = {
  code: 'IDX', title: 'A collectibles index', takes: 'text', kind: 'account',
  about: 'the index for a brand or kind, as its move in percent: IDX rolex, IDX wine',
  async load(env, arg) {
    if (!arg.trim()) throw new Hint(['IDX needs a brand or a kind: IDX rolex, IDX wine, IDX whisky.']);
    const r = await wealth(env, 'lookup_index_by_brand', { brand: arg.trim(), limit: '10' }, false);
    return { r, brand: arg.trim(), source: srcName(r) };
  },
  render(d, w, _h, P) {
    const items: any[] = d.r.items ?? [];
    if (!items.length) return para(`No index is on file for "${clean(d.brand)}" at the moment.`, w, P, 'dim');
    const out = [P('dim', `${fit('Index', Math.max(14, w - 44))}${fit('Kind', 16)}${rfit('30 days', 10)}  ${fit('as of', 12)}`)];
    for (const i of items) {
      const hist: any[] = i.history ?? [], a = hist.at(0)?.price_usd, b = hist.at(-1)?.price_usd;      // newest first
      const move = typeof i.pct_change_30d === 'number' ? i.pct_change_30d : typeof a === 'number' && typeof b === 'number' && b ? (a / b - 1) * 100 : undefined;
      out.push(cut(`${P.bold(fit(clean(i.name), Math.max(13, w - 45)))} ${P('dim', fit(words(i.category ?? i.asset_class ?? ''), 16))}${P.sign(move, rfit(move === undefined ? '—' : pct(move), 10))}  ${P('dim', ymd(i.latest?.observation_date ?? i.observation_date ?? ''))}`, w));
    }
    out.push('', ...para('Moves in percent only: the index level is not shown.', w, P, 'dim'));
    return out;
  },
  footer: (d) => clean(d.source),
};

const mins = (s: unknown) => (typeof s === 'number' ? (s >= 90 ? `${Math.round(s / 60)} min` : `${s} s`) : '');

const fresh: PanelDef = {
  code: 'NEW', title: 'New from Antevo', takes: 'nothing', kind: 'account',
  about: "Antevo's latest research notes, videos and podcasts, newest first",
  async load(env) { const r = await wealth(env, 'list_published_content', {}, false); return { r, source: srcName(r) }; },
  render(d, w, h, P) {
    const read: any[] = d.r.read ?? [], watch: any[] = d.r.content?.watch ?? [], listen: any[] = d.r.content?.listen ?? [], out: string[] = [];
    if (!read.length && !watch.length && !listen.length) return [P('dim', 'Nothing new at the moment.')];
    const n = Math.max(3, Math.floor((h - 6) / 4));
    if (read.length) {
      out.push(P('dim', 'READ'));
      for (const r of read.slice(0, n)) out.push(cut(`${P('dim', fit(ymd(r.published_at), 12))}${P.bold(clean(r.title))}`, w), ...wrap(clean(r.dek ?? ''), w - 12).slice(0, 2).map((l) => ' '.repeat(12) + P('dim', l)));
    }
    for (const [title, list] of [['WATCH', watch], ['LISTEN', listen]] as [string, any[]][]) {
      if (!list.length) continue;
      out.push('', P('dim', title));
      for (const v of list.slice(0, n)) out.push(cut(`${P('dim', fit(ymd(v.published_at), 12))}${P('dim', fit(mins(v.duration_sec), 8))}${clean(v.title)}`, w));
    }
    return out;
  },
  footer: (d) => `${clean(d.source)}${d.r?.as_of ? ` · ${ymd(d.r.as_of)}` : ''}`,
};

// ---- published, no account -------------------------------------------------------------------

const SECTORS: Record<string, string> = { markets: 'markets-commodities', commodities: 'markets-commodities', ai: 'themes-ai-technology', technology: 'themes-ai-technology', tech: 'themes-ai-technology',
  transition: 'themes-energy-transition', energy: 'real-assets-energy', oil: 'real-assets-energy', geopolitics: 'geopolitics-core', geo: 'geopolitics-core' };

const sect: PanelDef = {
  code: 'SECT', title: 'Sector notes', takes: 'maybe', kind: 'open',
  about: 'the latest sector note from The 07:00 Brief: SECT energy, or markets, ai, transition, geopolitics; SECT alone lists all five',
  async load(env, arg) {
    const key = arg.trim().toLowerCase(), one = SECTORS[key];
    if (key && !one) throw new Hint([`SECT knows five areas: markets, ai, transition, energy, geopolitics. "${clean(arg)}" is not one of them.`]);
    return ask(env, '0700', 'get_sector_notes', one ? { sectors: [one] } : {});
  },
  render(d, w, h, P) {
    const notes: any[] = d.notes ?? [], out: string[] = [];
    if (!notes.length) return [P('dim', 'No sector note is published yet today.')];
    const each = notes.length === 1 ? Infinity : Math.max(3, Math.floor((h - notes.length * 2) / notes.length));
    for (const n of notes) {
      out.push(`${P.bold(P('accent', clean(n.title)))}  ${P('dim', ymd(n.as_of))}`);
      const body = clean(n.text).split(/\n\s*\n/).flatMap((p) => [...para(p, w, P), '']);
      out.push(...body.slice(0, each), ...(body.length > each ? [P('dim', `SECT ${Object.entries(SECTORS).find(([, v]) => v === n.sector)?.[0] ?? ''} shows the whole note`), ''] : []));
    }
    return out;
  },
  footer: (d) => antevoFooter(clean(d.publication ?? 'The 07:00 Brief by Antevo'), d.notes?.[0]?.as_of),
};

const TIER: Record<string, Tone> = { identical: 'down', close: 'warn', similar: 'fg' };

const mark: PanelDef = {
  code: 'MARK', title: 'A name on the trademark registers', takes: 'text', kind: 'open',
  about: 'what the trademark registers hold near a name: MARK glacier. What is on file, never clearance',
  async load(env, arg) {
    if (!arg.trim()) throw new Hint(['MARK needs a name: MARK glacier.']);
    return ask(env, 'trademark', 'screen_mark', { mark: arg.trim() });
  },
  render(d, w, h, P) {
    const rows: any[] = d.conflicts ?? [], out: string[] = [];
    if (!rows.length) out.push(...para(`No mark was found near "${clean(d.mark)}" in the registers read. That is what is on file today, not that the name is free to use.`, w, P));
    else {
      const tiers = new Map<string, number>();
      for (const r of rows) tiers.set(clean(r.tier), (tiers.get(clean(r.tier)) ?? 0) + 1);
      out.push(`${P.bold(`${d.count ?? rows.length} marks`)} on file near ${P.bold(`"${clean(d.mark)}"`)}${P('dim', ` · registers: ${(d.registers ?? []).join(' ')}`)}`);
      out.push(P('dim', `closest ${rows.length}: ${[...tiers].map(([t, n]) => `${n} ${t}`).join(' · ')}`), '');
      const wide = w >= 100, nw = Math.max(12, w - (wide ? 66 : 28));
      out.push(P('dim', cut(`${fit('', 10)}${fit('Mark', 14)}${fit(wide ? 'Where' : 'At', wide ? 6 : 4)}${wide ? `${fit('Classes', 12)}${fit('Filed', 12)}${fit('Status', 12)}` : ''}Holder`, w)));
      for (const r of rows.slice(0, Math.max(4, h - 9))) {
        out.push(cut(`${P(TIER[clean(r.tier)] ?? 'fg', fit(clean(r.tier), 10))}${P.bold(fit(clean(r.mark_text), 13))} ${fit(clean(r.jurisdiction), wide ? 6 : 4)}${wide ? `${P('dim', fit((r.nice_classes ?? []).join(',') || '—', 11))} ${P('dim', fit(ymd(r.filing_date) || '—', 12))}${P('dim', fit(words(r.status ?? '—'), 11))} ` : ''}${fit(clean(r.applicant), nw)}`, w));
      }
      if (rows.length > Math.max(4, h - 9)) out.push(P('dim', `and ${rows.length - Math.max(4, h - 9)} more of the closest; ↓ scrolls`));
    }
    out.push('', ...para('A screen of what is on file, not clearance. A filing from the last few days can be missing, and a register that did not answer is not a register with nothing on it. Your counsel confirms before you rely on a name.', w, P, 'dim'));
    return out;
  },
  footer: (d) => `${srcName(d)} · public registers · not legal advice`,
};

const READ: Record<string, Tone> = { operator: 'up', neutral: 'dim' };

const hold: PanelDef = {
  code: 'HOLD', title: 'Who holds a mark', takes: 'text', kind: 'open',
  about: 'how a holder files, from their whole register book, with the evidence: HOLD Rolex SA',
  async load(env, arg) {
    if (!arg.trim()) throw new Hint(['HOLD needs a holder, with its legal form: HOLD Rolex SA.']);
    return ask(env, 'trademark', 'holder_read', { name: arg.trim() });
  },
  render(d, w, _h, P) {
    if (d.profiled === false || d.found === false) return para(d.note ?? `No holder named "${clean(d.name)}" was found on the registers read.`, w, P, 'dim');
    const out: string[] = [`${P.bold(P('accent', clean(d.holder ?? d.name)))}  ${P('dim', `matched on ${clean(d.matched_on ?? 'name')}`)}`];
    out.push(...para(`${clean(d.label ?? '')}. ${clean(d.blurb ?? '')}`, w, P), P('dim', `Antevo's confidence in this read: ${clean(d.confidence ?? '—')}`), '');
    const b = d.breakdown ?? {}, tot = Math.max(1, d.marks_held ?? 0), bw = Math.max(6, Math.min(30, w - 34));
    out.push(`${P.bold(String(d.marks_held ?? '—'))} filings · ${d.distinct_marks ?? '—'} distinct marks · ${(d.offices ?? []).length} offices · ${(d.classes ?? []).length} classes${P('dim', ` · ${ymd(d.first_filing)} to ${ymd(d.last_filing)}`)}`);
    for (const [k, tone] of [['registered', 'up'], ['pending', 'accent'], ['opposed', 'warn'], ['dead', 'down'], ['unreadable_status', 'dim']] as [string, Tone][]) {
      if (b[k] !== undefined) out.push(`${fit(words(k), 18)}${P(tone, bar((b[k] ?? 0) / tot, bw))} ${rfit(String(b[k]), 5)}`);
    }
    out.push('', P('dim', 'THE EVIDENCE'));
    for (const s of d.signals ?? []) out.push(cut(`${P(READ[clean(s.reading)] ?? 'warn', '●')} ${P.bold(clean(s.label))}`, w), ...wrap(clean(s.evidence), w - 2).map((l) => `  ${P('dim', l)}`));
    for (const l of d.leverage ?? []) out.push(...wrap(typeof l === 'string' ? clean(l) : clean(l.label ?? l.evidence ?? ''), w - 2).map((x, i) => `${i ? ' ' : P('accent', '›')} ${x}`));
    if (d.attribution) out.push('', ...para(typeof d.attribution === 'string' ? d.attribution : d.attribution.text ?? '', w, P, 'dim'));
    out.push('', ...para('Evidence from the public registers, not a verdict on the holder. What to do about it is for your counsel.', w, P, 'dim'));
    return out.map((l) => cut(l, w));
  },
  footer: (d) => `${srcName(d)} · public registers · not legal advice`,
};

const opp: PanelDef = {
  code: 'OPP', title: 'Time to oppose', takes: 'text', kind: 'open',
  about: 'how long there is to oppose a trademark filing at an office, and from when: OPP CH, OPP japan, OPP EU',
  async load(env, arg) {
    if (!arg.trim()) throw new Hint(['OPP needs an office: OPP CH, OPP japan, OPP EU.']);
    return ask(env, 'trademark', 'opposition_window', { office: arg.trim() });
  },
  render(d, w, _h, P) {
    if (d.window_months === undefined && d.window_days === undefined) return [...plainLines(d, w, P), '', ...para('Your counsel confirms a deadline before you act on it.', w, P, 'dim')];
    const L = 12, row = (k: string, v: string) => wrap(v, w - L).map((l, i) => P('dim', fit(i ? '' : k, L)) + l);
    const len = d.window_months ? plural(d.window_months, 'month') : plural(d.window_days, 'day');
    return [`${P.bold(P('accent', clean(d.name)))}  ${P('dim', clean(d.office))}`, '',
      ...row('Window', `${len}${d.extends_to_months ? `, can be extended to ${plural(d.extends_to_months, 'month')}` : ''}`).map((l) => P.bold(l)),
      ...row('Runs from', clean(d.runs_from)), ...row('Stage', clean(d.stage)), ...row('Provision', `${clean(d.citation)} (${clean(d.confidence)})`), '',
      ...para(`${clean(d.caveat ?? '')} Most offices run the window before registration; a few, Switzerland among them, run it after. One office's rule does not carry to another.`, w, P, 'dim')];
  },
  footer: (d) => `${srcName(d)} · not legal advice`,
};

const need = (env: Env) => { if (!env.open) throw new Hint(['The free company lookup is not reachable from here.']); return env.open; };

const co: PanelDef = {
  code: 'CO', title: 'A company on the register', takes: 'text', kind: 'open',
  about: 'a Swiss company by name or UID: legal form, seat and its latest gazette notices. Free: CO Nestlé, CO CHE-105.909.036',
  async load(env, arg) {
    const q = arg.trim();
    if (!q) throw new Hint(['CO needs a company name or a Swiss UID: CO Nestlé, CO CHE-105.909.036.']);
    const open = need(env), isUid = /^CHE[-. ]?\d{3}\.?\d{3}\.?\d{3}$/i.test(q);
    const found = isUid ? undefined : await open('find', { q });
    const uid = isUid ? q.toUpperCase() : found?.results?.length === 1 || clean(found?.results?.[0]?.name).toLowerCase() === q.toLowerCase() ? found.results[0].uid : found?.results?.[0]?.uid;
    return { q, found, c: uid ? await open('company', { uid }) : undefined };
  },
  render(d, w, h, P) {
    const c = d.c, others: any[] = (d.found?.results ?? []).filter((r: any) => r.uid !== c?.uid), out: string[] = [];
    if (!c) return para(`No Swiss company was found for "${clean(d.q)}". Names find Swiss companies only.`, w, P, 'dim');
    out.push(`${P.bold(P('accent', clean(c.name)))}  ${P('dim', clean(c.uid))}`);
    out.push(P('dim', cut(`${clean(c.legal_form?.label ?? '')} · seat: ${(c.seats ?? []).join(', ') || '—'}${(c.names ?? []).length > 1 ? ` · also ${c.names.filter((n: string) => n !== c.name).join(', ')}` : ''}`, w)), '');
    const ns: any[] = c.notices ?? [];
    out.push(P('dim', `GAZETTE NOTICES · the latest ${ns.length} of ${c.notices_found ?? ns.length}`));
    for (const n of ns.slice(0, Math.max(3, h - 10 - Math.min(4, others.length)))) out.push(cut(`${P('dim', fit(ymd(n.date), 12))}${fit(clean(n.what), Math.max(16, w - 32))}${P('dim', rfit(clean(n.number), 18))}`, w));
    if (others.length) {
      out.push('', P('dim', `ALSO NAMED LIKE "${clean(d.q).toUpperCase()}"${d.found?.complete === false ? ' · not the whole list' : ''}`));
      for (const r of others.slice(0, 4)) out.push(cut(`${fit(clean(r.name), Math.max(16, w - 34))}${P('dim', fit(clean(r.seat), 14))}${P('accent', clean(r.uid))}`, w));
    }
    out.push('', ...para('From the commercial register and the Swiss Official Gazette of Commerce. These lines are not official publications: the authoritative text is on shab.ch. No person is named and no file is opened; FILE opens the full file.', w, P, 'dim'));
    return out;
  },
  footer: () => 'Antevo Companies, free lookup · Zefix and SHAB · public record',
};

const cant: PanelDef = {
  code: 'CANT', title: "A canton's week on the register", takes: 'text', kind: 'open',
  about: "last week's commercial-register activity in a canton, as counts: CANT ZG",
  async load(env, arg) {
    const c = arg.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(c)) throw new Hint(['CANT needs a canton by its two letters: CANT ZG, CANT ZH, CANT GE.']);
    return need(env)('canton-week', { canton: c });
  },
  render(d, w, _h, P) {
    const rows: [string, number, Tone][] = [['New companies', d.new_entries, 'up'], ['Changes', d.changes, 'accent'], ['Deletions', d.deletions, 'warn'], ['Bankruptcies', d.company_bankruptcies, 'down']];
    const top = Math.max(1, ...rows.map((r) => r[1] ?? 0)), bw = Math.max(8, Math.min(40, w - 28));
    return [`${P.bold(P('accent', clean(d.canton)))}  ${P('dim', `the week of ${ymd(d.week?.start)} to ${ymd(d.week?.end)}`)}`, '',
      ...rows.map(([k, v, tone]) => `${fit(k, 16)}${P(tone, bar((v ?? 0) / top, bw))} ${P.bold(rfit(String(v ?? '—'), 6))}`), '',
      ...para('Counts only: no company or person is named.', w, P, 'dim')];
  },
  footer: (d) => `${srcName(d)}${d.generated_at ? ` · ${ymd(d.generated_at)}` : ''}`,
};

// ---- other Antevo products, signed in --------------------------------------------------------

const find: PanelDef = {
  code: 'FIND', title: 'Find a company', takes: 'text', kind: 'account',
  about: 'the candidates for a name, Swiss UID, LEI or ISIN. Free: it never opens a file',
  async load(env, arg) {
    if (!arg.trim()) throw new Hint(['FIND needs a name, a Swiss UID, an LEI or an ISIN: FIND Nestlé.']);
    return { q: arg.trim(), r: await ask(env, 'companies', 'find_company', { query: arg.trim() }) };
  },
  render(d, w, h, P) {
    const cs: any[] = d.r.candidates ?? [], out: string[] = [];
    if (!cs.length) return para(d.r.human_message ?? d.r.message ?? `Nothing was found for "${clean(d.q)}". Names find Swiss companies only in this version.`, w, P, 'dim');
    out.push(`${P.bold(plural(cs.length, 'candidate'))} for "${clean(d.q)}"${d.r.complete === false ? P('dim', ' · not the whole list') : ''}`, '');
    for (const c of cs.slice(0, Math.max(3, h - 8))) {
      out.push(cut(`${P(c.match === 'identical' ? 'accent' : 'dim', fit(clean(c.match), 10))}${P.bold(fit(clean(c.name), Math.max(16, w - 62)))} ${P('dim', fit(clean(c.seat ?? ''), 12))}${P('dim', fit(clean(c.uid ?? c.country ?? ''), 17))}${clean(c.entity_id)}`, w));
    }
    out.push('', ...para(`Finding costs nothing. FILE with the last column opens a company's full file, which is charged. ${clean(d.r.not_included ?? '')}`, w, P, 'dim'));
    return out;
  },
  footer: (d) => cut(clean(typeof d.r?.source === 'string' ? d.r.source : 'Antevo Companies'), 90),
};

const file: PanelDef = {
  code: 'FILE', title: "A company's full file", takes: 'text', kind: 'account',
  about: 'the register identity, dated changes and sanctions-list checks. Charged: FILE shows the cost first, FILE <id> OPEN opens it',
  async load(env, arg) {
    const parts = arg.trim().split(/\s+/).filter(Boolean), go = parts.at(-1)?.toUpperCase() === 'OPEN', id = (go ? parts.slice(0, -1) : parts).join(' ');
    if (!id) throw new Hint(['FILE needs the company: FILE ch_uid:CHE105909036. FIND gives the id.']);
    if (!go) throw new Hint([`Opening the full file of ${clean(id)} is charged: 50 credits the first time a company's file is opened in 30 days.`, 'A thin file (an id starting lei:) is free.', '',
      `To open it, type:   FILE ${clean(id)} OPEN`, 'CO shows the free register lookup instead.']);
    return { id, r: await ask(env, 'companies', 'company_file', { entity_id: id }) };
  },
  render(d, w, _h, P) {
    const r = d.r, out: string[] = [];
    if (typeof r.charged === 'number') out.push(P(r.charged ? 'warn' : 'dim', r.charged ? `${r.charged} credits were charged for this opening.` : 'Nothing was charged for this opening.'), '');
    for (const k of ['human_message', 'summary', 'text']) if (typeof r[k] === 'string') out.push(...clean(r[k]).split(/\n/).flatMap((p) => para(p, w, P)), '');
    out.push(...plainLines(Object.fromEntries(Object.entries(r).filter(([k]) => !['human_message', 'summary', 'text', 'not_included', 'attribution'].includes(k))), w, P));
    for (const k of ['attribution', 'not_included']) if (r[k]) out.push('', ...para(typeof r[k] === 'string' ? r[k] : r[k].text ?? '', w, P, 'dim'));
    out.push('', ...para('What the public record says, each line with its source and date. It says what was checked and when; it does not call a company safe or risky.', w, P, 'dim'));
    return out;
  },
  footer: () => 'Antevo Companies · public record · not a KYC, AML or sanctions-compliance screen',
};

const when = (o: any) => ymd(o?.created_at ?? o?.fired_at ?? o?.at ?? o?.date ?? o?.checked_at ?? o?.last_checked_at ?? o?.updated_at ?? '');

const pay: PanelDef = {
  code: 'PAY', title: 'Payment checks', takes: 'nothing', kind: 'account',
  about: 'what changed on your payees and watched names, and when each payee was last checked',
  async load(env) {
    const [a, p] = await Promise.all([ask(env, 'guard', 'my_alerts', {}), ask(env, 'guard', 'my_payees', {})]);
    return { alerts: a.alerts ?? [], payees: p.payees ?? [] };
  },
  render(d, w, h, P) {
    const al: any[] = d.alerts, ps: any[] = d.payees, out: string[] = [];
    if (!al.length && !ps.length) return para('No payees are in your book yet. They are added on Antevo Guard; what changes on them then shows here.', w, P, 'dim');
    out.push(`${P.bold(plural(ps.length, 'payee'))} · ${P(al.length ? 'warn' : 'dim', `${plural(al.length, 'open alert')}`)}`, '');
    if (al.length) {
      out.push(P('dim', 'WHAT CHANGED'));
      for (const a of al.slice(0, Math.max(3, Math.floor(h / 2)))) out.push(...wrap(`${when(a)}  ${clean(a.statement ?? a.summary ?? words(a.code ?? ''))}`, w - 2).map((l, i) => `${i ? ' ' : P('warn', '▲')} ${l}`));
      out.push('');
    }
    if (ps.length) {
      out.push(P('dim', cut(`${fit('Payee', Math.max(16, w - 50))}${fit('Country', 9)}${fit('Number', 18)}${fit('Checked', 12)}${rfit('Alerts', 7)}`, w)));
      for (const p of ps.slice(0, Math.max(3, h - out.length - 3))) out.push(cut(`${P.bold(fit(clean(p.display_name ?? p.registered_name ?? ''), Math.max(15, w - 51)))} ${fit(clean(p.country ?? ''), 9)}${P('dim', fit(clean(p.reg_number ?? ''), 18))}${P('dim', fit(when({ checked_at: p.checked_at ?? p.last_checked_at ?? p.last_check_at ?? p.updated_at }), 12))}${P(p.open_alerts ? 'warn' : 'dim', rfit(String(p.open_alerts ?? 0), 7))}`, w));
    }
    out.push('', ...para('This says what changed on the record and when. It does not say a payee is a fraud, or that one is safe to pay.', w, P, 'dim'));
    return out;
  },
  footer: () => 'Antevo Guard · your payees',
};

const tm: PanelDef = {
  code: 'TM', title: 'Your trademarks', takes: 'nothing', kind: 'account',
  about: 'the marks you watch, the new conflicts and what is closing. Needs the Antevo Trademark sign-in',
  async load(env) {
    const [watches, conflicts, deadlines] = await Promise.all([ask(env, 'trademark', 'my_watches'), ask(env, 'trademark', 'my_conflicts'), ask(env, 'trademark', 'my_deadlines')]);
    return { watches, conflicts, deadlines };
  },
  render(d, w, _h, P) {
    const out: string[] = [];
    for (const [title, v] of [['WATCHED', d.watches], ['NEAR THEM', d.conflicts], ['CLOSING', d.deadlines]] as [string, any][]) out.push(P('dim', title), ...(plainLines(v, w, P).length ? plainLines(v, w, P) : [P('dim', 'Nothing here.')]), '');
    out.push(...para('A deadline is never certain: your counsel confirms it. Whether to oppose, sue or settle is for your counsel.', w, P, 'dim'));
    return out;
  },
  footer: () => 'Antevo Trademark · public registers · not legal advice',
};

const klass: PanelDef = {
  code: 'CLASS', title: 'How busy a class is', takes: 'text', kind: 'account',
  about: 'filings in a Nice class by month and the busiest filers: CLASS 9, CLASS 36 CH. Needs the Antevo Trademark sign-in',
  async load(env, arg) {
    const [n, office] = arg.trim().split(/\s+/);
    if (!/^\d{1,2}$/.test(n ?? '') || +n < 1 || +n > 45) throw new Hint(['CLASS needs a Nice class from 1 to 45, and may take an office: CLASS 9, CLASS 36 CH.']);
    return ask(env, 'trademark', 'filing_landscape', { nice_class: +n, ...(office ? { jurisdiction: office.toUpperCase() } : {}) });
  },
  render(d, w, _h, P) {
    const dnq = d.do_not_quote, out = plainLines(Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'do_not_quote')), w, P);
    if (dnq && (Array.isArray(dnq) ? dnq.length : true)) out.push('', ...para(`Do not rely on the counts for: ${Array.isArray(dnq) ? dnq.map((x: any) => (typeof x === 'string' ? x : clean(x.office ?? x.jurisdiction ?? ''))).join(', ') : clean(dnq)}. There a low count means filings not yet read in, not a quiet market.`, w, P, 'warn'));
    out.push('', ...para("Every count is of Antevo's copy of each register, not of the office itself.", w, P, 'dim'));
    return out;
  },
  footer: () => "Antevo Trademark · counts of Antevo's copy of each register",
};

const book: PanelDef = {
  code: 'BOOK', title: "A holder's whole book", takes: 'text', kind: 'account',
  about: 'every mark a holder has on file across the offices: BOOK Rolex SA. Needs the Antevo Trademark sign-in',
  async load(env, arg) {
    if (!arg.trim()) throw new Hint(['BOOK needs a holder: BOOK Rolex SA. HOLD reads how a holder files, with no account.']);
    return ask(env, 'trademark', 'company_file', { name: arg.trim() });
  },
  render(d, w, _h, P) {
    const att = d.company?.attribution ?? d.attribution;
    return [...plainLines(d, w, P), ...(att ? ['', ...para(typeof att === 'string' ? att : att.text ?? '', w, P, 'dim')] : []), '', ...para('What is on file across the offices read. Not a verdict on the holder.', w, P, 'dim')];
  },
  footer: () => 'Antevo Trademark · public registers · not legal advice',
};

const filer: PanelDef = {
  code: 'FILER', title: 'Filers you follow', takes: 'nothing', kind: 'account',
  about: 'what the filers you follow have filed lately. Needs the Antevo Trademark sign-in',
  load: (env) => ask(env, 'trademark', 'filer_activity'),
  render: (d, w, _h, P) => { const l = plainLines(d, w, P); return l.length ? l : [P('dim', 'Nothing filed lately by the filers you follow.')]; },
  footer: () => 'Antevo Trademark · public registers',
};

// ---- your own --------------------------------------------------------------------------------

const note: PanelDef = {
  code: 'NOTE', title: 'A note', takes: 'text', kind: 'desk',
  about: 'your own note, shown as you wrote it: NOTE call the bank about the loan',
  async load(_env, arg) {
    if (!arg.trim()) throw new Hint(['NOTE needs your words: NOTE call the bank about the loan. It stays on this machine.']);
    return { text: arg.slice(0, 400) };
  },
  render: (d, w, _h, P) => wrap(clean(d.text), w).map((l) => P('fg', l)),
  footer: () => 'Yours · on this machine only',
};

export const MORE_ACCOUNT: PanelDef[] = [due, bank, inc, geo, coll, auct, idx, fresh, find, file, pay, tm, klass, book, filer];
export const MORE_OPEN: PanelDef[] = [sect, mark, hold, opp, co, cant];
export const MORE_DESK: PanelDef[] = [note];
