/**
 * The rest of the estate (signed in): what happens if the person is not there,
 * the first thirty days rehearsed, the documents, the family and structures,
 * goals, property, alerts, the limits a portfolio has crossed, and what a move
 * in rates would do to the interest on a loan.
 *
 * Everything is shown as Antevo Wealth returns it. People appear by the
 * stand-in labels Antevo gives them (Principal, Spouse, Child A), never by
 * name. Documents are names and status only: the contents are never read.
 * Nothing here says what to do: a gap is described, not judged.
 */
import { bar, clean, cut, fit, rfit, scale, wrap, type Paint, type Tone } from './draw.js';
import type { Env } from './env.js';
import { day, Hint, para, type PanelDef } from './kit.js';
import { foot, money, wealth, who } from './book.js';

const words = (k: unknown) => { const t = clean(k).replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pc = (x: unknown, d = 1) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : '—');
const src = (d: any) => d?.source?.name ?? 'Antevo Wealth';
const ymd = (iso: unknown) => clean(iso).slice(0, 10);
const size = (b: unknown) => (typeof b !== 'number' ? '' : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`);

/** Succession is shared with the household's principals. A refusal is not a failure: it says who may see it. */
async function legacy(env: Env, tool: string): Promise<any> {
  try { return await wealth(env, tool); } catch (e: any) {
    if (e instanceof Hint) throw e;
    const code = e?.code ?? e?.payload?.code;
    if (code !== 'forbidden_household' && code !== 'insufficient_scope') throw e;
    throw new Hint([clean(e?.payload?.human_message ?? e.message), '',
      'Succession is kept on Antevo Wealth and shown only to the household\'s owner, admins, members and spouse.']);
  }
}

const ITEM: Record<string, [string, Tone, string]> = { confirmed: ['✓', 'up', 'confirmed'], open: ['○', 'warn', 'open'], not_relevant: ['–', 'dim', 'not relevant'] };

const succ: PanelDef = {
  code: 'SUCC', title: 'If I am not here', takes: 'nothing', kind: 'account',
  about: 'whether the family could find and reach everything: what is in place and what is missing',
  async load(env) {
    const [r, c] = await Promise.all([legacy(env, 'get_succession_readiness'), legacy(env, 'get_succession_checklist')]);
    return { r, c, household: who(env), source: src(r) };
  },
  render(d, w, _h, P) {
    const r = d.r, c = d.c, L = 12, out: string[] = [];
    const row = (k: string, v: string) => P('dim', fit(k, L)) + v;
    if (r.status === 'no_family_record') out.push(...para(r.human_message, w, P, 'dim'), '');
    else {
      const rd = r.readiness ?? {}, frac = rd.total ? rd.present / rd.total : 0, tone: Tone = frac >= 0.8 ? 'up' : frac >= 0.5 ? 'warn' : 'down';
      out.push(row('Readiness', `${P.bold(P(tone, words(rd.band)))}  ${P(tone, bar(frac, Math.max(6, Math.min(24, w - 44))))} ${P('dim', `${rd.present ?? '—'} of ${rd.total ?? '—'} in place`)}`));
      if (r.urgency?.label) out.push(row('Urgency', clean(r.urgency.label)));
      const people: any[] = r.people ?? [], structures: any[] = r.structures ?? [];
      if (people.length) out.push(...wrap(people.map((p) => `${clean(p.pseudonym)}${p.age ? ` ${p.age}` : ''}${p.domicile_cc ? ` (${clean(p.domicile_cc)})` : ''}`).join(' · '), w - L).map((l, i) => row(i ? '' : 'People', l)));
      if (structures.length) out.push(...wrap(structures.map((s) => `${clean(s.pseudonym)}, ${clean(s.type).toLowerCase()}${s.jurisdiction ? ` (${clean(s.jurisdiction)})` : ''}`).join(' · '), w - L).map((l, i) => row(i ? '' : 'Structures', l)));
      const gaps: any[] = r.material_gaps ?? [];
      if (gaps.length) {
        out.push('', P('dim', `MISSING · ${plural(gaps.length, 'material gap')}`));
        for (const g of gaps) out.push(...wrap(clean(g.label), w - 2).map((l, i) => `${i ? ' ' : P('down', '✕')} ${l}`));
      }
      const sig: any[] = (r.signals ?? []).slice(0, 4);
      if (sig.length) {
        out.push('', P('dim', 'WHAT WEIGHS MOST'));
        for (const s of sig) out.push(...wrap(clean(s.signal), w - 2).map((l, i) => `${i ? ' ' : P('warn', '·')} ${l}`), ...wrap(clean(s.recommendation), w - 2).map((l) => `  ${P('dim', l)}`));
      }
      out.push('');
    }
    const t = c.totals ?? {}, items: any[] = c.items ?? [];
    out.push(row('Checklist', `${P('up', `${t.confirmed ?? 0} confirmed`)} · ${P(t.open ? 'warn' : 'dim', `${t.open ?? 0} open`)} · ${P('dim', `${t.not_relevant ?? 0} not relevant`)}`));
    for (const g of c.groups ?? []) {
      out.push('', `${P.bold(words(g.group))}  ${P('dim', `${g.confirmed} of ${g.confirmed + g.open}`)}`);
      for (const i of items.filter((x) => x.group === g.group)) {
        const [glyph, tone, word] = ITEM[i.status] ?? ITEM.open;
        const tail = i.status === 'confirmed' && i.confirmed_at ? `  ${ymd(i.confirmed_at)}` : i.status === 'not_relevant' ? `  ${word}` : '';
        out.push(...wrap(clean(i.label) + tail, w - 2).map((l, k) => `${k ? ' ' : P(tone, glyph)} ${i.status === 'open' ? l : P('dim', l)}`));
      }
    }
    out.push('', ...para('Open means nobody has ticked it yet, not that it is missing. It is ticked on the Legacy page of your Antevo desk. This reads the file, not the law.', w, P, 'dim'));
    return out.map((l) => cut(l, w));
  },
  footer: (d) => foot(d, d.c?.as_of ?? d.r?.as_of),
};

const STEP: Record<string, [string, Tone, string]> = {
  ready: ['●', 'up', 'ready'], blocked: ['✕', 'down', 'blocked'], not_confirmed: ['?', 'warn', 'not confirmed'], not_recorded: ['·', 'dim', 'not recorded'],
};

const rehr: PanelDef = {
  code: 'REHR', title: 'The first thirty days', takes: 'nothing', kind: 'account',
  about: 'a rehearsal if the principal could not act: who is called, what can be reached, what can be paid',
  async load(env) {
    const r = await legacy(env, 'run_succession_rehearsal');
    return { r, household: who(env), source: src(r) };
  },
  render(d, w, _h, P) {
    const r = d.r, out: string[] = [];
    if (r.status === 'no_family_record') return para(r.human_message, w, P, 'dim');
    const t = r.totals ?? {};
    out.push(...wrap(clean(r.headline), w).map((l) => P.bold(P(t.blocked ? 'down' : t.not_confirmed || t.not_recorded ? 'warn' : 'up', l))));
    const tally = Object.entries(STEP).map(([k, [g, tone, word]]) => [`${g} ${t[k] ?? 0} ${word}`, t[k] ? tone : 'dim'] as [string, Tone]);
    const oneLine = tally.map(([x]) => x).join('   ').length <= w;
    for (const part of oneLine ? [tally] : [tally.slice(0, 2), tally.slice(2)]) out.push(cut(part.map(([x, tone]) => P(tone, x)).join('   '), w));
    for (const st of r.stages ?? []) {
      out.push('', `${P.bold(P('accent', clean(st.title)))}  ${P('dim', clean(st.question))}`);
      for (const s of st.steps ?? []) {
        const [g, tone, word] = STEP[s.status] ?? STEP.not_recorded;
        out.push(cut(`${P(tone, g)} ${clean(s.label)}  ${P(tone, word)}`, w), ...wrap(clean(s.detail), w - 2).map((l) => `  ${P('dim', l)}`));
      }
      if (st.note) out.push(...wrap(clean(st.note), w - 2).map((l) => `  ${P('dim', l)}`));
    }
    const n = (r.to_confirm ?? []).length;
    if (n) out.push('', ...para(`${plural(n, 'checklist item')} ${n === 1 ? 'is' : 'are'} not confirmed yet. Tick the ones that are in place on the Legacy page of your Antevo desk${r.confirm_url ? `: ${clean(r.confirm_url)}` : ''}.`, w, P, 'warn'));
    out.push('', ...para(`Blocked means Antevo can see the gap. Not confirmed means nobody has ticked it yet. ${clean(r.note ?? 'It tests the file, not the law.')}`, w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d, d.r?.as_of),
};

const docs: PanelDef = {
  code: 'DOCS', title: 'Your documents', takes: 'nothing', kind: 'account',
  about: 'what is in the vault by domain, with each document\'s status. Names only: the contents are never read',
  async load(env) {
    const r = await wealth(env, 'list_documents', { limit: '200' });
    return { r, household: who(env), source: src(r) };
  },
  render(d, w, h, P) {
    const items: any[] = d.r.items ?? [];
    if (!items.length) return para('No documents in the vault yet. They are added on your Antevo desk. The terminal shows names and status only, never what is inside.', w, P, 'dim');
    const by = new Map<string, number>();
    for (const i of items) by.set(clean(i.domain || 'other'), (by.get(clean(i.domain || 'other')) ?? 0) + 1);
    const sealed = items.filter((i) => i.sealed).length, bw = Math.max(4, Math.min(24, w - 30));
    const out = [`${P.bold(plural(items.length, 'document'))}${sealed ? P('dim', ` · ${sealed} sealed`) : ''}`, ''];
    for (const [k, n] of [...by].sort((a, b) => b[1] - a[1])) out.push(`${fit(words(k), 14)}${P('accent', bar(n / items.length, bw))} ${rfit(String(n), 4)}`);
    const dom = w >= 84, tw = Math.max(9, w - (dom ? 42 : 30));
    out.push('', P('dim', `${fit('Added', 12)}${fit('Document', tw)}${dom ? fit('Domain', 12) : ''}${rfit('Size', 9)}`));
    for (const i of items.slice(0, Math.max(3, h - out.length - 2))) {
      out.push(cut(`${P('dim', fit(ymd(i.created_at), 12))}${fit(clean(i.title || i.filename), tw - 1)} ${dom ? P('dim', fit(words(i.domain ?? ''), 12)) : ''}${P('dim', rfit(size(i.size_bytes), 9))}${i.sealed ? P('accent', '  sealed') : ''}${i.status && i.status !== 'ACTIVE' ? P('warn', `  ${clean(i.status).toLowerCase()}`) : ''}`, w));
    }
    out.push('', ...para('File names and status only. The contents stay in the vault and are never read here.', w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d),
};

const fam: PanelDef = {
  code: 'FAM', title: 'Family and structures', takes: 'nothing', kind: 'account',
  about: 'the people, companies, trusts and foundations around the household, and the mandates in place',
  async load(env) {
    const r = await wealth(env, 'list_family');
    return { r, household: who(env), source: src(r) };
  },
  render(d, w, _h, P) {
    const es: any[] = d.r.entities ?? [], rels: any[] = d.r.relationships ?? [], ms: any[] = d.r.mandates ?? [], out: string[] = [];
    if (!es.length) return para('No people or structures are recorded for this household yet.', w, P, 'dim');
    const name = new Map(es.map((e) => [e.entity_id, clean(e.label)]));
    const people = es.filter((e) => e.type === 'PERSON'), others = es.filter((e) => e.type !== 'PERSON');
    const line = (e: any) => `${P.bold(fit(clean(e.label), 16))}${P('dim', [e.type === 'PERSON' ? '' : words(e.type), e.age ? `age ${e.age}` : '', e.nationality_cc ? `national of ${clean(e.nationality_cc)}` : '', e.domicile_country_cc ? `${e.type === 'PERSON' ? 'lives in' : 'in'} ${clean(e.domicile_country_cc)}` : ''].filter(Boolean).join(' · ') || 'nothing more recorded')}`;
    out.push(P('dim', `PEOPLE · ${people.length}`), ...people.map(line));
    if (others.length) out.push('', P('dim', `STRUCTURES · ${others.length}`), ...others.map(line));
    out.push('', P('dim', `HOW THEY CONNECT · ${rels.length}`));
    if (!rels.length) out.push(P('dim', 'No links between them are recorded.'));
    for (const r of rels) out.push(`${name.get(r.from_entity_id) ?? 'Someone'} ${P('dim', '→')} ${P('accent', clean(r.relationship_type).toLowerCase().replace(/_/g, ' '))} ${P('dim', '→')} ${name.get(r.to_entity_id) ?? 'someone'}${typeof r.percent === 'number' ? P('dim', `  ${r.percent}%`) : ''}`);
    out.push('', P('dim', `MANDATES · ${ms.length}`));
    if (!ms.length) out.push(P('dim', 'No power of attorney, executor or trustee mandate is recorded.'));
    for (const m of ms) out.push(`${fit(words(m.mandate_type), 22)}${P('dim', `${clean(m.grantee_type ?? '').toLowerCase()} · ${clean(m.status ?? '').toLowerCase()}${m.starts_at ? ` · from ${ymd(m.starts_at)}` : ''}${m.ends_at ? ` to ${ymd(m.ends_at)}` : ''}`)}`);
    out.push('', ...para('People are shown by the stand-in labels Antevo gives them, never by name.', w, P, 'dim'));
    return out.map((l) => cut(l, w));
  },
  footer: (d) => foot(d),
};

const goal: PanelDef = {
  code: 'GOAL', title: 'Your goals', takes: 'nothing', kind: 'account',
  about: 'each goal against where it stands today',
  async load(env) {
    const r = await wealth(env, 'list_goals');
    return { r, household: who(env), source: src(r) };
  },
  render(d, w, _h, P) {
    const items: any[] = d.r.items ?? [], out: string[] = [];
    if (!items.length) return para('None recorded. Goals are set on your Antevo desk; each one then shows here against where it stands.', w, P, 'dim');
    const bw = Math.max(8, Math.min(40, w - 24));
    for (const g of items) {
      const f = typeof g.progress_pct === 'number' ? g.progress_pct / 100 : g.target_amount ? (g.current_amount ?? 0) / g.target_amount : 0, ccy = clean(g.target_currency);
      const tone: Tone = /behind|risk/i.test(String(g.status)) ? 'warn' : /ahead|track|achiev|complete/i.test(String(g.status)) ? 'up' : 'fg';
      out.push(cut(`${P.bold(clean(g.goal_name))}  ${P('dim', words(g.goal_type ?? ''))}${g.target_date ? P('dim', ` · by ${ymd(g.target_date)}`) : ''}`, w));
      out.push(`${P(tone, bar(Math.min(1, Math.max(0, f)), bw))} ${P.bold(pc(f, 0))}  ${P(tone, words(g.status ?? ''))}`);
      out.push(...wrap(`${money(g.current_amount, ccy)} of ${money(g.target_amount, ccy)}${typeof g.gap_amount === 'number' && g.gap_amount > 0 ? ` · ${money(g.gap_amount, ccy)} to go` : ''}${typeof g.months_ahead_behind === 'number' && g.months_ahead_behind ? ` · ${plural(Math.abs(g.months_ahead_behind), 'month')} ${g.months_ahead_behind > 0 ? 'ahead' : 'behind'}` : ''}`, w).map((l) => P('dim', l)), '');
    }
    return out;
  },
  footer: (d) => foot(d, d.r?.as_of),
};

const prop: PanelDef = {
  code: 'PROP', title: 'Your property', takes: 'nothing', kind: 'account',
  about: 'each property and other real asset recorded, with what it brings in and what it costs',
  async load(env) {
    const [a, e] = await Promise.all([wealth(env, 'list_real_assets'), wealth(env, 'get_real_asset_economics')]);
    return { a, e, household: who(env), source: src(a) };
  },
  render(d, w, _h, P) {
    const eco: any[] = d.e.items ?? [], listed = new Map<string, any>((d.a.items ?? []).map((x: any) => [x.real_asset_id, x]));
    const rows = eco.length ? eco : [...listed.values()], out: string[] = [];
    if (!rows.length) return para('No property, vessel, aircraft, art or collection is recorded in this book.', w, P, 'dim');
    const wide = w >= 96, nw = Math.max(12, Math.min(30, w - (wide ? 70 : 42)));
    out.push(P('dim', cut(`${fit('', nw)}${rfit('value', 20)}${wide ? `${rfit('brings in', 14)}${rfit('costs', 14)}` : ''}${rfit('net a year', 14)}${rfit('yield', 8)}`, w)));
    for (const r of rows) {
      const x = listed.get(r.real_asset_id) ?? {}, cost = (r.annual_operating_cost ?? 0) + (r.annual_carrying_cost ?? 0), ccy = clean(r.currency);
      out.push(cut(`${P.bold(fit(clean(r.name), nw - 1))} ${rfit(money(r.current_value, ccy), 20)}${wide ? `${rfit(money(r.annual_revenue), 14)}${rfit(money(cost ? -cost : 0), 14)}` : ''}${P.sign(r.net_cashflow, rfit(money(r.net_cashflow), 14))}${rfit(typeof r.net_yield_pct === 'number' ? `${r.net_yield_pct.toFixed(1)}%` : '—', 8)}`, w));
      out.push(P('dim', cut(`  ${[words(r.subtype || r.asset_class), clean(x.location ?? ''), clean(x.country_iso2 ?? ''), x.value_as_of ? `valued ${ymd(x.value_as_of)}` : ''].filter(Boolean).join(' · ')}`, w)));
    }
    const tot = Object.entries(d.e.totals_by_currency ?? {}) as [string, any][];
    if (tot.length) out.push('', ...tot.flatMap(([ccy, t]) => para(`All, in ${clean(ccy)}: brings in ${money(t.revenue)} a year, costs ${money((t.operating_cost ?? 0) + (t.carrying_cost ?? 0))}, leaves ${money(t.net)}.`, w, P)));
    out.push('', ...para('Values are the ones recorded for each asset, in its own currency, with the date they were set.', w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d),
};

const SEV: Record<string, [string, Tone]> = { CRITICAL: ['▲', 'down'], WARNING: ['▲', 'warn'], INFO: ['·', 'dim'] };

const alert: PanelDef = {
  code: 'ALERT', title: 'Your alerts', takes: 'nothing', kind: 'account',
  about: 'the latest unread alerts on what is held: its kind, how serious it is and when it fired',
  async load(env) {
    const r = await wealth(env, 'get_unread_alerts');
    return { r, household: who(env), source: src(r) };
  },
  render(d, w, h, P) {
    const items: any[] = d.r.items ?? [];
    if (!items.length) return [P('dim', 'None unread.')];
    // The same alert on several portfolios is one line with a count.
    const by = new Map<string, any>();
    for (const i of [...items].sort((a, b) => String(b.fired_at).localeCompare(String(a.fired_at)))) {
      const k = `${i.severity}|${i.kind}|${i.summary}`, had = by.get(k);
      if (had) had.n++; else by.set(k, { ...i, n: 1 });
    }
    const crit = items.filter((i) => i.severity === 'CRITICAL').length;
    const out = [`${P.bold(`${d.r.total ?? items.length} unread`)}${P('dim', ` · the latest ${items.length} here${crit ? `, ${crit} of them critical` : ''}`)}`, ''];
    for (const i of [...by.values()].slice(0, Math.max(3, h - 4))) {
      const [g, tone] = SEV[clean(i.severity).toUpperCase()] ?? SEV.INFO;
      const times = i.n > 1 ? `  ×${i.n}` : '', lead = w >= 96 ? P('dim', fit(`${day(i.fired_at)} ${clean(i.fired_at).slice(11, 16)}`, 18)) : '', kind = w >= 96 ? P('dim', fit(clean(i.kind).toLowerCase(), 11)) : '';
      out.push(`${cut(`${P(tone, g)} ${lead}${P(tone, fit(clean(i.severity).toLowerCase(), 9))}${kind}${clean(i.summary).replace(/'/g, '')}`, w - times.length)}${P('dim', times)}`);
    }
    out.push('', ...para('Alerts are read and cleared on your Antevo desk. PLAN shows the limits behind them, portfolio by portfolio.', w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d, d.r?.items?.[0]?.fired_at),
};

/** "UCITS: Position NESN.SW is 21.6% (limit: 10%)" → "UCITS: Position NESN.SW". The figures are drawn, not repeated. */
export const ruleName = (rule: unknown) => clean(rule).replace(/\s+is\s+[\d.]+%\s*\(limit:\s*[\d.]+%\)\s*$/i, '')
  .replace(/\s+sum to\s+[\d.]+%\s*\(limit:\s*[\d.]+%\)\s*$/i, ', added up').replace(/>(\d)/, 'above $1').replace(/'/g, '');

const plan: PanelDef = {
  code: 'PLAN', title: 'Against your plan', takes: 'nothing', kind: 'account',
  about: 'the limits each portfolio has crossed, how far, and since when',
  async load(env) {
    const [b, dr] = await Promise.allSettled([wealth(env, 'get_open_breaches'), wealth(env, 'get_drift_snapshot')]);
    if (b.status === 'rejected') throw b.reason;
    return { b: b.value, names: dr.status === 'fulfilled' ? (dr.value?.items ?? []) : [], household: who(env), source: src(b.value) };
  },
  render(d, w, h, P) {
    const items: any[] = d.b.items ?? [];
    if (!items.length) return [P('up', 'No limit is crossed in any portfolio.')];
    const nameOf = new Map<string, string>(d.names.map((p: any) => [p.portfolio_id, clean(p.portfolio_name).replace(/^Model — /, '')]));
    const groups = new Map<string, any[]>();
    for (const i of items) groups.set(i.portfolio_id, [...(groups.get(i.portfolio_id) ?? []), i]);
    const hard = items.filter((i) => i.severity === 'hard_breach').length;
    const out = [`${P.bold(plural(items.length, 'limit'))} crossed in ${plural(groups.size, 'portfolio')}: ${P('down', `${hard} hard`)} · ${P('warn', `${items.length - hard} soft`)}`];
    const bw = Math.max(8, Math.min(30, w - 52)), each = Math.max(2, Math.floor((h - 4) / groups.size) - 3);
    let n = 0;
    for (const [id, rows] of groups) {
      n++;
      rows.sort((a, b) => Number(b.severity === 'hard_breach') - Number(a.severity === 'hard_breach') || (b.magnitude / (b.limit || 1)) - (a.magnitude / (a.limit || 1)));
      const hd = rows.filter((r) => r.severity === 'hard_breach').length;
      out.push('', `${P.bold(P('accent', nameOf.get(id) ?? `Portfolio ${n}`))}  ${P('dim', `${hd} hard · ${rows.length - hd} soft`)}`);
      for (const r of rows.slice(0, each)) {
        const tone: Tone = r.severity === 'hard_breach' ? 'down' : 'warn';
        out.push(cut(`${P(tone, scale((r.magnitude ?? 0) * 100, 0, 100, bw, [(r.limit ?? 0) * 100]))} ${P.bold(P(tone, rfit(pc(r.magnitude), 6)))} ${P('dim', fit(`limit ${pc(r.limit, 0)}`, 10))} ${ruleName(r.rule)}`, w));
      }
      if (rows.length > each) out.push(P('dim', `and ${rows.length - each} more`));
    }
    out.push('', ...para('Each bar is where the portfolio stands; the mark is the limit set for it. Hard limits come from the rule set applied to the portfolio, soft ones from its guidelines. This describes the gap. It does not say what to do about it.', w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d, d.b?.items?.[0]?.fired_at),
};

/** "100", "50bp", "0.5%" → basis points. One hundred when nothing usable is typed. */
export function basisPoints(arg: string): number {
  const m = /-?\d+(?:\.\d+)?/.exec(arg ?? '');
  if (!m) return 100;
  const x = Math.abs(parseFloat(m[0]));
  return Math.min(1000, Math.max(1, Math.round(/%/.test(arg) ? x * 100 : x)));
}

const rate: PanelDef = {
  code: 'RATE', title: 'If rates move', takes: 'maybe', kind: 'account',
  about: 'what a rate move you name would add to or take off a loan\'s yearly interest: RATE 100 is one percentage point',
  async load(env, arg) {
    const r = await wealth(env, 'list_facilities');
    return { r, bp: basisPoints(arg), household: who(env), source: src(r) };
  },
  render(d, w, _h, P) {
    const items: any[] = d.r.items ?? [], bp: number = d.bp, out: string[] = [];
    if (!items.length) return [P('dim', 'No loans are recorded in this book.')];
    for (const f of items) {
      const t = f.terms ?? {}, x = t.extras ?? {}, ccy = clean(f.currency), owed = f.outstanding_balance ?? 0, r0 = f.interest_rate ?? 0;
      const variable = /VARIABLE|FLOAT/i.test(String(t.rate_type ?? x.rate_type ?? ''));
      out.push(cut(`${P.bold(clean(t.lender_name ?? 'Loan'))}  ${P('dim', clean(f.facility_type).toLowerCase())}  ${money(owed, ccy)} ${P('dim', 'owed')}`, w));
      out.push(...para(`${variable ? 'Variable' : 'Fixed'} rate, ${pc(r0, 2)} today${x.index_name ? ` (${clean(x.index_name)}${typeof x.spread_bps === 'number' ? ` plus ${(x.spread_bps / 100).toFixed(2)} points` : ''})` : ''}${f.maturity_date ? ` · runs to ${ymd(f.maturity_date)}` : ''}`, w, P, 'dim'));
      if (!variable) { out.push(...para('The rate is fixed, so a move in rates does not change this loan\'s interest while it runs.', w, P), ''); continue; }
      const c = w >= 70 ? [22, 8, 20, 18] : [16, 7, 17, 13], full = w >= 70;
      out.push('', P('dim', `${fit('', c[0])}${rfit('rate', c[1])}${rfit(full ? 'interest a year' : 'a year', c[2])}${rfit('change', c[3])}`));
      for (const [label, move] of [[`Rates ${(bp / 100).toFixed(2)} points lower`, -bp], ['Today', 0], [`Rates ${(bp / 100).toFixed(2)} points higher`, bp]] as [string, number][]) {
        const rr = r0 + move / 10_000, cost = owed * rr, diff = owed * move / 10_000;
        const lineText = `${fit(label.replace('Rates ', '').replace(' points', ' pts'), c[0])}${rfit(pc(rr, 2), c[1])}${rfit(money(cost, full ? ccy : ''), c[2])}`;
        out.push(cut(move ? `${lineText}${P(move > 0 ? 'down' : 'up', rfit(`${move > 0 ? '+' : ''}${money(diff)}`, c[3]))}` : P.bold(lineText), w));
      }
      out.push('');
    }
    out.push(...para(`Worked out from the amount owed today: the amount times the rate, with nothing else changed. Type RATE 50 for half a point. It says nothing about where rates will go.`, w, P, 'dim'));
    return out;
  },
  footer: (d) => foot(d),
};

export const ESTATE: PanelDef[] = [succ, rehr, docs, fam, goal, prop, alert, plan, rate];
