/** The tests that can set the Top-up Tax of a jurisdiction to zero: the Transitional CbCR Safe Harbour and Article 5.5. */
import type { Structure } from "./structure.ts";

/** Transition Rate of the simplified ETR test, by the year the Fiscal Year begins. 2027 was added by the package of January 2026. */
const TRANSITION: Record<number, number> = { 2023: 0.15, 2024: 0.15, 2025: 0.16, 2026: 0.17, 2027: 0.17 };
export const transitionRate = (year: number): number | null => TRANSITION[year] ?? null;
/** Jurisdictions with a Qualified Side-by-Side Regime in the Central Record. */
export const SIDE_BY_SIDE: Record<string, number> = { US: 2026 };

/** Group currency, one value for each company. */
export interface Figures {
  /** As in the Country-by-Country Report: with intragroup transactions, without intragroup dividends. */
  revenue: number;
  profit: number;
  tax: number;
  sbie: number;
  globeRevenue: number;
  globeIncome: number;
  fanil: number;
}
export interface JurisdictionInputs {
  jurisdiction: string;
  onceOut: boolean;
  cbcrRevenue: number | null; cbcrProfit: number | null; cbcrTax: number | null;
  revenue1: number | null; income1: number | null; revenue2: number | null; income2: number | null;
  /** Only for the return. */
  fanil1?: number | null; fanil2?: number | null;
}
export interface Amounts { revenue: number; income: number; /** Accounting profit, for the return; unknown where only the other two were typed in. */ fanil?: number }
export interface TestInput {
  year: number;
  figures: Figures[];
  inputs: JurisdictionInputs[];
  /** Group currency for one euro; without it the euro thresholds cannot be tested. */
  eurRate: number | null;
  elected: (key: "tcsh" | "5.5.1" | "7.3.1", jurisdiction: string) => boolean;
}

export interface UnitTest {
  key: string;
  jurisdiction: string;
  members: number[];
  /** A JV Group is tested apart from the jurisdiction it is in. */
  jv: number | null;
  /** An earlier year went by without the Transitional CbCR Safe Harbour. */
  onceOut: boolean;
  now: Amounts;
  prior: (Amounts | null)[];
  tcsh: {
    revenue: number; profit: number; tax: number; sbie: number; etr: number | null; rate: number | null;
    /** null: cannot be tested yet. */
    deMinimis: boolean | null; simplifiedEtr: boolean; routine: boolean;
    /** Why it is not available, whatever the tests say. */
    blocked: string | null;
    passes: boolean; elected: boolean; applied: boolean;
  };
  deMinimis: { revenue: number; income: number; years: number; passes: boolean | null; elected: boolean; applied: boolean };
}

const DE_MINIMIS_REVENUE = 10e6, DE_MINIMIS_PROFIT = 1e6;

/** Investment Entities and Stateless Entities stay outside both tests. */
export function safeHarbours(s: Structure, t: TestInput): UnitTest[] {
  const units = new Map<string, UnitTest & { figures: Figures }>();
  s.jur.forEach((j, i) => {
    if (!j || !(s.ce[i] || s.jvmember[i]) || s.ie[i] || s.stateless[i]) return;
    const jv = s.jvmember[i] ? s.jvId[i] : null, key = `${j}|${jv ?? "main"}`;
    const u = units.get(key) ?? { key, jurisdiction: j, jv, members: [], figures: { revenue: 0, profit: 0, tax: 0, sbie: 0, globeRevenue: 0, globeIncome: 0, fanil: 0 } } as unknown as UnitTest & { figures: Figures };
    u.members.push(i);
    for (const k of Object.keys(u.figures) as (keyof Figures)[]) u.figures[k] += t.figures[i][k];
    units.set(key, u);
  });
  const rate = transitionRate(t.year), below = (x: number, euro: number) => (t.eurRate === null ? null : x < euro * t.eurRate);
  const both = (a: boolean | null, b: boolean | null) => (a === null || b === null ? null : a && b);

  return [...units.values()].map(({ figures: f, ...u }) => {
    // What is typed in for a jurisdiction is about the main group, not about a JV Group.
    const input = u.jv === null ? t.inputs.find((x) => x.jurisdiction === u.jurisdiction) : undefined;
    const onceOut = Boolean(input?.onceOut);
    const revenue = input?.cbcrRevenue ?? f.revenue, profit = input?.cbcrProfit ?? f.profit, tax = input?.cbcrTax ?? f.tax;
    const deMinimis = both(below(revenue, DE_MINIMIS_REVENUE), below(profit, DE_MINIMIS_PROFIT));
    const simplifiedEtr = rate !== null && profit > 0 && tax >= rate * profit, routine = profit <= f.sbie;
    const passes = deMinimis === true || simplifiedEtr || routine;
    const blocked = rate === null ? "Only for fiscal years beginning by 2027." : onceOut ? "Not available again after a year without it." : t.elected("7.3.1", u.jurisdiction) ? "Not available where the Deemed Distribution Tax election applies." : null;
    const elected = t.elected("tcsh", u.jurisdiction);
    const applied = elected && passes && !blocked;

    const typed = (revenue?: number | null, income?: number | null, fanil?: number | null): Amounts | null => (revenue != null && income != null ? { revenue, income, fanil: fanil ?? undefined } : null);
    const now: Amounts = { revenue: f.globeRevenue, income: f.globeIncome, fanil: f.fanil };
    const prior = [typed(input?.revenue1, input?.income1, input?.fanil1), typed(input?.revenue2, input?.income2, input?.fanil2)];
    const counted = [now, ...prior.filter((x) => x !== null)];
    const average = (k: "revenue" | "income") => counted.reduce((sum, x) => sum + x[k], 0) / counted.length;
    const averageRevenue = average("revenue"), income = average("income");
    const small = both(below(averageRevenue, DE_MINIMIS_REVENUE), below(income, DE_MINIMIS_PROFIT)), chosen = t.elected("5.5.1", u.jurisdiction);
    return {
      ...u, onceOut, now, prior,
      tcsh: { revenue, profit, tax, sbie: f.sbie, etr: profit > 0 ? tax / profit : null, rate, deMinimis, simplifiedEtr, routine, blocked, passes, elected, applied },
      deMinimis: { revenue: averageRevenue, income, years: counted.length, passes: small, elected: chosen, applied: chosen && small === true && !applied },
    };
  });
}

/** Whether the group can choose a safe harbour that covers more than one jurisdiction; the reason where it cannot. */
export function groupSafeHarbour(key: "utprsh" | "sbs", g: { year: number; upeJurisdiction: string | null; upeTaxRate: number | null }): string | null {
  if (key === "utprsh") {
    if (g.year > 2025) return "Only for fiscal years beginning by 2025.";
    if (g.upeTaxRate === null) return "Enter the nominal corporate tax rate of the UPE jurisdiction.";
    return g.upeTaxRate >= 0.2 ? null : "The nominal corporate tax rate is below 20%.";
  }
  if (g.year < 2026) return "Only for fiscal years beginning from 2026.";
  return g.upeJurisdiction && SIDE_BY_SIDE[g.upeJurisdiction] <= g.year ? null : "The UPE is not in a jurisdiction with a Qualified Side-by-Side Regime.";
}
