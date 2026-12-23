/** The elections of the Model Rules and the safe harbours, and the terms on which they are made and revoked. */


export type Scope = "jurisdiction" | "entity" | "group";
/** five: kept for five years, then until revoked. annual: made again each year. once: with the first return of the jurisdiction. */
export type Term = "five" | "annual" | "once";

export interface ElectionDef {
  article: string;
  name: string;
  scope: Scope;
  term: Term;
  /** false: the year is recorded for the return, but the calculation does not follow it by itself. */
  calculated: boolean;
  note: string;
}

export const ELECTIONS = {
  "3.2.2": { article: "3.2.2", name: "Stock-based compensation deducted as for tax", scope: "jurisdiction", term: "five", calculated: true, note: "Deducts the amount allowed for tax in the jurisdiction in place of the accounting expense." },
  "3.2.5": { article: "3.2.5", name: "Realisation method for fair value and impairment", scope: "jurisdiction", term: "five", calculated: true, note: "Fair value and impairment gains or losses leave income, and the whole gain or loss is taken on disposal." },
  "3.2.8": { article: "3.2.8", name: "Consolidation of intragroup transactions in a tax group", scope: "jurisdiction", term: "five", calculated: true, note: "Eliminates transactions between companies of one jurisdiction. Enter the amount as GIR2018." },
  "4.3.2": { article: "4.3.2", name: "No allocation of cross-border deferred tax", scope: "jurisdiction", term: "five", calculated: false, note: "Deferred tax that would move to a company in another jurisdiction is not moved." },
  "4.5": { article: "4.5", name: "GloBE Loss Election", scope: "jurisdiction", term: "once", calculated: true, note: "In place of deferred tax, 15% of a loss is carried forward and added to Covered Taxes in years with income. Only with the first return that includes the jurisdiction." },
  "3.2.6": { article: "3.2.6", name: "Aggregate Asset Gain spread over five years", scope: "jurisdiction", term: "annual", calculated: false, note: "Enter the amounts as GIR2016 and GIR2411." },
  "4.1.5": { article: "4.1.5", name: "Excess Negative Tax Expense carry-forward", scope: "jurisdiction", term: "annual", calculated: true, note: "Where there is no income and Covered Taxes are below the expected amount, reduces later Covered Taxes in place of paying Additional Current Top-up Tax now." },
  "4.6.1": { article: "4.6.1", name: "Immaterial decrease in Covered Taxes taken this year", scope: "jurisdiction", term: "annual", calculated: false, note: "For a decrease below EUR 1 million. Enter the decrease as GIR2410 where it is not to count this year." },
  "5.3.1": { article: "5.3.1", name: "Substance-based Income Exclusion not applied", scope: "jurisdiction", term: "annual", calculated: true, note: "No payroll and tangible asset data are needed, but Top-up Tax may be higher." },
  "7.3.1": { article: "7.3.1", name: "Deemed Distribution Tax election", scope: "jurisdiction", term: "annual", calculated: false, note: "For jurisdictions that tax on distribution. Enter the amount as GIR2414." },
  tcsh: { article: "8.2", name: "Transitional CbCR Safe Harbour", scope: "jurisdiction", term: "annual", calculated: true, note: "Top-up Tax is zero where one of the three tests on Country-by-Country Report data is passed." },
  "5.5.1": { article: "5.5.1", name: "De minimis exclusion", scope: "jurisdiction", term: "annual", calculated: true, note: "Top-up Tax is zero where three-year average revenue is below EUR 10 million and average income below EUR 1 million." },
  "3.2.1b": { article: "3.2.1(b)", name: "Portfolio dividends included in income", scope: "entity", term: "five", calculated: true, note: "Holding periods of shareholdings below 10% need not be tracked, but income is higher." },
  "3.2.1c": { article: "3.2.1(c)", name: "Equity Investment Inclusion Election", scope: "entity", term: "five", calculated: false, note: "Enter the gains, losses and taxes with tags or as GIR2003 and GIR2404." },
  "3.2.1c-fx": { article: "3.2.1(c)", name: "Hedge of a net investment excluded from income", scope: "entity", term: "five", calculated: false, note: "Foreign exchange gains or losses on hedges of equity interests. Tag them as I03." },
  "4.4.7": { article: "4.4.7", name: "Unclaimed Accrual election", scope: "entity", term: "annual", calculated: false, note: "Deferred tax liabilities not expected to be paid within five years are not claimed. Tag them as D03. The five-year form for a whole account or category (Commentary, para. 112.3) is given here each year." },
  "1.5.3": { article: "1.5.3", name: "Entity not treated as an Excluded Entity", scope: "entity", term: "five", calculated: true, note: "Only for Excluded Entities under Article 1.5.2, which then enter the calculation." },
  "7.5": { article: "7.5", name: "Investment Entity Tax Transparency Election", scope: "entity", term: "five", calculated: false, note: "Income of the Investment Entity belongs to its owners. Recorded for the return; move the income in the trial balance." },
  "7.6": { article: "7.6", name: "Taxable Distribution Method election", scope: "entity", term: "five", calculated: false, note: "Income of the Investment Entity stays out of the ETR, and its dividends to other companies of the group count as income. Enter deemed distributions and the Local Creditable Tax Gross-up as GIR2024 and GIR2415, and undistributed income of the Tested Year as C05." },
  "4.5.6": { article: "4.5.6", name: "GloBE Loss Election of a Flow-through UPE", scope: "entity", term: "five", calculated: false, note: "For a UPE that is a Flow-through Entity. Recorded for the return, not calculated." },
  nmce: { article: "8.2", name: "Simplified calculations for Non-Material Constituent Entities", scope: "entity", term: "annual", calculated: false, note: "Recorded for the return, not calculated." },
  "8.1.4": { article: "8.1.4", name: "Transitional simplified jurisdictional reporting", scope: "jurisdiction", term: "annual", calculated: false, note: "Recorded for the return, which still shows each company." },
  utprsh: { article: "8.2", name: "Transitional UTPR Safe Harbour", scope: "group", term: "annual", calculated: true, note: "Where the nominal rate of the UPE jurisdiction is at least 20%, its Top-up Tax is not subject to the UTPR for years up to 2025." },
  sbs: { article: "8.2", name: "Side-by-Side Safe Harbour", scope: "group", term: "annual", calculated: true, note: "From 2026, no Top-up Tax under the IIR and the UTPR where the UPE is in a jurisdiction with a Qualified Side-by-Side Regime. QDMTTs remain." },
} as const satisfies Record<string, ElectionDef>;
export type ElectionKey = keyof typeof ELECTIONS;
export const ELECTION_KEYS = Object.keys(ELECTIONS) as ElectionKey[];
export const definition = (key: ElectionKey): ElectionDef => ELECTIONS[key];

export interface Target { jurisdiction: string | null; entityId: number | null }
export interface ElectionRecord extends Target {
  id: number;
  election: ElectionKey;
  electionYear: number;
  revocationYear: number | null;
}
export const sameTarget = (a: Target, b: Target) => a.jurisdiction === b.jurisdiction && a.entityId === b.entityId;

export function inForce(r: ElectionRecord, year: number): boolean {
  if (definition(r.election).term === "annual") return r.electionYear === year;
  return r.electionYear <= year && (r.revocationYear === null || year < r.revocationYear);
}
/** Whether an election counts for a year. */
export const isElected = (records: ElectionRecord[], year: number, key: ElectionKey, target: Target) =>
  records.some((r) => r.election === key && sameTarget(r, target) && inForce(r, year));
/** The first year a five-year election can be revoked for: not its own year, nor the four after it. */
export const revocableFrom = (r: ElectionRecord) => (definition(r.election).term === "five" ? r.electionYear + 5 : r.electionYear + 1);

/** Why a year does not follow from the record, or null. Earlier years are known only from what the record itself says. */
export function refusal(r: ElectionRecord, year: number): string | null {
  const { term } = definition(r.election);
  if (r.electionYear > year) return `The election year is after ${year}`;
  if (term === "annual" && r.electionYear !== year) return "This election is made for one year at a time, so only this year's counts";
  if (r.revocationYear === null) return null;
  if (term === "annual") return "An annual election is not revoked";
  if (r.revocationYear > year) return `The revocation year is after ${year}`;
  if (r.revocationYear < revocableFrom(r)) return `It can be revoked from ${revocableFrom(r)} on`;
  return null;
}
/** Two records of one election for the same target: a new one is barred for the year of the revocation and the four after it. */
export function tooSoon(records: ElectionRecord[], r: ElectionRecord): number | null {
  const before = records.filter((x) => x !== r && x.election === r.election && sameTarget(x, r) && x.revocationYear !== null && r.electionYear >= x.revocationYear && r.electionYear <= x.revocationYear + 4);
  return before.length ? before[0].revocationYear! + 5 : null;
}
