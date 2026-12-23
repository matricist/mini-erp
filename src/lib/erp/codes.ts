/**
 * The tag an amount of the trial balance carries: what it is for Pillar Two, and what that does to the calculation. A tag
 * is defined by its meaning, not by an ERP. docs/interface.md, the template and the screens are all written from this table.
 * Where an amount carries several, overlaps.ts says which of them count.
 */
import type { Role } from "../accounts.ts";
import type { P2Tag } from "../pillar2/tags.ts";
import type { ElectionKey } from "../pillar2/elections.ts";
import type { ItemCode } from "../pillar2/items.ts";
import { MINIMUM_RATE } from "../pillar2/topup.ts";
import { type Resolution, resolve } from "./overlaps.ts";

/** partner: it belongs to the company at the other end of the line. */
export interface LineAdjustment { item: ItemCode; amount: number; election?: ElectionKey; assumed?: string; partner?: boolean }

export interface P2Code {
  code: string;
  name: string;
  article: string;
  /** Kinds of account a line may be on. */
  roles: Role[];
  /** What a line with the tag is. */
  meaning: string;
  tag?: P2Tag;
  /** The trading partner must be a company of the group. */
  partner?: boolean;
  /** What the tag amount holds, and whether the line is incomplete without it. */
  base?: { what: string; required: boolean; /** Must point the same way as the line: another reading of the same amount. */ sameSign?: boolean };
  /** What the tag rate holds. */
  rate?: { what: string; required: boolean };
  /** a: the amount of the line, debit positive. b: the tag amount, signed the same way; null where there is none. */
  adjust?: (a: number, b: number | null, rate: number | null) => LineAdjustment[];
  /** The items of the information return it feeds. */
  items: ItemCode[];
}

const PROFIT: Role[] = ["sales", "cogs", "expense", "interest", "depreciation", "other_income", "investment_gain", "asset_gain", "fx_gain", "equity_income"];
const cents = (x: number) => Math.round(x * 100) / 100;
/** Deferred tax at 15% where it was recorded above that rate (Article 4.4.1), for a loss also where below (4.4.3). */
const recast = (a: number, rate: number, loss = false) => cents(rate > MINIMUM_RATE * 100 || loss ? (a * MINIMUM_RATE * 100) / rate : a);
const outOfDeferred = (code: string, item: ItemCode, article: string, name: string, meaning: string): P2Code => ({
  code, name, article, meaning, roles: ["deferred_tax"], tag: "covered_tax", items: [item], adjust: (a) => [{ item, amount: -a }],
});

/** Covered Taxes in the books of one company that count for another (Articles 4.3.2 and 4.3.4). */
const allocated = (code: string, tag: P2Tag, article: string, name: string, meaning: string): P2Code => ({
  code, name, article, meaning, tag, roles: ["current_tax"], partner: true, items: ["GIR2001"], base: { what: "The amount to move, if only part of the row", required: false },
});

/** What N00 records on an account where a line without a tag would wait, or be read another way. */
const UNCHANGED: Partial<Record<Role, P2Tag>> = { dividend_income: "included_dividend", current_tax: "covered_tax", payroll: "not_eligible_payroll" };

/** Besides N00, a tag exists only where it changes an input of the calculation. */
export const P2_CODES: P2Code[] = [
  { code: "N00", name: "No adjustment", article: "–", items: [], roles: [...PROFIT, "dividend_income", "payroll", "current_tax", "oci", "other_equity", "retained_earnings", "dividends_declared"],
    meaning: "Reviewed, and kept at the accounting amount. A dividend stays in income, current tax counts as a Covered Tax of this company, and payroll is left out of Eligible Payroll Costs" },

  { code: "I02", name: "Excluded Dividends", article: "3.2.1(b)", items: ["GIR2002"], roles: ["dividend_income"], tag: "excluded_dividend",
    meaning: "Excluded Dividends. A dividend from a group company counts as one without a tag, except from an Investment Entity under Article 7.6",
    base: { what: "The excluded part, where only part of the dividend is excluded", required: false }, adjust: (_, b) => (b === null ? [] : [{ item: "GIR2002", amount: b }]) },
  { code: "I03", name: "Excluded Equity Gain or Loss", article: "3.2.1(c)", items: ["GIR2003"], roles: ["investment_gain", "asset_gain", "other_income", "expense"],
    meaning: "Fair value and disposal gains or losses on interests that count as Excluded Equity Gain or Loss", adjust: (a) => [{ item: "GIR2003", amount: a }] },
  { code: "I04", name: "Included Revaluation Method Gain or Loss", article: "3.2.1(d)", items: ["GIR2004"], roles: ["oci"],
    meaning: "Revaluation of property, plant and equipment recognised in other comprehensive income", adjust: (a) => [{ item: "GIR2004", amount: -a }] },
  { code: "I05", name: "Gain or loss on a GloBE Reorganisation", article: "3.2.1(e), 6.3", items: ["GIR2005"], roles: ["asset_gain", "investment_gain", "other_income", "expense"],
    meaning: "Gain or loss on assets and liabilities disposed of in a GloBE Reorganisation, which leaves GloBE Income",
    base: { what: "The Non-qualifying Gain or Loss that stays in income, if any", required: false }, adjust: (a, b) => [{ item: "GIR2005", amount: a - (b ?? 0) }] },
  { code: "I06", name: "Asymmetric Foreign Currency Gains or Losses", article: "3.2.1(f)", items: ["GIR2006"], roles: ["fx_gain", "other_income", "expense"],
    meaning: "Foreign currency gain or loss due to a difference between the accounting and the tax functional currency",
    base: { what: "The gain or loss measured in the tax functional currency, or 0", required: true }, adjust: (a, b) => [{ item: "GIR2006", amount: a - b! }] },
  { code: "I07", name: "Policy Disallowed Expenses", article: "3.2.1(g)", items: ["GIR2007"], roles: ["expense", "cogs"], tag: "disallowed",
    meaning: "Illegal payments, and fines and penalties that are Policy Disallowed Expenses" },
  { code: "I08", name: "Prior Period Errors", article: "3.2.1(h)", items: ["GIR2008"], roles: ["retained_earnings"],
    meaning: "Prior-period error corrected through opening equity, for income of a year under the GloBE Rules", adjust: (a) => [{ item: "GIR2008", amount: -a }] },
  { code: "I09", name: "Changes in Accounting Principles", article: "3.2.1(h)", items: ["GIR2009"], roles: ["retained_earnings"],
    meaning: "Cumulative effect of a change in accounting policy, for income of years under the GloBE Rules", adjust: (a) => [{ item: "GIR2009", amount: -a }] },
  { code: "I10", name: "Accrued Pension Expenses", article: "3.2.1(i)", items: ["GIR2010"], roles: ["payroll", "expense"],
    meaning: "Pension expense for a Pension Fund outside the group. On a payroll account add W01 or N00, which says whether it is an Eligible Payroll Cost",
    base: { what: "Contributions paid for it this year, with the sign of the row", required: true, sameSign: true }, adjust: (a, b) => [{ item: "GIR2010", amount: a - b! }] },
  { code: "I11", name: "Debt releases", article: "3.2.1", items: ["GIR2011"], roles: ["other_income"], meaning: "Debt release income elected out of GloBE Income", adjust: (a) => [{ item: "GIR2011", amount: a }] },
  { code: "I12", name: "Stock-based compensation", article: "3.2.2", items: ["GIR2012"], roles: ["payroll", "expense"],
    meaning: "Stock-based compensation expense. It counts only in jurisdictions with the election of Article 3.2.2. On a payroll account add W01 or N00",
    base: { what: "The amount deductible for tax, with the sign of the row, or 0", required: true, sameSign: true }, adjust: (a, b) => [{ item: "GIR2012", amount: a - b!, election: "3.2.2" }] },
  { code: "I13", name: "Arm's length adjustment", article: "3.2.3", items: ["GIR2013"], roles: PROFIT, partner: true,
    meaning: "Transaction between group companies to be restated at the arm's length price. Tag it in the books of the other company as well",
    base: { what: "The amount at the arm's length price, with the sign of the row", required: true, sameSign: true }, adjust: (a, b) => [{ item: "GIR2013", amount: a - b! }] },
  { code: "I15", name: "Fair value and impairment, realisation method", article: "3.2.5", items: ["GIR2015"], roles: ["investment_gain", "asset_gain", "expense", "other_income"],
    meaning: "Fair value changes, impairment and the disposal of such assets. It counts only in jurisdictions with the election of Article 3.2.5",
    base: { what: "The gain or loss under the realisation method. Leave empty for fair value changes and impairment", required: false }, adjust: (a, b) => [{ item: "GIR2015", amount: a - (b ?? 0), election: "3.2.5" }] },
  { code: "I17", name: "Intragroup Financing Arrangement expense", article: "3.2.7", items: ["GIR2017"], roles: ["interest", "expense"], partner: true,
    meaning: "Expense of an Intragroup Financing Arrangement that may not reduce GloBE Income", adjust: (a) => [{ item: "GIR2017", amount: a }] },
  { code: "I19", name: "Taxes charged to policyholders", article: "3.2.9", items: ["GIR2019"], roles: ["sales", "other_income"],
    meaning: "Income of an insurance company from charging policyholders for taxes it paid", adjust: (a) => [{ item: "GIR2019", amount: a }] },
  { code: "I20", name: "Additional and Restricted Tier One Capital distributions", article: "3.2.10", items: ["GIR2020"], roles: ["dividends_declared", "retained_earnings"],
    meaning: "Distributions on Additional or Restricted Tier One Capital taken to equity", adjust: (a) => [{ item: "GIR2020", amount: -a }] },
  { code: "P01", name: "Income of a Permanent Establishment", article: "3.4", items: [], roles: [...PROFIT, "payroll"], tag: "pe_income", partner: true,
    meaning: "Income or expense in the books of the Main Entity that belongs to the Permanent Establishment named as counterparty. On a payroll account add W01 or N00" },

  { code: "T02", name: "Tax on excluded income", article: "4.1.3(a)", items: ["GIR2001", "GIR2405"], roles: ["current_tax"], tag: "not_covered_tax",
    meaning: "Current tax on income that is excluded from GloBE Income" },
  { code: "T03", name: "Tax on a distribution, allocated to the distributing entity", article: "4.3.2(e)", items: ["GIR2001"], roles: ["current_tax"], tag: "tax_to_payer", partner: true,
    meaning: "Tax paid on receiving a dividend, moved to the Covered Taxes of the group company that paid it", base: { what: "The amount to move, if only part of the row", required: false } },
  { code: "T04", name: "Covered Taxes accrued as an expense", article: "4.1.2(a)", items: ["GIR2001", "GIR2401"], roles: ["expense"],
    meaning: "Covered Taxes recorded above profit before tax", adjust: (a) => [{ item: "GIR2001", amount: a }, { item: "GIR2401", amount: a }] },
  { code: "T05", name: "Uncertain tax position", article: "4.1.3(d)", items: ["GIR2001", "GIR2408"], roles: ["current_tax"], tag: "covered_tax",
    meaning: "Current tax recognised for an uncertain tax position", adjust: (a) => [{ item: "GIR2408", amount: -a }] },
  { code: "T06", name: "Tax not expected to be paid within three years", article: "4.1.3(e)", items: ["GIR2001", "GIR2409"], roles: ["current_tax"], tag: "covered_tax",
    meaning: "Current tax not expected to be paid within three years of the end of the year", adjust: (a) => [{ item: "GIR2409", amount: -a }] },
  { code: "T07", name: "Payment of tax on an uncertain tax position", article: "4.1.2(c)", items: ["GIR2402"], roles: ["tax_payable"],
    meaning: "Payment of tax excluded with T05 in an earlier year. Tag it on income tax payable", adjust: (a) => [{ item: "GIR2402", amount: a }] },
  { code: "T08", name: "Tax refund recorded as income", article: "4.1.3(c)", items: ["GIR2001", "GIR2407"], roles: ["other_income"],
    meaning: "Refund of Covered Taxes recorded as income and not in tax expense", adjust: (a) => [{ item: "GIR2001", amount: a }, { item: "GIR2407", amount: a }] },
  { code: "T09", name: "Qualified credit recorded as a reduction of tax", article: "3.2.4, 4.1.2(d)", items: ["GIR2001", "GIR2014", "GIR2403"], roles: ["current_tax"], tag: "covered_tax",
    meaning: "Qualified Refundable or Marketable Transferable Tax Credit that reduced current tax expense", adjust: (a) => [{ item: "GIR2014", amount: -a }, { item: "GIR2403", amount: -a }] },
  { code: "T10", name: "Non-qualified credit recorded as income", article: "3.2.4, 4.1.3(b)", items: ["GIR2014", "GIR2406"], roles: ["other_income"],
    meaning: "Any other tax credit recorded as income", adjust: (a) => [{ item: "GIR2014", amount: a }, { item: "GIR2406", amount: a }] },
  { code: "T11", name: "Qualified Flow-through Tax Benefits", article: "3.2.1(c)", items: ["GIR2001", "GIR2404"], roles: ["current_tax"], tag: "covered_tax",
    meaning: "Flow-through tax benefits of a Qualified Ownership Interest that reduced tax expense", adjust: (a) => [{ item: "GIR2404", amount: -a }] },
  { code: "T12", name: "Post-filing decrease of tax for an earlier year", article: "4.6.1", items: ["GIR2001", "GIR2410"], roles: ["current_tax"], tag: "covered_tax",
    meaning: "Decrease in tax booked this year that is taken into account by recalculating the earlier year", adjust: (a) => [{ item: "GIR2410", amount: -a }] },
  { code: "T17", name: "Tax recorded in equity or OCI", article: "4.1.1(c)", items: ["GIR2417"], roles: ["oci", "other_equity", "retained_earnings"],
    meaning: "Current or deferred tax on equity items that are included in GloBE Income",
    rate: { what: "The tax rate applied (%), if it is deferred tax", required: false }, adjust: (a, _, r) => [{ item: "GIR2417", amount: r === null ? a : recast(a, r) }] },
  allocated("T21", "tax_main_pe", "4.3.2(a)", "Tax on income of a Permanent Establishment", "Tax paid by the Main Entity, moved to the Permanent Establishment named as counterparty"),
  allocated("T22", "tax_transparent", "4.3.2(b)", "Tax on income of a Tax Transparent Entity", "Tax paid by the Tax Transparent Entity, moved to the owner named as counterparty"),
  allocated("T23", "tax_cfc", "4.3.2(c)", "Tax under a CFC regime", "Tax of the owner under a Controlled Foreign Company Tax Regime, moved to that company. Only the amount within the limit for Passive Income (4.3.3)"),
  allocated("T24", "tax_hybrid", "4.3.2(d)", "Tax on income of a Hybrid Entity", "Tax of the owner, moved to the Hybrid Entity. Only the amount within the limit for Passive Income (4.3.3)"),
  allocated("T28", "tax_from_pe", "4.3.4", "Tax of a Permanent Establishment, moved to the Main Entity", "Tax of a Permanent Establishment whose earlier loss reduced the income of the Main Entity"),

  { code: "D00", name: "Deferred tax", article: "4.4.1", items: ["GIR2001", "GIR2416"], roles: ["deferred_tax"], tag: "covered_tax", meaning: "Origination and reversal of temporary differences",
    rate: { what: "The tax rate applied (%). Above 15% it is recast to 15%", required: true } },
  { code: "D10", name: "Loss deferred tax asset", article: "4.4.3", items: ["GIR2001", "GIR2416"], roles: ["deferred_tax"], tag: "covered_tax", meaning: "Deferred tax asset attributable to a GloBE Loss",
    rate: { what: "The tax rate applied (%). It is recast to 15% from below as well", required: true } },
  outOfDeferred("D01", "GIR2501", "4.4.1(a)", "Deferred tax on excluded income", "Deferred tax on items excluded from GloBE Income"),
  outOfDeferred("D02", "GIR2502", "4.4.1(b)", "Disallowed Accruals", "Deferred tax on uncertain tax positions and on expected distributions of group companies"),
  outOfDeferred("D03", "GIR2503", "4.4.1(b)", "Unclaimed Accruals", "Deferred tax liability not expected to be paid within five years and elected not to be claimed"),
  outOfDeferred("D04", "GIR2504", "4.4.1(c)", "Valuation or recognition adjustment", "Valuation or accounting recognition adjustment of a deferred tax asset"),
  outOfDeferred("D05", "GIR2505", "4.4.1(d)", "Re-measurement for a change of tax rate", "Deferred tax re-measured because the tax rate changed"),
  outOfDeferred("D06", "GIR2506", "4.4.1(e)", "Generation and use of tax credits", "Deferred tax asset for tax credits carried forward. A Substitute Loss Carry-forward DTA is not excluded: tag it D10 (Commentary, para. 82.2 and 82.3)"),
  outOfDeferred("D08", "GIR2508", "4.4.2(a)", "Disallowed or Unclaimed Accruals paid", "Reversal of an Unclaimed Accrual excluded with D03, paid this year. The reversal of a Disallowed Accrual carries D02 like its increase (Commentary, para. 83)"),
  outOfDeferred("D09", "GIR2509", "4.4.2(b)", "Recaptured Deferred Tax Liability paid", "Reversal of a liability recaptured under Article 4.4.4, paid this year"),

  { code: "W01", name: "Eligible Payroll Costs", article: "5.3.3", items: [], roles: ["payroll"], tag: "eligible_payroll", meaning: "Payroll of employees working in the jurisdiction of the company" },
  { code: "A01", name: "Revaluation of tangible assets", article: "5.3.4", items: [], roles: ["tangible"], tag: "not_eligible_tangible", meaning: "Increase in the carrying value of tangible assets by revaluation" },
];
export const p2Code = (code: string | null | undefined) => P2_CODES.find((c) => c.code === code);
/** The tags of one amount are kept as one text, set apart by spaces, in the order of the table. */
export const codesOf = (code: string | null | undefined) => (code ? code.split(" ").filter(Boolean) : []);
export function joined(codes: string[]): string | null {
  const place = (c: string) => { const i = P2_CODES.findIndex((x) => x.code === c); return i < 0 ? P2_CODES.length : i; };
  return [...new Set(codes)].sort((x, y) => place(x) - place(y)).join(" ") || null;
}
/** Whether every tag in the text is one of the interface. */
export const isKnown = (code: string | null | undefined) => { const c = codesOf(code); return c.length > 0 && c.every((x) => p2Code(x)); };
/** Whether the tags that count need an amount or a rate, which only a line can give. */
export const needsFigures = (code: string | null | undefined) => resolve(codesOf(code), null).apply.some((c) => p2Code(c)?.base?.required || p2Code(c)?.rate?.required);

/** Accounts where a line without a tag cannot be calculated properly, and how it counts until somebody has chosen one. */
export const ASKS: Partial<Record<Role, { why: string; assumed?: LineAdjustment }>> = {
  // For the first three the calculation itself reports what it assumed: see globe.ts.
  dividend_income: { why: "It is not known whether this is an Excluded Dividend" },
  payroll: { why: "It is not known where the employees work" },
  deferred_tax: { why: "The nature of the deferred tax and its rate are not known" },
  investment_gain: { why: "The interest held is not known, so this may be an Excluded Equity Gain or Loss",
    assumed: { item: "GIR2003", amount: 0, assumed: "kept in income, as the interest held is not known" } },
  oci: { why: "It is not known whether this is a revaluation or the tax on one",
    assumed: { item: "GIR2004", amount: 0, assumed: "left out of income, as it may not be a revaluation" } },
  retained_earnings: { why: "It is not known whether this is a prior period error or a change in accounting principles",
    assumed: { item: "GIR2008", amount: 0, assumed: "left out of income, as the reason is not known" } },
};

/** code: one tag or several, as `joined` writes them. */
export interface Tagging { code: string | null; base: number | null; rate: number | null }
export interface Treatment {
  tag: P2Tag | null; amount: number | null; adjustments: LineAdjustment[]; issue: string | null;
  /** How tags on the same amount were settled. */
  notes: Resolution["notes"];
}

/** What an amount does in Pillar Two. Tags that cannot be applied leave it in the books, with the reason. */
export function treat(l: Tagging & { role: Role | null; amount: number; partner: boolean }): Treatment {
  const ask = l.role ? ASKS[l.role] : undefined, codes = codesOf(l.code), { apply, notes, clash, circle } = resolve(codes, l.role);
  const open = (issue: string): Treatment => ({ tag: null, amount: null, adjustments: ask?.assumed ? [ask.assumed] : [], issue, notes: [] });
  if (!codes.length) {
    if (l.role === "dividend_income" && l.partner) return { tag: "excluded_dividend", amount: null, adjustments: [], issue: null, notes };
    if (l.role === "current_tax" && l.partner) {
      return { ...open("Tax with a group company. It may be tax on a distribution (T03)"), adjustments: [{ item: "GIR2405", amount: 0, assumed: "counted as Covered Taxes of this company, as it may be tax on a distribution" }] };
    }
    return ask ? open(`No tag. ${ask.why}`) : { tag: null, amount: null, adjustments: [], issue: null, notes };
  }
  if (!isKnown(l.code)) return open(`Unknown tag: ${l.code}`);
  for (const c of codes.map((x) => p2Code(x)!)) {
    if (!l.role || !c.roles.includes(l.role)) return open(`${c.code} ${c.name} cannot be used on this kind of account`);
    if (c.partner && !l.partner) return open(`${c.code} ${c.name} needs a group company as counterparty`);
  }
  if (circle) return open(`${codes.join(", ")} each give way to another of them, so the rules for pairs leave none. Leave out the tag that does not fit`);
  if (clash) {
    const [x, y] = clash.map((c) => p2Code(c)!);
    return open(x.code === "N00" ? `N00 means no adjustment and cannot stand with ${y.code} ${y.name}` : `${x.code} ${x.name} and ${y.code} ${y.name} are on one amount, and no rule was found that says which prevails`);
  }
  const used = apply.map((x) => p2Code(x)!), has = (code: string) => apply.includes(code);
  if (l.rate !== null && !(l.rate > 0 && l.rate <= 100)) return open("The tag rate must be above 0 and at most 100");
  // 0.231 for 23.1: no tax rate is under 1%.
  if (l.rate !== null && l.rate < 1) return open(`Write the tag rate as a percentage, such as 23.1: ${l.rate}`);
  // No two tags that take an amount count together, so the tag amount belongs to the one that does.
  const sized = used.find((c) => c.base), base = sized ? l.base : null;
  const moves = l.role === "current_tax" && sized !== undefined, partly = has("I02") && base !== null, pe = has("P01");
  const own = used.map((c) => (c.code === "N00" ? UNCHANGED[l.role!] : c.tag)).filter((t) => t !== undefined);
  const tag = pe ? (has("W01") ? "pe_payroll" : "pe_income") : partly ? "included_dividend" : own.find((t) => t !== "not_covered_tax") ?? own[0] ?? null;
  if (sized?.base?.required && base === null) return { ...open(`${sized.code} ${sized.name} needs a tag amount: ${sized.base.what}`), tag, adjustments: [{ item: sized.items[0], amount: 0, assumed: "counted at the accounting amount, as the tag amount is missing" }] };
  if (sized?.base?.sameSign && base! * l.amount < 0) return open(`${sized.code} ${sized.name}: the tag amount must have the sign of the row`);
  const rated = used.find((c) => c.rate);
  if (rated?.rate?.required && l.rate === null) return open(`${rated.code} ${rated.name} needs a tag rate`);
  if (base !== null && (partly || moves) && (base * l.amount < 0 || Math.abs(base) > Math.abs(l.amount))) return open(`${sized!.code} ${sized!.name}: the tag amount must have the sign of the row and may not exceed it`);

  const adjustments = used.flatMap((c) => c.adjust?.(l.amount, base, l.rate) ?? []), moved = moves ? base ?? l.amount : 0;
  if (pe && has("I07")) adjustments.push({ item: "GIR2007", amount: l.amount });
  // Tax on excluded income that another company takes over leaves the Covered Taxes there, and the rest leaves them here.
  if (codes.includes("T02") && moved !== 0) adjustments.push({ item: "GIR2405", amount: moved - l.amount }, ...(has("T02") ? [{ item: "GIR2405" as const, amount: -moved, partner: true }] : []));
  return {
    tag, notes,
    amount: l.role === "deferred_tax" && rated ? recast(l.amount, l.rate!, rated.code === "D10") : moves ? base : null,
    adjustments: adjustments.map((x) => ({ ...x, amount: cents(x.amount), ...(pe && { partner: true }) })).filter((x) => x.amount !== 0),
    issue: l.role === "payroll" && !has("W01") && !has("N00") ? "It is not known where the employees work. Add W01 for Eligible Payroll Costs, or N00" : null,
  };
}
