/** Reading: everything a year's consolidation and Pillar Two calculation need, and the two results. */
import { type Account, type Company, consolidate, type Holding } from "../lib/consolidation/engine.ts";
import { zeros } from "../lib/matrix.ts";
import { type CostMethod, type Holding as Judgement, judgeHolding, type Movement } from "../lib/shares.ts";
import type { LegalForm, P2Tag } from "../lib/events/types.ts";
import { type AdjustmentLine, globe, type LedgerLine } from "../lib/pillar2/globe.ts";
import type { ItemCode } from "../lib/pillar2/items.ts";
import { analyse, type EntityFlags, type JurisdictionLaw } from "../lib/pillar2/structure.ts";
import { topUp, utpr } from "../lib/pillar2/topup.ts";
import type { Database, Queryable } from "./client.ts";
import { insertEntry } from "./ledger.ts";

export interface Entity extends Company {
  jurisdiction: string;
  excluded: boolean;
  investment: boolean;
  flowThrough: boolean;
  pe: boolean;
  employees: number;
  legalForm: LegalForm;
}
export interface Rule extends JurisdictionLaw {
  jurisdiction: string;
  name: string;
  cbcrSafeHarbour: boolean;
}

export const listEntities = (db: Queryable) => db.query<Entity>(
  `select id, code, name, currency, jurisdiction, controller_id as "controllerId", is_upe as "isUpe", equity_method as "equityMethod",
          is_excluded as excluded, is_investment as investment, is_flow_through as "flowThrough", is_pe as pe, employees::float8 as employees, legal_form as "legalForm"
   from entities order by id`);
export const listAccounts = (db: Queryable) => db.query<Account>("select code, name, category, translation, role from accounts order by code");
export const listHoldings = (db: Queryable) => db.query<Holding & { id: number }>(
  `select id, holder_id as "holderId", investee_id as "investeeId", ratio::float8 as ratio, net_assets_acquired::float8 as "netAssetsAcquired",
          investee_rate::float8 as "investeeRate", holder_rate::float8 as "holderRate" from holdings order by id`);
export const listRules = (db: Queryable, year: number) => db.query<Rule>(
  `select jurisdiction, name, iir, qiir, domestic_iir as "domesticIir", self_iir as "selfIir", qutpr, qdmtt, cbcr_safe_harbour as "cbcrSafeHarbour"
   from jurisdiction_rules where fiscal_year = $1 order by jurisdiction`, [year]);
export const listRates = (db: Queryable, year: number) => db.query<{ currency: string; average: number; closing: number }>(
  "select currency, average::float8 as average, closing::float8 as closing from fx_rates where fiscal_year = $1 order by currency", [year]);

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
  const [fiscalYear] = await db.query<{ year: number; closed: boolean; upeSafeHarbour: boolean; initialPhase: boolean }>(
    `select year, closed, upe_safe_harbour as "upeSafeHarbour", initial_phase as "initialPhase" from fiscal_years where year = $1`, [year]);
  if (!settings || !fiscalYear) throw new Error(`${year}년 자료가 없습니다.`);
  const entities = await listEntities(db), accounts = await listAccounts(db), holdings = await listHoldings(db);
  const rules = await listRules(db, year), rates = await listRates(db, year);
  const lines = await db.query<Posted>(
    `select e.entity_id as "entityId", l.account_code as account, l.partner_id as "partnerId", sum(l.amount)::float8 as amount,
            l.p2_tag as "p2Tag", sum(l.p2_amount)::float8 as "p2Amount", e.source = 'opening' as opening
     from journal_lines l join journal_entries e on e.id = l.entry_id
     where e.fiscal_year = $1 and e.status = 'posted'
     group by e.entity_id, l.account_code, l.partner_id, l.p2_tag, l.p2_amount is null, e.source = 'opening'
     order by 1, 2`, [year]);
  const historical = await db.query<{ id: number; account: string; amount: number }>(
    "select entity_id as id, account_code as account, amount::float8 as amount from historical_equity where fiscal_year = $1", [year]);
  const inventory = await db.query<{ sellerId: number; buyerId: number; opening: number; closing: number; taxRate: number }>(
    `select seller_id as "sellerId", buyer_id as "buyerId", opening::float8 as opening, closing::float8 as closing, tax_rate::float8 as "taxRate"
     from inventory_profits where fiscal_year = $1`, [year]);
  // They count while their event stands: a reversed, cancelled or unapproved event brings none.
  const adjustments = await db.query<{ eventId: number; sourceId: number; entityId: number; item: ItemCode; amount: number; election: string | null; assumed: string | null }>(
    `select a.event_id as "eventId", b.entity_id as "sourceId", a.entity_id as "entityId", a.item, a.amount::float8 as amount, a.election, a.assumed
     from p2_adjustments a join business_events b on b.id = a.event_id
     where b.fiscal_year = $1 and b.status in ('posted', 'no_entry') order by a.id`, [year]);
  const elections = await db.query<{ jurisdiction: string; article: string }>("select jurisdiction, article from p2_elections where fiscal_year = $1", [year]);
  const securities = await db.query<{ id: number; name: string; issued: number }>("select id, name, issued_shares::float8 as issued from securities order by id");
  const movements = await db.query<Movement & { id: number; entityId: number; securityId: number; eventId: number | null }>(
    `select m.id, m.entity_id as "entityId", m.security_id as "securityId", m.event_id as "eventId", m.kind, m.moved_on::text as date,
            m.shares::float8 as shares, m.amount::float8 as amount
     from share_movements m left join business_events b on b.id = m.event_id
     where (b.id is null or b.status <> 'void') and extract(year from m.moved_on) <= $1 order by m.moved_on, m.id`, [year]);
  // Lines whose treatment depends on the size and the age of the holding.
  const byHolding = await db.query<{ eventId: number; entityId: number; securityId: number; date: string; description: string; role: string; amount: number }>(
    `select b.id as "eventId", b.entity_id as "entityId", (b.payload ->> 'security')::int as "securityId", b.event_date::text as date, b.description, a.role,
            l.amount::float8 as amount
     from journal_lines l join journal_entries e on e.id = l.entry_id join business_events b on b.id = e.event_id join accounts a on a.code = l.account_code
     where b.fiscal_year = $1 and b.status = 'posted' and e.source = 'event' and l.p2_tag = 'by_holding' and b.payload ? 'security' order by b.event_date, b.id, l.line_no`, [year]);
  const portfolioElections = new Set((await db.query<{ id: number }>("select entity_id as id from p2_portfolio_elections where fiscal_year = $1", [year])).map((r) => r.id));
  return { settings, fiscalYear, securities, movements, byHolding, portfolioElections, adjustments, elections, entities, accounts, holdings, rules, rates, lines, historical, inventory };
}
export type YearData = Awaited<ReturnType<typeof loadYear>>;

export function consolidation(d: YearData) {
  return consolidate({
    groupCurrency: d.settings.currency,
    companies: d.entities, holdings: d.holdings, accounts: d.accounts,
    rates: Object.fromEntries(d.rates.map((r) => [r.currency, r])),
    historical: Object.fromEntries(d.historical.map((h) => [`${h.id}|${h.account}`, h.amount])),
    balances: d.lines.map(({ entityId, account, partnerId, amount }) => ({ entityId, account, partnerId, amount })),
    inventory: d.inventory,
  });
}

export interface HoldingResult {
  eventId: number; entityId: number; securityId: number; date: string; description: string;
  /** Amounts of the event in the currency of the company. */
  dividend: number; tax: number; gain: number;
  judgement: Judgement;
}
/** Dividends, valuations and sales of shares outside the group, each judged on the holding at its date. */
export function judgeHoldings(d: YearData): HoldingResult[] {
  const out = new Map<number, HoldingResult>();
  const members = d.entities.filter((e) => !e.equityMethod && !e.excluded).map((e) => e.id);
  for (const l of d.byHolding) {
    let h = out.get(l.eventId);
    if (!h) {
      const self = d.movements.find((m) => m.eventId === l.eventId);
      // A sale is judged on what was held before it.
      const until = (entityId: number) => d.movements.filter((m) => m.entityId === entityId && m.securityId === l.securityId &&
        (m.date < l.date || (m.date === l.date && !(self?.kind === "dispose" && m.id >= self.id))));
      const group = members.includes(l.entityId) ? members : [l.entityId];
      h = {
        eventId: l.eventId, entityId: l.entityId, securityId: l.securityId, date: l.date, description: l.description, dividend: 0, tax: 0, gain: 0,
        judgement: judgeHolding(until(l.entityId), group.map(until), d.securities.find((s) => s.id === l.securityId)!.issued, l.date, d.portfolioElections.has(l.entityId)),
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
  const flags: EntityFlags[] = d.entities.map((e) => ({ ...e, id: e.code, upe: e.isUpe }));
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
  const elected = (entityId: number, article: string) =>
    d.elections.some((x) => x.article === article && x.jurisdiction === d.entities[at.get(entityId)!].jurisdiction);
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
  const safe = new Set(d.rules.filter((r) => r.cbcrSafeHarbour).map((r) => r.jurisdiction));
  const top = topUp(structure, {
    globeIncome: item("income"), coveredTax: item("covered"), sbie: item("sbie"), law,
    safeHarbour: structure.jur.map((j) => j !== null && safe.has(j)),
  });
  const undertaxed = utpr(structure, top.topupTax, {
    law, employees: d.entities.map((e) => e.employees), tangible: item("tangible"),
    upeSafeHarbour: d.fiscalYear.upeSafeHarbour, initialPhase: d.fiscalYear.initialPhase, created: d.entities.map((e) => e.jurisdiction),
  });
  /** What each company pays itself: a QDMTT on its own share, and the IIR for the companies below it. */
  const payable = d.entities.map((e, i) => ({
    entityId: e.id, qdmtt: top.qdmttTax[i], iir: top.iir[i].reduce((a, b) => a + b, 0), rate: rate(i),
  }));
  return { structure, base, holdings, ...top, utpr: undertaxed, payable };
}

/** Drafts the Pillar Two tax of the year in the books of the companies that pay it. Returns the number of drafts. */
export function draftPillar2Entries(db: Database, year: number): Promise<number> {
  return db.transaction(async (tx) => {
    const active = await tx.query(
      `select 1 from journal_entries e where fiscal_year = $1 and source = 'pillar2' and status = 'posted'
       and not exists (select 1 from journal_entries r where r.reverses_id = e.id)`, [year]);
    if (active.length) throw new Error("이미 확정된 필라2 전표가 있습니다. 다시 계산하려면 먼저 역분개해 주세요.");
    await tx.query("delete from journal_entries where fiscal_year = $1 and source = 'pillar2' and status = 'draft'", [year]);
    const d = await loadYear(tx, year);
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
