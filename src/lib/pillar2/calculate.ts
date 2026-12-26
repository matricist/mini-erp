/** The Pillar Two calculation of one year, from the figures of that year alone. */
import { type Account, ACCOUNTS } from "../accounts.ts";
import { zeros } from "../matrix.ts";
import { definition, type ElectionKey, type ElectionRecord, isElected, sameTarget, type Target } from "./elections.ts";
import { type AdjustmentLine, type Carrying, globe, type GlobeResult, leave, type LedgerLine } from "./globe.ts";
import type { ItemCode } from "./items.ts";
import { type Figures, groupSafeHarbour, type JurisdictionInputs, safeHarbours } from "./safe-harbours.ts";
import { analyse, type EntityFlags, type JurisdictionLaw, type Structure } from "./structure.ts";
import { ofEstablishment, type P2Tag } from "./tags.ts";
import { MINIMUM_RATE, topUp, utpr } from "./topup.ts";

export interface Entity {
  id: number; code: string; name: string; jurisdiction: string; currency: string;
  controllerId: number | null;
  isUpe: boolean; equityMethod: boolean; notJv: boolean; excluded: boolean; investment: boolean; insurance: boolean; securitisation: boolean; flowThrough: boolean; hybrid: boolean; pe: boolean; peStateless: boolean;
  employees: number;
  /** The number the return identifies it by, and the kind of that number. */
  tin: string | null; tinType: string; excludedType: string | null;
  /** A change of status during the year. */
  changed: string | null; before: string[];
}
/** `profit` is the interest in the profits, `ratio` the average of all rights. */
export interface Holding { holderId: number; investeeId: number; ratio: number; profit: number }
/** An interest with its dates, those that ended during the year included. holderId: null for owners outside the group. */
export interface Interest { holderId: number | null; investeeId: number; ratio: number; profit: number; from: string | null; until: string | null }
export interface Rule extends JurisdictionLaw { jurisdiction: string; name: string }
export interface Line { entityId: number; account: string; partnerId: number | null; amount: number; p2Tag: P2Tag | null; p2Amount: number | null; opening: boolean }
export interface Adjustment { entityId: number; /** Whose currency the amount is in. */ sourceId: number; item: ItemCode; amount: number; election: ElectionKey | null; assumed: string | null; other: number | null }
/** A balance from an earlier year, in group currency. Named by a jurisdiction, or by a member of its subgroup. */
export interface Brought { item: "C01" | "C02" | "C03"; entityId: number | null; jurisdiction: string; amount: number }
export interface Recalculation {
  jurisdiction: string; entityId: number | null; articles: string[]; year: number;
  before: Recalculated; after: Recalculated;
}
export interface Recalculated { income: number; tax: number; etr: number; excess: number; rate: number; topup: number }

export interface YearData {
  settings: { name: string; currency: string };
  fiscalYear: { year: number; initialPhase: boolean };
  yearInputs: { eurRate: number | null; upeTaxRate: number | null; inScope: boolean };
  entities: Entity[];
  accounts: Account[];
  holdings: Holding[];
  interests: Interest[];
  rules: Rule[];
  rates: { currency: string; average: number }[];
  lines: Line[];
  adjustments: Adjustment[];
  elections: ElectionRecord[];
  jurisdictionInputs: JurisdictionInputs[];
  brought: Brought[];
  /** Undistributed Net GloBE Income for the Tested Year (Article 7.6), in the currency of the Investment Entity. */
  undistributed: { entityId: number; amount: number }[];
  carrying: Carrying[];
  recalculations: Recalculation[];
  /** Additional cash tax expense under the UTPR, by jurisdiction. */
  utprCash: Record<string, number>;
}

/** The figures of an earlier year with other income or taxes. */
export function recalculated(income: number, tax: number, sbie: number): Recalculated {
  const etr = income > 0 ? tax / income : 0, rate = income > 0 ? Math.min(Math.max(MINIMUM_RATE - etr, 0), 1) : 0, excess = Math.max(income - sbie, 0);
  return { income, tax, etr, excess, rate, topup: rate * excess };
}

/** Whether an election is in force this year. */
export const electedIn = (d: YearData, key: ElectionKey, target: Partial<Target>) =>
  isElected(d.elections, d.fiscalYear.year, key, { jurisdiction: null, entityId: null, ...target });
/** The companies with Article 1.5.3 applied: an Excluded Entity can be treated as a Constituent Entity. */
const members = (d: YearData): Entity[] => d.entities.map((e) => (e.excluded && electedIn(d, "1.5.3", { entityId: e.id }) ? { ...e, excluded: false } : e));

export function structureOf(d: Pick<YearData, "entities" | "holdings" | "rules" | "elections" | "fiscalYear">): Structure {
  const at = new Map(d.entities.map((e, i) => [e.id, i])), n = d.entities.length, X0 = zeros(n), X0profit = zeros(n), C0 = zeros(n);
  for (const h of d.holdings) { const i = at.get(h.holderId)!, j = at.get(h.investeeId)!; X0[i][j] += h.ratio; X0profit[i][j] += h.profit; }
  d.entities.forEach((e, j) => e.controllerId !== null && (C0[at.get(e.controllerId)!][j] = 1));
  const law: Record<string, JurisdictionLaw> = Object.fromEntries(d.rules.map((r) => [r.jurisdiction, r]));
  const flags: EntityFlags[] = members(d as YearData).map((e) => ({ ...e, id: e.code, upe: e.isUpe, investment: e.investment || e.insurance, pe: e.pe || e.peStateless, peD: e.peStateless }));
  return analyse({ entities: flags, X0, X0profit, C0, law });
}

export function pillar2(d: YearData) {
  const at = new Map(d.entities.map((e, i) => [e.id, i])), structure = structureOf(d), problems: string[] = [];
  const law: Record<string, JurisdictionLaw> = Object.fromEntries(d.rules.map((r) => [r.jurisdiction, r]));
  const rate = (i: number) => {
    const c = d.entities[i].currency;
    if (c === d.settings.currency) return 1;
    const r = d.rates.find((x) => x.currency === c);
    if (!r) throw new Error(`There is no exchange rate for ${c}.`);
    return r.average;
  };
  const rateOf = (id: number) => rate(at.get(id)!);
  // Article 7.6: the income and taxes of the Investment Entity stay out of every ETR; its undistributed income is taxed at the Minimum Rate.
  const distributing = d.entities.map((e) => (e.investment || e.insurance) && electedIn(d, "7.6", { entityId: e.id }));
  /** What it distributes is no Excluded Dividend, unless the owner is an Investment Entity itself (Article 10.1; Commentary to 3.2.1(b), para. 46, and to 7.6.2, para. 103). */
  const included = (l: Line) => l.p2Tag === "excluded_dividend" && l.partnerId !== null && distributing[at.get(l.partnerId)!] && !d.entities[at.get(l.entityId)!].investment && !d.entities[at.get(l.entityId)!].insurance;
  const ledger: LedgerLine[] = d.lines.map((l) => ({ ...l, p2Tag: included(l) ? "included_dividend" : l.p2Tag, amount: l.amount * rateOf(l.entityId), p2Amount: l.p2Amount === null ? null : l.p2Amount * rateOf(l.entityId) }));
  const adjustments: AdjustmentLine[] = d.adjustments
    .filter((a) => !a.election || electedIn(d, a.election, { jurisdiction: d.entities[at.get(a.entityId)!].jurisdiction }))
    .map((a) => ({ entityId: a.entityId, item: a.item, amount: a.amount * rateOf(a.sourceId), assumed: a.assumed, other: a.other }));
  const base = globe(d.entities.map((e) => e.id), d.accounts, ledger, adjustments, d.fiscalYear.year,
    d.carrying.map((c) => ({ entityId: c.entityId, accounting: c.accounting * rateOf(c.entityId), globe: c.globe * rateOf(c.entityId) })));
  d.entities.forEach((e, i) => distributing[i] && leave(base.get(e.id)!));
  const item = (k: "income" | "sbie" | "netBook") => d.entities.map((e) => base.get(e.id)![k]);

  const tests = safeHarbours(structure, {
    year: d.fiscalYear.year, figures: figures(d, ledger, base, structure.alpha), inputs: d.jurisdictionInputs, eurRate: d.yearInputs.eurRate,
    elected: (key, jurisdiction) => electedIn(d, key, { jurisdiction }),
  });
  const safe = new Set(tests.flatMap((u) => (u.tcsh.applied || u.deMinimis.applied ? u.members : [])));
  const groupHarbours = { utprsh: groupHarbour(d, "utprsh"), sbs: groupHarbour(d, "sbs") };

  const income = item("income"), keys = [...new Set(structure.groupKey.filter((k) => k !== null))];
  /** The calculation a balance or an earlier year belongs to: that of the company named, or the main one of the jurisdiction. */
  const keyOf = (x: { entityId: number | null; jurisdiction: string }) => (x.entityId !== null ? structure.groupKey[at.get(x.entityId)!] : keys.find((k) => k === `${x.jurisdiction}|main|-`) ?? null);
  const brought = (code: "C01" | "C02") => {
    const out: Record<string, number> = {};
    for (const b of d.brought) if (b.item === code) {
      const key = keyOf(b);
      if (key === null) problems.push(`${code} of ${b.jurisdiction} belongs to no calculation of this year and is left out.`); else out[key] = (out[key] ?? 0) + b.amount;
    }
    return out;
  };
  const ente = brought("C01"), lossBrought = brought("C02");
  // Article 4.5: no deferred tax; 15% of a loss is kept as an asset and used up by the income of later years.
  const lossElected = (key: string) => electedIn(d, "4.5", { jurisdiction: key.split("|")[0] });
  for (const key of Object.keys(lossBrought)) if (!lossElected(key)) problems.push(`C02 of ${key.split("|")[0]} is left out, because the GloBE Loss Election is not in force there.`);
  const loss = Object.fromEntries(keys.filter(lossElected).map((key) => {
    const inside = structure.groupKey.flatMap((k, i) => (k === key && !safe.has(i) ? [i] : []));
    const net = inside.reduce((s, i) => s + income[i] * structure.alpha[i], 0), opening = lossBrought[key] ?? 0;
    const created = Math.max(-net, 0) * MINIMUM_RATE, used = Math.min(opening, Math.max(net, 0) * MINIMUM_RATE);
    return [key, { opening, created, used, closing: opening + created - used }];
  }));

  // Article 5.4.1: the additional tax of earlier years falls on the companies with income this year (5.2.4), or on the company named (5.2.5).
  const actt = d.entities.map(() => 0), recalculations = d.recalculations.map((r) => {
    const key = keyOf(r), additional = Math.max(r.after.topup - r.before.topup, 0), where = `Recalculation of ${r.year} for ${r.jurisdiction}`;
    const inside = structure.groupKey.flatMap((k, i) => (key !== null && k === key && !safe.has(i) ? [i] : [])), weights = inside.map((i) => Math.max(income[i] * structure.alpha[i], 0)), total = weights.reduce((a, b) => a + b, 0);
    const net = inside.reduce((s, i) => s + income[i] * structure.alpha[i], 0);
    if (additional > 0) {
      if (!inside.length) problems.push(`${where}: no company of the jurisdiction is calculated this year, so its tax of ${Math.round(additional).toLocaleString("en-US")} is left out.`);
      else if (net > 0) inside.forEach((i, k) => { actt[i] += (additional * weights[k]) / total; });
      else if (r.entityId !== null) actt[at.get(r.entityId)!] += additional;
      else problems.push(`${where}: there is no Net GloBE Income this year. Name the company that had the income in the earlier year; its tax of ${Math.round(additional).toLocaleString("en-US")} is left out until then.`);
    }
    return { ...r, key, additional };
  });
  const undistributed = d.entities.map(() => 0);
  for (const u of d.undistributed) {
    const i = at.get(u.entityId)!;
    if (distributing[i]) undistributed[i] += Math.max(u.amount, 0) * rate(i);
    else problems.push(`C05 of ${d.entities[i].name} is left out, because the election of Article 7.6 is not in force for it.`);
  }

  const top = topUp(structure, {
    globeIncome: income, law,
    // Article 7.4.3: of the taxes of an Investment Entity, those on the group's share of its income. Taxes allocated to it under 4.3 count in full.
    coveredTax: d.entities.map((e, i) => {
      if (distributing[i]) return 0;
      const g = base.get(e.id)!, own = g.covered - g.allocated - (structure.groupKey[i] && loss[structure.groupKey[i]] ? g.deferred : 0);
      return own * structure.alpha[i] + g.allocated;
    }),
    sbie: item("sbie").map((x, i) => (structure.jur[i] && electedIn(d, "5.3.1", { jurisdiction: structure.jur[i] }) ? 0 : x)),
    acttPrior: actt.map((x, i) => x + undistributed[i] * MINIMUM_RATE),
    safeHarbour: structure.jur.map((_, i) => safe.has(i)),
    group: Object.fromEntries(keys.map((key) => [key, { enteElected: electedIn(d, "4.1.5", { jurisdiction: key.split("|")[0] }), entePrior: ente[key], taxAdj: loss[key]?.used }])),
  });
  if (!d.yearInputs.inScope) for (const v of [top.topupTax, top.qdmttTax, ...top.iir, ...top.iirGross]) v.fill(0);
  // Side-by-Side: neither the IIR nor the UTPR applies to the group. What a QDMTT collects stays.
  if (groupHarbours.sbs.applied) for (const m of [top.iir, top.iirGross]) for (const row of m) row.fill(0);
  const undertaxed = utpr(structure, groupHarbours.sbs.applied ? top.topupTax.map(() => 0) : top.topupTax, {
    law, employees: d.entities.map((e) => e.employees), tangible: item("netBook"),
    upeSafeHarbour: groupHarbours.utprsh.applied, initialPhase: d.fiscalYear.initialPhase, created: d.entities.map((e) => e.jurisdiction),
    uncollected: Object.fromEntries(d.brought.filter((b) => b.item === "C03").map((b) => [b.jurisdiction, b.amount])), collected: d.utprCash,
  });
  for (const b of d.brought) if (b.item === "C03" && !undertaxed.attribution.some((a) => a.jurisdiction === b.jurisdiction)) problems.push(`C03 of ${b.jurisdiction} is left out, because no company there is subject to a Qualified UTPR this year.`);
  /** What each company pays itself: a QDMTT on its own share, and the IIR for the companies below it. */
  const payable = d.entities.map((e, i) => ({ entityId: e.id, qdmtt: top.qdmttTax[i], iir: top.iir[i].reduce((a, b) => a + b, 0), rate: rate(i) }));
  return { structure, base, tests, groupHarbours, ...top, loss, utpr: undertaxed, payable, distributing, undistributed, recalculations, problems };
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
  const accounts = new Map(ACCOUNTS.map((a) => [a.code, a])), associates = new Set(d.entities.filter((e) => e.equityMethod).map((e) => e.id));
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
