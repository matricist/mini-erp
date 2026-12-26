/**
 * Where each input of the Taxing Rights Model and the GIR Model of github.com/matricist/oecd-pillar2-dx-model comes from.
 *   tag:   an amount of the tagged trial balance, by its account or its tag.
 *   data:  another sheet of the input.
 *   none:  nowhere yet.
 */
import { ADJUSTMENTS, type ItemCode } from "../pillar2/items.ts";
import { P2_CODES } from "./codes.ts";
import { entryOf, UNREACHED } from "./entries.ts";

export type Source = "tag" | "data" | "none";
export interface Input { input: string; what: string; source: Source; from: string }

const row = (source: Source) => (input: string, what: string, from: string): Input => ({ input, what, source, from });
const [tag, data, none] = [row("tag"), row("data"), row("none")];

/** Items that follow from accounts rather than from a tag of their own. */
const FIXED: Partial<Record<ItemCode, string>> = { GIR2001: "Accounts of current and deferred tax, T04, T08", GIR2416: "The deferred tax rows together (D tags)" };
/** The adjustments of the return, each with what gives it. */
export const ITEM_INPUTS: Input[] = ADJUSTMENTS.map(({ code, name, article }) => {
  const what = `${name} (${article})`, fixed = FIXED[code], tags = P2_CODES.filter((c) => c.items.includes(code)).map((c) => c.code);
  if (fixed) return tag(code, what, fixed);
  if (tags.length) return tag(code, what, tags.join(", "));
  if (entryOf(code)) return data(code, what, `Brought forward: ${code}`);
  throw new Error(`${code} has no source`);
});

export const INPUTS: Input[] = [
  tag("fanil", "Financial Accounting Net Income or Loss", "All income and expense accounts"),
  tag("income-tax, defer-expense", "Current and deferred tax expense", "Accounts of current and deferred tax, D00, D10"),
  tag("payroll", "Eligible Payroll Costs", "W01"),
  tag("tangible", "Eligible Tangible Assets", "Accounts of tangible assets, A01"),
  tag("Def^hi, Def^lo", "Deferred tax recast at the Minimum Rate", "Tag rate of D00 and D10"),
  tag("transfer: GIR1701", "Income of a Main Entity and its Permanent Establishment (3.4)", "P01"),
  tag("tax-transfer: GIR2301-2305, 2308", "Covered Taxes allocated to another company (4.3.2, 4.3.4)", "T21, T22, T23, T24, T03, T28"),
  tag("cross-border", "Arm’s length adjustments and Intragroup Financing Arrangements (3.2.3, 3.2.7)", "I13, I17 with the counterparty"),
  data("X0", "Direct Ownership Interests", "Ownership"),
  data("X0^profit", "Direct Profit Ownership Interests", "Ownership: interest in the profits, or the interest where it is empty"),
  data("C0, jur, cjur, pe, fte, ie, ee, upe", "Direct control, location and kind of each company", "Control"),
  data("iir, qiir, dom-iir, qutpr, qdmtt", "Rules in force", "Jurisdictions"),
  data("rev, pbt, tax, d_R, d_P", "Country-by-Country Report and de minimis figures", "Jurisdictions; this year's from the trial balances where empty"),
  data("elections", "Elections and safe harbours", "Elections"),
  data("emp", "Employees", "Control"),
  data("ente-prior, loss-dta, utpr-carry", "Balances of earlier years that change the tax", "Brought forward: C01, C02, C03"),
  data("def-diff", "Deferred tax by GloBE carrying values", "Brought forward: C06, C07"),
  data("art-7.6", "Undistributed Net GloBE Income of the Tested Year", "Brought forward: C05; managed items M74 to M76"),
  data("recalc", "Earlier years calculated again (GIR2601 to GIR2606)", "Recalculations"),
  data("Recapture", "Recapture of deferred tax liabilities (4.4.4)", "Managed items M11 to M19; the tax through Recalculations"),
  data("ddt-*", "Deemed Distribution Tax Recapture Account (7.3)", "Managed items M41 to M49; the tax as GIR2414"),
  data("transition, art-6.3.4", "Transition Year and fair value election", "Managed items M20 to M30 and M73"),
  data("ship-*, anc-*", "International shipping (3.3)", "Managed items M81 to M89; the income taken out as GIR2025"),
  data("filing, TIN, ee-type, change", "Filer, TINs, kinds of Excluded Entity, dates of changes", "Settings, Control, Ownership"),
  none("transfer: GIR1702-1704", "Income of a Flow-through Entity allocated to its owners and Permanent Establishments (3.5)", "Not calculated"),
  none("tax-transfer: GIR2306, 2307, 2309", "Limit for Passive Income (4.3.3) and Blended CFC regimes", "Not calculated. With T23 and T24, enter the amount within the limit"),
  ...UNREACHED.map(([element, what]) => none(element, what, "Not in the return")),
];
