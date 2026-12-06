/**
 * Today, in your own money (signed in): what Antevo Wealth works out for the
 * account each day. What the risks on today's list would cost, the loan
 * against its limit, the bad year, the watchlist, and what needs attention.
 *
 * Every figure here is Antevo's, shown as returned with its currency. The
 * costs are what-ifs, not forecasts, and each panel says so. The watchlist is
 * Antevo's market data, so it is shown as moves in percent, never as a price.
 */
import { bar, clean, cut, fit, pct, rfit, scale, spark, wrap, type Paint, type Tone } from './draw.js';
import type { Env } from './env.js';
import { day, md, para, type PanelDef } from './kit.js';
import { foot, money, wealth, who } from './book.js';

const share = (x: unknown, digits = 1) => (typeof x === 'number' && Number.isFinite(x) ? `${x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(digits)}%` : '—');
const NOT_FORECAST = 'A what-if, not a forecast: the risk may play out differently, or not at all.';

async function brief(env: Env): Promise<any> {
  const b = await wealth(env, 'get_today_brief');
  return { b, household: who(env) || clean(b?.household_name ?? ''), source: b?.source?.name };
}

/** One line on what a what-if does to a loan, or nothing when it stays inside the limit. */
export function loanLine(l: any): string | undefined {
  if (!l || l.status_after === 'within_limit' || l.loan_to_value_after === undefined) return undefined;
  return `Loan at ${clean(l.lender)}: ${share(l.loan_to_value_now)} → ${share(l.loan_to_value_after)} of the pledged holdings. ${clean(l.reads)}`;
}

/** Today's risks with a what-if, costliest first, then those with none. */
export function costed(scenarios: any[]): any[] {
  const cost = (r: any) => (r.scenario && typeof r.household_impact_abs === 'number' ? r.household_impact_abs : Infinity);
  return [...(scenarios ?? [])].sort((a, b) => cost(a) - cost(b));
}

export function costLines(scenarios: any[], ccy: string, w: number, P: Paint): string[] {
  const rows = costed(scenarios), out: string[] = [];
  const worst = Math.max(1, ...rows.map((r) => Math.abs(r.household_impact_abs ?? 0)));
  const bw = Math.max(6, Math.min(28, w - 46));
  for (const r of rows) {
    out.push(...wrap(md(r.title), w).map((l) => P.bold(l)));
    const meta = `${clean(r.trend)} · ${clean(r.impact)} impact · ${clean(r.probability)} likelihood`;
    if (!r.scenario) {
      out.push(P('dim', cut(meta, w)), ...para('No what-if in Antevo\'s library stands for this risk, so there is no figure for it. That is not the same as no effect.', w, P, 'dim'), '');
      continue;
    }
    out.push(P('dim', cut(`${meta} · what-if: ${clean(r.scenario.name)}`, w)));
    const abs = r.household_impact_abs, none = !abs;
    out.push(none ? P('dim', `${fit('', bw)} ${money(0, ccy)}  nothing in this book is moved by it`)
      : `${P('down', bar(Math.abs(abs) / worst, bw))} ${P.bold(P('down', money(abs, ccy)))}  ${P('down', share(r.household_impact_pct))} ${P('dim', 'of the book')}`);
    for (const l of r.loans ?? []) { const s = loanLine(l); if (s) out.push(...wrap(s, w).map((x) => P('warn', x))); }
    out.push('');
  }
  return out;
}

const todayPanel: PanelDef = {
  code: 'TODAY', title: 'Today for you', takes: 'nothing', kind: 'account',
  about: 'what needs attention in your book today, the next payment, and what is coming',
  load: brief,
  render(d, w, h, P) {
    const b = d.b, ccy = clean(b.currency), L = 14, out: string[] = [];
    const row = (k: string, v: string) => P('dim', fit(k, L)) + v;
    out.push(row('Securities', `${P.bold(P('accent', money(b.headline?.total_aum, ccy)))}  ${P('dim', `${b.headline?.positions_count ?? '—'} positions in ${b.headline?.portfolios_count ?? '—'} portfolios`)}`));
    const br = b.breaches?.open_count, al = b.alerts?.unread_count;
    out.push(row('Needs you', `${P(br ? 'warn' : 'dim', `${br ?? 0} open breach${br === 1 ? '' : 'es'}`)} · ${P(al ? 'warn' : 'dim', `${al ?? 0} unread alert${al === 1 ? '' : 's'}`)}`));
    const inc = b.income;
    if (inc?.trailing) out.push(row('Income', `${money(inc.trailing.total_chf, clean(inc.reporting_currency))} ${P('dim', `over the last year · ${share(inc.trailing.yield_pct)} of the book`)}`));
    const np = inc?.forward?.next_payment;
    if (np) out.push(row('Next payment', `${P.bold(clean(np.ticker))} ${day(np.date)} · ${money(np.amount_chf, clean(inc.reporting_currency))}`));
    const up: any[] = b.calendar?.upcoming ?? [];
    if (up.length) {
      out.push('', P('dim', `Coming up (${b.calendar.total} in the next 14 days)`));
      const room = Math.max(3, h - out.length - 1);
      // What is yours and what moves markets first, then the rest, each in date order.
      const first = up.filter((x) => x.impact === 'High' || x.type !== 'macro'), rest = up.filter((x) => !first.includes(x));
      for (const e of [...first.slice(0, room), ...rest.slice(0, Math.max(0, room - first.length))].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
        const what = e.type === 'macro' ? `${clean(e.country)} ${clean(e.event_name)}` : `${clean(e.instrument?.ticker ?? '')} ${clean(e.headline ?? e.detail ?? '')}`;
        out.push(cut(`${P('dim', fit(day(e.date), 11))}${e.type === 'macro' ? '' : P('accent', 'yours ')}${what}${e.impact === 'High' ? P('warn', '  high impact') : ''}`, w));
      }
    }
    return out;
  },
  footer: (d) => foot(d, d.b?.generated_at),
};

const bad: PanelDef = {
  code: 'BAD', title: 'A bad year', takes: 'nothing', kind: 'account',
  about: 'how each portfolio has swung, and what the worst what-if in the library would cost it',
  async load(env) {
    const r = await wealth(env, 'get_risk');
    return { r, household: who(env), source: 'Antevo Wealth' };
  },
  render(d, w, _h, P) {
    const r = d.r, ccy = clean(r.reporting_currency), ps: any[] = r.portfolios ?? [], out: string[] = [];
    const names = new Set(ps.map((p) => p.worst_scenario_name));
    const sum = ps.reduce((s, p) => s + (p.worst_scenario_abs ?? 0), 0);
    if (names.size === 1 && r.total_aum) {
      out.push(...wrap(`${clean([...names][0])}, replayed on the whole book:`, w).map((l) => P('dim', l)),
        `${P.bold(P('down', money(sum, ccy)))}  ${P('down', share(sum / r.total_aum))} ${P('dim', `of ${money(r.total_aum, ccy)}`)}`, '');
    }
    const nw = Math.max(12, Math.min(30, w - 43)), bw = Math.max(0, Math.min(18, w - nw - 43));
    out.push(P('dim', `${fit('Portfolio', nw)}${rfit('swing', 7)}${rfit('deepest', 9)}  ${fit('worst what-if', bw + 7)}${rfit('cost', 17)}`));
    for (const p of ps) {
      const f = Math.abs(p.worst_scenario_pct ?? 0);
      out.push(cut(`${fit(clean(p.portfolio_name).replace(/^Model — /, ''), nw - 1)} ${rfit(share(p.annualized_volatility, 0), 7)}${P('down', rfit(share(p.max_drawdown), 9))}  ${bw ? P('down', bar(f, bw)) + ' ' : ''}${P('down', rfit(share(p.worst_scenario_pct, 0), 5))} ${rfit(money(p.worst_scenario_abs), 17)}`, w));
    }
    out.push('', ...para(`Swing is a year's volatility; deepest is the largest fall from a high in the history used. Value at risk (95%) for the book: ${money(r.var_95, ccy)}.`
      + (names.size === 1 ? '' : ' The worst what-if differs by portfolio, so the costs are not added up.') + ' A what-if replays a past episode or a named shock on today\'s holdings. It is not a forecast.', w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d, d.r?.snapshot_date),
};

const loan: PanelDef = {
  code: 'LOAN', title: 'Your loans', takes: 'nothing', kind: 'account',
  about: 'each loan against the limit agreed for it, today and under the what-ifs',
  load: brief,
  render(d, w, _h, P) {
    const loans: any[] = d.b.loans ?? [], out: string[] = [];
    if (!loans.length) return [P('dim', 'No loans are recorded in this book.')];
    for (const l of loans) {
      const t = l.today ?? {}, ccy = clean(l.currency), sw = Math.max(20, Math.min(60, w - 2));
      const tone: Tone = t.status === 'within_limit' ? 'up' : 'warn';
      out.push(cut(`${P.bold(clean(l.lender))}  ${P('dim', clean(l.facility_type).toLowerCase())}  ${money(t.outstanding, ccy)} ${P('dim', `drawn of ${money(l.credit_limit)}`)}`, w));
      out.push(`${P('dim', 'Loan as a share of the holdings pledged: ')}${P.bold(P(tone, share(t.loan_to_value)))}  ${P(tone, clean(t.reads))}`);
      out.push(P(tone, scale((t.loan_to_value ?? 0) * 100, 0, 100, sw, [(t.max_ltv ?? 0) * 100, (t.margin_call_ltv ?? 0) * 100])));
      const marks = Array.from({ length: sw }, () => ' ');
      for (const [x, s] of [[t.max_ltv, `limit ${share(t.max_ltv, 0)}`], [t.margin_call_ltv, `margin call ${share(t.margin_call_ltv, 0)}`]] as [number, string][]) {
        if (typeof x !== 'number') continue;
        const at = Math.round(x * (sw - 1)), start = s.startsWith('limit') ? Math.max(0, at - s.length + 1) : Math.min(sw - s.length, at);
        for (let j = 0; j < s.length; j++) marks[start + j] = s[j];
      }
      out.push(P('dim', marks.join('')));
      out.push(...para(`The pledged holdings (${money(t.collateral_value, ccy)}) can fall ${share(t.fall_to_limit)} before the limit, and ${share(t.fall_to_margin_call)} before the margin-call level.`, w, P));
      const a = l.across_scenarios;
      if (a) {
        out.push('', `${P.bold(String(a.scenarios_run))} what-ifs run: ${P(a.past_limit ? 'warn' : 'dim', `${a.past_limit} past the limit`)} · ${P(a.past_margin_call ? 'down' : 'dim', `${a.past_margin_call} past the margin-call level`)}`);
        if (a.worst) out.push(...wrap(`Worst: ${clean(a.worst.name)} → ${share(a.worst.loan_to_value_after)}. ${clean(a.worst.reads)}`, w).map((x) => P('down', x)));
      }
      const under = (d.b.risk_scenarios ?? []).map((r: any) => ({ r, l: (r.loans ?? []).find((x: any) => x.facility_id === l.facility_id) })).filter((x: any) => x.l && x.r.scenario);
      if (under.length) {
        out.push('', P('dim', 'Under the what-ifs that stand for today\'s risks'));
        for (const { r, l: x } of under) {
          const tn: Tone = x.status_after === 'within_limit' ? 'fg' : x.status_after === 'past_margin_call' ? 'down' : 'warn';
          out.push(cut(`${P(tn, rfit(share(x.loan_to_value_after), 7))}  ${fit(clean(r.scenario.name), Math.max(10, w - 9))}`, w));
          if (x.repay_to_limit) out.push(...wrap(`back to the limit: repay ${money(x.repay_to_limit, ccy)} or pledge ${money(x.pledge_more_to_limit, ccy)} more`, w - 9).map((s) => ' '.repeat(9) + P('dim', s)));
        }
      }
      out.push('', ...para(clean(l.note ?? ''), w, P, 'dim'), '');
    }
    return out;
  },
  footer: (d) => foot(d, d.b?.generated_at),
};

const REGIME: Record<string, string> = { TREND_UP: 'trending up', TREND_DOWN: 'trending down', RANGE: 'in a range', DISTRIBUTION: 'topping out', ACCUMULATION: 'basing', VOL_EXPANSION: 'swinging wider' };

const watch: PanelDef = {
  code: 'WATCH', title: 'Your watchlist', takes: 'nothing', kind: 'account',
  about: "what you watch, as moves in percent with Antevo's read of each one's regime",
  load: brief,
  render(d, w, _h, P) {
    const items: any[] = d.b.markets?.items ?? [];
    if (!items.length) return [P('dim', 'Nothing on your watchlist yet. It is kept on your Antevo desk.')];
    // Columns are added as the panel gets wider: the year, the 20-day line, then how far off the high, RSI and regime.
    const nw = Math.max(9, Math.min(18, w - 24));
    let room = w - nw - 24;
    const year = room >= 8; if (year) room -= 8;
    const sw = room >= 12 ? Math.min(20, room - 2) : 0; if (sw) room -= sw + 2;
    const more = room >= 28;
    const mv = (x: unknown) => P.sign(typeof x === 'number' ? x : undefined, rfit(typeof x === 'number' ? pct(x) : '—', 8));
    const out = [P('dim', `${fit('', nw)}${rfit('day', 8)}${rfit('week', 8)}${rfit('month', 8)}${year ? rfit('year', 8) : ''}${sw ? `  ${fit('20 days', sw)}` : ''}${more ? `${rfit('off high', 9)}${rfit('RSI', 5)}  regime` : ''}`)];
    for (const i of items) {
      const off = i.price && i.high_52w ? (i.price / i.high_52w - 1) * 100 : undefined;
      const line = Array.isArray(i.sparkline) && i.sparkline.length > 1 ? i.sparkline : undefined;
      const tone: Tone = line ? (line.at(-1) >= line[0] ? 'up' : 'down') : 'dim';
      out.push(cut(`${P.bold(fit(clean(i.display_name ?? i.ticker), nw - 1))} ${mv(i.pct_change_1d)}${mv(i.pct_change_1w)}${mv(i.pct_change_1m)}${year ? mv(i.pct_change_ytd) : ''}`
        + (sw ? `  ${P(tone, fit(line ? spark(line, sw) : '', sw))}` : '')
        + (more ? `${P('down', rfit(off === undefined ? '—' : pct(off), 9))}${P(i.rsi_14 <= 30 || i.rsi_14 >= 70 ? 'warn' : 'fg', rfit(typeof i.rsi_14 === 'number' ? i.rsi_14.toFixed(0) : '—', 5))}  ${P('dim', REGIME[clean(i.regime)] ?? clean(i.regime ?? '').toLowerCase().replace(/_/g, ' '))}` : ''), w));
    }
    if (d.b.markets?.count > items.length) out.push(P('dim', `and ${d.b.markets.count - items.length} more on your Antevo desk`));
    out.push('', ...para('Antevo\'s market data, shown as moves in percent. For prices, add your own source (SRC).', w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d, d.b?.markets?.items?.[0]?.price_date),
};

export const TODAY: PanelDef[] = [todayPanel, loan, bad, watch];
export { NOT_FORECAST };
