/** Reading: everything a year's consolidation and Pillar Two calculation need, and the two results. */
import { type Account, type Company, consolidate, type Holding } from "../lib/consolidation/engine.ts";
import { zeros } from "../lib/matrix.ts";
import { type CostMethod, type Holding as Judgement, judgeHolding, type Movement, pillar2Lots } from "../lib/shares.ts";
import { ofEstablishment, type P2Tag } from "../lib/events/types.ts";
import { type AdjustmentLine, globe, type GlobeResult, type LedgerLine } from "../lib/pillar2/globe.ts";
import { definition, type ElectionKey, type ElectionRecord, isElected, sameTarget, type Target } from "../lib/pillar2/elections.ts";
import type { ItemCode } from "../lib/pillar2/items.ts";
import { type Figures, groupSafeHarbour, type JurisdictionInputs, safeHarbours, type UnitCarry } from "../lib/pillar2/safe-harbours.ts";
import { analyse, type EntityFlags, type JurisdictionLaw } from "../lib/pillar2/structure.ts";
import { MINIMUM_RATE, topUp, utpr } from "../lib/pillar2/topup.ts";
import type { Database, Queryable } from "./client.ts";
import { insertEntry } from "./ledger.ts";

export interface Entity extends Company {
  jurisdiction: string;
  /** The number the information return identifies it by, and the kind of that number. */
  tin: string | null;
  tinType: string;
  excludedType: string | null;
  excluded: boolean;
  investment: boolean;
  flowThrough: boolean;
  pe: boolean;
  employees: number;
}
export interface Rule extends JurisdictionLaw {
  jurisdiction: string;
  name: string;
}

/** The companies of a year, or all of them. */
export const listEntities = (db: Queryable, year: number | null = null) => db.query<Entity>(
  `select id, code, name, currency, jurisdiction, controller_id as "controllerId", is_upe as "isUpe", equity_method as "equityMethod",
          is_excluded as excluded, is_investment as investment, is_flow_through as "flowThrough", is_pe as pe, employees::float8 as employees,
          tin, tin_type as "tinType", excluded_type as "excludedType"
   from entities where $1::int is null or coalesce(first_year, 0) <= $1 order by id`, [year]);
export const listAccounts = (db: Queryable) => db.query<Account>("select code, name, category, translation, role from accounts order by code");
export const listHoldings = (db: Queryable, year: number) => db.query<Holding & { id: number }>(
  `select id, holder_id as "holderId", investee_id as "investeeId", ratio::float8 as ratio, net_assets_acquired::float8 as "netAssetsAcquired",
          investee_rate::float8 as "investeeRate", holder_rate::float8 as "holderRate" from holdings where fiscal_year = $1 order by id`, [year]);
export const listRules = (db: Queryable, year: number) => db.query<Rule>(
  `select jurisdiction, name, iir, qiir, domestic_iir as "domesticIir", self_iir as "selfIir", qutpr, qdmtt
   from jurisdiction_rules where fiscal_year = $1 order by jurisdiction`, [year]);
export const listRates = (db: Queryable, year: number) => db.query<{ currency: string; average: number; closing: number }>(
  "select currency, average::float8 as average, closing::float8 as closing from fx_rates where fiscal_year = $1 order by currency", [year]);

export const listElections = (db: Queryable) => db.query<ElectionRecord>(
  `select id, election, jurisdiction, entity_id as "entityId", election_year as "electionYear", revocation_year as "revocationYear"
   from p2_election_records order by election_year, id`);

interface Posted {
  entityId: number;
  account: string;
  partnerId: number | null;
  amount: number;
  p2Tag: P2Tag | null;
  p2Amount: number | null;
  opening: boolean;
}

export async function loadYear(db: Queryable, year: number) {
  const [settings] = await db.query<{ name: string; currency: string; costMethod: CostMethod }>(`select group_name as name, group_currency as currency, share_cost_method as "costMethod" from settings`);
  const [fiscalYear] = await db.query<{ year: number; closed: boolean; initialPhase: boolean }>(
    `select year, closed, initial_phase as "initialPhase" from fiscal_years where year = $1`, [year]);
  if (!settings || !fiscalYear) throw new Error(`${year}년 자료가 없습니다.`);
  const entities = await listEntities(db, year), accounts = await listAccounts(db), holdings = await listHoldings(db, year);
  const rules = await listRules(db, year), rates = await listRates(db, year);
  const lines = await db.query<Posted>(
    `select e.entity_id as "entityId", l.account_code as account, l.partner_id as "partnerId", sum(l.amount)::float8 as amount,
            l.p2_tag as "p2Tag", sum(l.p2_amount)::float8 as "p2Amount", e.source = 'opening' as opening
     from journal_lines l join journal_entries e on e.id = l.entry_id
     where e.fiscal_year = $1 and e.status = 'posted'
     group by e.entity_id, l.account_code, l.partner_id, l.p2_tag, l.p2_amount is null, abs(l.p2_amount) > abs(l.amount), e.source = 'opening'
     order by 1, 2`, [year]);
  const historical = await db.query<{ id: number; account: string; amount: number }>(
    "select entity_id as id, account_code as account, amount::float8 as amount from historical_equity where fiscal_year = $1", [year]);
  const inventory = await db.query<{ sellerId: number; buyerId: number; opening: number; closing: number; taxRate: number }>(
    `select seller_id as "sellerId", buyer_id as "buyerId", opening::float8 as opening, closing::float8 as closing, tax_rate::float8 as "taxRate"
     from inventory_profits where fiscal_year = $1`, [year]);
  // They count while their event stands: a reversed, cancelled or unapproved event brings none.
  const adjustments = await db.query<{ eventId: number | null; entryId: number | null; sourceId: number; entityId: number; item: ItemCode; amount: number; election: ElectionKey | null; assumed: string | null }>(
    `select a.event_id as "eventId", a.entry_id as "entryId", coalesce(b.entity_id, j.entity_id) as "sourceId", a.entity_id as "entityId", a.item, a.amount::float8 as amount, a.election, a.assumed
     from p2_adjustments a left join business_events b on b.id = a.event_id left join journal_entries j on j.id = a.entry_id
     where (b.fiscal_year = $1 and b.status in ('posted', 'no_entry')) or (j.fiscal_year = $1 and j.status = 'posted') order by a.id`, [year]);
  const elections = await listElections(db);
  const [yearInputs = { eurRate: null, upeTaxRate: null, inScope: true }] = await db.query<{ eurRate: number | null; upeTaxRate: number | null; inScope: boolean }>(
    `select in_scope as "inScope", eur_rate::float8 as "eurRate", upe_tax_rate::float8 as "upeTaxRate" from p2_year_inputs where fiscal_year = $1`, [year]);
  const jurisdictionInputs = await db.query<JurisdictionInputs>(
    `select jurisdiction, once_out as "onceOut", cbcr_revenue::float8 as "cbcrRevenue", cbcr_profit::float8 as "cbcrProfit", cbcr_tax::float8 as "cbcrTax",
            revenue_1::float8 as revenue1, income_1::float8 as income1, revenue_2::float8 as revenue2, income_2::float8 as income2, fanil_1::float8 as fanil1, fanil_2::float8 as fanil2
     from p2_jurisdiction_inputs where fiscal_year = $1`, [year]);
  const securities = await db.query<{ id: number; name: string; issued: number }>("select id, name, issued_shares::float8 as issued from securities order by id");
  const movements = await db.query<Movement & { id: number; entityId: number; securityId: number; eventId: number | null }>(
    `select m.id, m.entity_id as "entityId", m.security_id as "securityId", m.event_id as "eventId", m.kind, m.moved_on::text as date,
            m.shares::float8 as shares, m.amount::float8 as amount
     from share_movements m left join business_events b on b.id = m.event_id
     where (b.id is null or b.status <> 'void') and extract(year from m.moved_on) <= $1 order by m.moved_on, m.id`, [year]);
  // Lines the system used to judge by itself, in years closed since. Now a person chooses: see holdings.ts.
  const byHolding = await db.query<{ eventId: number; entityId: number; securityId: number; date: string; description: string; role: string; amount: number }>(
    `select b.id as "eventId", b.entity_id as "entityId", (b.payload ->> 'security')::int as "securityId", b.event_date::text as date, b.description, a.role,
            l.amount::float8 as amount
     from journal_lines l join journal_entries e on e.id = l.entry_id join business_events b on b.id = e.event_id join accounts a on a.code = l.account_code
     where b.fiscal_year = $1 and b.status = 'posted' and e.source = 'event' and l.p2_tag = 'by_holding' and b.payload ? 'security' order by b.event_date, b.id, l.line_no`, [year]);
  return { settings, fiscalYear, securities, movements, byHolding, adjustments, elections, yearInputs, jurisdictionInputs, entities, accounts, holdings, rules, rates, lines, historical, inventory, carry: null as Carry | null, unknownYear: null as number | null };
}
export type YearData = Awaited<ReturnType<typeof loadYear>>;

/** What the Pillar Two calculation of a year hands to the next, by calculation group or tested unit. */
export interface Carry {
  /** Excess Negative Tax Expense Carry-forward (Articles 4.1.5 and 5.2.1). */
  ente: Record<string, number>;
  /** GloBE Loss Deferred Tax Asset (Article 4.5). */
  loss: Record<string, number>;
  units: Record<string, UnitCarry>;
}
/** Currencies of the companies that still need a rate before the group can be calculated. */
export function missingRates(d: YearData): string[] {
  const known = new Set([d.settings.currency, ...d.rates.map((r) => r.currency)]);
  return [...new Set(d.entities.map((e) => e.currency))].filter((c) => !known.has(c));
}
/** A year with what the earlier years of the ledger leave to its Pillar Two calculation, worked out anew each time. */
export async function loadWithCarry(db: Queryable, year: number): Promise<YearData> {
  const earlier = await db.query<{ year: number }>("select year from fiscal_years where year < $1 order by year", [year]);
  let carry: Carry | null = null, unknownYear: number | null = null;
  for (const y of earlier) {
    const d: YearData = { ...await loadYear(db, y.year), carry };
    if (d.entities.length < 2) continue; // no group yet
    if (missingRates(d).length) { carry = null; unknownYear = y.year; } else carry = pillar2(d).carry;
  }
  return { ...await loadYear(db, year), carry, unknownYear };
}

export function consolidation(d: YearData) {
  return consolidate({
    groupCurrency: d.settings.currency,
    companies: d.entities, holdings: d.holdings, accounts: d.accounts,
    rates: Object.fromEntries(d.rates.map((r) => [r.currency, r])),
    historical: Object.fromEntries(d.historical.map((h) => [`${h.id}|${h.account}`, h.amount])),
    // Income of a permanent establishment in the books of its main entity names the establishment, but is no transaction with it.
    balances: d.lines.map(({ entityId, account, partnerId, amount, opening, p2Tag }) => ({ entityId, account, partnerId: ofEstablishment(p2Tag) ? null : partnerId, amount, opening })),
    inventory: d.inventory,
  });
}

/** Whether an election is in force this year. */
export const electedIn = (d: YearData, key: ElectionKey, target: Partial<Target>) =>
  isElected(d.elections, d.fiscalYear.year, key, { jurisdiction: null, entityId: null, ...target });
/** The companies with Article 1.5.3 applied: an Excluded Entity can be treated as a Constituent Entity. */
const members = (d: YearData): Entity[] => d.entities.map((e) => (e.excluded && electedIn(d, "1.5.3", { entityId: e.id }) ? { ...e, excluded: false } : e));

export interface HoldingResult {
  eventId: number; entityId: number; securityId: number; date: string; description: string;
  /** Amounts of the event in the currency of the company. */
  dividend: number; tax: number; gain: number;
  judgement: Judgement;
}
/** The holding of a company at a date, together with what the rest of the group holds. A sale is judged on what was held before it. */
export function holdingAt(d: YearData, at: { entityId: number; securityId: number; date: string; eventId: number }) {
  const inGroup = members(d).filter((e) => !e.equityMethod && !e.excluded).map((e) => e.id);
  const sold = d.movements.find((m) => m.kind === "dispose" && m.eventId === at.eventId);
  const until = (entityId: number) => d.movements.filter((m) => m.entityId === entityId && m.securityId === at.securityId && (m.date < at.date || (m.date === at.date && !(sold && m.id >= sold.id))));
  const group = inGroup.includes(at.entityId) ? inGroup : [at.entityId];
  const includePortfolio = electedIn(d, "3.2.1b", { entityId: at.entityId });
  return {
    includePortfolio,
    judgement: judgeHolding(until(at.entityId), group.map(until), d.securities.find((s) => s.id === at.securityId)!.issued, at.date, includePortfolio),
    holders: group.map((id) => ({ name: d.entities.find((e) => e.id === id)!.name, shares: pillar2Lots(until(id)).reduce((s, l) => s + l.shares, 0) })).filter((h) => h.shares > 0),
  };
}
/** The events of a closed year that were judged by the system, each on the holding at its date. */
export function judgeHoldings(d: YearData): HoldingResult[] {
  const out = new Map<number, HoldingResult>();
  for (const l of d.byHolding) {
    let h = out.get(l.eventId);
    if (!h) {
      h = {
        eventId: l.eventId, entityId: l.entityId, securityId: l.securityId, date: l.date, description: l.description, dividend: 0, tax: 0, gain: 0,
        judgement: holdingAt(d, l).judgement,
      };
      out.set(l.eventId, h);
    }
    if (l.role === "dividend_income") h.dividend -= l.amount;
    else if (l.role === "current_tax") h.tax += l.amount;
    else h.gain -= l.amount;
  }
  return [...out.values()];
}

export function pillar2(d: YearData) {
  const at = new Map(d.entities.map((e, i) => [e.id, i]));
  const n = d.entities.length;
  const X0 = zeros(n), C0 = zeros(n);
  for (const h of d.holdings) X0[at.get(h.holderId)!][at.get(h.investeeId)!] = h.ratio;
  d.entities.forEach((e, j) => e.controllerId !== null && (C0[at.get(e.controllerId)!][j] = 1));
  const law: Record<string, JurisdictionLaw> = Object.fromEntries(d.rules.map((r) => [r.jurisdiction, r]));
  const flags: EntityFlags[] = members(d).map((e) => ({ ...e, id: e.code, upe: e.isUpe }));
  const structure = analyse({ entities: flags, X0, C0, law });

  const rate = (i: number) => {
    const c = d.entities[i].currency;
    if (c === d.settings.currency) return 1;
    const r = d.rates.find((x) => x.currency === c);
    if (!r) throw new Error(`${c} 환율이 없습니다.`);
    return r.average;
  };
  const ledger: LedgerLine[] = d.lines.map((l) => {
    const r = rate(at.get(l.entityId)!);
    return { ...l, amount: l.amount * r, p2Amount: l.p2Amount === null ? null : l.p2Amount * r };
  });
  const elected = (entityId: number, key: ElectionKey) => electedIn(d, key, { jurisdiction: d.entities[at.get(entityId)!].jurisdiction });
  const adjustments: AdjustmentLine[] = d.adjustments
    .filter((a) => !a.election || elected(a.entityId, a.election))
    .map((a) => ({ ...a, amount: a.amount * rate(at.get(a.sourceId)!) }));
  const holdings = judgeHoldings(d);
  for (const h of holdings) {
    const r = rate(at.get(h.entityId)!), out = (item: ItemCode, amount: number) => adjustments.push({ entityId: h.entityId, item, amount: amount * r, assumed: null });
    if (h.dividend) out("GIR2002", -h.dividend * h.judgement.excluded);
    if (h.tax) out("GIR2405", -h.tax * h.judgement.excluded);
    if (h.gain && h.judgement.major) out("GIR2003", -h.gain);
  }
  // Article 3.2.8: with the election, unrealised profits between companies of one calculation group leave their income.
  for (const v of d.inventory) {
    const key = structure.groupKey[at.get(v.sellerId)!];
    if (key === null || key !== structure.groupKey[at.get(v.buyerId)!] || !elected(v.sellerId, "3.2.8")) continue;
    adjustments.push({ entityId: v.sellerId, item: "GIR2018", amount: v.opening - v.closing, assumed: null });
  }
  const base = globe(d.entities.map((e) => e.id), d.accounts, ledger, adjustments, d.fiscalYear.year);
  const item = (k: "income" | "covered" | "sbie" | "tangible") => d.entities.map((e) => base.get(e.id)![k]);
  const tests = safeHarbours(structure, {
    year: d.fiscalYear.year, figures: figures(d, ledger, base, structure.alpha), inputs: d.jurisdictionInputs, eurRate: d.yearInputs.eurRate, carry: d.carry?.units,
    elected: (key, jurisdiction) => electedIn(d, key, { jurisdiction }),
  });
  const safe = new Set(tests.flatMap((u) => (u.tcsh.applied || u.deMinimis.applied ? u.members : [])));
  const groupHarbours = { utprsh: groupHarbour(d, "utprsh"), sbs: groupHarbour(d, "sbs") };
  // Article 4.5: no deferred tax; 15% of a loss is kept as an asset and used up by the income of later years.
  const income = item("income"), keys = [...new Set(structure.groupKey.filter((k) => k !== null))];
  const lossElected = (key: string) => electedIn(d, "4.5", { jurisdiction: key.split("|")[0] });
  const loss = Object.fromEntries(keys.filter(lossElected).map((key) => {
    const members = structure.groupKey.flatMap((k, i) => (k === key && !safe.has(i) ? [i] : []));
    const net = members.reduce((s, i) => s + income[i] * structure.alpha[i], 0), opening = d.carry?.loss[key] ?? 0;
    const created = Math.max(-net, 0) * MINIMUM_RATE, used = Math.min(opening, Math.max(net, 0) * MINIMUM_RATE);
    return [key, { opening, created, used, closing: opening + created - used }];
  }));
  const top = topUp(structure, {
    globeIncome: income, law,
    // Article 7.4.3: of the taxes of an Investment Entity, those on the group's share of its income. Taxes allocated to it under 4.3 count in full.
    coveredTax: d.entities.map((e, i) => {
      const g = base.get(e.id)!, own = g.covered - g.allocated - (structure.groupKey[i] && loss[structure.groupKey[i]] ? g.deferred : 0);
      return own * structure.alpha[i] + g.allocated;
    }),
    sbie: item("sbie").map((x, i) => (structure.jur[i] && electedIn(d, "5.3.1", { jurisdiction: structure.jur[i] }) ? 0 : x)),
    safeHarbour: structure.jur.map((_, i) => safe.has(i)),
    group: Object.fromEntries(keys.map((key) => [key, {
      enteElected: electedIn(d, "4.1.5", { jurisdiction: key.split("|")[0] }), entePrior: d.carry?.ente[key], taxAdj: loss[key]?.used,
    }])),
  });
  if (!d.yearInputs.inScope) for (const v of [top.topupTax, top.qdmttTax, ...top.iir, ...top.iirGross]) v.fill(0);
  // Side-by-Side: neither the IIR nor the UTPR applies to the group. What a QDMTT collects stays.
  if (groupHarbours.sbs.applied) for (const m of [top.iir, top.iirGross]) for (const row of m) row.fill(0);
  const undertaxed = utpr(structure, groupHarbours.sbs.applied ? top.topupTax.map(() => 0) : top.topupTax, {
    law, employees: d.entities.map((e) => e.employees), tangible: item("tangible"),
    upeSafeHarbour: groupHarbours.utprsh.applied, initialPhase: d.fiscalYear.initialPhase, created: d.entities.map((e) => e.jurisdiction),
  });
  /** What each company pays itself: a QDMTT on its own share, and the IIR for the companies below it. */
  const payable = d.entities.map((e, i) => ({
    entityId: e.id, qdmtt: top.qdmttTax[i], iir: top.iir[i].reduce((a, b) => a + b, 0), rate: rate(i),
  }));
  const carry: Carry = {
    // A group that was not calculated this year keeps what it had.
    ente: { ...d.carry?.ente, ...Object.fromEntries(top.groups.map((g) => [g.key, g.enteNext])) },
    loss: Object.fromEntries(Object.entries(loss).map(([key, x]) => [key, x.closing])),
    units: Object.fromEntries(tests.map((u) => [u.key, { onceOut: d.yearInputs.inScope && (u.onceOut || !u.tcsh.applied), prior: [u.now.revenue || u.now.income ? u.now : null, u.prior[0]] }])),
  };
  return { structure, base, holdings, tests, groupHarbours, ...top, loss, carry, utpr: undertaxed, payable };
}
export type Pillar2 = ReturnType<typeof pillar2>;

function groupHarbour(d: YearData, key: "utprsh" | "sbs") {
  const upe = d.entities.find((e) => e.isUpe);
  const blocked = groupSafeHarbour(key, { year: d.fiscalYear.year, upeJurisdiction: upe?.jurisdiction ?? null, upeTaxRate: d.yearInputs.upeTaxRate });
  const elected = electedIn(d, key, {});
  return { blocked, elected, applied: elected && !blocked };
}

/** What the safe harbour tests look at, from the books of each company. */
function figures(d: YearData, ledger: LedgerLine[], base: Map<number, GlobeResult>, alpha: number[]): Figures[] {
  const accounts = new Map(d.accounts.map((a) => [a.code, a])), associates = new Set(d.entities.filter((e) => e.equityMethod).map((e) => e.id));
  return d.entities.map((e, i) => {
    const g = base.get(e.id)!, f = { all: 0, dividends: 0, taxes: 0, covered: 0 };
    for (const l of ledger) {
      // The income of a permanent establishment counts where it is, not in whose books it stands.
      if ((ofEstablishment(l.p2Tag) ? l.partnerId : l.entityId) !== e.id) continue;
      const a = accounts.get(l.account)!;
      if (a.category === "revenue") f.all -= l.amount;
      if (a.role === "dividend_income" && l.partnerId !== null && !associates.has(l.partnerId)) f.dividends -= l.amount;
      if (a.role === "current_tax" || a.role === "deferred_tax" || a.role === "p2_tax") f.taxes += l.amount;
      if ((a.role === "current_tax" && l.p2Tag !== "not_covered_tax") || a.role === "deferred_tax") f.covered += l.amount;
    }
    return {
      revenue: f.all - f.dividends, profit: g.fanil + g.transferred + f.taxes - f.dividends,
      // Uncertain tax positions stay out (GIR2408).
      tax: f.covered + g.items.GIR2408, sbie: g.sbie,
      globeRevenue: f.all + Math.min(g.items.GIR2002, 0) + Math.min(g.items.GIR2003, 0), globeIncome: g.income * alpha[i], fanil: g.fanil,
    };
  });
}

/** The Top-up Tax the group pays under all three charging rules. */
export const taxDue = (p: Pillar2) => [...p.qdmttTax, ...p.iir.flat()].reduce((a, b) => a + b, 0) + p.utpr.total;

/** What the group would pay more or less if an election were made this year, or not in force. */
export function effect(d: YearData, now: Pillar2, key: ElectionKey, target: Target): number {
  if (!definition(key).calculated) return 0;
  const year = d.fiscalYear.year;
  const elections = isElected(d.elections, year, key, target)
    ? d.elections.filter((r) => !(r.election === key && sameTarget(r, target)))
    : [...d.elections, { id: 0, election: key, ...target, electionYear: year, revocationYear: null }];
  return taxDue(pillar2({ ...d, elections })) - taxDue(now);
}

/** Drafts the Pillar Two tax of the year in the books of the companies that pay it. Returns the number of drafts. */
export function draftPillar2Entries(db: Database, year: number): Promise<number> {
  return db.transaction(async (tx) => {
    const active = await tx.query(
      `select 1 from journal_entries e where fiscal_year = $1 and source = 'pillar2' and status = 'posted'
       and not exists (select 1 from journal_entries r where r.reverses_id = e.id)`, [year]);
    if (active.length) throw new Error("이미 확정된 필라2 전표가 있습니다. 다시 계산하려면 먼저 역분개해 주세요.");
    await tx.query("delete from journal_entries where fiscal_year = $1 and source = 'pillar2' and status = 'draft'", [year]);
    const d = await loadWithCarry(tx, year);
    const code = (role: string) => d.accounts.find((a) => a.role === role)!.code;
    let n = 0;
    for (const p of pillar2(d).payable) {
      const amount = Math.round(((p.qdmtt + p.iir) / p.rate) * 100) / 100;
      if (amount <= 0) continue;
      const kinds = [p.qdmtt > 0 && "QDMTT", p.iir > 0 && "소득산입규칙"].filter(Boolean).join(", ");
      await insertEntry(tx, {
        entityId: p.entityId, year, date: `${year}-12-31`, description: `필라2 추가세액 (${kinds})`, source: "pillar2",
        lines: [{ account: code("p2_tax"), amount }, { account: code("p2_payable"), amount: -amount }],
      }, false);
      n++;
    }
    return n;
  });
}
