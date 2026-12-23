/** Top-up Tax Calculation.md and the allocation of IIR.md and UTPR.md, on amounts. */
import { EPS, inverseOrZero } from "../matrix.ts";
import type { JurisdictionLaw, Structure } from "./structure.ts";

export const MINIMUM_RATE = 0.15;

/** Substance-based Income Exclusion rates of Article 9.2 (payroll, tangible assets), 5% from 2033. */
const SBIE: Record<number, [number, number]> = {
  2023: [0.1, 0.08], 2024: [0.098, 0.078], 2025: [0.096, 0.076], 2026: [0.094, 0.074], 2027: [0.092, 0.072],
  2028: [0.09, 0.07], 2029: [0.082, 0.066], 2030: [0.074, 0.062], 2031: [0.066, 0.058], 2032: [0.058, 0.054],
};
export const sbieRates = (year: number): [number, number] => SBIE[year] ?? [0.05, 0.05];

export interface TopupInput {
  globeIncome: number[];
  coveredTax: number[];
  sbie: number[];
  /** Top-up Tax that does not follow from the income of the year: recalculated earlier years (5.4.1), and Article 7.6. */
  acttPrior?: number[];
  /** Entities outside the calculation: under an applied safe harbour. */
  safeHarbour?: boolean[];
  /** Group amounts by group key. */
  group?: Record<string, { incomeAdj?: number; taxAdj?: number; qdmtt?: number; entePrior?: number; enteElected?: boolean }>;
  /** Jurisdictions whose QDMTT collects the whole Top-up Tax of their groups. */
  law: Record<string, JurisdictionLaw>;
  /** false: only the QDMTT amounts given in `group` reduce the Top-up Tax. */
  assumeQdmtt?: boolean;
}

const pos = (x: number) => Math.max(x, 0);
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

export function topUp(s: Structure, input: TopupInput) {
  const n = s.alpha.length;
  const r = MINIMUM_RATE;
  const prior = input.acttPrior ?? new Array<number>(n).fill(0);
  const income = input.globeIncome.map((x, i) => x * s.alpha[i]);
  const sbie = input.sbie.map((x, i) => x * s.alpha[i]);
  const topupTax = new Array<number>(n).fill(0);
  const qdmttTax = new Array<number>(n).fill(0);

  const keys = [...new Set(s.groupKey.filter((k, i): k is string => k !== null && !input.safeHarbour?.[i]))];
  const groups = keys.map((key) => {
    const members = s.groupKey.flatMap((k, i) => (k === key && !input.safeHarbour?.[i] ? [i] : []));
    const extra = input.group?.[key] ?? {};
    const total = (v: number[]) => sum(members.map((i) => v[i]));
    const netIncome = total(income) + (extra.incomeAdj ?? 0);
    const tax = total(input.coveredTax) + (extra.taxAdj ?? 0);
    const positive = netIncome > 0;
    const entePrior = extra.entePrior ?? 0;
    const enteLeft = pos(entePrior - (positive ? pos(tax) : 0));
    const neg = positive ? pos(-tax) : 0;
    const numerator = tax + neg - (entePrior - enteLeft);
    const shortfall = pos(r * netIncome - numerator);
    const etr = positive ? numerator / netIncome : null;
    const rate = positive ? shortfall / netIncome : 0;
    const excessProfit = pos(netIncome - total(sbie));
    const regular = rate * excessProfit;
    const art415 = positive ? 0 : shortfall;
    const actt415 = extra.enteElected ? 0 : art415;
    const enteNext = enteLeft + neg + (extra.enteElected ? art415 : 0);
    const acttPrior = total(prior);
    const gross = regular + actt415 + acttPrior;
    const jurisdiction = key.split("|")[0];
    const qdmtt =
      input.assumeQdmtt !== false && input.law[jurisdiction]?.qdmtt ? gross : Math.min(extra.qdmtt ?? 0, gross);
    const topup = gross - qdmtt;

    // Each part of the gross amount is allocated on its own key.
    const parts: [number, (i: number) => number][] = [
      [regular, (i) => pos(income[i])],
      [actt415, (i) => (input.coveredTax[i] < 0 ? pos(r * income[i] - input.coveredTax[i]) : 0)],
      [acttPrior, (i) => prior[i]],
    ];
    for (const [amount, keyOf] of parts) {
      const d = sum(members.map(keyOf));
      if (amount <= 0 || d <= 0) continue;
      for (const i of members) {
        const share = ((keyOf(i) / d) * amount) / gross;
        topupTax[i] += share * topup;
        qdmttTax[i] += share * qdmtt;
      }
    }
    return {
      key, jurisdiction, members, netIncome, tax: numerator, etr, rate, sbie: total(sbie), excessProfit,
      regular, actt: actt415 + acttPrior, gross, qdmtt, topup, enteNext,
      entePrior, enteUsed: entePrior - enteLeft, /** Added to the numerator, or kept back in a year without income. */ enteAdded: neg, enteGenerated: enteNext - enteLeft,
      actt415, expected: r * netIncome,
    };
  });

  const iir = s.Net.map((row) => row.map((x, j) => x * inverseOrZero(s.alpha[j]) * topupTax[j]));
  const iirGross = s.Gross.map((row) => row.map((x, j) => x * inverseOrZero(s.alpha[j]) * topupTax[j]));
  return { groups, topupTax, qdmttTax, iir, iirGross };
}

export interface UtprInput {
  law: Record<string, JurisdictionLaw>;
  employees: number[];
  tangible: number[];
  /** The Top-up Tax of the UPE jurisdiction is deemed zero (Transitional UTPR or UPE Safe Harbour). */
  upeSafeHarbour?: boolean;
  /** Initial phase of international activity, already tested (Article 9.3). */
  initialPhase?: boolean;
  /** Jurisdiction of creation of a Stateless Flow-through Entity. */
  created?: (string | null)[];
  /** UTPR Top-up Tax of earlier years that a jurisdiction has not collected yet (Articles 2.4.2 and 2.6.3). */
  uncollected?: Record<string, number>;
  /** Additional cash tax expense of the year; the whole amount due where it is not given. */
  collected?: Record<string, number>;
}

export function utpr(s: Structure, topupTax: number[], input: UtprInput) {
  const upeJur = new Set(s.jur.filter((j, i) => j && s.groupUpe[i]));
  const byEntity = topupTax.map((t, j) =>
    input.initialPhase || (input.upeSafeHarbour && s.jur[j] && upeJur.has(s.jur[j])) ? 0 : s.utprRatio[j] * t,
  );
  const total = sum(byEntity);
  const located = new Set(s.jur.filter((j, i) => j && s.ce[i]));
  const data: Record<string, [number, number]> = {};
  s.ce.forEach((ce, i) => {
    if (!ce || s.ie[i]) return;
    const created = s.stateless[i] ? input.created?.[i] : null;
    const j = s.jur[i] ?? (created && located.has(created) ? created : null);
    if (!j || !input.law[j]?.qutpr) return;
    data[j] ??= [0, 0];
    data[j][0] += input.employees[i];
    data[j][1] += input.tangible[i];
  });
  // A jurisdiction still collecting for earlier years takes no share, unless that is true of all (Articles 2.6.3 and 2.6.4).
  const waiting = (j: string) => (input.uncollected?.[j] ?? 0) > 0, all = Object.keys(data).every(waiting);
  const sharing = Object.entries(data).filter(([j]) => all || !waiting(j)).map(([, d]) => d);
  const emp = sum(sharing.map((d) => d[0])), tan = sum(sharing.map((d) => d[1]));
  /** Article 2.6.1 does not say what follows where one factor is nil in all UTPR jurisdictions. The other one then counts in full, as in the United Kingdom (HMRC, MTT62320), so that the whole amount is attributed. */
  const weight = emp > EPS && tan > EPS ? 0.5 : 1;
  /** What each jurisdiction is allotted, by what, and what stays to be collected. */
  const attribution = Object.entries(data).map(([jurisdiction, [employees, tangible]]) => {
    const share = !all && waiting(jurisdiction) ? 0 : weight * (employees * inverseOrZero(emp) + tangible * inverseOrZero(tan));
    const tax = total * share, before = input.uncollected?.[jurisdiction] ?? 0, cash = input.collected?.[jurisdiction] ?? before + tax;
    return { jurisdiction, employees, tangible, share, tax, before, cash, after: Math.max(before + tax - cash, 0) };
  });
  const byJurisdiction = Object.fromEntries(attribution.map((a) => [a.jurisdiction, a.tax]));
  return { byEntity, total, byJurisdiction, attribution };
}
