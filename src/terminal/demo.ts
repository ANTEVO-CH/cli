/**
 * Demo data for `antevo terminal --demo`: made-up instruments with made-up
 * prices, so the screen can be seen before a key is added. Every figure from
 * here is labelled as made up. The companies do not exist.
 */
import type { Answer } from '../sources/registry.js';
import type { Bar, Fundamentals, Quote } from '../sources/types.js';
import type { Antevo, Data } from './env.js';

interface Made { symbol: string; name: string; start: number; drift: number; vol: number; seed: number; beta?: number; f: Omit<Fundamentals, 'symbol' | 'name'> }

const MADE: Made[] = [
  { symbol: 'ALPEN', name: 'Alpen Foods (made up)', start: 84, drift: 0.07, vol: 0.14, seed: 11, beta: 0.5,
    f: { revenue_growth: 0.041, gross_margin: 0.47, operating_margin: 0.172, net_margin: 0.118, roic: 0.134, pe: 19.4, ev_ebitda: 13.1, fcf_yield: 0.043, peers: ['LAKEB', 'TRAMS', 'GLACR'] } },
  { symbol: 'GLACR', name: 'Glacier Semis (made up)', start: 41, drift: 0.2, vol: 0.34, seed: 23, beta: 0.8,
    f: { revenue_growth: 0.312, gross_margin: 0.61, operating_margin: 0.288, net_margin: 0.231, roic: 0.262, pe: 38.7, ev_ebitda: 27.9, fcf_yield: 0.019, peers: ['ALPEN', 'TRAMS', 'LAKEB'] } },
  { symbol: 'LAKEB', name: 'Lakeside Bank (made up)', start: 23, drift: 0.02, vol: 0.22, seed: 37, beta: 0.7,
    f: { revenue_growth: 0.018, net_margin: 0.214, roe: 0.097, pe: 9.8, fcf_yield: 0.071, peers: ['ALPEN', 'TRAMS', 'GLACR'] } },
  { symbol: 'TRAMS', name: 'Tramline Logistics (made up)', start: 132, drift: -0.12, vol: 0.27, seed: 53, beta: 0.65,
    f: { revenue_growth: -0.027, gross_margin: 0.24, operating_margin: 0.061, net_margin: 0.034, roic: 0.052, pe: 24.2, ev_ebitda: 9.6, fcf_yield: 0.028, peers: ['ALPEN', 'LAKEB', 'GLACR'] } },
  { symbol: 'INDEX', name: 'Demo index (made up)', start: 1000, drift: 0.08, vol: 0.13, seed: 71, beta: 1, f: {} },
];

export const DEMO_SYMBOLS = MADE.filter((m) => m.symbol !== 'INDEX').map((m) => m.symbol);
export const DEMO_LABEL = 'Demo data, made up: not real prices or companies';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** About three years of weekdays ending on `today`, the same every time for a symbol. */
export function demoBars(symbol: string, today: Date): Bar[] {
  const m = MADE.find((x) => x.symbol === symbol.toUpperCase());
  if (!m) return [];
  const r = rng(m.seed), shared = rng(71);
  const gauss = (f: () => number) => Math.sqrt(-2 * Math.log(f() || 1e-9)) * Math.cos(2 * Math.PI * f());
  const normal = () => gauss(r);
  const days: string[] = [];
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  while (days.length < 780) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) days.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  days.reverse();
  const out: Bar[] = [];
  let p = m.start;
  for (let i = 0; i < days.length; i++) {
    // A slow swing on top of the drift, so the averages cross now and then.
    const swing = Math.sin((i / days.length) * Math.PI * 3 + m.seed) * 0.0012;
    // One market move shared by all of them, plus each one's own; TRAMS stops following lately.
    const market = gauss(shared), beta = m.symbol === 'TRAMS' && i > days.length - 60 ? -0.3 : m.beta ?? 0.5;
    const ret = m.drift / 252 + swing + (m.vol / Math.sqrt(252)) * (beta * market + Math.sqrt(1 - beta * beta) * normal());
    const open = p * (1 + (m.vol / Math.sqrt(252)) * 0.3 * normal());
    p = Math.max(0.5, p * Math.exp(ret));
    const hi = Math.max(open, p) * (1 + Math.abs(normal()) * 0.004), lo = Math.min(open, p) * (1 - Math.abs(normal()) * 0.004);
    out.push({ date: days[i], open: +open.toFixed(2), high: +hi.toFixed(2), low: +lo.toFixed(2), close: +p.toFixed(2),
      volume: Math.round(400_000 * (1 + Math.abs(normal()) * 0.8 + Math.abs(ret) * 40)) });
  }
  return out;
}

export function demoData(now: () => Date = () => new Date()): Data {
  const answer = <T>(data: T): Answer<T> => ({ data, source: 'demo', sourceName: 'Demo data', cached: false, asked: now().toISOString() });
  const none = (symbol: string) => new Error(`${symbol} is not in the demo: try ${DEMO_SYMBOLS.join(', ')}`);
  return {
    from: () => 'Demo data',
    own: () => true,
    label: () => DEMO_LABEL,
    suggest: async () => DEMO_SYMBOLS,
    async prices(symbols) {
      const out: Quote[] = [];
      for (const s of symbols) {
        const bars = demoBars(s, now());
        const m = MADE.find((x) => x.symbol === s.toUpperCase());
        const last = bars.at(-1), prev = bars.at(-2);
        if (last && prev && m) out.push({ symbol: m.symbol, name: m.name, price: last.close, currency: 'CHF', time: last.date, change_pct: (last.close / prev.close - 1) * 100 });
      }
      return answer(out);
    },
    async history(symbol, days) {
      const bars = demoBars(symbol, now());
      if (!bars.length) throw none(symbol);
      const from = new Date(now().getTime() - days * 86400_000).toISOString().slice(0, 10);
      return answer(bars.filter((b) => b.date >= from));
    },
    async fundamentals(symbol) {
      const m = MADE.find((x) => x.symbol === symbol.toUpperCase());
      if (!m || !Object.keys(m.f).length) throw none(symbol);
      return answer({ symbol: m.symbol, name: m.name, ...m.f });
    },
  };
}

/**
 * A made-up book for the demo, in the shapes Antevo Wealth answers with, so
 * the book panels can be seen without an account. Antevo's other servers are
 * passed through untouched: MONEY matches the real day against this made-up book.
 */
export function demoBook(real: Antevo, now: () => Date = () => new Date()): Antevo {
  const source = { name: 'Demo book, made up' };
  const rows: [string, string, string, string, string, number][] = [
    ['GLACR', 'GLACIER SEMIS (MADE UP)', 'EQUITY', 'Technology', 'US', 4_180_000],
    ['ALPEN', 'ALPEN FOODS (MADE UP)', 'EQUITY', 'Consumer Non-Cyclicals', 'CH', 3_240_000],
    ['DBOND', 'DEMO TREASURY BOND FUND (MADE UP)', 'FIXED_INCOME', 'Fixed Income', 'US', 2_600_000],
    ['LAKEB', 'LAKESIDE BANK (MADE UP)', 'EQUITY', 'Financials', 'CH', 1_950_000],
    ['TRAMS', 'TRAMLINE LOGISTICS (MADE UP)', 'EQUITY', 'Industrials', 'DE', 1_130_000],
    ['NORDO', 'NORD OIL (MADE UP)', 'EQUITY', 'Energy', 'GB', 900_000],
  ];
  const total = rows.reduce((s, r) => s + r[5], 0), asOf = () => now().toISOString();
  const by = (col: 3 | 4) => {
    const m = new Map<string, number>();
    for (const r of rows) if (col === 4 || r[2] === 'EQUITY') m.set(r[col], (m.get(r[col]) ?? 0) + r[5]);
    return [...m].sort((a, b) => b[1] - a[1]).map(([value, v]) => ({ value, market_value: v, held_directly: v, inside_funds: 0, pct_of_book: +((v / total) * 100).toFixed(1) }));
  };
  const answers: Record<string, (a: any) => any> = {
    list_households: () => ({ items: [{ household_id: 'demo', name: 'Demo book (made up)' }], total: 1, source }),
    get_net_worth: (a) => a.scope === 'allocation'
      ? { total_market_value: total, allocation: ['EQUITY', 'FIXED_INCOME'].map((k) => ({ asset_class: k, position_count: rows.filter((r) => r[2] === k).length, market_value: rows.filter((r) => r[2] === k).reduce((s, r) => s + r[5], 0) })), as_of: asOf(), source }
      : { reporting_currency: 'CHF', assets: { securities_aum: total, real_assets: 2_400_000, total: total + 2_400_000 }, liabilities: { facilities_total: 1_500_000 }, net_worth: total + 900_000, as_of: asOf(), source },
    get_portfolio_positions: () => ({ items: rows.map((r) => ({ ticker: r[0], name: r[1], asset_class: r[2], sector: r[3], market_value_portfolio_ccy: r[5] })), total: rows.length, source }),
    get_exposure_to: (a) => ({ dimension: a.dimension, breakdown: by(a.dimension === 'sector' ? 3 : 4), as_of: asOf().slice(0, 10), source,
      coverage: a.dimension === 'sector' ? { classified_pct: +(((total - 2_600_000) / total) * 100).toFixed(1) } : { classified_pct: 100 } }),
    get_drift_snapshot: () => ({ items: [{ portfolio_id: 'demo-growth', portfolio_name: 'Demo growth (made up)', status: 'out_of_band', drift_pct: 6.4, breaches_count: 1, as_of: asOf() },
      { portfolio_name: 'Demo income (made up)', status: 'in_band', drift_pct: 1.2, breaches_count: 0, as_of: asOf() }], total: 2, source }),
  };
  const loanOf = (after: number) => ({ facility_id: 'demo-loan', lender: 'Demo Bank (made up)', facility_type: 'LOMBARD', currency: 'CHF', outstanding: 1_500_000,
    loan_to_value_now: 0.36, loan_to_value_after: after, max_ltv: 0.5, margin_call_ltv: 0.6, status_after: after > 0.5 ? 'past_limit' : 'within_limit',
    reads: after > 0.5 ? 'Past the agreed limit, below the margin-call level.' : 'Within the agreed limit.', repay_to_limit: after > 0.5 ? 96_000 : 0, pledge_more_to_limit: after > 0.5 ? 192_000 : 0 });
  const risk = (title: string, name: string, pctOf: number, after: number) => ({ title, trend: 'rising', impact: 'high', probability: 'medium',
    scenario: { name }, household_impact_abs: +(total * pctOf).toFixed(2), household_impact_pct: pctOf, loans: [loanOf(after)] });
  answers.get_today_brief = () => ({ household_name: 'Demo book (made up)', currency: 'CHF', generated_at: asOf(), source,
    headline: { total_aum: total, positions_count: rows.length, portfolios_count: 2 }, alerts: { unread_count: 3 }, breaches: { open_count: 1 },
    risk_scenarios: [risk('A made-up risk: chip makers lose their funding', 'Sector Rotation (Tech -15%, Value +10%)', -0.052, 0.39),
      risk('A made-up risk: shares fall everywhere', 'Equity Sell-off (-20%)', -0.163, 0.52),
      { title: 'A made-up risk with no what-if', trend: 'stable', impact: 'medium', probability: 'low', scenario: null }],
    loans: [{ facility_id: 'demo-loan', facility_type: 'LOMBARD', lender: 'Demo Bank (made up)', currency: 'CHF', credit_limit: 2_000_000,
      today: { outstanding: 1_500_000, collateral_value: 4_180_000, loan_to_value: 0.36, max_ltv: 0.5, margin_call_ltv: 0.6, status: 'within_limit', reads: 'Within the agreed limit.', fall_to_limit: 0.28, fall_to_margin_call: 0.4 },
      across_scenarios: { scenarios_run: 35, past_limit: 4, past_margin_call: 1, worst: { name: 'Dot-com Crash 2000', loan_to_value_after: 0.83, reads: 'Past the margin-call level.' } },
      note: 'Made up for the demo. Loan as a share of the holdings pledged for it.' }],
    markets: { count: DEMO_SYMBOLS.length, items: DEMO_SYMBOLS.map((sym) => {
      const xs = demoBars(sym, now()).map((b) => b.close), last = xs.at(-1)!, ch = (n: number) => (last / xs.at(-1 - n)! - 1) * 100;
      return { ticker: sym, display_name: sym, price: last, high_52w: Math.max(...xs.slice(-252)), pct_change_1d: ch(1), pct_change_1w: ch(5), pct_change_1m: ch(21), pct_change_ytd: ch(200),
        sparkline: xs.slice(-20), regime: last > xs.at(-60)! ? 'TREND_UP' : 'TREND_DOWN', rsi_14: 50, price_date: asOf().slice(0, 10) };
    }) },
    income: { reporting_currency: 'CHF', trailing: { total_chf: 212_400, yield_pct: 0.015 }, forward: { next_payment: { ticker: 'ALPEN', date: asOf().slice(0, 10), amount_chf: 18_300 } } },
    calendar: { total: 0, upcoming: [] } });
  answers.get_risk = () => ({ reporting_currency: 'CHF', total_aum: total, var_95: 181_000, snapshot_date: asOf().slice(0, 10), portfolios: [
    { portfolio_name: 'Demo growth (made up)', annualized_volatility: 0.21, max_drawdown: -0.19, worst_scenario_name: 'Dot-com Crash 2000', worst_scenario_pct: -0.58, worst_scenario_abs: -4_930_000 },
    { portfolio_name: 'Demo income (made up)', annualized_volatility: 0.09, max_drawdown: -0.07, worst_scenario_name: 'Dot-com Crash 2000', worst_scenario_pct: -0.24, worst_scenario_abs: -1_320_000 }] });
  // The rest of the estate, made up: succession, the rehearsal, documents, family, goals, property, alerts, limits, the loan's terms.
  const today = () => asOf().slice(0, 10), legacySource = { name: 'Demo book, made up · Legacy' };
  const check = (id: string, label: string, group: string, status: string) => ({ id, label, group, status, confirmed_at: status === 'confirmed' ? '2026-03-14' : null });
  const checklist = [check('will_signed', 'A signed will exists and its location is known', 'documents', 'confirmed'),
    check('poa_in_place', 'A power of attorney is in place', 'documents', 'open'),
    check('advance_directive', 'An advance care directive is signed', 'documents', 'open'),
    check('spouse_account_access', 'Spouse has authorized access to bank accounts', 'access', 'confirmed'),
    check('password_manager', 'Someone else can open the password manager', 'access', 'open'),
    check('advisor_contacts', 'The family knows who the advisers are', 'people', 'confirmed'),
    check('guardian_named', 'A guardian is named for minor children', 'people', 'not_relevant')];
  const groupsOf = () => [...new Set(checklist.map((c) => c.group))].map((g) => ({ group: g, confirmed: checklist.filter((c) => c.group === g && c.status === 'confirmed').length,
    open: checklist.filter((c) => c.group === g && c.status === 'open').length, not_relevant: checklist.filter((c) => c.group === g && c.status === 'not_relevant').length }));
  const step = (key: string, label: string, status: string, detail: string, check_id?: string) => ({ key, label, status, detail, ...(check_id ? { check_id } : {}) });
  Object.assign(answers, {
    get_succession_readiness: () => ({ score: 58, urgency: { code: 'ELEVATED', label: 'Worth settling this year' }, readiness: { band: 'partly_ready', present: 5, total: 9 },
      signals: [{ category: 'documents', signal: 'No power of attorney is recorded', weight: 0.9, recommendation: 'A power of attorney lets someone act while the principal is alive but cannot.' },
        { category: 'structure', signal: 'Company 1 has one director', weight: 0.6, recommendation: 'A second person able to sign keeps the company running.' }],
      material_gaps: [{ key: 'poa', label: 'Power of attorney', legacy_section: 'documents' }, { key: 'second_signatory', label: 'A second person who can sign for Company 1', legacy_section: 'structures' }],
      people: [{ pseudonym: 'Principal', age: 61, domicile_cc: 'CH' }, { pseudonym: 'Spouse', age: 58, domicile_cc: 'CH' }, { pseudonym: 'Child A', age: 29, domicile_cc: 'GB' }],
      structures: [{ pseudonym: 'Company 1', type: 'COMPANY', jurisdiction: 'CH', note: null }], family: [], aum_tier: 'demo', jurisdictions: ['CH', 'GB'], as_of: today(), source: legacySource }),
    get_succession_checklist: () => ({ items: checklist, groups: groupsOf(), totals: { confirmed: 3, open: 3, not_relevant: 1 }, as_of: today(), source: legacySource }),
    run_succession_rehearsal: () => ({ headline: '1 step would stop your family.', as_of: today(), source: legacySource,
      totals: { steps: 7, ready: 3, blocked: 1, not_confirmed: 2, not_recorded: 1 },
      stages: [{ key: 'day_1', title: 'Day 1', question: 'Who is called', steps: [
          step('family_called', 'Someone in the family is called', 'ready', 'Spouse and Child A are recorded.'),
          step('advisers_known', 'The family knows who the advisers are', 'ready', 'Confirmed on the checklist.', 'advisor_contacts')] },
        { key: 'week_1', title: 'Week 1', question: 'What can be reached', steps: [
          step('accounts', 'Bank accounts can be reached by someone else', 'ready', '2 of 2 accounts: the spouse has access.'),
          step('company', 'Someone can sign for the company', 'blocked', 'Company 1 has one director, the principal. Nobody else can act for it.'),
          step('passwords', 'Someone else can open the password manager', 'not_confirmed', 'Nobody has ticked this yet.', 'password_manager')] },
        { key: 'day_30', title: 'Day 30', question: 'What can be paid', note: 'It does not compare cash with costs yet.', steps: [
          step('poa', 'A power of attorney is in place', 'not_confirmed', 'Nobody has ticked this yet.', 'poa_in_place'),
          step('insurance', 'Life cover is on file', 'not_recorded', 'No insurance document is in the vault.')] }],
      to_confirm: [{ check_id: 'password_manager', label: 'Someone else can open the password manager' }, { check_id: 'poa_in_place', label: 'A power of attorney is in place' }],
      note: 'Made up for the demo. It tests the file, not the law.' }),
    list_documents: () => ({ total: 5, source, items: [['Will (made up).pdf', 'legal', 412_000, true], ['Tax return 2025 (made up).pdf', 'tax', 1_240_000, false], ['Loan agreement, Demo Bank (made up).pdf', 'banking', 860_000, false],
      ['Chalet deed (made up).pdf', 'property', 2_300_000, true], ['Household cover (made up).pdf', 'insurance', 190_000, false]]
      .map(([title, domain, size_bytes, sealed], i) => ({ doc_id: `demo-doc-${i}`, filename: title, title, domain, category: null, status: 'ACTIVE', content_type: 'application/pdf', size_bytes, sealed, created_at: `2026-0${i + 2}-11 09:00:00` })) }),
    list_family: () => ({ source, entities: [{ entity_id: 'p', label: 'Principal', type: 'PERSON', age: 61, nationality_cc: 'CH', domicile_country_cc: 'CH' }, { entity_id: 's', label: 'Spouse', type: 'PERSON', age: 58, nationality_cc: 'CH', domicile_country_cc: 'CH' },
        { entity_id: 'c', label: 'Child A', type: 'PERSON', age: 29, nationality_cc: 'CH', domicile_country_cc: 'GB' }, { entity_id: 'co', label: 'Company 1', type: 'COMPANY', age: null, nationality_cc: null, domicile_country_cc: 'CH' }],
      relationships: [{ from_entity_id: 'p', to_entity_id: 's', relationship_type: 'SPOUSE', percent: null }, { from_entity_id: 'p', to_entity_id: 'c', relationship_type: 'PARENT', percent: null },
        { from_entity_id: 'p', to_entity_id: 'co', relationship_type: 'OWNER', percent: 100 }, { from_entity_id: 'p', to_entity_id: 'co', relationship_type: 'DIRECTOR', percent: null }],
      mandates: [{ mandate_id: 'm', mandate_type: 'EXECUTOR', grantee_type: 'PERSON', status: 'ACTIVE', starts_at: '2024-05-02', ends_at: null }], counts: { entities: 4, relationships: 4, mandates: 1 } }),
    list_goals: () => ({ total: 2, as_of: today(), source, items: [
      { goal_id: 'g1', goal_name: 'Retire at 65 (made up)', goal_type: 'RETIREMENT', target_amount: 18_000_000, target_currency: 'CHF', current_amount: 14_000_000, target_date: '2030-06-30', status: 'on_track', progress_pct: 77.8, gap_amount: 4_000_000, months_ahead_behind: 2 },
      { goal_id: 'g2', goal_name: 'Education fund (made up)', goal_type: 'EDUCATION', target_amount: 600_000, target_currency: 'CHF', current_amount: 210_000, target_date: '2029-09-01', status: 'behind', progress_pct: 35, gap_amount: 390_000, months_ahead_behind: -7 }] }),
    list_real_assets: () => ({ total: 1, source, items: [{ real_asset_id: 'ra1', asset_class: 'PROPERTY', subtype: 'chalet', name: 'Chalet (made up)', country_iso2: 'CH', location: 'Demo valley', currency: 'CHF', current_value: 2_400_000, value_as_of: '2026-01-15' }] }),
    get_real_asset_economics: () => ({ total: 1, source, totals_by_currency: { CHF: { revenue: 84_000, operating_cost: 31_000, carrying_cost: 0, net: 53_000 } },
      items: [{ real_asset_id: 'ra1', asset_class: 'PROPERTY', subtype: 'chalet', name: 'Chalet (made up)', currency: 'CHF', current_value: 2_400_000, annual_revenue: 84_000, annual_operating_cost: 31_000, annual_carrying_cost: 0, net_cashflow: 53_000, gross_yield_pct: 3.5, net_yield_pct: 2.21 }] }),
    get_unread_alerts: () => ({ total: 3, source, items: [{ event_id: 'a1', kind: 'COMPLIANCE', severity: 'CRITICAL', fired_at: asOf(), summary: "Position GLACR is 29.9% (limit: 10%)" },
      { event_id: 'a2', kind: 'COMPLIANCE', severity: 'WARNING', fired_at: asOf(), summary: "Sector 'Technology' is 36.7% (limit: 30%)" }, { event_id: 'a3', kind: 'CREDIT', severity: 'INFO', fired_at: asOf(), summary: 'Loan at Demo Bank (made up) reviewed' }] }),
    get_open_breaches: () => ({ total: 2, source, items: [{ breach_id: 'b1', portfolio_id: 'demo-growth', rule: 'Position GLACR is 29.9% (limit: 10%)', severity: 'hard_breach', magnitude: 0.299, limit: 0.1, fired_at: asOf() },
      { breach_id: 'b2', portfolio_id: 'demo-growth', rule: "Sector 'Technology' is 36.7% (limit: 30%)", severity: 'soft_breach', magnitude: 0.367, limit: 0.3, fired_at: asOf() }] }),
    list_facilities: () => ({ total: 1, source, items: [{ facility_id: 'demo-loan', facility_type: 'LOMBARD', status: 'ACTIVE', currency: 'CHF', credit_limit: 2_000_000, outstanding_balance: 1_500_000, interest_rate: 0.0145, maturity_date: '2029-03-31',
      terms: { rate_type: 'VARIABLE', lender_name: 'Demo Bank (made up)', extras: { index_name: 'SARON', spread_bps: 120 } } }] }),
  });
  // The rest of the catalogue, made up: what is due, the banks, collectibles and what Antevo published.
  const banks = ['demo-acct-1', 'demo-acct-1', 'demo-acct-2', 'demo-acct-1', 'demo-acct-2', 'demo-acct-2'];
  const positions = answers.get_portfolio_positions;
  Object.assign(answers, {
    get_portfolio_positions: (a: any) => { const r = positions(a); return { ...r, items: r.items.map((x: any, i: number) => ({ ...x, account_id: banks[i] })) }; },
    list_accounts: () => ({ total: 2, source, items: [{ account_id: 'demo-acct-1', account_name: 'Custody account (made up)', type: 'BROKERAGE', status: 'OPEN', institution_name: 'Demo Bank (made up)', institution_country: 'CH', currency: 'CHF' },
      { account_id: 'demo-acct-2', account_name: 'Second account (made up)', type: 'BROKERAGE', status: 'OPEN', institution_name: 'Lakeside Private (made up)', institution_country: 'CH', currency: 'CHF' }] }),
    get_upcoming_calendar: () => ({ total: 6, source, items: [{ id: `dividend:${today()}:ALPEN`, kind: 'dividend', label: 'Ex-dividend (made up)', due_at: today(), severity: '' },
      { id: 'loan:2026-12-31:Mortgage from Made-up Bank: rate reset', kind: 'loan', label: 'Mortgage from Made-up Bank: rate reset', due_at: '2026-12-31', severity: '' },
      { id: 'papers:2027-01-20:Passport expires', kind: 'papers', label: 'Passport expires', due_at: '2027-01-20', severity: '' },
      { id: `macro:${today()}:Made-up rate decision`, kind: 'macro', label: 'Made-up rate decision', due_at: today(), severity: 'High' },
      { id: 'earnings:2026-12-30:GLACR', kind: 'earnings', label: 'Results (made up)', due_at: '2026-12-30', severity: '' },
      { id: 'macro:2026-12-30:Made-up trade figures', kind: 'macro', label: 'Made-up trade figures', due_at: '2026-12-30', severity: 'Medium' }] }),
    get_geo_map: (a: any) => ({ source, meta: { days_back: 7, as_of: today(), note: 'Made up for the demo.' }, layers: { armed_conflicts: null, hotspots: [{ name: 'A made-up strait', severity: 'high', summary: 'Shipping slowed (made up)' }],
      sanctions: { total_entities: 12, countries: [{ country_code: a.country ?? 'XX', count: 12, programs: ['DEMO-1', 'DEMO-2'] }], recent_changes: { added_30d: 1, removed_30d: 0 } },
      cyber: { attack_flows: [], ransomware_heatmap: [{ country_code: a.country ?? 'XX', victim_count: 7, top_group: 'a made-up group' }], botnet_c2: [] } } }),
    get_correlations: () => ({ total: 2, items: [{ effect_type: 'wealth', asset: 'Fine art (made up)', with: 'Global equities', correlation: 0.31, window: '10 years' }, { effect_type: 'wealth', asset: 'Watches (made up)', with: 'Global equities', correlation: 0.44, window: '10 years' }] }),
    get_recent_results: () => ({ total: 2, items: [{ asset_id: 'r1', name: 'A made-up chronograph, 1968', category: 'watches', price_usd: 212_000, price_native: 190_000, currency: 'CHF', observation_date: today() },
      { asset_id: 'r2', name: 'A made-up coupé, 1961', category: 'cars', price_usd: 1_450_000, price_native: null, currency: null, observation_date: today() }] }),
    get_signals_recent: () => ({ total: 1, items: [{ signal_id: 's1', signal_kind: 'share_of_lots_sold', asset_id: 'w', name: 'Made-up watch sales', date: today(), value: 82.5, unit: '%' }] }),
    lookup_index_by_brand: (a: any) => ({ total: 1, items: [{ asset_id: 'i1', name: `A made-up ${a.brand} index`, category: 'watches', latest: { price_usd: 104, observation_date: today() }, history: [{ date: today(), price_usd: 104 }, { date: '2026-11-05', price_usd: 100 }] }] }),
    list_published_content: () => ({ as_of: today(), source, read: [{ title: 'A made-up research note', dek: 'One line on what it says, made up for the demo.', published_at: asOf() }],
      content: { watch: [{ title: 'A made-up video', published_at: asOf(), duration_sec: 214, language: 'en' }], listen: [{ title: 'A made-up podcast', published_at: asOf(), duration_sec: 1260, language: 'en' }] } }),
  });
  const f = (async (server, tool, args = {}) => {
    if (server !== 'wealth') return real(server, tool, args);
    const make = answers[tool];
    if (!make) throw new Error(`${tool} is not in the demo: it needs your Antevo account (antevo login)`);
    return { s: make(args), text: '' };
  }) as Antevo;
  f.close = () => real.close();
  return f;
}
