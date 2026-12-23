/**
 * Every adjustment the GloBE Information Return asks for between the financial accounts and the two sides of the
 * effective tax rate: GIR2001-2026 (income), GIR2401-2417 (current tax) and GIR2501-2516 (deferred tax).
 * The codes and articles are those of the enumerations in the OECD's GLOBEXML schema.
 *
 * source
 *   ledger:  follows from the amounts of the trial balance or from the companies alone.
 *   event:   given by a tag of lib/erp/codes.ts.
 *   manual:  depends on other years, on owners or on the group, so it is typed in: see lib/erp/entries.ts.
 */

export type ItemGroup = "income" | "tax" | "deferred";
export type ItemSource = "ledger" | "event" | "manual";

const rows = {
  GIR2001: ["3.2.1(a)", "Net Taxes Expense", "ledger"],
  GIR2002: ["3.2.1(b)", "Excluded Dividends", "event"],
  GIR2003: ["3.2.1(c)", "Excluded Equity Gain or Loss", "event"],
  GIR2004: ["3.2.1(d)", "Included Revaluation Method Gain or Loss", "event"],
  GIR2005: ["3.2.1(e), 6.3", "Gain or loss from disposition of assets and liabilities excluded under Article 6.3", "event"],
  GIR2006: ["3.2.1(f)", "Asymmetric Foreign Currency Gains or Losses", "event"],
  GIR2007: ["3.2.1(g)", "Policy Disallowed Expenses", "event"],
  GIR2008: ["3.2.1(h)", "Prior Period Errors", "event"],
  GIR2009: ["3.2.1(h)", "Changes in Accounting Principles", "event"],
  GIR2010: ["3.2.1(i)", "Accrued Pension Expense", "event"],
  GIR2011: ["3.2.1", "Debt releases", "event"],
  GIR2012: ["3.2.2", "Stock-based compensation", "event"],
  GIR2013: ["3.2.3", "Arm’s length adjustments", "event"],
  GIR2014: ["3.2.4", "Qualified Refundable Tax Credit or Marketable Transferable Tax Credit", "event"],
  GIR2015: ["3.2.5", "Election for Gains and losses using realisation principle", "event"],
  GIR2016: ["3.2.6", "Election for Adjusted Asset Gain", "manual"],
  GIR2017: ["3.2.7", "Intragroup Financing Arrangement expense", "event"],
  GIR2018: ["3.2.8", "Election for intragroup transactions in same jurisdiction", "manual"],
  GIR2019: ["3.2.9", "Insurance company taxes charged to policyholders", "event"],
  GIR2020: ["3.2.10", "Increase/decrease to equity attributed to Additional Tier One and Restricted Tier One Capital distributions paid/payable or received/receivable", "event"],
  GIR2021: ["3.2.11, 6.2", "Constituent Entities joining and leaving an MNE Group", "manual"],
  GIR2022: ["3.2.11, 7.1", "Reduction of GloBE Income of the UPE that is a Flow-through Entity", "manual"],
  GIR2023: ["3.2.11, 7.2", "Reduction of GloBE Income of the UPE that is subject to a Deductible Dividend Regime", "manual"],
  GIR2024: ["3.2.11, 7.6", "Taxable Distribution Method election", "manual"],
  GIR2025: ["3.3", "International Shipping Income", "manual"],
  GIR2026: ["9.1.3", "Transactions between Constituent Entities", "manual"],

  GIR2401: ["4.1.2(a)", "Covered Tax accrued as an expense in the profit before taxation in the financial accounts", "event"],
  GIR2402: ["4.1.2(c)", "Covered Taxes for uncertain tax position recorded as a reduction to Covered Taxes in prior year", "event"],
  GIR2403: ["4.1.2(d)", "Qualified Refundable Tax Credit or Marketable Transferable Tax Credits recorded as a reduction to current tax expense", "event"],
  GIR2404: ["3.2.1(c)", "Qualified Flow-through Tax Benefits of Qualified Ownership Interests", "event"],
  GIR2405: ["4.1.3(a)", "Current tax expense on income excluded from GloBE Income or Loss", "event"],
  GIR2406: ["4.1.3(b)", "Non-Qualified Refundable Tax Credit, Non-Marketable Transferable Tax Credit or Other Tax Credits not recorded as a reduction to current tax expense", "event"],
  GIR2407: ["4.1.3(c)", "Covered Taxes refunded or credited (except for any Qualified Refundable Tax Credit, or Marketable Transferable Tax Credits) not treated as an adjustment to current tax expense", "event"],
  GIR2408: ["4.1.3(d)", "Current tax expense related to uncertain tax position", "event"],
  GIR2409: ["4.1.3(e)", "Current tax expense not expected to be paid within three years", "event"],
  GIR2410: ["4.6.1", "Post-filing adjustments", "event"],
  GIR2411: ["3.2.6", "Covered Taxes relating to Net Asset Gain or Net Asset Loss", "manual"],
  GIR2412: ["7.1", "Reduction of Covered Taxes of the UPE that is a Flow-through Entity", "manual"],
  GIR2413: ["7.2.2", "Covered Taxes for GloBE Income of the UPE that is reduced under a Deductible Dividend Regime", "manual"],
  GIR2414: ["7.3", "Deemed Distribution Tax", "manual"],
  GIR2415: ["7.6", "Taxable Distribution Method election", "manual"],
  GIR2416: ["4.1.1(b), 4.4.1", "Total Deferred Tax Adjustment Amount", "ledger"],
  GIR2417: ["4.1.1(c)", "Increase or decrease in Covered Taxes recorded in equity or Other Comprehensive Income relating to amounts included in GloBE Income or Loss that will be subject to tax under local tax rules", "event"],

  GIR2501: ["4.4.1(a)", "Deferred tax expense related to items excluded from GloBE Income or Loss", "event"],
  GIR2502: ["4.4.1(b)", "Deferred tax expense related to Disallowed Accruals", "event"],
  GIR2503: ["4.4.1(b)", "Deferred tax expense related to Unclaimed Accruals", "event"],
  GIR2504: ["4.4.1(c)", "Valuation adjustment or accounting recognition adjustment related to a deferred tax asset", "event"],
  GIR2505: ["4.4.1(d)", "Deferred tax expense arising from a re-measurement related to changes in the tax rate", "event"],
  GIR2506: ["4.4.1(e)", "Deferred tax expense related to the generation and use of tax credits", "event"],
  GIR2507: ["4.4.1(e)", "Substitute Loss Carry Forward DTA or deemed Substitute Loss Carry Forward DTA", "manual"],
  GIR2508: ["4.4.2(a)", "Disallowed Accruals or Unclaimed Accruals paid during the fiscal year", "event"],
  GIR2509: ["4.4.2(b)", "Recapture Deferred Tax Liability paid during the fiscal year", "event"],
  GIR2510: ["4.4.2(c)", "Recognition of a loss Deferred Tax Asset not included in the financials", "manual"],
  GIR2511: ["4.6.2", "Deferred tax expense adjustment resulting from a reduction to a tax rate", "manual"],
  GIR2512: ["4.6.3", "Deferred tax expense adjustment resulting from an increase to a tax rate", "manual"],
  GIR2513: ["6.2", "Constituent Entities joining and leaving an MNE Group", "manual"],
  GIR2514: ["7.1", "Deferred tax expense of the UPE that is a Flow-through Entity", "manual"],
  GIR2515: ["7.2", "Deferred tax expense of the UPE that is subject to Deductible Dividend Regime", "manual"],
  GIR2516: ["9.1.3", "Deferred tax adjustment resulting from transactions between Constituent Entities", "manual"],
} as const satisfies Record<string, readonly [article: string, name: string, source: ItemSource]>;

export type ItemCode = keyof typeof rows;
export interface AdjustmentItem { code: ItemCode; group: ItemGroup; article: string; name: string; source: ItemSource }

const GROUP: Record<string, ItemGroup> = { "20": "income", "24": "tax", "25": "deferred" };
export const ADJUSTMENTS: AdjustmentItem[] = (Object.keys(rows) as ItemCode[]).map((code) => ({
  code, group: GROUP[code.slice(3, 5)], article: rows[code][0], name: rows[code][1], source: rows[code][2],
}));
export const isItem = (code: string): code is ItemCode => Object.hasOwn(rows, code);
export const itemName = (code: ItemCode) => rows[code][1];
