/**
 * Amounts of the year that neither the trial balance nor the companies can give.
 *   tax:     they change the Top-up Tax. Balances brought forward from earlier years, and adjustments no tag gives.
 *   return:  "managed items". They go into the XML and change no tax.
 * The ERP of the company keeps their history. The engine takes the figures of one year and works nothing out from others.
 */
import { ADJUSTMENTS, type ItemCode } from "../pillar2/items.ts";

export interface Entry {
  code: string;
  name: string;
  article: string;
  effect: "tax" | "return";
  /** company: a company must be named. country: a jurisdiction, or any company of a subgroup that is calculated apart. */
  of: "company" | "country";
  value: "amount" | "percent" | "text" | "yes" | "code";
  /** What the column `year` holds, where the item has one figure for each of several years. */
  year?: string;
  /** What the column `counterparty` holds. */
  partner?: string;
  /** Where the value goes in the XML, below the section of the jurisdiction or the company; for `tax`, where its effect shows. */
  element: string;
  note?: string;
  /** The version of the schema that first holds it, where that is not 1.0. */
  since?: "2.0";
}

const O = "OverallComputation", CE = "CEComputation", DT = `${O}/AdjustedCoveredTax/DeferTaxAdjustAmt`, RD = `${DT}/Adjustments/RecaptureDeferred`, TR = `${DT}/Transition`, DD = `${O}/AdjustedCoveredTax/DeemedDistTax/Election`, SHIP = `${CE}/NetGlobeIncome/IntShippingIncome`;
type More = Partial<Pick<Entry, "value" | "year" | "partner" | "note" | "since">>;
const tax = (code: string, article: string, of: Entry["of"], name: string, element: string, more: More = {}): Entry => ({ code, article, of, name, element, effect: "tax", value: "amount", ...more });
const managed = (code: string, article: string, of: Entry["of"], name: string, element: string, more: More = {}): Entry => ({ code, article, of, name, element, effect: "return", value: "amount", ...more });

const BROUGHT: Entry[] = [
  tax("C01", "4.1.5, 5.2.1", "country", "Excess Negative Tax Expense Carry-forward brought forward", `${O}/ExcessNegTaxExpense/PriorYearBalance`),
  tax("C02", "4.5", "country", "GloBE Loss Deferred Tax Asset brought forward", `${O}/AdjustedCoveredTax/Adjustments (GIR2702)`, { note: "Counts only where the GloBE Loss Election applies" }),
  tax("C03", "2.4.2, 2.6.3", "country", "UTPR Top-up Tax of earlier years not yet collected", "UTPRAttribution/Attribution/UTPRTopUpTaxCarryForward", { note: "A UTPR jurisdiction with such an amount has a UTPR Percentage of zero, unless all of them have one" }),
  tax("C05", "7.6", "company", "Undistributed Net GloBE Income for the Tested Year, owners' share", "LowTaxJurisdiction/LTCE", { note: "The Investment Entity. 15% of the amount is Top-up Tax where the Taxable Distribution Method applies" }),
  tax("C06", "4.4, 9.1", "company", "Deferred tax expense in the accounts on assets and liabilities whose GloBE carrying value differs", `${DT}/DiffCarryValue`, { note: "At the lower of the tax rate and 15%. It is replaced by C07" }),
  tax("C07", "4.4, 9.1", "company", "Deferred tax expense on the same assets and liabilities by their GloBE carrying value", `${DT}/GLoBEValue`, { note: "At the lower of the tax rate and 15%" }),
];
const GIVEN = new Set<ItemCode>(["GIR2001", "GIR2416"]);
/** Every adjustment of the return can be typed in as well. A tag is better where there is one, because it stays with the amount. */
const TYPED: Entry[] = ADJUSTMENTS.filter((a) => !GIVEN.has(a.code)).map((a) => tax(a.code, a.article, "company", a.name,
  a.group === "deferred" ? `${CE}/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` : a.group === "tax" ? `${CE}/AdjustedCoveredTax/Adjustments` : `${CE}/NetGlobeIncome/Adjustments`,
  { note: a.source === "manual" ? "No tag gives this item" : "Usually given by a tag", ...(a.code === "GIR2013" || a.code === "GIR2017" ? { partner: "The other group company" } : {}) }));

const RETURN: Entry[] = [
  managed("M01", "3.2.1(c)", "country", "Owner's investment in Qualified Ownership Interests: balance from earlier years", "Election/Art3.2.1.c/QualOwnerIntentBalance"),
  managed("M02", "3.2.1(c)", "country", "Owner's investment in Qualified Ownership Interests: additions", "Election/Art3.2.1.c/Additions"),
  managed("M03", "3.2.1(c)", "country", "Owner's investment in Qualified Ownership Interests: reductions", "Election/Art3.2.1.c/Reductions"),
  managed("M04", "3.2.1(c)", "country", "Owner's investment in Qualified Ownership Interests: balance outstanding", "Election/Art3.2.1.c/OutstandingBalance"),
  managed("M05", "3.2.1(c)", "country", "Gains and losses included under the Equity Investment Inclusion Election", "Election/Art3.2.1.c/InclusionEquityGainLoss", { since: "2.0", note: "Version 2.0 only" }),

  managed("M11", "4.4.4", "country", "Deferred tax liabilities subject to recapture claimed in the fifth preceding year", `${RD}/DTLRFYMinus5`),
  managed("M12", "4.4.4", "country", "Recaptured Deferred Tax Liability for the fifth preceding year", `${RD}/RecapDTLRFYMinus5`, { note: "Its tax effect is entered in Recalculations with Article 4.4.4" }),
  managed("M13", "4.4.4", "country", "Deferred tax liabilities subject to recapture claimed this year", `${RD}/DTLRFY`),
  managed("M14", "4.4.4", "country", "Recapture accounts this year: pre-Transition Year liabilities", `${RD}/AggregateDTL/ReportingFiscalYear/AmountPreTransition`),
  managed("M15", "4.4.4", "country", "Recapture accounts this year: outstanding balance", `${RD}/AggregateDTL/ReportingFiscalYear/AmountOutBalance`),
  managed("M16", "4.4.4", "country", "Recapture accounts this year: unjustified balance", `${RD}/AggregateDTL/ReportingFiscalYear/AmountUnjustified`),
  managed("M17", "4.4.4", "country", "Recapture accounts of the prior year: pre-Transition Year liabilities", `${RD}/AggregateDTL/PriorFiscalYear/AmountPreTransition`),
  managed("M18", "4.4.4", "country", "Recapture accounts of the prior year: outstanding balance", `${RD}/AggregateDTL/PriorFiscalYear/AmountOutBalance`),
  managed("M19", "4.4.4", "country", "Recapture accounts of the prior year: unjustified balance", `${RD}/AggregateDTL/PriorFiscalYear/AmountUnjustified`),

  managed("M20", "9.1", "country", "Transition Year", `${TR}/Year`, { value: "yes", year: "The Transition Year", note: "Reported every year. The amounts M21 to M30 are reported in the Transition Year only" }),
  managed("M21", "9.1.1", "country", "Deferred tax liabilities at the start of the Transition Year", `${TR}/DeferredTaxLiabilityStart`, { year: "The Transition Year" }),
  managed("M22", "9.1.1", "country", "The same liabilities recast at the Minimum Rate", `${TR}/DeferredTaxLiabilityRecast`, { year: "The Transition Year" }),
  managed("M23", "9.1.1", "country", "Deferred tax assets in total", `${TR}/DeferredTaxAssets/Total`, { year: "The Transition Year" }),
  managed("M24", "9.1.1", "country", "Deferred tax assets at the start of the Transition Year", `${TR}/DeferredTaxAssets/DeferredTaxAssetStart`, { year: "The Transition Year" }),
  managed("M25", "9.1.1", "country", "The same assets recast at the Minimum Rate", `${TR}/DeferredTaxAssets/DeferredTaxAssetRecast`, { year: "The Transition Year" }),
  managed("M26", "9.1.2", "country", "Deferred tax assets excluded under Article 9.1.2", `${TR}/DeferredTaxAssets/DeferredTaxAssetExcluded`, { year: "The Transition Year" }),
  managed("M27", "9.1.3", "country", "Pre-transition transfers: net deferred tax in the accounts of the disposing company", `${TR}/Disposal/NetDTADTL`, { year: "The Transition Year", partner: "Jurisdiction of the disposing company" }),
  managed("M28", "9.1.3", "country", "Pre-transition transfers: GloBE carrying value of the assets", `${TR}/Disposal/CarryingValue`, { year: "The Transition Year", partner: "Jurisdiction of the disposing company" }),
  managed("M29", "9.1.3", "country", "Pre-transition transfers: tax paid", `${TR}/Disposal/TaxPaid`, { year: "The Transition Year", partner: "Jurisdiction of the disposing company" }),
  managed("M30", "9.1.3", "country", "Pre-transition transfers: net deferred tax for GloBE purposes", `${TR}/Disposal/DTADTL`, { year: "The Transition Year", partner: "Jurisdiction of the disposing company" }),

  managed("M31", "4.6.1", "country", "Loss carried back: deferred tax assets treated as reversed", `${O}/AdjustedCoveredTax/PostFilingAdjust/DeferTaxAsset`, { year: "The earlier year it belongs to" }),
  managed("M32", "4.6.1", "country", "Loss carried back: refund of Covered Taxes", `${O}/AdjustedCoveredTax/PostFilingAdjust/CoveredTaxRefund`, { year: "The earlier year it belongs to" }),

  managed("M35", "9.1.2", "country", "Deferred tax assets excluded because they arise from benefits of a General Government after 30 November 2021", `${TR}/DeferredTaxAssets/Post2021BenefitsDTA`, { year: "The Transition Year", since: "2.0", note: "Version 2.0 only" }),

  managed("M41", "7.3", "country", "Deemed Distribution Tax Recapture Account: at the start of the year", `${DD}/Recapture/StartAmount`, { year: "The year of the account" }),
  managed("M42", "7.3", "country", "Deemed Distribution Tax paid or used this year", `${DD}/Recapture/DDTYear-0`, { year: "The year of the account" }),
  managed("M43", "7.3", "country", "Deemed Distribution Tax paid or used in the 1st preceding year", `${DD}/Recapture/DDTYear-1`, { year: "The year of the account" }),
  managed("M44", "7.3", "country", "Deemed Distribution Tax paid or used in the 2nd preceding year", `${DD}/Recapture/DDTYear-2`, { year: "The year of the account" }),
  managed("M45", "7.3", "country", "Deemed Distribution Tax paid or used in the 3rd preceding year", `${DD}/Recapture/DDTYear-3`, { year: "The year of the account" }),
  managed("M46", "7.3", "country", "Deemed Distribution Tax Recapture Account: outstanding at the end of the year", `${DD}/Recapture/EndAmount`, { year: "The year of the account" }),
  managed("M47", "7.3", "country", "Reduction of Adjusted Covered Taxes of earlier years", `${DD}/Reduction`, { note: "Its tax effect is entered in Recalculations with Article 7.3.5 or 7.3.7" }),
  managed("M48", "7.3.7", "country", "Incremental Top-up Tax on departure", `${DD}/IncrementalTopUpTax`),
  managed("M49", "7.3.8", "country", "Disposition Recapture Ratio (%)", `${DD}/Ratio`, { value: "percent" }),

  managed("M51", "10.1", "country", "QDMTT: accounting standard", `${O}/QDMTT/FAS`, { value: "text", note: "Empty: the standard of the consolidated statements" }),
  managed("M52", "10.1", "country", "QDMTT: minimum rate, if above 15% (%)", `${O}/QDMTT/MinRate`, { value: "percent" }),
  managed("M53", "10.1", "country", "QDMTT: basis for blending, if different from the GloBE Rules", `${O}/QDMTT/BasisforBlending`, { value: "text" }),
  managed("M54", "10.1", "country", "QDMTT: Substance-based Income Exclusion available", `${O}/QDMTT/SBIEAvailable`, { value: "yes", note: "Empty: yes" }),
  managed("M55", "10.1", "country", "QDMTT: de minimis exclusion available", `${O}/QDMTT/DeMinAvailable`, { value: "yes", note: "Empty: yes" }),
  managed("M56", "10.1", "country", "QDMTT: currency", `${O}/QDMTT/Currency`, { value: "text", note: "Three letters. Empty: the group currency" }),
  managed("M57", "10.1", "country", "QDMTT: currency election", `${O}/QDMTT/CurrencyElection`, { value: "code", year: "The Election Year", note: "GIR3101 local currency, GIR3102 currency of the consolidated statements" }),
  managed("M58", "–", "country", "Local currency, where the jurisdiction is computed in it", "LocalCurrency", { value: "text", note: "Three letters" }),
  managed("M60", "10.1", "country", "QDMTT: the jurisdiction fully neutralises the benefits it gives", "Summary/SummaryInformation/QDMTTNeutralisation", { value: "yes", since: "2.0", note: "Version 2.0 only. Also in OverallComputation/QDMTT" }),
  managed("M61", "2.4.1", "country", "UTPR: additional cash tax expense of the year", "UTPRAttribution/Attribution/AddCashTaxExpense", { note: "Empty: all of the tax allotted and brought forward" }),

  managed("M71", "3.1.3", "company", "Accounting standard of the company, if another than that of the group", `${CE}/OtherFAS`, { value: "text" }),
  managed("M72", "3.2.1", "company", "Debt release election", `${CE}/Elections/Art3.2.1`, { value: "yes", note: "The amount itself carries tag I11" }),
  managed("M73", "6.3.4", "company", "Fair value election of Article 6.3.4: how the net amount is included", `${CE}/Elections/Art6.3.4`, { value: "code", year: "The year of the triggering event", note: "i: in that year, ii: over five years" }),
  managed("M74", "7.6", "company", "Taxable Distribution Method: actual and deemed distributions received", `${CE}/Elections/Art7.6/ActualDeemedDist`, { partner: "The Investment Entity" }),
  managed("M75", "7.6", "company", "Taxable Distribution Method: Local Creditable Tax Gross-up", `${CE}/Elections/Art7.6/LocalCreditableTaxGross`, { partner: "The Investment Entity" }),
  managed("M76", "7.6", "company", "Taxable Distribution Method: share of the Undistributed Net GloBE Income (%)", `${CE}/Elections/Art7.6/ShareOfUndistNetGlobeInc`, { value: "percent", partner: "The Investment Entity" }),

  managed("M77", "6.3.4", "company", "Fair value election of Article 6.3.4: the Election Year", `${CE}/Elections/Art6.3.4/ElectionYear`, { value: "text", year: "The year of the triggering event", since: "2.0", note: "Version 2.0 only. A year of four digits. Empty: the year of the triggering event" }),

  managed("M81", "3.3.2", "company", "International Shipping Income: category", `${SHIP}/InternationalShipIncome/Category`, { value: "code", note: "A code of the schema. The income itself is taken out with GIR2025" }),
  managed("M82", "3.3.2", "company", "International Shipping Income: revenue", `${SHIP}/InternationalShipIncome/Revenue`),
  managed("M83", "3.3.2", "company", "International Shipping Income: costs", `${SHIP}/InternationalShipIncome/Costs`),
  managed("M84", "3.3.3", "company", "Qualified Ancillary International Shipping Income: category", `${SHIP}/QualifiedAncShipIncome/Category`, { value: "code", note: "A code of the schema" }),
  managed("M85", "3.3.3", "company", "Qualified Ancillary International Shipping Income: revenue", `${SHIP}/QualifiedAncShipIncome/Revenue`),
  managed("M86", "3.3.3", "company", "Qualified Ancillary International Shipping Income: costs", `${SHIP}/QualifiedAncShipIncome/Costs`),
  managed("M87", "3.3.5", "company", "Shipping: payroll costs left out of the Substance-based Income Exclusion", `${SHIP}/SubstanceExclusion/PayrollCosts`),
  managed("M88", "3.3.5", "company", "Shipping: tangible assets left out of the Substance-based Income Exclusion", `${SHIP}/SubstanceExclusion/TangibleAssets`),
  managed("M89", "3.3", "company", "Shipping: Covered Taxes on the income", `${SHIP}/CoveredTaxes`),
];

export const ENTRIES: Entry[] = [...BROUGHT, ...TYPED, ...RETURN];
const known = new Map(ENTRIES.map((e) => [e.code, e]));
export const entryOf = (code: string) => known.get(code);

/** What the return holds that no input reaches yet. */
export const UNREACHED: [element: string, what: string][] = [
  ["CEComputation/AdjustedFANIL/Adjustment/UPEAdjustments", "Reductions of a Flow-through UPE or one under a Deductible Dividend Regime by owner (Articles 7.1, 7.2). The amounts themselves can be entered as GIR2022 and GIR2023"],
  ["CEComputation/Elections/AggregatedReporting", "Aggregated reporting of a tax consolidation group"],
  ["OverallComputation/AdjustedCoveredTax/TransBlendCFC", "Taxes under a Blended CFC Tax Regime"],
  ["OverallComputation/SubstanceExclusion/PEAllocation, FTEAllocation", "Substance allocated to Permanent Establishments and Flow-through Entities, by owner"],
  ["ETRComputation/Non-MaterialCE", "Simplified calculations for Non-Material Constituent Entities"],
  ["JurWithTaxingRights/ReportDifference, Summary/JurWithTaxingRights/DiffDomesticTut", "Differences between the GloBE Rules and domestic rules"],
  ["ETRException/SBTI, Summary/SummaryInformation/QTIs", "Version 2.0: Substance-based Tax Incentive Safe Harbour, not calculated. Nor are the Simplified ETR and UPE Safe Harbours"],
  ["QDMTT/Benefits, OverallComputation/QDMTTChallenged", "Version 2.0: benefits that reduce a QDMTT, and a QDMTT that is challenged or cannot be collected. They would change the Top-up Tax"],
  ["AdditionalTopUpTax/NONArt4.1.5/Articles (GIR2607), Adjustments (GIR2418, GIR2721, GIR2722)", "Version 2.0: Additional Current Top-up Tax without a recalculation, and benefits treated as a refund of Covered Tax"],
  ["AdditionalDataPoint", "Only on the basis of approved governmental guidance"],
];
